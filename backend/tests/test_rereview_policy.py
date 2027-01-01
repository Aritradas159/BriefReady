"""Re-review policy tests: scalar keys replace, every other key appends, conflicts are flagged.

All tests run without Groq: the LLM output is constructed by hand and every quote is still verified
verbatim by the real verifier, with exact UTF-16 spans checked against the right document.
"""

from app.schemas import (
    Claim,
    Finding,
    LLMOutput,
    PriorClaim,
    ProjectType,
    ReReviewRequest,
)
from app.verifier import verify_analyze, verify_re_review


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
    """Python mirror of frontend/lib/prior.ts toPriorClaims (Missing omitted, excerpts packed per key)."""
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
    # The exact payload the frontend would send must pass schema validation (no truncation).
    ReReviewRequest(documents=documents, project_type=project_type, previous=previous)
    return verify_re_review(documents, project_type, previous, LLMOutput(claims=claims, questions=[]))


def _by_key(findings: list[Finding]) -> dict[str, Finding]:
    return {f.key: f for f in findings}


def _assert_excerpts_exact(finding: Finding, documents: list[str]) -> None:
    assert finding.span is not None and finding.source_quote is not None
    assert _utf16_slice(documents[finding.span.doc], finding.span.start, finding.span.end) == finding.source_quote
    assert len(finding.additional_quotes) == len(finding.additional_spans)
    for quote, span in zip(finding.additional_quotes, finding.additional_spans):
        assert _utf16_slice(documents[span.doc], span.start, span.end) == quote


# ---------------------------------------------------------------------------
# Salon Booking: original -> reply 1 -> reply 2 (the reported production failure)
# ---------------------------------------------------------------------------


def test_salon_content_owner_survives_brand_guidelines_reply() -> None:
    doc0 = (
        "Need a modern booking website for our salon ASAP with online payments "
        "and WhatsApp updates. Keep it simple."
    )
    doc1 = "Our manager Priya will provide all text and photos."
    doc2 = "We will also share our brand guidelines, and our owner Meera will approve the design before launch."
    docs = [doc0, doc1, doc2]

    f0, _q0, _a0 = verify_analyze(
        doc0,
        "website",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Primary deliverable", "Booking website", "booking website"),
                _claim("core_features", "feature", "Core features", "Online payments, WhatsApp updates", "online payments and WhatsApp updates"),
            ],
            questions=[],
        ),
    )

    f1, _q1, a1, c1 = _re_review(
        docs[:2],
        "website",
        f0,
        [
            _claim(
                "content_owner",
                "responsibility",
                "Content & copy ownership",
                "Priya provides all text and photos",
                "Our manager Priya will provide all text and photos.",
            )
        ],
    )
    assert a1.quotes_matched == 1 and a1.quotes_unmatched == 0
    assert _by_key(f1)["content_owner"].status == "Confirmed"
    assert [c.kind for c in c1 if c.key == "content_owner"] == ["resolved"]

    f2, qs2, a2, c2 = _re_review(
        docs,
        "website",
        f1,
        [
            _claim(
                "content_owner",
                "responsibility",
                "Content & copy ownership",
                "Client shares brand guidelines; owner Meera approves the design before launch",
                "We will also share our brand guidelines, and our owner Meera will approve the design before launch.",
            )
        ],
    )
    assert a2.quotes_matched == 1 and a2.quotes_unmatched == 0
    owner = _by_key(f2)["content_owner"]

    # Earlier responsibility survives; the new one is appended.
    assert owner.status == "Confirmed"
    assert "Priya provides all text and photos" in (owner.value or "")
    assert "brand guidelines" in (owner.value or "")
    assert owner.source_quote == "Our manager Priya will provide all text and photos."
    assert owner.span is not None and owner.span.doc == 1
    assert owner.additional_quotes == [
        "We will also share our brand guidelines, and our owner Meera will approve the design before launch."
    ]
    assert [s.doc for s in owner.additional_spans] == [2]
    _assert_excerpts_exact(owner, docs)
    change = next(c for c in c2 if c.key == "content_owner")
    assert change.kind == "changed"
    assert change.before_value == "Priya provides all text and photos"
    assert "Priya provides all text and photos" in (change.after_value or "")
    assert all(q.key != "content_owner" for q in qs2)

    # Unrelated earlier findings are untouched.
    assert _by_key(f2)["primary_deliverable"].source_quote == "booking website"
    assert _by_key(f2)["core_features"].status == "Confirmed"


# ---------------------------------------------------------------------------
# One additive case each for web_app and automation (ownership + unknown key)
# ---------------------------------------------------------------------------


def test_web_app_client_responsibilities_append() -> None:
    doc0 = "We need a fleet maintenance web app. Maya Nair will provide the API credentials."
    doc1 = "Priya Shah will also run UAT testing and give final sign-off."
    f0, _q, _a = verify_analyze(
        doc0,
        "web_app",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Primary deliverable", "Fleet web app", "fleet maintenance web app"),
                _claim("client_responsibilities", "responsibility", "Client responsibilities", "Maya Nair provides API credentials", "Maya Nair will provide the API credentials."),
            ],
            questions=[],
        ),
    )
    f1, _q1, audit, changes = _re_review(
        [doc0, doc1],
        "web_app",
        f0,
        [
            _claim(
                "client_responsibilities",
                "responsibility",
                "Client responsibilities",
                "Priya Shah runs UAT testing and gives final sign-off",
                "Priya Shah will also run UAT testing and give final sign-off.",
            )
        ],
    )
    owner = _by_key(f1)["client_responsibilities"]
    assert audit.quotes_matched == 1
    assert owner.status == "Confirmed"
    assert "Maya Nair provides API credentials" in (owner.value or "")
    assert "UAT testing" in (owner.value or "")
    assert owner.span is not None and owner.span.doc == 0
    assert [s.doc for s in owner.additional_spans] == [1]
    _assert_excerpts_exact(owner, [doc0, doc1])
    assert next(c for c in changes if c.key == "client_responsibilities").kind == "changed"


def test_automation_access_owner_and_unknown_key_append() -> None:
    doc0 = (
        "Automate Zendesk ticket triage. Kabir Rao will provision the sandbox credentials. "
        "PCI rules apply to all logs."
    )
    doc1 = "The ops team will also maintain the workflow after handoff. Logs must be kept for 90 days."
    f0, _q, _a = verify_analyze(
        doc0,
        "automation",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Automation deliverable", "Ticket triage", "Zendesk ticket triage"),
                _claim("access_owner", "responsibility", "Access & maintenance owner", "Kabir Rao provisions credentials", "Kabir Rao will provision the sandbox credentials."),
                _claim("compliance_notes", "constraint", "Compliance notes", "PCI rules apply", "PCI rules apply to all logs."),
            ],
            questions=[],
        ),
    )
    f1, _q1, audit, changes = _re_review(
        [doc0, doc1],
        "automation",
        f0,
        [
            _claim("access_owner", "responsibility", "Access & maintenance owner", "Ops team maintains the workflow after handoff", "The ops team will also maintain the workflow after handoff."),
            _claim("compliance_notes", "constraint", "Compliance notes", "Logs kept for 90 days", "Logs must be kept for 90 days."),
        ],
    )
    by = _by_key(f1)
    assert audit.quotes_matched == 2 and audit.quotes_unmatched == 0
    for key, earlier, later in (
        ("access_owner", "Kabir Rao provisions credentials", "Ops team maintains the workflow after handoff"),
        ("compliance_notes", "PCI rules apply", "Logs kept for 90 days"),
    ):
        f = by[key]
        assert f.status == "Confirmed"
        assert earlier in (f.value or "") and later in (f.value or "")
        assert f.span is not None and f.span.doc == 0
        assert [s.doc for s in f.additional_spans] == [1]
        _assert_excerpts_exact(f, [doc0, doc1])
    assert {c.key for c in changes} == {"access_owner", "compliance_notes"}


# ---------------------------------------------------------------------------
# Scalar keys replace (Changed, old -> new)
# ---------------------------------------------------------------------------


def test_scalar_keys_replace_with_old_to_new_change() -> None:
    doc0 = "We need a booking website. Budget is ₹40,000. Launch on 1 March 2027."
    doc1 = "Revised budget is ₹55,000 total. Launch on 15 April 2027."
    f0, _q, _a = verify_analyze(
        doc0,
        "website",
        LLMOutput(
            claims=[
                _claim("budget", "constraint", "Budget", "₹40,000", "Budget is ₹40,000"),
                _claim("launch_date", "date", "Target launch date", "1 March 2027", "Launch on 1 March 2027"),
            ],
            questions=[],
        ),
    )
    f1, _q1, _audit, changes = _re_review(
        [doc0, doc1],
        "website",
        f0,
        [
            _claim("budget", "constraint", "Budget", "₹55,000 total", "Revised budget is ₹55,000 total"),
            _claim("launch_date", "date", "Target launch date", "15 April 2027", "Launch on 15 April 2027"),
        ],
    )
    by = _by_key(f1)
    for key, old, new in (
        ("budget", "₹40,000", "₹55,000 total"),
        ("launch_date", "1 March 2027", "15 April 2027"),
    ):
        f = by[key]
        assert f.value == new
        assert f.span is not None and f.span.doc == 1
        assert f.additional_quotes == [] and f.additional_spans == []
        _assert_excerpts_exact(f, [doc0, doc1])
        c = next(c for c in changes if c.key == key)
        assert (c.kind, c.before_value, c.after_value) == ("changed", old, new)


# ---------------------------------------------------------------------------
# Explicit replacement / contradiction inside an append-only key is flagged, not guessed
# ---------------------------------------------------------------------------


def test_explicit_replacement_of_ownership_is_flagged_with_both_excerpts() -> None:
    doc0 = "Our manager Priya will provide all text and photos."
    doc1 = "Instead of Priya, our manager Raj will provide all text and photos."
    f0, _q, _a = verify_analyze(
        doc0,
        "website",
        LLMOutput(
            claims=[_claim("content_owner", "responsibility", "Content & copy ownership", "Priya provides content", "Our manager Priya will provide all text and photos.")],
            questions=[],
        ),
    )
    f1, qs, _audit, changes = _re_review(
        [doc0, doc1],
        "website",
        f0,
        [_claim("content_owner", "responsibility", "Content & copy ownership", "Raj provides content", "Instead of Priya, our manager Raj will provide all text and photos.")],
    )
    owner = _by_key(f1)["content_owner"]
    assert owner.status == "Unclear"
    assert (owner.value or "").startswith("Conflict requires review:")
    assert owner.source_quote == "Our manager Priya will provide all text and photos."
    assert owner.span is not None and owner.span.doc == 0
    assert [s.doc for s in owner.additional_spans] == [1]
    _assert_excerpts_exact(owner, [doc0, doc1])
    q = next(q for q in qs if q.key == "content_owner")
    assert q.priority == "High" and "Conflicting requirements" in q.text
    assert next(c for c in changes if c.key == "content_owner").after_status == "Unclear"


# ---------------------------------------------------------------------------
# Unverified or vague new claims never overwrite verified information
# ---------------------------------------------------------------------------


def test_vague_and_unverified_new_claims_never_overwrite_verified() -> None:
    doc0 = "Budget is ₹40,000. Our manager Priya will provide all text and photos."
    doc1 = "Budget is flexible, maybe more. Someone will sort out the content."
    f0, _q, _a = verify_analyze(
        doc0,
        "website",
        LLMOutput(
            claims=[
                _claim("budget", "constraint", "Budget", "₹40,000", "Budget is ₹40,000"),
                _claim("content_owner", "responsibility", "Content & copy ownership", "Priya provides content", "Our manager Priya will provide all text and photos."),
            ],
            questions=[],
        ),
    )
    f1, _q1, audit, changes = _re_review(
        [doc0, doc1],
        "website",
        f0,
        [
            _claim("budget", "constraint", "Budget", "flexible", "Budget is flexible, maybe more", status="Unclear"),
            _claim("content_owner", "responsibility", "Content & copy ownership", "Someone will sort it", "Someone will sort out the content.", status="Unclear"),
            # Fabricated quote: must be downgraded and ignored.
            _claim("launch_date", "date", "Target launch date", "1 May 2027", "Launch is on 1 May 2027"),
        ],
    )
    by = _by_key(f1)
    assert by["budget"].value == "₹40,000" and by["budget"].status == "Confirmed"
    assert by["budget"].span is not None and by["budget"].span.doc == 0
    assert by["content_owner"].status == "Confirmed"
    assert by["content_owner"].additional_quotes == []
    assert by["launch_date"].status == "Missing"
    assert audit.unverified_downgrades == 1
    assert changes == []


# ---------------------------------------------------------------------------
# Five replies: evidence accumulates and survives toPriorClaims-shaped payloads + schema limits
# ---------------------------------------------------------------------------


def test_five_replies_accumulate_evidence_without_truncation_or_validation_error() -> None:
    docs = [
        "Need a modern booking website 🎯. Our manager Priya will provide all text and photos.",
        "Reply one 🚀: our owner Meera will approve the design before launch.",
        "Reply two 📸: the salon team will supply staff portraits by March.",
        "Reply three ✨: Anita handles the price list and service descriptions.",
        "Reply four 🌸: our accountant Dev reviews the invoices each month.",
        "Reply five 🎉: the front desk will upload weekly opening hours.",
    ]
    quotes = [
        "Our manager Priya will provide all text and photos.",
        "our owner Meera will approve the design before launch.",
        "the salon team will supply staff portraits by March.",
        "Anita handles the price list and service descriptions.",
        "our accountant Dev reviews the invoices each month.",
        "the front desk will upload weekly opening hours.",
    ]
    values = [
        "Priya provides text and photos",
        "Meera approves the design",
        "Salon team supplies portraits",
        "Anita handles price list",
        "Dev reviews invoices",
        "Front desk uploads opening hours",
    ]

    findings, _q, _a = verify_analyze(
        docs[0],
        "website",
        LLMOutput(
            claims=[
                _claim("primary_deliverable", "deliverable", "Primary deliverable", "Booking website", "booking website"),
                _claim("design_constraints", "constraint", "Design & technical constraints", "modern", "modern", status="Unclear"),
                _claim("content_owner", "responsibility", "Content & copy ownership", values[0], quotes[0]),
            ],
            questions=[],
        ),
    )

    for n in range(1, 6):
        reply_claims = [
            _claim("content_owner", "responsibility", "Content & copy ownership", values[n], quotes[n])
        ]
        if n == 1:
            # Resolve design_constraints on Reply 1; doc 0's vague-only "modern" excerpt must survive Replies 2..5 too.
            reply_claims.append(
                _claim(
                    "design_constraints",
                    "constraint",
                    "Design & technical constraints",
                    "Design approved before launch",
                    quotes[1],
                )
            )
        findings, _qs, audit, _changes = _re_review(
            docs[: n + 1],
            "website",
            findings,
            reply_claims,
        )
        assert audit.quotes_matched == len(reply_claims) and audit.quotes_unmatched == 0
        owner = _by_key(findings)["content_owner"]
        assert owner.status == "Confirmed"
        assert len(owner.additional_quotes) == n
        _assert_excerpts_exact(owner, docs)
        dc = _by_key(findings)["design_constraints"]
        assert dc.status == "Confirmed"
        assert "modern" in [dc.source_quote, *dc.additional_quotes]
        _assert_excerpts_exact(dc, docs)

    owner = _by_key(findings)["content_owner"]
    assert owner.source_quote == quotes[0] and owner.span is not None and owner.span.doc == 0
    assert owner.additional_quotes == quotes[1:]
    assert [s.doc for s in owner.additional_spans] == [1, 2, 3, 4, 5]
    for v in values:
        assert v in (owner.value or "")
    # Accumulated payload stays well inside the schema limits (PriorClaim value <= 12000).
    assert len(owner.value or "") < 12000
    assert len(_to_prior(findings)) <= 60
    assert _by_key(findings)["primary_deliverable"].source_quote == "booking website"
