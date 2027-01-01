"use client";

import type { KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { docLabel } from "@/lib/format";
import { buildSegments, type Mark } from "@/lib/spans";
import type { ClaimStatus, Finding } from "@/lib/types";

function isConflictFinding(f: Finding): boolean {
  return Boolean(f.value && f.value.startsWith("Conflict requires review:"));
}

export default function SourceView({
  documents,
  findings,
  activeKey,
  onSelectMark,
}: {
  documents: string[];
  findings: Finding[];
  activeKey: string | null;
  onSelectMark: (keys: string[]) => void;
}) {
  const statusByKey = new Map<string, ClaimStatus>(findings.map((f) => [f.key, f.status]));
  const conflictKeys = new Set<string>(findings.filter(isConflictFinding).map((f) => f.key));
  const labelByKey = new Map<string, string>(findings.map((f) => [f.key, f.label]));

  return (
    <div className="space-y-3">
      {documents.map((doc, index) => {
        const marks: Mark[] = [];
        for (const f of findings) {
          if (f.span && f.span.doc === index) {
            marks.push({ key: f.key, start: f.span.start, end: f.span.end });
          }
          if (f.additional_spans) {
            for (const extra of f.additional_spans) {
              if (extra.doc === index) {
                marks.push({ key: f.key, start: extra.start, end: extra.end });
              }
            }
          }
        }
        const segments = buildSegments(doc, marks);
        return (
          <div key={index} className="rounded-lg border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
              <span className="text-xs font-medium text-ink-2">{docLabel(index)}</span>
              <span className="text-xs tabular-nums text-ink-3">
                {marks.length} quote{marks.length === 1 ? "" : "s"}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words px-3 py-2.5 text-sm leading-7 text-ink">
              {segments.map((seg) => {
                if (seg.keys.length === 0) {
                  return <span key={seg.start}>{seg.text}</span>;
                }
                const hasConflict = seg.keys.some((k) => conflictKeys.has(k));
                const statuses = seg.keys.map((k) => statusByKey.get(k));
                const amber = !hasConflict && statuses.includes("Unclear");
                const overlap = seg.keys.length > 1;
                const active = activeKey !== null && seg.keys.includes(activeKey);
                const labels = seg.keys.map((k) => labelByKey.get(k) ?? k).join(", ");
                const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectMark(seg.keys);
                  }
                };
                return (
                  <mark
                    key={seg.start}
                    role="button"
                    tabIndex={0}
                    aria-pressed={active}
                    aria-label={`Quote for ${labels}`}
                    title={overlap ? `Overlapping quotes: ${labels}` : labels}
                    data-mark-keys={seg.keys.join(" ")}
                    onClick={() => onSelectMark(seg.keys)}
                    onKeyDown={onKeyDown}
                    className={cn(
                      "cursor-pointer rounded-[3px] py-0.5 text-ink underline decoration-2 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      hasConflict
                        ? overlap
                          ? "bg-rose-mark-overlap decoration-rose-mark-deco"
                          : "bg-rose-mark decoration-rose-mark-deco"
                        : amber
                          ? overlap
                            ? "bg-amber-mark-overlap decoration-amber-mark-deco"
                            : "bg-amber-mark decoration-amber-mark-deco"
                          : overlap
                            ? "bg-emerald-mark-overlap decoration-emerald-mark-deco"
                            : "bg-emerald-mark decoration-emerald-mark-deco",
                      active &&
                        (hasConflict
                          ? "bg-rose-mark-active ring-2 ring-status-error"
                          : amber
                            ? "bg-amber-mark-active ring-2 ring-status-warning"
                            : "bg-emerald-mark-active ring-2 ring-status-success"),
                    )}
                  >
                    {seg.text}
                  </mark>
                );
              })}
            </p>
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-4 rounded-[3px] border-b-2 border-emerald-mark-deco bg-emerald-mark" />
          Confirmed quote
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-4 rounded-[3px] border-b-2 border-amber-mark-deco bg-amber-mark" />
          Unclear quote
        </span>
        <span>Darker shade = overlapping quotes. Click or press Enter to link.</span>
      </div>
    </div>
  );
}
