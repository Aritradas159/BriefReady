"""Deterministic conflict-resolution tests (no Groq calls, no domain words).

Covers:
- Salon Booking (website) conflict -> explicit resolution -> follow-up reply staying resolved
- Automation conflict -> explicit resolution ("the final requirement is" & "only ... is required") -> follow-up reply
- Every negative case: "Remove X" alone, hedged wording (maybe, probably, not sure, for now),
  partial-key restatements, and unverified quotes
- Unrelated keys preserved untouched
"""

import pytest

from app.schemas import (
    Claim,
    Finding,
    LLMOutput,
    PriorClaim,
    ProjectType,
    ReReviewRequest,
)
from app.verifier import CONFLICT_PREFIX, verify_analyze, verify_re_review


def _utf16_slice(text: str, start: int, end: int) -> str:
    raw = text.encode("utf-16-le")
    return raw[start * 2 : end * 2].decode("utf-16-le")


def _claim(
    key: str,
    category: str,
    label: str,
    value: str | None,
    quote: str | None,
    status: str = "Confirmed",
) -> Claim:
    return Claim(
        key=key,
        category=category,  # type: ignore[arg-type]
        label=label,
        value=value,
        status=status,  # type: ignore[arg-type]
        source_quote=quote,
    )


def _to_prior(findings: list[Finding]) -> list[PriorClaim]:
    out: list[PriorClaim] = []
    for f in findings:
        if f.status == "Missing":
            continue
        out.append(
            PriorClaim(
                key=f.key,
                category=f.category,
                label=f.label,
                value=f.value,
                status=f.status,
                source_quote=f.source_quote,
                doc=f.span.doc if f.span else None,
                additional_quotes=list(f.additional_quotes),
                additional_docs=[s.doc for s in f.additional_spans],
                history_quotes=list(f.history_quotes),
                history_docs=[s.doc for s in f.history_spans],
            )
        )
    return out


def _re_review(
    documents: list[str],
    project_type: ProjectType,
    findings: list[Finding],
    claims: list[Claim],
):
    previous = _to_prior(findings)
    ReReviewRequest(documents=documents, project_type=project_type, previous=previous)
    return verify_re_review(documents, project_type, previous, LLMOutput(claims=claims, questions=[]))


def _by_key(findings: list[Finding]) -> dict[str, Finding]:
    return {f.key: f for f in findings}


def _assert_all_spans_exact(f: Finding, docs: list[str]) -> None:
    assert f.span is not None and f.source_quote is not None
    assert _utf16_slice(docs[f.span.doc], f.span.start, f.span.end) == f.source_quote
    assert len(f.additional_quotes) == len(f.additional_spans)
    for q, sp in zip(f.additional_quotes, f.additional_spans):
        assert _utf16_slice(docs[sp.doc], sp.start, sp.end) == q
    assert len(f.history_quotes) == len(f.history_spans)
    for q, sp in zip(f.history_quotes, f.history_spans):
        assert _utf16_slice(docs[sp.doc], sp.start, sp.end) == q


# ---------------------------------------------------------------------------
# 1. Salon Booking (website): conflict -> resolve -> one more reply after resolution
# ---------------------------------------------------------------------------


def test_salon_conflict_resolves_and_stays_resolved_after_later_reply() -> None:
    doc0 = (
        "Need a booking website for our salon with online payments, WhatsApp updates, "
        "and appointment booking. Budget is ₹45,000."
    )
    doc1 = "We no longer need online payments."
    doc2 = (
        "To clarify, remove online payments and WhatsApp updates completely. "
        "We only need appointment booking."
    )
    doc3 = "Our manager Priya will provide all text and photos."
    docs = [doc0, doc1, doc2, doc3]

    f0, _q0, _a0 = verify_analyze(
        doc0,
        "website",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Primary deliverable", "Booking website", "booking website"),
                _claim("core_features", "feature", "Core features", "Online payments, WhatsApp updates, appointment booking", "online payments, WhatsApp updates, and appointment booking"),
                _claim("budget", "constraint", "Budget", "₹45,000", "Budget is ₹45,000"),
            ],
            questions=[],
        ),
    )

    # Reply 1 introduces conflict on core_features.
    f1, q1, _a1, _c1 = _re_review(
        docs[:2],
        "website",
        f0,
        [_claim("core_features", "feature", "Core features", "No online payments", "We no longer need online payments.")],
    )
    cf1 = _by_key(f1)["core_features"]
    assert cf1.status == "Unclear"
    assert (cf1.value or "").startswith(CONFLICT_PREFIX)
    assert any(q.key == "core_features" and q.priority == "High" for q in q1)

    # Reply 2 explicitly restates the final requirement -> resolves cleanly.
    f2, q2, a2, c2 = _re_review(
        docs[:3],
        "website",
        f1,
        [
            _claim(
                "core_features",
                "feature",
                "Core features",
                "Remove online payments and WhatsApp updates; we only need appointment booking",
                doc2,
            )
        ],
    )
    assert a2.quotes_matched == 1 and a2.quotes_unmatched == 0
    cf2 = _by_key(f2)["core_features"]
    assert cf2.status == "Confirmed"
    # Active value contains ONLY the restated final requirement (not the removed items).
    assert cf2.value == "appointment booking"
    assert "online payments" not in cf2.value.lower()
    assert "whatsapp" not in cf2.value.lower()
    assert cf2.span is not None and cf2.span.doc == 2
    assert cf2.additional_quotes == []
    # Earlier conflict excerpts are kept as history, not active.
    assert cf2.history_quotes == [
        "online payments, WhatsApp updates, and appointment booking",
        "We no longer need online payments.",
    ]
    assert [sp.doc for sp in cf2.history_spans] == [0, 1]
    _assert_all_spans_exact(cf2, docs[:3])

    # Change record is Changed old -> new; conflict question is removed.
    change = next(c for c in c2 if c.key == "core_features")
    assert change.kind == "changed"
    assert change.before_status == "Unclear"
    assert (change.before_value or "").startswith(CONFLICT_PREFIX)
    assert change.after_status == "Confirmed"
    assert change.after_value == "appointment booking"
    assert all(q.key != "core_features" for q in q2)

    # Unrelated keys are untouched.
    assert _by_key(f2)["primary_deliverable"].value == "Booking website"
    assert _by_key(f2)["budget"].value == "₹45,000"

    # Reply 3 (one more reply after resolution): resolved finding stays Confirmed; old items never return.
    f3, q3, _a3, c3 = _re_review(
        docs,
        "website",
        f2,
        [
            _claim(
                "content_owner",
                "responsibility",
                "Content & copy ownership",
                "Priya provides all text and photos",
                doc3,
            )
        ],
    )
    cf3 = _by_key(f3)["core_features"]
    assert cf3.status == "Confirmed"
    assert cf3.value == "appointment booking"
    assert cf3.additional_quotes == []
    assert [sp.doc for sp in cf3.history_spans] == [0, 1]
    _assert_all_spans_exact(cf3, docs)
    assert all(q.key != "core_features" for q in q3)
    assert [c.key for c in c3] == ["content_owner"]
    assert _by_key(f3)["budget"].value == "₹45,000"


# ---------------------------------------------------------------------------
# 2. Automation example ("the final requirement is" & "only ... is required") + follow-up reply
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("resolve_reply", "expected_val"),
    [
        (
            "The final requirement is Shopify order sync to Google Sheets.",
            "Shopify order sync to Google Sheets",
        ),
        (
            "Only Shopify order sync to Google Sheets is required.",
            "Shopify order sync to Google Sheets",
        ),
    ],
)
def test_automation_conflict_resolves_and_persists_across_followup(
    resolve_reply: str, expected_val: str
) -> None:
    doc0 = "Automate Shopify order sync to Google Sheets and Slack alerts. Kabir owns API keys."
    doc1 = "Replace Slack alerts with PagerDuty alerts."
    doc2 = resolve_reply
    doc3 = "Budget is $3,500."
    docs = [doc0, doc1, doc2, doc3]

    f0, _q0, _a0 = verify_analyze(
        doc0,
        "automation",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Automation deliverable", "Order sync automation", "Shopify order sync"),
                _claim("trigger_and_actions", "feature", "Triggers & actions", "Sync orders to Google Sheets and send Slack alerts", "Shopify order sync to Google Sheets and Slack alerts"),
                _claim("access_owner", "responsibility", "Access & maintenance owner", "Kabir owns API keys", "Kabir owns API keys"),
            ],
            questions=[],
        ),
    )

    f1, _q1, _a1, _c1 = _re_review(
        docs[:2],
        "automation",
        f0,
        [_claim("trigger_and_actions", "feature", "Triggers & actions", "PagerDuty alerts", doc1)],
    )
    assert _by_key(f1)["trigger_and_actions"].status == "Unclear"

    f2, q2, _a2, c2 = _re_review(
        docs[:3],
        "automation",
        f1,
        [_claim("trigger_and_actions", "feature", "Triggers & actions", expected_val, doc2)],
    )
    ta2 = _by_key(f2)["trigger_and_actions"]
    assert ta2.status == "Confirmed"
    assert ta2.value == expected_val
    assert ta2.additional_quotes == []
    assert [sp.doc for sp in ta2.history_spans] == [0, 1]
    _assert_all_spans_exact(ta2, docs[:3])
    assert all(q.key != "trigger_and_actions" for q in q2)
    assert next(c for c in c2 if c.key == "trigger_and_actions").kind == "changed"
    # Unrelated key preserved.
    assert _by_key(f2)["access_owner"].value == "Kabir owns API keys"

    # Follow-up reply on budget: resolved trigger_and_actions stays Confirmed without old Slack/PagerDuty.
    f3, _q3, _a3, _c3 = _re_review(
        docs,
        "automation",
        f2,
        [_claim("budget", "constraint", "Budget", "$3,500", doc3)],
    )
    ta3 = _by_key(f3)["trigger_and_actions"]
    assert ta3.status == "Confirmed"
    assert ta3.value == expected_val
    assert "slack" not in (ta3.value or "").lower()
    assert "pagerduty" not in (ta3.value or "").lower()
    assert [sp.doc for sp in ta3.history_spans] == [0, 1]
    _assert_all_spans_exact(ta3, docs)


# ---------------------------------------------------------------------------
# 3. Negative cases: MUST stay Unclear and keep High-priority conflict question
# ---------------------------------------------------------------------------


def _make_conflicted_salon() -> tuple[list[str], list[Finding]]:
    doc0 = "Need a booking website with online payments, WhatsApp updates, and appointment booking."
    doc1 = "We no longer need online payments."
    f0, _q0, _a0 = verify_analyze(
        doc0,
        "website",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Primary deliverable", "Booking website", "booking website"),
                _claim("core_features", "feature", "Core features", "Online payments, WhatsApp updates, appointment booking", "online payments, WhatsApp updates, and appointment booking"),
            ],
            questions=[],
        ),
    )
    f1, _q1, _a1, _c1 = _re_review(
        [doc0, doc1],
        "website",
        f0,
        [_claim("core_features", "feature", "Core features", "No online payments", doc1)],
    )
    return [doc0, doc1], f1


@pytest.mark.parametrize(
    ("label", "reply_text"),
    [
        ("remove_only", "To clarify, remove online payments and WhatsApp updates completely."),
        ("hedge_maybe", "Maybe we only need appointment booking."),
        ("hedge_probably", "Probably only appointment booking is required."),
        ("hedge_not_sure", "Not sure yet, we only need appointment booking."),
        ("hedge_for_now", "We only need appointment booking for now."),
        ("partial_for_topic", "For payments, we only need Razorpay."),
        ("partial_regarding", "Regarding notifications, only email alerts are required."),
        ("partial_subpart", "For the checkout part, the final requirement is guest checkout."),
        ("vague_restatement", "We only need it fast and simple."),
    ],
)
def test_negative_cases_stay_unclear_and_keep_conflict_question(
    label: str, reply_text: str
) -> None:
    docs, f1 = _make_conflicted_salon()
    f2, q2, _a2, _c2 = _re_review(
        [*docs, reply_text],
        "website",
        f1,
        [_claim("core_features", "feature", "Core features", "Appointment booking", reply_text)],
    )
    cf = _by_key(f2)["core_features"]
    assert cf.status == "Unclear", f"Negative case {label} should stay Unclear"
    assert (cf.value or "").startswith(CONFLICT_PREFIX)
    assert cf.history_quotes == []
    cq = next(q for q in q2 if q.key == "core_features")
    assert cq.priority == "High" and "Conflicting requirements" in cq.text


def test_unverified_quote_cannot_resolve_conflict() -> None:
    docs, f1 = _make_conflicted_salon()
    doc2 = "Let us discuss this on our call tomorrow."
    f2, q2, audit, changes = _re_review(
        [*docs, doc2],
        "website",
        f1,
        [
            _claim(
                "core_features",
                "feature",
                "Core features",
                "Appointment booking",
                "We only need appointment booking.",  # NOT in doc2!
            )
        ],
    )
    cf = _by_key(f2)["core_features"]
    assert audit.unverified_downgrades == 1
    assert cf.status == "Unclear"
    assert (cf.value or "").startswith(CONFLICT_PREFIX)
    assert any(q.key == "core_features" and q.priority == "High" for q in q2)
    assert changes == []
