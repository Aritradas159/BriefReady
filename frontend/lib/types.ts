// Mirrors backend/app/schemas.py exactly. Keep in sync.

export type Category = "deliverable" | "feature" | "constraint" | "date" | "responsibility";
export type ClaimStatus = "Confirmed" | "Unclear" | "Missing";
export type Priority = "High" | "Medium";
export type ProjectType = "website" | "web_app" | "automation";
export type ChangeKind = "resolved" | "changed";

/** Error codes the backend can return. `invalid_request` comes from the
 *  backend's 422 validation handler; `network_error` is client-side only. */
export type BackendErrorCode =
  | "invalid_llm_output"
  | "too_long"
  | "rate_limited"
  | "upstream_error"
  | "invalid_request";
export type ClientErrorCode = BackendErrorCode | "network_error";

export interface Claim {
  key: string;
  category: Category;
  label: string;
  value: string | null;
  status: ClaimStatus;
  source_quote: string | null;
}

export interface Question {
  key: string;
  text: string;
  priority: Priority;
}

/** UTF-16 code-unit offsets: index JavaScript strings directly. */
export interface Span {
  doc: number;
  start: number;
  end: number;
}

export interface Finding extends Claim {
  span: Span | null;
  vague_terms: string[];
  additional_quotes?: string[];
  additional_spans?: Span[];
  history_quotes?: string[];
  history_spans?: Span[];
}

export interface AuditEntry {
  raw: Claim;
  final_status: ClaimStatus;
  reason: string | null;
}

export interface Audit {
  total_claims: number;
  quotes_matched: number;
  quotes_unmatched: number;
  vague_downgrades: number;
  unverified_downgrades: number;
  entries: AuditEntry[];
}

export interface PriorClaim extends Claim {
  doc: number | null;
  additional_quotes?: string[];
  additional_docs?: number[];
  history_quotes?: string[];
  history_docs?: number[];
}

export interface Change {
  key: string;
  before_status: ClaimStatus;
  before_value: string | null;
  after_status: ClaimStatus;
  after_value: string | null;
  kind: ChangeKind;
}

export interface AnalyzeRequest {
  text: string;
  project_type: ProjectType;
  gate_test?: boolean;
}

export interface AnalyzeResponse {
  findings: Finding[];
  questions: Question[];
  audit: Audit;
  cached: boolean;
}

export interface ReReviewRequest {
  documents: string[];
  project_type: ProjectType;
  previous: PriorClaim[];
}

export interface ReReviewResponse extends AnalyzeResponse {
  changes: Change[];
}

export interface ErrorResponse {
  code: BackendErrorCode;
  message: string;
}

export const MAX_DOC_CHARS = 6000;
export const MAX_REPLIES = 5;
export const GATE_TEST_KEY = "__gate_test__";

// Mirrors backend/app/schemas.py limits for untrusted prior claims on /api/re-review.
export const MAX_PRIOR_CLAIMS = 60;
export const MAX_PRIOR_KEY_CHARS = 64;
export const MAX_PRIOR_LABEL_CHARS = 120;
export const MAX_PRIOR_VALUE_CHARS = 12000;
export const MAX_PRIOR_EXCERPT_CHARS = 6000;
export const MAX_PRIOR_EXCERPTS = 60;

export const PROJECT_TYPES: { value: ProjectType; label: string }[] = [
  { value: "website", label: "Website" },
  { value: "web_app", label: "Web App" },
  { value: "automation", label: "Automation" },
];
