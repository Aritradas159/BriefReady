import type { QuestionFormat, ResultState } from "./format";
import type { ProjectType } from "./types";

const STORAGE_KEY = "briefready:v1";

const VALID_PROJECT_TYPES = new Set<string>(["website", "web_app", "automation"]);
const VALID_FORMATS = new Set<string>(["whatsapp", "email"]);
const VALID_CATEGORIES = new Set<string>([
  "deliverable",
  "feature",
  "constraint",
  "date",
  "responsibility",
]);
const VALID_STATUSES = new Set<string>(["Confirmed", "Unclear", "Missing"]);
const VALID_PRIORITIES = new Set<string>(["High", "Medium"]);
const VALID_CHANGE_KINDS = new Set<string>(["resolved", "changed"]);

export interface PersistedState {
  v: 1;
  projectType: ProjectType;
  draft: string;
  replyDraft: string;
  result: ResultState | null;
  edits: Record<string, string>;
  clearedEdits?: Record<string, string>;
  questionFormat: QuestionFormat;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function isValidSpan(val: unknown, docCount: number): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.doc === "number" &&
    Number.isInteger(val.doc) &&
    val.doc >= 0 &&
    val.doc < docCount &&
    typeof val.start === "number" &&
    Number.isInteger(val.start) &&
    val.start >= 0 &&
    typeof val.end === "number" &&
    Number.isInteger(val.end) &&
    val.end >= val.start
  );
}

function isValidClaim(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.key === "string" &&
    typeof val.category === "string" &&
    VALID_CATEGORIES.has(val.category) &&
    typeof val.label === "string" &&
    (val.value === null || typeof val.value === "string") &&
    typeof val.status === "string" &&
    VALID_STATUSES.has(val.status) &&
    (val.source_quote === null || typeof val.source_quote === "string")
  );
}

function isValidFinding(val: unknown, docCount: number): boolean {
  if (!isValidClaim(val)) return false;
  const f = val as Record<string, unknown>;
  if (f.span !== null && !isValidSpan(f.span, docCount)) return false;
  if (!Array.isArray(f.vague_terms) || !f.vague_terms.every((t) => typeof t === "string")) {
    return false;
  }
  if (
    f.additional_quotes !== undefined &&
    (!Array.isArray(f.additional_quotes) || !f.additional_quotes.every((q) => typeof q === "string"))
  ) {
    return false;
  }
  if (
    f.additional_spans !== undefined &&
    (!Array.isArray(f.additional_spans) || !f.additional_spans.every((s) => isValidSpan(s, docCount)))
  ) {
    return false;
  }
  if (
    f.history_quotes !== undefined &&
    (!Array.isArray(f.history_quotes) || !f.history_quotes.every((q) => typeof q === "string"))
  ) {
    return false;
  }
  if (
    f.history_spans !== undefined &&
    (!Array.isArray(f.history_spans) || !f.history_spans.every((s) => isValidSpan(s, docCount)))
  ) {
    return false;
  }
  return true;
}

function isValidQuestion(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.key === "string" &&
    typeof val.text === "string" &&
    typeof val.priority === "string" &&
    VALID_PRIORITIES.has(val.priority)
  );
}

function isValidChange(val: unknown, docCount: number): boolean {
  if (!isRecord(val)) return false;
  return (
    typeof val.key === "string" &&
    typeof val.before_status === "string" &&
    VALID_STATUSES.has(val.before_status) &&
    (val.before_value === null || typeof val.before_value === "string") &&
    typeof val.after_status === "string" &&
    VALID_STATUSES.has(val.after_status) &&
    (val.after_value === null || typeof val.after_value === "string") &&
    typeof val.kind === "string" &&
    VALID_CHANGE_KINDS.has(val.kind) &&
    typeof val.doc === "number" &&
    Number.isInteger(val.doc) &&
    val.doc >= 1 &&
    val.doc < docCount
  );
}

function isValidAuditEntry(val: unknown): boolean {
  if (!isRecord(val)) return false;
  return (
    isValidClaim(val.raw) &&
    typeof val.final_status === "string" &&
    VALID_STATUSES.has(val.final_status) &&
    (val.reason === null || typeof val.reason === "string")
  );
}

export function isValidResult(val: unknown): val is ResultState {
  if (!isRecord(val)) return false;
  if (typeof val.projectType !== "string" || !VALID_PROJECT_TYPES.has(val.projectType)) {
    return false;
  }
  if (
    !Array.isArray(val.documents) ||
    val.documents.length < 1 ||
    val.documents.length > 6 ||
    !val.documents.every((d) => typeof d === "string")
  ) {
    return false;
  }
  const docCount = val.documents.length;
  if (!Array.isArray(val.findings) || !val.findings.every((f) => isValidFinding(f, docCount))) {
    return false;
  }
  if (!Array.isArray(val.questions) || !val.questions.every(isValidQuestion)) {
    return false;
  }
  if (!Array.isArray(val.changes) || !val.changes.every((c) => isValidChange(c, docCount))) {
    return false;
  }
  if (typeof val.cached !== "boolean") return false;
  if (val.lastRun !== "analyze" && val.lastRun !== "re-review") return false;
  if (!isRecord(val.audit)) return false;
  const audit = val.audit;
  if (
    typeof audit.total_claims !== "number" ||
    typeof audit.quotes_matched !== "number" ||
    typeof audit.quotes_unmatched !== "number" ||
    typeof audit.vague_downgrades !== "number" ||
    typeof audit.unverified_downgrades !== "number" ||
    !Array.isArray(audit.entries) ||
    !audit.entries.every(isValidAuditEntry)
  ) {
    return false;
  }
  return true;
}

function sanitizeEdits(val: unknown): Record<string, string> {
  if (!isRecord(val)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(val)) {
    if (typeof v === "string") {
      out[k] = v;
    }
  }
  return out;
}

export function loadState(): PersistedState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.v !== 1) return null;

    const projectType: ProjectType =
      typeof parsed.projectType === "string" && VALID_PROJECT_TYPES.has(parsed.projectType)
        ? (parsed.projectType as ProjectType)
        : "website";
    const draft = typeof parsed.draft === "string" ? parsed.draft : "";
    const replyDraft = typeof parsed.replyDraft === "string" ? parsed.replyDraft : "";
    const questionFormat: QuestionFormat =
      typeof parsed.questionFormat === "string" && VALID_FORMATS.has(parsed.questionFormat)
        ? (parsed.questionFormat as QuestionFormat)
        : "whatsapp";
    const result = isValidResult(parsed.result) ? parsed.result : null;
    const edits = sanitizeEdits(parsed.edits);
    const clearedEdits = sanitizeEdits(parsed.clearedEdits);

    return {
      v: 1,
      projectType,
      draft,
      replyDraft,
      result,
      edits,
      clearedEdits,
      questionFormat,
    };
  } catch {
    return null;
  }
}

export function saveState(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or disabled: the app keeps working without persistence.
  }
}

export function clearState(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
