"""10-Case Unseen Evaluation Suite for BriefReady.

Runs 10 realistic, unseen project requests (7 messy/vague + 3 clean controls,
distinct from the 4 UI presets) live against Groq + the Python verifier
(cached=False), spaced ~30s apart to respect Groq free-tier limits.

Writes raw outputs to:
  - <repo>/EVALUATION.md
  - <repo>/frontend/lib/eval_results.json

Usage (from backend/ with GROQ_API_KEY set in backend/.env or env):
    python -m tests.eval_suite
"""

import asyncio
import json
import os
import sys
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

import httpx
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.checklists import get_checklist
from app.groq_client import AppError, analyze_with_groq
from app.schemas import ProjectType
from app.verifier import verify_analyze

EVAL_MD_PATH = REPO_ROOT / "EVALUATION.md"
EVAL_JSON_PATH = REPO_ROOT / "frontend" / "lib" / "eval_results.json"


@dataclass(frozen=True)
class EvalCase:
    id: str
    title: str
    group: str  # "messy" | "control"
    project_type: ProjectType
    text: str
    seeded_vague_terms: tuple[str, ...]
    expected_missing_keys: tuple[str, ...]
    expected_confirmed_keys: tuple[str, ...]


# Frozen 10 unseen cases + expected labels (committed before first live run).
EVAL_CASES: tuple[EvalCase, ...] = (
    # --- 7 Messy / Vague Requests ---
    EvalCase(
        id="messy_01_roastery_site",
        title="Specialty coffee roastery website",
        group="messy",
        project_type="website",
        text=(
            "Hey! We're launching a specialty coffee roastery and need a modern, clean "
            "website with monthly bean subscriptions and tasting room hours. We want to "
            "go live ASAP before our neighborhood pop-up. Let us know what you think!"
        ),
        seeded_vague_terms=("modern", "clean", "ASAP"),
        expected_missing_keys=("budget", "content_owner"),
        expected_confirmed_keys=("primary_deliverable", "core_features"),
    ),
    EvalCase(
        id="messy_02_law_redesign",
        title="Boutique law firm redesign",
        group="messy",
        project_type="website",
        text=(
            "Our boutique employment law firm needs a website redesign with partner bios "
            "and a consultation request form. Please keep it simple and user-friendly, "
            "and keep costs affordable. Hoping to launch soon."
        ),
        seeded_vague_terms=("simple", "user-friendly", "affordable", "soon"),
        expected_missing_keys=("content_owner",),
        expected_confirmed_keys=("primary_deliverable", "core_features"),
    ),
    EvalCase(
        id="messy_03_physio_portal",
        title="Physiotherapy patient portal web app",
        group="messy",
        project_type="web_app",
        text=(
            "We need a patient portal web app for our physiotherapy clinic where patients "
            "book sessions and watch home exercise videos, and therapists log visit notes. "
            "It has to be fast and scalable. Our timeline is tight."
        ),
        seeded_vague_terms=("fast", "scalable", "tight"),
        expected_missing_keys=("auth_and_security", "integrations", "budget", "client_responsibilities"),
        expected_confirmed_keys=("primary_deliverable", "core_features"),
    ),
    EvalCase(
        id="messy_04_warehouse_app",
        title="Warehouse stock tracking web app",
        group="messy",
        project_type="web_app",
        text=(
            "Looking for a warehouse inventory web app with barcode scanning and low-stock "
            "email alerts. Staff need something quick, clean, and user-friendly on tablets, "
            "and it needs to stay affordable for a small distributor."
        ),
        seeded_vague_terms=("quick", "clean", "user-friendly", "affordable"),
        expected_missing_keys=("auth_and_security", "launch_date", "client_responsibilities"),
        expected_confirmed_keys=("primary_deliverable", "core_features"),
    ),
    EvalCase(
        id="messy_05_stripe_qbo",
        title="Stripe to QuickBooks invoice sync",
        group="messy",
        project_type="automation",
        text=(
            "Can you build an automation that takes every paid Stripe invoice, creates a "
            "matching receipt in QuickBooks Online, and posts a summary in our #finance "
            "Slack channel? Keep the setup simple and get it running quickly, ideally ASAP."
        ),
        seeded_vague_terms=("simple", "quickly", "ASAP"),
        expected_missing_keys=("error_handling", "budget", "access_owner"),
        expected_confirmed_keys=("primary_deliverable", "trigger_and_actions"),
    ),
    EvalCase(
        id="messy_06_hr_onboarding",
        title="Employee onboarding automation",
        group="messy",
        project_type="automation",
        text=(
            "Whenever a candidate signs an offer letter in DocuSign, we want an automation "
            "that provisions their Google Workspace account, invites them to Slack, and "
            "opens an IT laptop ticket in Jira. Needs to be fast and scalable, launching soon."
        ),
        seeded_vague_terms=("fast", "scalable", "soon"),
        expected_missing_keys=("error_handling", "budget", "access_owner"),
        expected_confirmed_keys=("primary_deliverable", "trigger_and_actions"),
    ),
    EvalCase(
        id="messy_07_photo_emoji",
        title="Wedding photographer site (emoji + smart quotes)",
        group="messy",
        project_type="website",
        text=(
            "Hi! 📸 We’re refreshing our “wedding photography portfolio website” with "
            "private client proof galleries and a booking inquiry form. 🎯 Want a modern "
            "look with a quick turnaround — our budget is tight."
        ),
        seeded_vague_terms=("modern", "quick", "tight"),
        expected_missing_keys=("launch_date", "content_owner"),
        expected_confirmed_keys=("primary_deliverable", "core_features"),
    ),
    # --- 3 Clean Control Requests (all required keys explicit, 0 vague terms) ---
    EvalCase(
        id="control_01_website",
        title="Clean Control: Architecture studio website",
        group="control",
        project_type="website",
        text=(
            "We need a 5-page architecture studio website for Northline Architects: Home, "
            "Projects, Practice, Press, and Contact. Core features: a filterable project "
            "gallery by building type, a contact form emailing studio@northline.example, "
            "and a Sanity CMS so partners can publish case studies. Design and technical "
            "constraints: follow our brand palette (#111827 and #D97706, Inter typography), "
            "meet WCAG 2.1 AA, support desktop and mobile Safari/Chrome/Firefox, and deploy "
            "on Vercel. Approved budget is USD 8,000 fixed fee. Target launch date is "
            "20 April 2027. Partner Dev Mehta will provide all project photography, drawings, "
            "and copy by 10 March 2027 and holds final sign-off."
        ),
        seeded_vague_terms=(),
        expected_missing_keys=(),
        expected_confirmed_keys=(
            "primary_deliverable",
            "core_features",
            "design_constraints",
            "budget",
            "launch_date",
            "content_owner",
        ),
    ),
    EvalCase(
        id="control_02_web_app",
        title="Clean Control: Fleet maintenance web app",
        group="control",
        project_type="web_app",
        text=(
            "We need a fleet maintenance web application for 45 delivery vans with two modules: "
            "a driver inspection portal and a dispatcher dashboard. Core features and workflows: "
            "drivers submit daily pre-trip checklists with defect photos, dispatchers assign "
            "work orders to repair shops, and the dashboard tracks overdue oil and brake service. "
            "Authentication and permissions: email and password sign-in with role-based access "
            "for Driver, Dispatcher, and Admin roles. Integrations and technical constraints: "
            "connect to our Samsara telematics API for odometer readings, store records in "
            "PostgreSQL on AWS us-east-1, and enforce TLS 1.3 encryption. Approved budget is "
            "USD 18,500 for version one. Target beta date is 10 May 2027 and production launch "
            "date is 1 June 2027. Operations lead Maya Nair will supply Samsara API keys, sample "
            "vehicle CSVs, UAT testing, and final approval."
        ),
        seeded_vague_terms=(),
        expected_missing_keys=(),
        expected_confirmed_keys=(
            "primary_deliverable",
            "core_features",
            "auth_and_security",
            "integrations",
            "budget",
            "launch_date",
            "client_responsibilities",
        ),
    ),
    EvalCase(
        id="control_03_automation",
        title="Clean Control: Support ticket triage automation",
        group="control",
        project_type="automation",
        text=(
            "We need an automated support ticket triage pipeline replacing manual Zendesk "
            "routing. Triggers and actions: whenever a new Zendesk ticket is created, look up "
            "the customer tier in Salesforce, tag the ticket with Priority-1 for Enterprise "
            "accounts, assign it to the tier-2 queue, and post an alert in the #enterprise-sla "
            "Slack channel. Error handling and monitoring: retry failed API calls 3 times with "
            "exponential backoff, deduplicate by Zendesk ticket ID, log failures to Datadog, "
            "and page on-call via PagerDuty if 5 consecutive runs fail. Systems, volume, and "
            "constraints: integrates Zendesk, Salesforce REST API, Slack, and Datadog; expected "
            "volume is 400 tickets per day; must redact credit card numbers before logging to "
            "meet PCI rules. Approved budget is USD 4,200 fixed price. Target go-live date is "
            "5 May 2027. Support engineering manager Kabir Rao will provision sandbox and "
            "production API credentials and maintain the workflow after handoff."
        ),
        seeded_vague_terms=(),
        expected_missing_keys=(),
        expected_confirmed_keys=(
            "primary_deliverable",
            "trigger_and_actions",
            "error_handling",
            "systems_and_constraints",
            "budget",
            "launch_date",
            "access_owner",
        ),
    ),
)


def _utf16_slice(text: str, start: int, end: int) -> str:
    raw = text.encode("utf-16-le")
    return raw[start * 2 : end * 2].decode("utf-16-le")


async def run_case(case: EvalCase) -> dict:
    models_seen: list[str] = []

    async def _record_model(response: httpx.Response) -> None:
        if response.status_code == 200:
            try:
                body = json.loads(await response.aread())
                model_name = body.get("model")
                if isinstance(model_name, str) and model_name:
                    models_seen.append(model_name)
                    return
            except Exception:
                pass
        try:
            req_body = json.loads(response.request.content.decode("utf-8"))
            req_model = req_body.get("model")
            if isinstance(req_model, str) and req_model:
                models_seen.append(f"{req_model} (HTTP {response.status_code})")
        except Exception:
            pass

    t0 = time.monotonic()
    async with httpx.AsyncClient(
        timeout=26.0, event_hooks={"response": [_record_model]}
    ) as client:
        try:
            llm_output = await analyze_with_groq(
                case.text, case.project_type, client=client
            )
        except AppError as exc:
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            return {
                "id": case.id,
                "title": case.title,
                "group": case.group,
                "project_type": case.project_type,
                "status": "failed",
                "error_code": exc.code,
                "error_message": exc.message,
                "model": models_seen[-1] if models_seen else None,
                "models_attempted": models_seen,
                "latency_ms": elapsed_ms,
                "seeded_vague_terms": list(case.seeded_vague_terms),
            }
        except Exception as exc:
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            return {
                "id": case.id,
                "title": case.title,
                "group": case.group,
                "project_type": case.project_type,
                "status": "failed",
                "error_code": "unexpected_error",
                "error_message": type(exc).__name__,
                "model": models_seen[-1] if models_seen else None,
                "models_attempted": models_seen,
                "latency_ms": elapsed_ms,
                "seeded_vague_terms": list(case.seeded_vague_terms),
            }

    elapsed_ms = int((time.monotonic() - t0) * 1000)
    findings, questions, audit = verify_analyze(
        case.text, case.project_type, llm_output, gate_test=False
    )

    # Verify zero surviving unverified confirmations independently.
    surviving_unverified = 0
    for f in findings:
        if f.status == "Confirmed":
            if f.span is None or f.source_quote is None:
                surviving_unverified += 1
            elif _utf16_slice(case.text, f.span.start, f.span.end) != f.source_quote:
                surviving_unverified += 1

    # Vague term recall: seeded vague terms flagged on any Unclear finding.
    unclear_vague_terms: set[str] = set()
    for f in findings:
        if f.status == "Unclear":
            unclear_vague_terms.update(f.vague_terms)
    flagged_seeded = [t for t in case.seeded_vague_terms if t in unclear_vague_terms]

    checklist_keys = [item.key for item in get_checklist(case.project_type)]
    by_key = {f.key: f for f in findings}

    confirmed_count = sum(1 for f in findings if f.status == "Confirmed")
    unclear_count = sum(1 for f in findings if f.status == "Unclear")
    missing_count = sum(1 for f in findings if f.status == "Missing")

    control_total_keys = len(checklist_keys) if case.group == "control" else 0
    control_overflagged_keys = (
        [k for k in checklist_keys if by_key[k].status in ("Missing", "Unclear")]
        if case.group == "control"
        else []
    )
    control_extra_unclear = (
        [f.key for f in findings if f.key not in checklist_keys and f.status == "Unclear"]
        if case.group == "control"
        else []
    )

    return {
        "id": case.id,
        "title": case.title,
        "group": case.group,
        "project_type": case.project_type,
        "status": "ok",
        "error_code": None,
        "model": models_seen[-1] if models_seen else None,
        "models_attempted": models_seen,
        "latency_ms": elapsed_ms,
        "quotes_matched": audit.quotes_matched,
        "quotes_unmatched": audit.quotes_unmatched,
        "quotes_cited": audit.quotes_matched + audit.quotes_unmatched,
        "unverified_downgrades": audit.unverified_downgrades,
        "vague_downgrades": audit.vague_downgrades,
        "surviving_unverified_confirmations": surviving_unverified,
        "confirmed_count": confirmed_count,
        "unclear_count": unclear_count,
        "missing_count": missing_count,
        "questions_count": len(questions),
        "seeded_vague_terms": list(case.seeded_vague_terms),
        "flagged_seeded_vague_terms": flagged_seeded,
        "control_total_keys": control_total_keys,
        "control_overflagged_keys": control_overflagged_keys,
        "control_extra_unclear": control_extra_unclear,
    }


def _pct(num: int, den: int) -> float | None:
    if den == 0:
        return None
    return round((num / den) * 100.0, 1)


def summarize(case_results: list[dict], run_at: str) -> dict:
    ok_cases = [r for r in case_results if r["status"] == "ok"]
    failed_cases = [r for r in case_results if r["status"] != "ok"]

    total_matched = sum(r["quotes_matched"] for r in ok_cases)
    total_cited = sum(r["quotes_cited"] for r in ok_cases)
    total_unverified_caught = sum(r["unverified_downgrades"] for r in ok_cases)
    total_vague_downgrades = sum(r["vague_downgrades"] for r in ok_cases)
    total_surviving = sum(r["surviving_unverified_confirmations"] for r in ok_cases)

    total_seeded_vague = sum(len(r["seeded_vague_terms"]) for r in ok_cases)
    total_flagged_vague = sum(len(r["flagged_seeded_vague_terms"]) for r in ok_cases)

    control_ok = [r for r in ok_cases if r["group"] == "control"]
    total_control_keys = sum(r["control_total_keys"] for r in control_ok)
    total_control_overflagged = sum(
        len(r["control_overflagged_keys"]) + len(r["control_extra_unclear"])
        for r in control_ok
    )

    avg_latency_ms = (
        round(sum(r["latency_ms"] for r in ok_cases) / len(ok_cases))
        if ok_cases
        else None
    )

    models_used: dict[str, int] = {}
    for r in ok_cases:
        m = r["model"] or "unknown"
        models_used[m] = models_used.get(m, 0) + 1

    return {
        "run_at": run_at,
        "cached": False,
        "total_cases": len(case_results),
        "succeeded_cases": len(ok_cases),
        "failed_cases": len(failed_cases),
        "models_used": models_used,
        "metrics": {
            "quote_citation_matched": total_matched,
            "quote_citation_total": total_cited,
            "quote_citation_match_rate_pct": _pct(total_matched, total_cited),
            "unsupported_confirmations_caught": total_unverified_caught,
            "vague_downgrades": total_vague_downgrades,
            "surviving_unverified_confirmations": total_surviving,
            "vague_terms_flagged": total_flagged_vague,
            "vague_terms_seeded": total_seeded_vague,
            "vague_term_recall_pct": _pct(total_flagged_vague, total_seeded_vague),
            "control_overflagged_count": total_control_overflagged,
            "control_total_keys": total_control_keys,
            "control_overflag_rate_pct": _pct(
                total_control_overflagged, total_control_keys
            ),
            "avg_latency_ms": avg_latency_ms,
        },
        "cases": case_results,
    }


def render_markdown(report: dict) -> str:
    m = report["metrics"]
    lines: list[str] = [
        "# BriefReady — 10-Case Unseen Evaluation Results",
        "",
        f"- **Run timestamp (UTC):** `{report['run_at']}`",
        "- **Mode:** Live Groq API + Python `verifier.py` (`cached=False`)",
        f"- **Cases completed:** {report['succeeded_cases']}/{report['total_cases']} "
        f"(failed: {report['failed_cases']})",
        f"- **Models serving successful runs:** "
        + (
            ", ".join(f"`{k}` ({v})" for k, v in report["models_used"].items())
            if report["models_used"]
            else "none"
        ),
        "",
        "## Summary Metrics (Raw Counts)",
        "",
        "| Metric | Raw Count | Rate / Value |",
        "| --- | --- | --- |",
        f"| Quote-Citation Match Rate | {m['quote_citation_matched']} / {m['quote_citation_total']} | "
        f"{m['quote_citation_match_rate_pct']}% |"
        if m["quote_citation_match_rate_pct"] is not None
        else f"| Quote-Citation Match Rate | {m['quote_citation_matched']} / {m['quote_citation_total']} | N/A |",
        f"| Unsupported Confirmations Caught (Verifier) | {m['unsupported_confirmations_caught']} | "
        f"vague downgrades: {m['vague_downgrades']} |",
        f"| Surviving Unverified Confirmations | {m['surviving_unverified_confirmations']} | must be 0 |",
        f"| Vague-Term Detection Recall | {m['vague_terms_flagged']} / {m['vague_terms_seeded']} | "
        f"{m['vague_term_recall_pct']}% |"
        if m["vague_term_recall_pct"] is not None
        else f"| Vague-Term Detection Recall | {m['vague_terms_flagged']} / {m['vague_terms_seeded']} | N/A |",
        f"| Control-Request Over-Flag Rate | {m['control_overflagged_count']} / {m['control_total_keys']} | "
        f"{m['control_overflag_rate_pct']}% |"
        if m["control_overflag_rate_pct"] is not None
        else f"| Control-Request Over-Flag Rate | {m['control_overflagged_count']} / {m['control_total_keys']} | N/A |",
        f"| Average Latency per Request | — | "
        f"{m['avg_latency_ms']} ms |"
        if m["avg_latency_ms"] is not None
        else "| Average Latency per Request | — | N/A |",
        "",
        "## Per-Case Breakdown",
        "",
        "| # | Case | Type | Group | Status | Model | Latency | Quotes Matched | Unverified Caught | Surviving Unverified | Vague Recall | Control Over-Flags |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]

    for idx, c in enumerate(report["cases"], start=1):
        if c["status"] != "ok":
            lines.append(
                f"| {idx} | `{c['id']}` ({c['title']}) | `{c['project_type']}` | {c['group']} | "
                f"FAILED (`{c['error_code']}`) | `{c['model'] or 'none'}` | {c['latency_ms']} ms | "
                f"— | — | — | — | — |"
            )
            continue
        vague_cell = (
            f"{len(c['flagged_seeded_vague_terms'])}/{len(c['seeded_vague_terms'])}"
            if c["seeded_vague_terms"]
            else "—"
        )
        ctrl_over = len(c["control_overflagged_keys"]) + len(c["control_extra_unclear"])
        ctrl_cell = (
            f"{ctrl_over}/{c['control_total_keys']}"
            + (
                f" ({', '.join(c['control_overflagged_keys'] + c['control_extra_unclear'])})"
                if ctrl_over
                else ""
            )
            if c["group"] == "control"
            else "—"
        )
        lines.append(
            f"| {idx} | `{c['id']}` ({c['title']}) | `{c['project_type']}` | {c['group']} | "
            f"ok | `{c['model'] or 'unknown'}` | {c['latency_ms']} ms | "
            f"{c['quotes_matched']}/{c['quotes_cited']} | {c['unverified_downgrades']} | "
            f"{c['surviving_unverified_confirmations']} | {vague_cell} | {ctrl_cell} |"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            "_Generated by `python -m tests.eval_suite` from `backend/`. "
            "Cases and expected labels were frozen and committed prior to running._",
            "",
        ]
    )
    return "\n".join(lines)


async def main() -> int:
    load_dotenv(BACKEND_DIR / ".env")
    if not os.getenv("GROQ_API_KEY", "").strip():
        raise SystemExit("GROQ_API_KEY must be set in backend/.env or environment.")

    delay = float(os.getenv("EVAL_DELAY_SECONDS", "30"))
    run_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    results: list[dict] = []

    for idx, case in enumerate(EVAL_CASES):
        if idx > 0 and delay > 0:
            await asyncio.sleep(delay)
        print(f"[{idx + 1}/{len(EVAL_CASES)}] Running {case.id} ({case.project_type}, {case.group})...")
        res = await run_case(case)
        results.append(res)
        if res["status"] == "ok":
            print(
                f"  -> ok model={res['model']} latency={res['latency_ms']}ms "
                f"quotes={res['quotes_matched']}/{res['quotes_cited']} "
                f"caught={res['unverified_downgrades']} surviving={res['surviving_unverified_confirmations']} "
                f"vague={len(res['flagged_seeded_vague_terms'])}/{len(res['seeded_vague_terms'])} "
                f"ctrl_over={len(res['control_overflagged_keys']) + len(res['control_extra_unclear'])}"
            )
        else:
            print(
                f"  -> FAILED code={res['error_code']} model={res['model']} "
                f"latency={res['latency_ms']}ms msg={res.get('error_message')}"
            )

    report = summarize(results, run_at)
    EVAL_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    EVAL_JSON_PATH.write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    EVAL_MD_PATH.write_text(render_markdown(report), encoding="utf-8")

    print(f"\nWrote {EVAL_MD_PATH} and {EVAL_JSON_PATH}")
    print(json.dumps(report["metrics"], indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
