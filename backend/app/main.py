import ipaddress
import os
import time
from collections import deque
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.groq_client import (
    AppError,
    analyze_with_groq,
    lookup_preset_cache,
    re_review_with_groq,
)
from app.schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    ReReviewRequest,
    ReReviewResponse,
)
from app.verifier import (
    reverify_previous_claims,
    verify_analyze,
    verify_re_review,
)

# Explicitly load backend/.env regardless of the current working directory.
ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(ENV_PATH)

MAX_DOC_CHARS = 6000
RATE_LIMIT_WINDOW_SECONDS = 60.0
MAX_TRACKED_IPS = 10_000


def _trust_proxy_headers() -> bool:
    return os.getenv("TRUST_PROXY_HEADERS", "false").strip().lower() in {
        "1",
        "true",
        "yes",
    }


def _parse_allowed_origins() -> list[str]:
    raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:3000")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or ["http://localhost:5173"]


def _get_rate_limit_per_minute() -> int:
    raw = os.getenv("RATE_LIMIT_PER_MINUTE", "20").strip()
    try:
        value = int(raw)
        return value if value > 0 else 20
    except ValueError:
        return 20


def _get_global_rate_limit_per_minute() -> int:
    raw = os.getenv("GLOBAL_RATE_LIMIT_PER_MINUTE", "120").strip()
    try:
        value = int(raw)
        return value if value > 0 else 120
    except ValueError:
        return 120


class SlidingWindowRateLimiter:
    def __init__(
        self,
        window_seconds: float = RATE_LIMIT_WINDOW_SECONDS,
        max_tracked_ips: int = MAX_TRACKED_IPS,
    ) -> None:
        self.window_seconds = window_seconds
        self.max_tracked_ips = max_tracked_ips
        self._hits: dict[str, deque[float]] = {}
        self._global_hits: deque[float] = deque()

    def reset(self) -> None:
        self._hits.clear()
        self._global_hits.clear()

    def _prune_expired(self, now: float) -> None:
        cutoff = now - self.window_seconds
        while self._global_hits and self._global_hits[0] <= cutoff:
            self._global_hits.popleft()
        expired_keys: list[str] = []
        for ip, bucket in self._hits.items():
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if not bucket:
                expired_keys.append(ip)
        for ip in expired_keys:
            del self._hits[ip]

    def check(
        self,
        client_ip: str,
        max_requests: int | None = None,
        max_global_requests: int | None = None,
    ) -> bool:
        limit = max_requests if max_requests is not None else _get_rate_limit_per_minute()
        global_limit = (
            max_global_requests
            if max_global_requests is not None
            else _get_global_rate_limit_per_minute()
        )
        now = time.monotonic()
        self._prune_expired(now)

        if len(self._global_hits) >= global_limit:
            return False

        bucket = self._hits.get(client_ip)
        if bucket is None:
            if len(self._hits) >= self.max_tracked_ips:
                # Defensively evict oldest tracked IP key when at capacity.
                oldest_ip = next(iter(self._hits))
                del self._hits[oldest_ip]
            bucket = deque()
            self._hits[client_ip] = bucket

        if len(bucket) >= limit:
            return False
        bucket.append(now)
        self._global_hits.append(now)
        return True


def _is_non_private_ip(candidate: str) -> bool:
    try:
        addr = ipaddress.ip_address(candidate)
    except ValueError:
        return False
    return not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_reserved
        or addr.is_multicast
        or addr.is_unspecified
    )


def extract_client_ip(request: Request) -> str:
    direct_ip = request.client.host if (request.client and request.client.host) else "unknown"
    if not _trust_proxy_headers():
        return direct_ip

    envoy_ip = request.headers.get("X-Envoy-External-Address", "").strip()
    if envoy_ip:
        return envoy_ip

    forwarded_for = request.headers.get("X-Forwarded-For", "").strip()
    if forwarded_for:
        hops = [part.strip() for part in forwarded_for.split(",") if part.strip()]
        for hop in reversed(hops):
            if _is_non_private_ip(hop):
                return hop

    real_ip = request.headers.get("X-Real-IP", "").strip()
    if real_ip:
        return real_ip

    return direct_ip


rate_limiter = SlidingWindowRateLimiter()

app = FastAPI(title="BriefReady API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_parse_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    _request: Request, _exc: RequestValidationError
) -> JSONResponse:
    # Intentionally omit raw input values so client text is never echoed or leaked.
    return JSONResponse(
        status_code=422,
        content={
            "code": "invalid_request",
            "message": "Request payload failed validation.",
        },
    )


def _enforce_rate_limit(request: Request) -> None:
    client_ip = extract_client_ip(request)
    if not rate_limiter.check(client_ip):
        raise AppError(
            "rate_limited",
            "Rate limit exceeded. Please wait before sending another request.",
            429,
        )


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/analyze", response_model=AnalyzeResponse)
async def analyze(payload: AnalyzeRequest, request: Request) -> AnalyzeResponse:
    _enforce_rate_limit(request)

    if len(payload.text) > MAX_DOC_CHARS:
        raise AppError(
            "too_long",
            f"Document exceeds the {MAX_DOC_CHARS} character limit.",
            413,
        )

    if not payload.text.strip():
        return JSONResponse(  # type: ignore[return-value]
            status_code=422,
            content={
                "code": "invalid_request",
                "message": "Document text must not be empty.",
            },
        )

    cached_output = lookup_preset_cache(payload.project_type, payload.text)
    if cached_output is not None:
        llm_output = cached_output
        cached = True
    else:
        llm_output = await analyze_with_groq(payload.text, payload.project_type)
        cached = False

    findings, questions, audit = verify_analyze(
        payload.text,
        payload.project_type,
        llm_output,
        gate_test=payload.gate_test,
    )
    return AnalyzeResponse(
        findings=findings,
        questions=questions,
        audit=audit,
        cached=cached,
    )


@app.post("/api/re-review", response_model=ReReviewResponse)
async def re_review(payload: ReReviewRequest, request: Request) -> ReReviewResponse:
    _enforce_rate_limit(request)

    if any(len(doc) > MAX_DOC_CHARS for doc in payload.documents):
        raise AppError(
            "too_long",
            f"Each document must not exceed {MAX_DOC_CHARS} characters.",
            413,
        )

    if any(not doc.strip() for doc in payload.documents):
        return JSONResponse(  # type: ignore[return-value]
            status_code=422,
            content={
                "code": "invalid_request",
                "message": "Documents must not be empty.",
            },
        )

    # Treat previous claims as untrusted and re-verify before sending to the model.
    verified_previous = reverify_previous_claims(
        payload.documents,
        payload.project_type,
        payload.previous,
    )

    # Send ONLY verified previous claims and the newest reply.
    newest_reply = payload.documents[-1]
    llm_output = await re_review_with_groq(
        newest_reply,
        payload.project_type,
        verified_previous,
    )

    findings, questions, audit, changes = verify_re_review(
        payload.documents,
        payload.project_type,
        payload.previous,
        llm_output,
    )
    return ReReviewResponse(
        findings=findings,
        questions=questions,
        audit=audit,
        cached=False,
        changes=changes,
    )
