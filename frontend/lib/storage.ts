import type { QuestionFormat, ResultState } from "./format";
import type { ProjectType } from "./types";

const STORAGE_KEY = "briefready:v1";

const VALID_PROJECT_TYPES = new Set<string>(["website", "web_app", "automation"]);
const VALID_FORMATS = new Set<string>(["whatsapp", "email"]);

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

function isValidResult(val: unknown): val is ResultState {
  if (!isRecord(val)) return false;
  if (typeof val.projectType !== "string" || !VALID_PROJECT_TYPES.has(val.projectType)) {
    return false;
  }
  if (!Array.isArray(val.documents) || !val.documents.every((d) => typeof d === "string")) {
    return false;
  }
  if (!Array.isArray(val.findings) || !Array.isArray(val.questions) || !Array.isArray(val.changes)) {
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
    !Array.isArray(audit.entries)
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
