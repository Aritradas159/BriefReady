from dataclasses import dataclass
from typing import Literal
import re

from app.checklists import get_checklist, get_checklist_map
from app.schemas import (
    Audit,
    AuditEntry,
    Change,
    Claim,
    ClaimStatus,
    Finding,
    LLMOutput,
    PriorClaim,
    ProjectType,
    Question,
    Span,
)
from app.vague_terms import VAGUE_TERM_REGEX, _CANONICAL_BY_LOWER, find_vague_terms, has_meaningful_content

GATE_TEST_KEY = "__gate_test__"

_SMART_QUOTE_MAP: dict[str, str] = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201a": "'",
    "\u201b": "'",
    "\u2032": "'",
    "`": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u201e": '"',
    "\u201f": '"',
    "\u2033": '"',
    "\u00ab": '"',
    "\u00bb": '"',
}

_STATUS_RANK: dict[ClaimStatus, int] = {
    "Missing": 0,
    "Unclear": 1,
    "Confirmed": 2,
}


@dataclass
class _ClaimVerificationResult:
    finding: Finding
    audit_entry: AuditEntry
    quote_matched: bool = False
    quote_unmatched: bool = False
    vague_downgrade: bool = False
    unverified_downgrade: bool = False


def py_index_to_utf16(text: str, py_index: int) -> int:
    """Convert a Python string codepoint index to a UTF-16 code unit offset."""
    return len(text[:py_index].encode("utf-16-le")) // 2


def _normalize_char(ch: str) -> str:
    return _SMART_QUOTE_MAP.get(ch, ch).lower()


_MD_EMPHASIS_PATTERNS: tuple[tuple[re.Pattern[str], int], ...] = (
    # Paired **bold** (marker length 2)
    (re.compile(r"(?<!\\)\*\*(?=\S)(.+?)(?<=\S)\*\*"), 2),
    # Paired __bold__ not inside words (marker length 2)
    (re.compile(r"(?<!\\)(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)"), 2),
    # Paired *italic* (marker length 1, not **)
    (re.compile(r"(?<!\\)(?<!\*)\*(?!\*)(?=\S)([^\n*]+?)(?<=\S)(?<!\*)\*(?!\*)"), 1),
    # Paired _italic_ not inside words (marker length 1, preserves snake_case)
    (re.compile(r"(?<!\\)(?<!\w)_(?!_)(?=\S)([^\n_]+?)(?<=\S)(?<!_)_(?!_)(?!\w)"), 1),
)


def _find_markdown_emphasis_delimiters(
    text: str,
) -> tuple[set[int], list[tuple[int, int, int, int]]]:
    """
    Find character indices belonging to paired Markdown emphasis delimiters
    (**bold**, __bold__, *italic*, _italic_).
    Returns (masked_indices, pairs) where each pair is
    (open_start, open_end, close_start, close_end).
    """
    masked: set[int] = set()
    pairs: list[tuple[int, int, int, int]] = []
    for pattern, width in _MD_EMPHASIS_PATTERNS:
        for m in pattern.finditer(text):
            open_start, open_end = m.start(), m.start() + width
            close_start, close_end = m.end() - width, m.end()
            if any(i in masked for i in range(open_start, open_end)) or any(
                i in masked for i in range(close_start, close_end)
            ):
                continue
            for i in range(open_start, open_end):
                masked.add(i)
            for i in range(close_start, close_end):
                masked.add(i)
            pairs.append((open_start, open_end, close_start, close_end))
    return masked, pairs


def _expand_paired_markdown(
    py_start: int, py_end: int, pairs: list[tuple[int, int, int, int]]
) -> tuple[int, int]:
    """Include paired opening/closing emphasis markers when the match spans across them."""
    changed = True
    while changed:
        changed = False
        for open_start, open_end, close_start, close_end in pairs:
            if py_start == open_end and py_end >= close_start:
                py_start = open_start
                changed = True
            if py_end == close_start and py_start <= open_end:
                py_end = close_end
                changed = True
    return py_start, py_end


def _normalize_collapsed(
    text: str, skip_indices: set[int] | None = None
) -> tuple[str, list[tuple[int, int]]]:
    """Normalize quotes/case and collapse consecutive whitespace runs to a single space."""
    chars: list[str] = []
    spans: list[tuple[int, int]] = []
    in_space = False
    space_start = 0

    for idx, ch in enumerate(text):
        if skip_indices and idx in skip_indices:
            continue
        if ch.isspace():
            if not in_space:
                in_space = True
                space_start = idx
            continue
        if in_space:
            if chars:
                chars.append(" ")
                spans.append((space_start, idx))
            in_space = False
        norm = _normalize_char(ch)
        for out_ch in norm:
            chars.append(out_ch)
            spans.append((idx, idx + 1))

    return "".join(chars), spans


def _normalize_no_whitespace(
    text: str, skip_indices: set[int] | None = None
) -> tuple[str, list[tuple[int, int]]]:
    """Normalize quotes/case and strip all whitespace characters."""
    chars: list[str] = []
    spans: list[tuple[int, int]] = []

    for idx, ch in enumerate(text):
        if skip_indices and idx in skip_indices:
            continue
        if ch.isspace():
            continue
        norm = _normalize_char(ch)
        for out_ch in norm:
            chars.append(out_ch)
            spans.append((idx, idx + 1))

    return "".join(chars), spans


def _is_word_boundary(document: str, py_start: int, py_end: int) -> bool:
    if py_start > 0 and py_start < len(document):
        if document[py_start].isalnum() and document[py_start - 1].isalnum():
            return False
    if py_end > 0 and py_end < len(document):
        if document[py_end - 1].isalnum() and document[py_end].isalnum():
            return False
    return True


def _match_with_masks(
    stripped_quote: str,
    document: str,
    q_skip: set[int] | None,
    d_skip: set[int] | None,
    d_pairs: list[tuple[int, int, int, int]],
) -> tuple[int, int] | None:
    # Pass 1: match with whitespace runs collapsed to single spaces.
    q_norm, _ = _normalize_collapsed(stripped_quote, q_skip)
    d_norm, d_spans = _normalize_collapsed(document, d_skip)
    if q_norm:
        idx = d_norm.find(q_norm)
        while idx != -1:
            py_start = d_spans[idx][0]
            py_end = d_spans[idx + len(q_norm) - 1][1]
            if _is_word_boundary(document, py_start, py_end):
                return _expand_paired_markdown(py_start, py_end, d_pairs)
            idx = d_norm.find(q_norm, idx + 1)

    # Pass 2: fallback ignoring all whitespace differences (e.g., joined/split words or newlines).
    q_nows, _ = _normalize_no_whitespace(stripped_quote, q_skip)
    if len(q_nows) < 3:
        return None
    d_nows, d_nows_spans = _normalize_no_whitespace(document, d_skip)
    idx = d_nows.find(q_nows)
    while idx != -1:
        py_start = d_nows_spans[idx][0]
        py_end = d_nows_spans[idx + len(q_nows) - 1][1]
        if _is_word_boundary(document, py_start, py_end):
            return _expand_paired_markdown(py_start, py_end, d_pairs)
        idx = d_nows.find(q_nows, idx + 1)

    return None


def match_quote(quote: str, document: str) -> tuple[int, int] | None:
    """
    Match `quote` inside `document` ignoring case, whitespace, smart quotes,
    and (as a fallback) paired Markdown emphasis delimiters (**bold**, __bold__,
    *italic*, _italic_). Returns (py_start, py_end) offsets into the original
    `document`, or None.
    """
    stripped = quote.strip()
    if not stripped or not any(ch.isalnum() for ch in stripped):
        return None

    direct = _match_with_masks(stripped, document, None, None, [])
    if direct is not None:
        return direct

    q_skip, _ = _find_markdown_emphasis_delimiters(stripped)
    d_skip, d_pairs = _find_markdown_emphasis_delimiters(document)
    if not q_skip and not d_skip:
        return None

    return _match_with_masks(stripped, document, q_skip, d_skip, d_pairs)


def _verify_single_claim(
    claim: Claim, doc_text: str, doc_index: int
) -> _ClaimVerificationResult:
    if claim.status == "Missing":
        finding = Finding(
            key=claim.key,
            category=claim.category,
            label=claim.label,
            value=None,
            status="Missing",
            source_quote=None,
            span=None,
            vague_terms=[],
        )
        entry = AuditEntry(raw=claim, final_status="Missing", reason=None)
        return _ClaimVerificationResult(finding=finding, audit_entry=entry)

    matched = (
        match_quote(claim.source_quote, doc_text)
        if claim.source_quote is not None
        else None
    )
    if matched is None:
        finding = Finding(
            key=claim.key,
            category=claim.category,
            label=claim.label,
            value=None,
            status="Missing",
            source_quote=None,
            span=None,
            vague_terms=[],
        )
        entry = AuditEntry(
            raw=claim,
            final_status="Missing",
            reason="Missing or unmatched source quote; downgraded to Missing.",
        )
        return _ClaimVerificationResult(
            finding=finding,
            audit_entry=entry,
            quote_unmatched=True,
            unverified_downgrade=True,
        )

    py_start, py_end = matched
    exact_quote = doc_text[py_start:py_end]
    span = Span(
        doc=doc_index,
        start=py_index_to_utf16(doc_text, py_start),
        end=py_index_to_utf16(doc_text, py_end),
    )
    vague = find_vague_terms(exact_quote)
    val = claim.value if (claim.value is not None and claim.value.strip()) else exact_quote

    if claim.status == "Confirmed" and not has_meaningful_content(exact_quote):
        finding = Finding(
            key=claim.key,
            category=claim.category,
            label=claim.label,
            value=val,
            status="Unclear",
            source_quote=exact_quote,
            span=span,
            vague_terms=vague,
        )
        entry = AuditEntry(
            raw=claim,
            final_status="Unclear",
            reason=(
                "Quote has no concrete content after removing vague and filler words; "
                "downgraded to Unclear."
            ),
        )
        return _ClaimVerificationResult(
            finding=finding,
            audit_entry=entry,
            quote_matched=True,
            vague_downgrade=True,
        )

    finding = Finding(
        key=claim.key,
        category=claim.category,
        label=claim.label,
        value=val,
        status=claim.status,
        source_quote=exact_quote,
        span=span,
        vague_terms=vague,
    )
    entry = AuditEntry(raw=claim, final_status=claim.status, reason=None)
    return _ClaimVerificationResult(
        finding=finding,
        audit_entry=entry,
        quote_matched=True,
    )


def _make_gate_test_claim(doc_text: str) -> Claim:
    base_quote = "Verified synthetic gate-test assertion not present in client text."
    candidate = base_quote
    suffix = 1
    while match_quote(candidate, doc_text) is not None:
        candidate = f"{base_quote} #{suffix}"
        suffix += 1
    return Claim(
        key=GATE_TEST_KEY,
        category="constraint",
        label="Gate test",
        value="Synthetic ungrounded claim",
        status="Confirmed",
        source_quote=candidate,
    )


def _build_audit(results: list[_ClaimVerificationResult]) -> Audit:
    return Audit(
        total_claims=len(results),
        quotes_matched=sum(1 for r in results if r.quote_matched),
        quotes_unmatched=sum(1 for r in results if r.quote_unmatched),
        vague_downgrades=sum(1 for r in results if r.vague_downgrade),
        unverified_downgrades=sum(1 for r in results if r.unverified_downgrade),
        entries=[r.audit_entry for r in results],
    )


def _order_and_fill_checklist(
    findings_by_key: dict[str, Finding],
    extra_key_order: list[str],
    project_type: ProjectType,
) -> list[Finding]:
    checklist = get_checklist(project_type)
    checklist_keys = {item.key for item in checklist}
    ordered: list[Finding] = []

    for item in checklist:
        existing = findings_by_key.get(item.key)
        if existing is not None:
            ordered.append(existing)
        else:
            ordered.append(
                Finding(
                    key=item.key,
                    category=item.category,
                    label=item.label,
                    value=None,
                    status="Missing",
                    source_quote=None,
                    span=None,
                    vague_terms=[],
                )
            )

    seen_extras: set[str] = set()
    for key in extra_key_order:
        if key in checklist_keys or key in seen_extras or key == GATE_TEST_KEY:
            continue
        finding = findings_by_key[key]
        # Drop non-checklist keys whose quote failed verification (or are Missing).
        if finding.status == "Missing":
            continue
        seen_extras.add(key)
        ordered.append(finding)

    return ordered


def _reconcile_questions(
    findings: list[Finding],
    llm_questions: list[Question],
    project_type: ProjectType,
) -> list[Question]:
    checklist_map = get_checklist_map(project_type)
    status_by_key = {f.key: f.status for f in findings}

    kept_questions: list[Question] = []
    covered_keys: set[str] = set()

    for q in llm_questions:
        if q.key == GATE_TEST_KEY:
            continue
        if q.key not in status_by_key:
            continue
        if status_by_key.get(q.key) == "Confirmed":
            continue
        if q.key in covered_keys:
            continue
        kept_questions.append(q)
        covered_keys.add(q.key)

    for finding in findings:
        if finding.status not in ("Unclear", "Missing"):
            continue
        if finding.value and finding.value.startswith(CONFLICT_PREFIX):
            # Replace any non-conflict question for this key with an explicit conflict review prompt.
            kept_questions = [q for q in kept_questions if q.key != finding.key]
            kept_questions.append(
                Question(
                    key=finding.key,
                    text=(
                        f"Conflicting requirements detected for {finding.label}: "
                        f"{finding.value.removeprefix(CONFLICT_PREFIX).strip()}. "
                        "Which requirement should apply?"
                    ),
                    priority="High",
                )
            )
            covered_keys.add(finding.key)
            continue
        if finding.key in covered_keys:
            continue
        item = checklist_map.get(finding.key)
        if item is not None:
            kept_questions.append(
                Question(
                    key=finding.key,
                    text=item.question_template,
                    priority=item.priority,
                )
            )
        else:
            kept_questions.append(
                Question(
                    key=finding.key,
                    text=f"Could you clarify the specific requirements for {finding.label}?",
                    priority="High" if finding.status == "Missing" else "Medium",
                )
            )
        covered_keys.add(finding.key)

    return kept_questions


def _merge_verified_findings(current: Finding, incoming: Finding) -> Finding:
    """Merge two verified findings with the same key and status, preserving all exact excerpts and doc spans."""
    incoming_pairs: list[tuple[str, Span]] = []
    if incoming.source_quote is not None and incoming.span is not None:
        incoming_pairs.append((incoming.source_quote, incoming.span))
    for q, s in zip(incoming.additional_quotes, incoming.additional_spans):
        incoming_pairs.append((q, s))

    if not incoming_pairs:
        return current

    existing_span_keys: set[tuple[int, int, int]] = set()
    existing_doc_quotes: set[tuple[int, str]] = set()
    if current.span is not None:
        existing_span_keys.add((current.span.doc, current.span.start, current.span.end))
        if current.source_quote is not None:
            existing_doc_quotes.add((current.span.doc, current.source_quote))
    for q, s in zip(current.additional_quotes, current.additional_spans):
        existing_span_keys.add((s.doc, s.start, s.end))
        existing_doc_quotes.add((s.doc, q))

    additional_quotes = list(current.additional_quotes)
    additional_spans = list(current.additional_spans)
    for quote, span in incoming_pairs:
        span_key = (span.doc, span.start, span.end)
        doc_quote = (span.doc, quote)
        if span_key in existing_span_keys or doc_quote in existing_doc_quotes:
            continue
        existing_span_keys.add(span_key)
        existing_doc_quotes.add(doc_quote)
        additional_quotes.append(quote)
        additional_spans.append(span)

    merged_value = current.value
    if incoming.value and incoming.value.strip():
        if not merged_value or not merged_value.strip():
            merged_value = incoming.value
        elif _norm_value(merged_value) in _norm_value(incoming.value):
            # Incoming value already restates (and extends) the current one: avoid duplicating text.
            merged_value = incoming.value
        elif _norm_value(incoming.value) not in _norm_value(merged_value):
            merged_value = f"{merged_value}; {incoming.value}"

    merged_vague = list(current.vague_terms)
    for term in incoming.vague_terms:
        if term not in merged_vague:
            merged_vague.append(term)

    history_quotes, history_spans = _dedupe_excerpt_pairs(
        list(zip(current.history_quotes, current.history_spans))
        + list(zip(incoming.history_quotes, incoming.history_spans))
    )

    return Finding(
        key=current.key,
        category=current.category,
        label=current.label,
        value=merged_value,
        status=current.status,
        source_quote=current.source_quote,
        span=current.span,
        vague_terms=merged_vague,
        additional_quotes=additional_quotes,
        additional_spans=additional_spans,
        history_quotes=history_quotes,
        history_spans=history_spans,
    )


def _dedupe_findings(
    results: list[_ClaimVerificationResult],
) -> tuple[dict[str, Finding], list[str], dict[str, bool]]:
    findings_by_key: dict[str, Finding] = {}
    key_order: list[str] = []
    vague_downgraded_by_key: dict[str, bool] = {}

    for res in results:
        key = res.finding.key
        if key == GATE_TEST_KEY:
            continue
        if key not in findings_by_key:
            findings_by_key[key] = res.finding
            key_order.append(key)
            vague_downgraded_by_key[key] = res.vague_downgrade
        else:
            current = findings_by_key[key]
            if _STATUS_RANK[res.finding.status] > _STATUS_RANK[current.status]:
                findings_by_key[key] = res.finding
                vague_downgraded_by_key[key] = res.vague_downgrade
            elif (
                res.finding.status == current.status
                and res.finding.status in ("Confirmed", "Unclear")
                and res.quote_matched
            ):
                if (
                    _is_scalar_key(key)
                    and current.status == "Confirmed"
                    and _norm_value(current.value) != _norm_value(res.finding.value)
                ):
                    findings_by_key[key] = _flag_conflict_finding(current, res.finding)
                    vague_downgraded_by_key[key] = False
                else:
                    findings_by_key[key] = _merge_verified_findings(current, res.finding)
                    vague_downgraded_by_key[key] = (
                        vague_downgraded_by_key[key] and res.vague_downgrade
                    )

    return findings_by_key, key_order, vague_downgraded_by_key


def _norm_value(val: str | None) -> str:
    return " ".join((val or "").split()).casefold()


_VAGUE_TERM_CATEGORY: dict[str, str] = {
    "ASAP": "date",
    "quickly": "date",
    "soon": "date",
    "modern": "constraint",
    "simple": "constraint",
    "fast": "constraint",
    "quick": "constraint",
    "clean": "constraint",
    "tight": "constraint",
    "user-friendly": "constraint",
    "affordable": "constraint",
    "scalable": "constraint",
}


def _scan_uncovered_vague_terms(
    doc_text: str,
    doc_index: int,
    existing_findings: list[Finding],
) -> list[Finding]:
    """Deterministically scan `doc_text` for every vague term not already covered by an Unclear finding."""
    unclear_on_doc = [
        f
        for f in existing_findings
        if f.status == "Unclear" and f.span is not None and f.span.doc == doc_index
    ]
    covered_terms: set[str] = set()
    for f in unclear_on_doc:
        covered_terms.update(f.vague_terms)

    added: list[Finding] = []
    seen_terms: set[str] = set()
    existing_keys = {f.key for f in existing_findings}

    for match in VAGUE_TERM_REGEX.finditer(doc_text):
        matched_text = match.group(0)
        canonical = _CANONICAL_BY_LOWER[matched_text.lower()]
        if canonical in covered_terms or canonical in seen_terms:
            continue

        utf16_start = py_index_to_utf16(doc_text, match.start())
        utf16_end = py_index_to_utf16(doc_text, match.end())
        overlaps_unclear = any(
            f.span is not None and f.span.start < utf16_end and f.span.end > utf16_start
            for f in unclear_on_doc
        )
        if overlaps_unclear:
            continue

        seen_terms.add(canonical)
        key = f"vague_{canonical.lower().replace('-', '_')}"
        if key in existing_keys:
            continue
        existing_keys.add(key)
        category = _VAGUE_TERM_CATEGORY.get(canonical, "constraint")
        added.append(
            Finding(
                key=key,
                category=category,  # type: ignore[arg-type]
                label=f'Vague term: "{canonical}"',
                value=f'"{matched_text}" needs concrete acceptance criteria',
                status="Unclear",
                source_quote=matched_text,
                span=Span(doc=doc_index, start=utf16_start, end=utf16_end),
                vague_terms=[canonical],
            )
        )

    return added


def verify_analyze(
    text: str,
    project_type: ProjectType,
    llm_output: LLMOutput,
    gate_test: bool = False,
) -> tuple[list[Finding], list[Question], Audit]:
    """Verify raw LLM claims against `text`, fill checklist gaps, and reconcile questions."""
    raw_claims = list(llm_output.claims)
    if gate_test:
        raw_claims.append(_make_gate_test_claim(text))

    results = [_verify_single_claim(claim, text, doc_index=0) for claim in raw_claims]
    audit = _build_audit(results)

    findings_by_key, key_order, _ = _dedupe_findings(results)
    findings = _order_and_fill_checklist(findings_by_key, key_order, project_type)
    findings.extend(_scan_uncovered_vague_terms(text, doc_index=0, existing_findings=findings))
    questions = _reconcile_questions(findings, llm_output.questions, project_type)
    return findings, questions, audit


_REPLACEMENT_CUE_RE = re.compile(
    r"\b(?:"
    r"instead(?:\s+of)?|"
    r"replace(?:s|d|ing)?|"
    r"no\s+longer|"
    r"rather\s+than|"
    r"scrap(?:ped|ping)?|"
    r"switch(?:ed|ing)?\s+(?:from|to)|"
    r"(?:drop|remove)\s+(?:the\s+)?(?:earlier|previous|old|existing|original)|"
    r"(?:do\s+not|don['’]t)\s+(?:want|need|include|build)\s+(?:the\s+)?(?:earlier|previous|old|existing|original)"
    r")\b",
    re.IGNORECASE,
)

# Scalar checklist keys: a newer verified value REPLACES the old one (shown as Changed, old -> new).
# Every other key (features, constraints, ownership/responsibilities, unknown keys) is APPEND-ONLY.
_SCALAR_KEYS: frozenset[str] = frozenset(
    {
        "primary_deliverable",
        "budget",
        "launch_date",
    }
)

CONFLICT_PREFIX = "Conflict requires review:"

# Generic, domain-agnostic rules for resolving an already-conflicted (Unclear) finding.
_CONFLICT_HEDGE_RE = re.compile(
    r"\b(?:"
    r"maybe|probably|perhaps|possibly|might|unsure|tentatively|temporarily|tbd|"
    r"not\s+sure|for\s+now|to\s+be\s+decided|still\s+deciding|we['’]?ll\s+see"
    r")\b",
    re.IGNORECASE,
)

# Clauses that narrow a statement to only a sub-part of a composite key (e.g.,
# "For payments, we only need ...", "Regarding alerts, only ... is required", "partially").
_CONFLICT_PARTIAL_SCOPE_RE = re.compile(
    r"(?:^|[.!?;]\s*)(?:(?:for|regarding|concerning|about|as\s+for)\s+(?:the\s+)?[a-z0-9-]+(?:\s+[a-z0-9-]+){0,3}\s*,|"
    r"on\s+the\s+[a-z0-9-]+(?:\s+[a-z0-9-]+){0,2}\s+side\s*,)|"
    r"\b(?:partially|part\s+of\s+the|for\s+(?:that|this)\s+part|just\s+for\s+(?:the\s+)?[a-z0-9-]+)\b",
    re.IGNORECASE,
)

_CONFLICT_RESOLVE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bwe\s+only\s+(?:need|want|require)\s+([^.!?\n]+)", re.IGNORECASE),
    re.compile(
        r"\bthe\s+final\s+(?:requirement|requirements|scope|decision|rule|rules|spec|specification)\s+(?:is|are)\s*:?\s*([^.!?\n]+)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bfinal\s+(?:requirement|requirements|scope|decision)\s*:\s*([^.!?\n]+)",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bonly\s+([^.!?\n]{2,160}?)\s+(?:is|are)\s+(?:required|needed)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(?:only|solely)\s+require(?:s|d)?\s+([^.!?\n]+)", re.IGNORECASE),
)

_REMOVAL_BOILERPLATE_RE = re.compile(r"\bremove(?:d|s|ing)?\b", re.IGNORECASE)


def _dedupe_excerpt_pairs(
    pairs: list[tuple[str, Span]],
) -> tuple[list[str], list[Span]]:
    quotes: list[str] = []
    spans: list[Span] = []
    seen_spans: set[tuple[int, int, int]] = set()
    seen_doc_quotes: set[tuple[int, str]] = set()
    for quote, span in pairs:
        span_key = (span.doc, span.start, span.end)
        doc_quote = (span.doc, quote)
        if span_key in seen_spans or doc_quote in seen_doc_quotes:
            continue
        seen_spans.add(span_key)
        seen_doc_quotes.add(doc_quote)
        quotes.append(quote)
        spans.append(span)
    return quotes, spans


def _extract_conflict_resolution(finding: Finding) -> str | None:
    """Return the restated final requirement if `finding`'s verified quote explicitly resolves a conflict."""
    if finding.status != "Confirmed" or finding.span is None or not finding.source_quote:
        return None
    quotes = [q for q in [finding.source_quote, *finding.additional_quotes] if q]
    if not quotes:
        return None
    if any(_CONFLICT_HEDGE_RE.search(q) for q in quotes):
        return None
    if any(_CONFLICT_PARTIAL_SCOPE_RE.search(q) for q in quotes):
        return None

    for quote in quotes:
        for pattern in _CONFLICT_RESOLVE_PATTERNS:
            match = pattern.search(quote)
            if match is None:
                continue
            restatement = match.group(1).strip(" \t\r\n.,;:")
            if restatement and has_meaningful_content(restatement):
                return restatement
    return None


def _resolve_conflict_finding(
    baseline: Finding, incoming: Finding, restatement: str
) -> Finding:
    """Transition a conflict-flagged Unclear finding to Confirmed, demoting earlier excerpts to history."""
    prior_pairs: list[tuple[str, Span]] = list(
        zip(baseline.history_quotes, baseline.history_spans)
    )
    if baseline.source_quote is not None and baseline.span is not None:
        prior_pairs.append((baseline.source_quote, baseline.span))
    prior_pairs.extend(zip(baseline.additional_quotes, baseline.additional_spans))
    history_quotes, history_spans = _dedupe_excerpt_pairs(prior_pairs)

    raw_val = (incoming.value or "").strip()
    use_model_val = (
        bool(raw_val)
        and not _REPLACEMENT_CUE_RE.search(raw_val)
        and not _REMOVAL_BOILERPLATE_RE.search(raw_val)
    )
    active_value = raw_val if use_model_val else restatement

    return Finding(
        key=incoming.key,
        category=baseline.category,
        label=baseline.label,
        value=active_value,
        status="Confirmed",
        source_quote=incoming.source_quote,
        span=incoming.span,
        vague_terms=list(incoming.vague_terms),
        additional_quotes=list(incoming.additional_quotes),
        additional_spans=list(incoming.additional_spans),
        history_quotes=history_quotes,
        history_spans=history_spans,
    )

_NEGATION_TARGET_RE = re.compile(
    r"\b(?:"
    r"no|without|never|avoid(?:ing)?|disallow(?:ed|ing)?|prohibit(?:ed|ing)?|exclude(?:d|ing)?|"
    r"(?:do\s+not|don['’]t|must\s+not|cannot|can['’]t)\s+(?:use|include|support|allow|require|have)"
    r")\s+(?:any\s+)?([a-z][a-z0-9-]*(?:\s+[a-z][a-z0-9-]*)?)",
    re.IGNORECASE,
)

_NON_PROHIBITIVE_NEGATION_STARTERS: frozenset[str] = frozenset(
    {
        "specific",
        "particular",
        "preference",
        "preferences",
        "preferred",
        "issue",
        "issues",
        "problem",
        "problems",
        "idea",
        "rush",
        "need",
        "extra",
    }
)

_PAGE_LOAD_TIME_RE = re.compile(
    r"(?:\b(?:load|loads|loading|render|renders)\b[^.\n]{0,45}?"
    r"\b(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|secs|seconds?)\b)|"
    r"(?:\b(\d+(?:\.\d+)?)\s*-?\s*(ms|milliseconds?|s|sec|secs|seconds?)\b[^.\n]{0,25}?"
    r"\b(?:page\s+)?(?:load|loads|loading|render|renders)\b)",
    re.IGNORECASE,
)

_API_RESPONSE_TIME_RE = re.compile(
    r"(?:\b(?:api|endpoint|server|response|responses|latency)\b[^.\n]{0,45}?"
    r"\b(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|sec|secs|seconds?)\b)|"
    r"(?:\b(\d+(?:\.\d+)?)\s*-?\s*(ms|milliseconds?|s|sec|secs|seconds?)\b[^.\n]{0,25}?"
    r"\b(?:api|endpoint|server|response|responses|latency)\b)",
    re.IGNORECASE,
)

_POLAR_OPPOSITES: tuple[tuple[str, str], ...] = (
    ("light mode only", "dark mode"),
    ("dark mode only", "light mode"),
    ("desktop only", "mobile"),
    ("mobile only", "desktop"),
    ("static only", "cms"),
    ("static only", "admin dashboard"),
    ("static only", "online payments"),
    ("offline only", "online"),
)


def _is_scalar_key(key: str) -> bool:
    return key in _SCALAR_KEYS


def _is_conflict_flagged(finding: Finding) -> bool:
    return bool(finding.value) and finding.value.startswith(CONFLICT_PREFIX)


def _append_prior_evidence(new: Finding, baseline: Finding) -> Finding:
    """Keep `new` as the primary finding but retain every earlier verified excerpt as additional evidence."""
    merged = _merge_verified_findings(new, baseline)
    return merged.model_copy(update={"value": new.value})


def _is_explicit_replacement(finding: Finding) -> bool:
    quotes = [q for q in [finding.source_quote, *finding.additional_quotes] if q]
    return any(_REPLACEMENT_CUE_RE.search(q) is not None for q in quotes)


def _combined_text(finding: Finding) -> str:
    parts = [finding.value or "", finding.source_quote or "", *finding.additional_quotes]
    return " ".join(p for p in parts if p).lower()


def _extract_negated_phrases(text: str) -> set[str]:
    phrases: set[str] = set()
    for match in _NEGATION_TARGET_RE.finditer(text):
        phrase = match.group(1).strip().lower()
        words = phrase.split()
        if not words or words[0] in _NON_PROHIBITIVE_NEGATION_STARTERS:
            continue
        if len(words[0]) >= 3:
            phrases.add(phrase)
    return phrases


def _has_positive_mention(text: str, phrase: str) -> bool:
    escaped = re.escape(phrase)
    for match in re.finditer(rf"\b{escaped}\b", text, re.IGNORECASE):
        prefix = text[max(0, match.start() - 25) : match.start()]
        if not re.search(
            r"\b(?:no|without|never|not|disallow(?:ed|ing)?|prohibit(?:ed|ing)?|exclude(?:d|ing)?)\s+(?:any\s+)?$",
            prefix,
            re.IGNORECASE,
        ):
            return True
    return False


def _extract_perf_thresholds_ms(text: str) -> dict[str, set[float]]:
    buckets: dict[str, set[float]] = {"page_load": set(), "api_response": set()}
    for bucket_name, pattern in (
        ("page_load", _PAGE_LOAD_TIME_RE),
        ("api_response", _API_RESPONSE_TIME_RE),
    ):
        for match in pattern.finditer(text):
            raw_num = match.group(1) or match.group(3)
            raw_unit = match.group(2) or match.group(4)
            if not raw_num or not raw_unit:
                continue
            num = float(raw_num)
            unit = raw_unit.lower()
            buckets[bucket_name].add(num if unit.startswith("m") else num * 1000.0)
    return buckets


def _detect_requirement_conflict(baseline: Finding, incoming: Finding) -> bool:
    """Return True if `baseline` and `incoming` state genuinely contradictory requirements."""
    base_text = _combined_text(baseline)
    inc_text = _combined_text(incoming)

    # 1. Direct negation contradiction (one side requires X, the other prohibits X).
    for phrase in _extract_negated_phrases(inc_text):
        if _has_positive_mention(base_text, phrase):
            return True
    for phrase in _extract_negated_phrases(base_text):
        if _has_positive_mention(inc_text, phrase):
            return True

    # 2. Mutually exclusive polar opposites.
    for exclusive, opposite in _POLAR_OPPOSITES:
        if (exclusive in base_text and re.search(rf"\b{re.escape(opposite)}\b", inc_text)) or (
            exclusive in inc_text and re.search(rf"\b{re.escape(opposite)}\b", base_text)
        ):
            return True

    # 3. Conflicting numeric thresholds within the SAME performance metric bucket.
    base_perf = _extract_perf_thresholds_ms(base_text)
    inc_perf = _extract_perf_thresholds_ms(inc_text)
    for bucket in ("page_load", "api_response"):
        if base_perf[bucket] and inc_perf[bucket] and base_perf[bucket] != inc_perf[bucket]:
            return True

    return False


def _flag_conflict_finding(baseline: Finding, incoming: Finding) -> Finding:
    """Preserve both verified excerpts and mark status Unclear for human conflict review."""
    merged = _merge_verified_findings(baseline, incoming)
    before_summary = baseline.value or baseline.source_quote or ""
    after_summary = incoming.value or incoming.source_quote or ""
    return Finding(
        key=merged.key,
        category=merged.category,
        label=merged.label,
        value=f"{CONFLICT_PREFIX} {before_summary} vs. {after_summary}",
        status="Unclear",
        source_quote=merged.source_quote,
        span=merged.span,
        vague_terms=merged.vague_terms,
        additional_quotes=merged.additional_quotes,
        additional_spans=merged.additional_spans,
    )


def _verify_prior_claim_against_docs(
    claim: Claim, doc_index: int | None, prior_docs: list[str]
) -> Finding:
    if claim.status == "Missing" or not claim.source_quote:
        return Finding(
            key=claim.key,
            category=claim.category,
            label=claim.label,
            value=None,
            status="Missing",
            source_quote=None,
            span=None,
            vague_terms=[],
        )
    if doc_index is not None:
        if 0 <= doc_index < len(prior_docs):
            return _verify_single_claim(
                claim, prior_docs[doc_index], doc_index=doc_index
            ).finding
        return Finding(
            key=claim.key,
            category=claim.category,
            label=claim.label,
            value=None,
            status="Missing",
            source_quote=None,
            span=None,
            vague_terms=[],
        )
    for idx, doc_text in enumerate(prior_docs):
        candidate = _verify_single_claim(claim, doc_text, doc_index=idx)
        if candidate.quote_matched:
            return candidate.finding
    return Finding(
        key=claim.key,
        category=claim.category,
        label=claim.label,
        value=None,
        status="Missing",
        source_quote=None,
        span=None,
        vague_terms=[],
    )


def reverify_previous_claims(
    documents: list[str],
    project_type: ProjectType,
    previous: list[PriorClaim],
) -> list[Finding]:
    """Treat `previous` claims as untrusted and re-verify every primary and additional excerpt against prior documents."""
    prior_docs = documents[:-1]
    findings_by_key: dict[str, Finding] = {}
    key_order: list[str] = []

    def _record_verified(verified: Finding) -> None:
        if verified.key not in findings_by_key:
            findings_by_key[verified.key] = verified
            key_order.append(verified.key)
            return
        current = findings_by_key[verified.key]
        if verified.span is None or verified.status == "Missing":
            return
        if current.span is None or current.status == "Missing":
            findings_by_key[verified.key] = verified
        elif _STATUS_RANK[verified.status] > _STATUS_RANK[current.status]:
            findings_by_key[verified.key] = (
                verified
                if _is_scalar_key(verified.key)
                else _append_prior_evidence(verified, current)
            )
        elif verified.status == current.status:
            findings_by_key[verified.key] = _merge_verified_findings(current, verified)
        elif not _is_scalar_key(verified.key):
            # Retain earlier verified Unclear excerpts (e.g. a vague quote from doc 0) on an
            # append-only key that was later resolved to Confirmed.
            findings_by_key[verified.key] = _append_prior_evidence(current, verified)

    for prior in previous:
        if prior.key == GATE_TEST_KEY:
            continue
        primary_claim = Claim(
            key=prior.key,
            category=prior.category,
            label=prior.label,
            value=prior.value,
            status=prior.status,
            source_quote=prior.source_quote,
        )
        _record_verified(_verify_prior_claim_against_docs(primary_claim, prior.doc, prior_docs))

        for extra_quote, extra_doc in zip(prior.additional_quotes, prior.additional_docs):
            extra_claim = Claim(
                key=prior.key,
                category=prior.category,
                label=prior.label,
                value=prior.value,
                status=prior.status,
                source_quote=extra_quote,
            )
            _record_verified(_verify_prior_claim_against_docs(extra_claim, extra_doc, prior_docs))

        if prior.history_quotes and prior.key in findings_by_key:
            verified_hist: list[tuple[str, Span]] = []
            for hist_quote, hist_doc in zip(prior.history_quotes, prior.history_docs):
                if 0 <= hist_doc < len(prior_docs):
                    matched = match_quote(hist_quote, prior_docs[hist_doc])
                    if matched is not None:
                        py_start, py_end = matched
                        exact_hist = prior_docs[hist_doc][py_start:py_end]
                        verified_hist.append(
                            (
                                exact_hist,
                                Span(
                                    doc=hist_doc,
                                    start=py_index_to_utf16(prior_docs[hist_doc], py_start),
                                    end=py_index_to_utf16(prior_docs[hist_doc], py_end),
                                ),
                            )
                        )
            if verified_hist:
                cur = findings_by_key[prior.key]
                hq, hs = _dedupe_excerpt_pairs(
                    list(zip(cur.history_quotes, cur.history_spans)) + verified_hist
                )
                findings_by_key[prior.key] = cur.model_copy(
                    update={"history_quotes": hq, "history_spans": hs}
                )

    return _order_and_fill_checklist(findings_by_key, key_order, project_type)


def verify_re_review(
    documents: list[str],
    project_type: ProjectType,
    previous: list[PriorClaim],
    llm_output: LLMOutput,
) -> tuple[list[Finding], list[Question], Audit, list[Change]]:
    """
    Re-verify previous claims against prior documents, verify new LLM claims strictly
    against the newest reply, merge safely without unverified overwrites, and compute changes.
    """
    baseline_findings = reverify_previous_claims(documents, project_type, previous)
    merged_by_key: dict[str, Finding] = {f.key: f for f in baseline_findings}
    key_order: list[str] = [f.key for f in baseline_findings]

    newest_index = len(documents) - 1
    newest_reply = documents[newest_index]
    new_results = [
        _verify_single_claim(claim, newest_reply, doc_index=newest_index)
        for claim in llm_output.claims
    ]
    audit = _build_audit(new_results)

    new_by_key, new_key_order, _ = _dedupe_findings(new_results)
    changes: list[Change] = []

    for key in new_key_order:
        new_finding = new_by_key[key]
        baseline = merged_by_key.get(key)

        if key not in merged_by_key:
            key_order.append(key)

        # Rule: An unverified claim never overwrites a verified one.
        if new_finding.status == "Missing":
            if baseline is None:
                merged_by_key[key] = new_finding
            continue

        before_status: ClaimStatus = baseline.status if baseline is not None else "Missing"
        before_value: str | None = baseline.value if baseline is not None else None

        # A vague (Unclear) new claim never overwrites verified Confirmed information.
        if before_status == "Confirmed" and new_finding.status == "Unclear":
            continue

        updated: Finding | None = None
        kind: Literal["resolved", "changed"] = "changed"

        if baseline is None or before_status == "Missing":
            # Nothing verified exists yet for this key: take the new finding.
            updated = new_finding
            kind = "resolved" if new_finding.status == "Confirmed" else "changed"
        elif _is_conflict_flagged(baseline) and before_status == "Unclear":
            # Conflict-flagged Unclear finding: resolve ONLY on an explicit, unhedged,
            # full restatement of the final requirement; otherwise stay Unclear.
            restatement = _extract_conflict_resolution(new_finding)
            if restatement is not None:
                updated = _resolve_conflict_finding(baseline, new_finding, restatement)
                kind = "changed"
            else:
                updated = _merge_verified_findings(baseline, new_finding)
            if updated == baseline:
                updated = None
        elif _is_scalar_key(key):
            # Scalar keys: a newer verified value replaces the old one (Changed, old -> new).
            if new_finding.status == "Confirmed":
                if before_status == "Unclear":
                    updated, kind = new_finding, "resolved"
                elif _norm_value(before_value) != _norm_value(new_finding.value):
                    updated = new_finding
            elif _norm_value(before_value) != _norm_value(new_finding.value):
                updated = new_finding  # Unclear replacing Unclear
        else:
            # Every other key is append-only: earlier verified excerpts are never deleted.
            if before_status == "Unclear" and new_finding.status == "Confirmed":
                updated, kind = _append_prior_evidence(new_finding, baseline), "resolved"
            elif before_status == "Unclear":
                if _norm_value(before_value) != _norm_value(new_finding.value):
                    updated = _merge_verified_findings(baseline, new_finding)
            elif _norm_value(before_value) != _norm_value(new_finding.value):
                # Confirmed + Confirmed with a different value. An explicit replacement or a
                # contradiction cannot be resolved by guessing which part to delete: flag it.
                if _is_explicit_replacement(new_finding) or _detect_requirement_conflict(
                    baseline, new_finding
                ):
                    updated = _flag_conflict_finding(baseline, new_finding)
                else:
                    updated = _merge_verified_findings(baseline, new_finding)
            if updated is not None and updated == baseline:
                updated = None

        if updated is None:
            continue
        merged_by_key[key] = updated
        changes.append(
            Change(
                key=key,
                before_status=before_status,
                before_value=before_value,
                after_status=updated.status,
                after_value=updated.value,
                kind=kind,
            )
        )

    findings = _order_and_fill_checklist(merged_by_key, key_order, project_type)
    findings.extend(
        _scan_uncovered_vague_terms(
            newest_reply, doc_index=newest_index, existing_findings=findings
        )
    )
    questions = _reconcile_questions(findings, llm_output.questions, project_type)
    return findings, questions, audit, changes
