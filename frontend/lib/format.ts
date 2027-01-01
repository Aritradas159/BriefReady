import type {
  Audit,
  Category,
  Change,
  ClaimStatus,
  Finding,
  ProjectType,
  Question,
} from "./types";
import { PROJECT_TYPES } from "./types";

export interface ChangeRecord extends Change {
  /** Index of the document (reply) that produced this change. */
  doc: number;
}

export interface ResultState {
  projectType: ProjectType;
  /** Documents as analyzed: [original, reply1, ...]. Span.doc indexes this. */
  documents: string[];
  findings: Finding[];
  questions: Question[];
  audit: Audit;
  cached: boolean;
  changes: ChangeRecord[];
  lastRun: "analyze" | "re-review";
}

export type QuestionFormat = "whatsapp" | "email";

export const CATEGORY_ORDER: Category[] = [
  "deliverable",
  "feature",
  "constraint",
  "date",
  "responsibility",
];

export const CATEGORY_LABEL: Record<Category, string> = {
  deliverable: "Deliverables",
  feature: "Features",
  constraint: "Constraints",
  date: "Dates",
  responsibility: "Responsibilities",
};

export const STATUS_ORDER: ClaimStatus[] = ["Confirmed", "Unclear", "Missing"];

export function projectTypeLabel(type: ProjectType): string {
  return PROJECT_TYPES.find((p) => p.value === type)?.label ?? type;
}

export function docLabel(doc: number): string {
  return doc === 0 ? "Original request" : `Reply ${doc}`;
}

/** Latest change per key (later replies win). */
export function latestChanges(changes: ChangeRecord[]): Map<string, ChangeRecord> {
  const map = new Map<string, ChangeRecord>();
  for (const c of changes) map.set(c.key, c);
  return map;
}

export function changeLabel(c: ChangeRecord): string {
  return `${c.kind === "resolved" ? "Resolved" : "Changed"} in Reply ${c.doc}`;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "\u2013",
  mdash: "\u2014",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
};

const HTML_ENTITY_RE = /&(?:#[xX]([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z]{2,8}));/g;

/**
 * Single-pass, pure-string HTML entity decoder for display/export text.
 * - Never double-decodes (e.g. `&amp;#x33;1` becomes `&#x33;1`, not `31`).
 * - Never parses HTML or touches the DOM (XSS-safe when rendered in React text nodes).
 * - Leaves invalid, surrogate, or control-character code points untouched.
 */
export function decodeDisplayText(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(HTML_ENTITY_RE, (match, hex?: string, dec?: string, named?: string) => {
    if (hex !== undefined || dec !== undefined) {
      const cp = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(dec!, 10);
      if (
        !Number.isFinite(cp) ||
        cp < 0x20 ||
        cp === 0x7f ||
        (cp >= 0xd800 && cp <= 0xdfff) ||
        cp > 0x10ffff
      ) {
        return match;
      }
      return String.fromCodePoint(cp);
    }
    if (named !== undefined) {
      return NAMED_HTML_ENTITIES[named.toLowerCase()] ?? match;
    }
    return match;
  });
}

export function changeBefore(c: Change): string {
  return decodeDisplayText(c.before_value ?? c.before_status);
}

export function changeAfter(c: Change): string {
  return decodeDisplayText(c.after_value ?? c.after_status);
}

export function briefMarkdown(result: ResultState, edits: Record<string, string>): string {
  const lines: string[] = [];
  const counts = countStatuses(result.findings);
  const changes = latestChanges(result.changes);
  lines.push(`# Project Brief (${projectTypeLabel(result.projectType)})`);
  lines.push("");
  lines.push(
    `Confirmed: ${counts.Confirmed} | Unclear: ${counts.Unclear} | Missing: ${counts.Missing}`,
  );
  lines.push("");
  for (const category of CATEGORY_ORDER) {
    const items = result.findings.filter((f) => f.category === category);
    if (items.length === 0) continue;
    lines.push(`## ${CATEGORY_LABEL[category]}`);
    lines.push("");
    for (const f of items) {
      const edit = edits[f.key];
      const label = decodeDisplayText(f.label);
      if (f.status === "Confirmed") {
        const value = edit !== undefined ? edit : decodeDisplayText(f.value ?? "");
        lines.push(`- **${label}** (Confirmed): ${value}${edit !== undefined ? " _(Edited by you)_" : ""}`);
        if (f.source_quote) {
          const where = f.span ? ` (${docLabel(f.span.doc)})` : "";
          lines.push(`  - Source${where}: "${f.source_quote}"`);
        }
        if (f.additional_quotes && f.additional_quotes.length > 0) {
          f.additional_quotes.forEach((quote, idx) => {
            const extraSpan = f.additional_spans?.[idx];
            const where = extraSpan ? ` (${docLabel(extraSpan.doc)})` : "";
            lines.push(`  - Additional source${where}: "${quote}"`);
          });
        }
      } else {
        lines.push(`- **${label}** (${f.status}): To be confirmed`);
        if (edit) lines.push(`  - Note _(Edited by you)_: ${edit}`);
      }
      const change = changes.get(f.key);
      if (change) {
        lines.push(`  - ${changeLabel(change)}: ${changeBefore(change)} -> ${changeAfter(change)}`);
      }
    }
    lines.push("");
  }
  if (result.questions.length > 0) {
    lines.push("## Open Questions");
    lines.push("");
    sortQuestions(result.questions).forEach((q, i) =>
      lines.push(`${i + 1}. [${q.priority}] ${decodeDisplayText(q.text)}`),
    );
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function countStatuses(findings: Finding[]): Record<ClaimStatus, number> {
  const counts: Record<ClaimStatus, number> = { Confirmed: 0, Unclear: 0, Missing: 0 };
  for (const f of findings) counts[f.status] += 1;
  return counts;
}

export function sortQuestions(questions: Question[]): Question[] {
  return [
    ...questions.filter((q) => q.priority === "High"),
    ...questions.filter((q) => q.priority === "Medium"),
  ];
}

export function questionsText(questions: Question[], format: QuestionFormat): string {
  const sorted = sortQuestions(questions);
  const high = sorted.filter((q) => q.priority === "High");
  const medium = sorted.filter((q) => q.priority === "Medium");
  let n = 0;
  const numbered = (qs: Question[]) => qs.map((q) => `${(n += 1)}. ${decodeDisplayText(q.text)}`);

  if (format === "whatsapp") {
    const out: string[] = ["Hi! A few questions so we can lock the scope:", ""];
    if (high.length) out.push("*Most important*", ...numbered(high), "");
    if (medium.length) out.push("*Also helpful*", ...numbered(medium), "");
    out.push("Thanks!");
    return out.join("\n");
  }

  const out: string[] = [
    "Subject: A few questions before we start",
    "",
    "Hi,",
    "",
    "Thank you for reaching out. Before we prepare a quote and timeline, could you help us confirm the following?",
    "",
  ];
  if (high.length) out.push("High priority", ...numbered(high), "");
  if (medium.length) out.push("Medium priority", ...numbered(medium), "");
  out.push("Best regards,");
  return out.join("\n");
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
