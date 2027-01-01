from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


Category = Literal["deliverable", "feature", "constraint", "date", "responsibility"]
ClaimStatus = Literal["Confirmed", "Unclear", "Missing"]
Priority = Literal["High", "Medium"]
ProjectType = Literal["website", "web_app", "automation"]
ChangeKind = Literal["resolved", "changed"]
ErrorCode = Literal[
    "invalid_llm_output",
    "too_long",
    "rate_limited",
    "upstream_error",
    "invalid_request",
]


class Claim(StrictModel):
    key: str
    category: Category
    label: str
    value: str | None
    status: ClaimStatus
    source_quote: str | None


class Question(StrictModel):
    key: str
    text: str
    priority: Priority


class LLMOutput(StrictModel):
    claims: list[Claim]
    questions: list[Question]


class Span(StrictModel):
    doc: int = Field(..., ge=0)
    start: int = Field(..., ge=0)
    end: int = Field(..., ge=0)

    @model_validator(mode="after")
    def _validate_bounds(self) -> "Span":
        if self.end < self.start:
            raise ValueError("Span end must be greater than or equal to start.")
        return self


class Finding(StrictModel):
    key: str
    category: Category
    label: str
    value: str | None
    status: ClaimStatus
    source_quote: str | None
    span: Span | None
    vague_terms: list[str]
    additional_quotes: list[str] = Field(default_factory=list)
    additional_spans: list[Span] = Field(default_factory=list)
    history_quotes: list[str] = Field(default_factory=list)
    history_spans: list[Span] = Field(default_factory=list)


class AuditEntry(StrictModel):
    raw: Claim
    final_status: ClaimStatus
    reason: str | None


class Audit(StrictModel):
    total_claims: int
    quotes_matched: int
    quotes_unmatched: int
    vague_downgrades: int
    unverified_downgrades: int
    entries: list[AuditEntry]


# Limits for untrusted prior claims sent back on re-review. Accumulated evidence from up to 5 replies
# (6 documents, each <= 6000 chars) must round-trip without truncation or a validation error, so an
# excerpt may be as long as a whole document and a key may carry many excerpts.
MAX_PRIOR_CLAIMS = 60
MAX_PRIOR_VALUE_CHARS = 12000
MAX_PRIOR_EXCERPT_CHARS = 6000
MAX_PRIOR_EXCERPTS = 60


class PriorClaim(StrictModel):
    key: str = Field(..., max_length=64)
    category: Category
    label: str = Field(..., max_length=120)
    value: str | None = Field(..., max_length=MAX_PRIOR_VALUE_CHARS)
    status: ClaimStatus
    source_quote: str | None = Field(..., max_length=MAX_PRIOR_EXCERPT_CHARS)
    doc: int | None = Field(..., ge=0)
    additional_quotes: list[str] = Field(default_factory=list, max_length=MAX_PRIOR_EXCERPTS)
    additional_docs: list[int] = Field(default_factory=list, max_length=MAX_PRIOR_EXCERPTS)
    history_quotes: list[str] = Field(default_factory=list, max_length=MAX_PRIOR_EXCERPTS)
    history_docs: list[int] = Field(default_factory=list, max_length=MAX_PRIOR_EXCERPTS)

    @model_validator(mode="after")
    def _validate_additional_evidence(self) -> "PriorClaim":
        if len(self.additional_quotes) != len(self.additional_docs):
            raise ValueError("additional_quotes and additional_docs must have the same length.")
        if len(self.history_quotes) != len(self.history_docs):
            raise ValueError("history_quotes and history_docs must have the same length.")
        for d in (*self.additional_docs, *self.history_docs):
            if d < 0:
                raise ValueError("Each document index must be >= 0.")
        for q in (*self.additional_quotes, *self.history_quotes):
            if len(q) > MAX_PRIOR_EXCERPT_CHARS:
                raise ValueError(
                    f"Each excerpt must be at most {MAX_PRIOR_EXCERPT_CHARS} characters."
                )
        return self


class Change(StrictModel):
    key: str
    before_status: ClaimStatus
    before_value: str | None
    after_status: ClaimStatus
    after_value: str | None
    kind: ChangeKind


class AnalyzeRequest(StrictModel):
    text: str
    project_type: ProjectType
    gate_test: bool = False


class AnalyzeResponse(StrictModel):
    findings: list[Finding]
    questions: list[Question]
    audit: Audit
    cached: bool


class ReReviewRequest(StrictModel):
    documents: list[str] = Field(..., min_length=2, max_length=6)
    project_type: ProjectType
    previous: list[PriorClaim] = Field(..., max_length=MAX_PRIOR_CLAIMS)


class ReReviewResponse(StrictModel):
    findings: list[Finding]
    questions: list[Question]
    audit: Audit
    cached: bool
    changes: list[Change]


class ErrorResponse(StrictModel):
    code: ErrorCode
    message: str


STRICT_LLM_OUTPUT_JSON_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "claims": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "key": {"type": "string"},
                    "category": {
                        "type": "string",
                        "enum": [
                            "deliverable",
                            "feature",
                            "constraint",
                            "date",
                            "responsibility",
                        ],
                    },
                    "label": {"type": "string"},
                    "value": {"type": ["string", "null"]},
                    "status": {
                        "type": "string",
                        "enum": ["Confirmed", "Unclear", "Missing"],
                    },
                    "source_quote": {"type": ["string", "null"]},
                },
                "required": [
                    "key",
                    "category",
                    "label",
                    "value",
                    "status",
                    "source_quote",
                ],
                "additionalProperties": False,
            },
        },
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "key": {"type": "string"},
                    "text": {"type": "string"},
                    "priority": {
                        "type": "string",
                        "enum": ["High", "Medium"],
                    },
                },
                "required": ["key", "text", "priority"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["claims", "questions"],
    "additionalProperties": False,
}
