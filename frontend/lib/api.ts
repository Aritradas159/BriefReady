import type {
  AnalyzeRequest,
  AnalyzeResponse,
  BackendErrorCode,
  ClientErrorCode,
  ReReviewRequest,
  ReReviewResponse,
} from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(
  /\/+$/,
  "",
);

const BACKEND_CODES: readonly BackendErrorCode[] = [
  "invalid_llm_output",
  "too_long",
  "rate_limited",
  "upstream_error",
  "invalid_request",
];

export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number | null;

  constructor(code: ClientErrorCode, message: string, status: number | null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export const ERROR_COPY: Record<ClientErrorCode, { title: string; hint: string }> = {
  invalid_llm_output: {
    title: "The model returned an invalid result",
    hint: "The output failed schema checks twice. Your text is untouched. Try again.",
  },
  too_long: {
    title: "Text is too long",
    hint: "Each document can be at most 6,000 characters. Trim it and try again.",
  },
  rate_limited: {
    title: "Rate limit reached",
    hint: "Too many requests right now. Wait a minute and try again.",
  },
  upstream_error: {
    title: "The analysis service failed",
    hint: "The language model could not be reached. Try again shortly.",
  },
  invalid_request: {
    title: "Request was rejected",
    hint: "The server could not accept this input. Check that the text is not empty.",
  },
  network_error: {
    title: "Could not reach the server",
    hint: "Check your connection or wait for the server to wake up, then try again.",
  },
};

function isBackendCode(value: unknown): value is BackendErrorCode {
  return typeof value === "string" && (BACKEND_CODES as readonly string[]).includes(value);
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (body && typeof body === "object") {
    const { code, message } = body as { code?: unknown; message?: unknown };
    if (isBackendCode(code)) {
      return new ApiError(
        code,
        typeof message === "string" ? message : ERROR_COPY[code].title,
        response.status,
      );
    }
  }
  if (response.status === 429) {
    return new ApiError("rate_limited", "Too many requests.", 429);
  }
  if (response.status === 413) {
    return new ApiError("too_long", "Document is too long.", 413);
  }
  return new ApiError(
    "upstream_error",
    `Unexpected server response (HTTP ${response.status}).`,
    response.status,
  );
}

async function postJson<T>(path: string, payload: unknown, timeoutMs = 90_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    throw new ApiError(
      "network_error",
      controller.signal.aborted ? "The request timed out." : "Network request failed.",
      null,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("upstream_error", "Server returned an unreadable response.", response.status);
  }
}

export function analyze(request: AnalyzeRequest): Promise<AnalyzeResponse> {
  return postJson<AnalyzeResponse>("/api/analyze", request);
}

export function reReview(request: ReReviewRequest): Promise<ReReviewResponse> {
  return postJson<ReReviewResponse>("/api/re-review", request);
}

export async function pingHealth(timeoutMs = 4000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_URL}/api/health`, {
      signal: controller.signal,
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function toClientError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError("network_error", "Something went wrong.", null);
}
