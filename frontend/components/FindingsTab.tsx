"use client";

import type { KeyboardEvent } from "react";
import { ArrowRight, ListPlus, ShieldAlert } from "lucide-react";
import StatusBadge from "./StatusBadge";
import { cn } from "@/lib/cn";
import {
  changeAfter,
  changeBefore,
  changeLabel,
  decodeDisplayText,
  docLabel,
  latestChanges,
  STATUS_ORDER,
  type ResultState,
} from "@/lib/format";
import type { AuditEntry, Finding } from "@/lib/types";

/** Audit entry that explains a Python downgrade for this finding, if any. */
export function downgradeFor(finding: Finding, entries: AuditEntry[]): AuditEntry | null {
  return (
    entries.find(
      (e) =>
        e.raw.key === finding.key &&
        e.raw.status !== e.final_status &&
        e.final_status === finding.status,
    ) ?? null
  );
}

export default function FindingsTab({
  result,
  activeKey,
  onSelectCard,
}: {
  result: ResultState;
  activeKey: string | null;
  onSelectCard: (key: string) => void;
}) {
  const changes = latestChanges(result.changes);
  const auditedKeys = new Set(result.audit.entries.map((e) => e.raw.key));

  return (
    <div className="space-y-6">
      {STATUS_ORDER.map((status) => {
        const items = result.findings.filter((f) => f.status === status);
        return (
          <section key={status} aria-label={`${status} findings`}>
            <div className="mb-2 flex items-center gap-2">
              <StatusBadge status={status} />
              <span className="text-sm tabular-nums text-ink-3">{items.length}</span>
            </div>
            {items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line px-3 py-2 text-sm text-ink-3">
                None
              </p>
            ) : (
              <div className="grid gap-2">
                {items.map((f) => {
                  const downgrade = downgradeFor(f, result.audit.entries);
                  const change = changes.get(f.key);
                  const active = activeKey === f.key;
                  const addedByChecklist =
                    result.lastRun === "analyze" && f.status === "Missing" && !auditedKeys.has(f.key);
                  const hasQuote = f.span !== null;
                  const isConflict = Boolean(f.value && f.value.startsWith("Conflict requires review:"));
                  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
                    if (!hasQuote || e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCard(f.key);
                    }
                  };
                  return (
                    <div
                      key={f.key}
                      id={`card-${f.key}`}
                      role={hasQuote ? "button" : undefined}
                      tabIndex={hasQuote ? 0 : undefined}
                      aria-pressed={hasQuote ? active : undefined}
                      onClick={hasQuote ? () => onSelectCard(f.key) : undefined}
                      onKeyDown={hasQuote ? onKeyDown : undefined}
                      className={cn(
                        "rounded-lg border bg-surface p-3 text-left outline-none transition-colors",
                        hasQuote && "cursor-pointer focus-visible:ring-2 focus-visible:ring-accent",
                        active && hasQuote
                          ? isConflict
                            ? "border-status-error shadow-xs"
                            : f.status === "Confirmed"
                              ? "border-status-success shadow-xs"
                              : "border-status-warning shadow-xs"
                          : isConflict
                            ? "border-status-error-border"
                            : hasQuote
                              ? "border-line hover:border-ink-2"
                              : "border-line",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-ink">
                            {decodeDisplayText(f.label)}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="rounded border border-line bg-inset px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-ink-2">
                              {f.category}
                            </span>
                            {f.span && (
                              <span className="rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-3">
                                {docLabel(f.span.doc)}
                              </span>
                            )}
                            {downgrade && (
                              <span
                                title={downgrade.reason ?? undefined}
                                className="inline-flex items-center gap-1 rounded border border-status-warning-border bg-status-warning-bg px-1.5 py-0.5 text-[11px] font-medium text-status-warning"
                              >
                                <ShieldAlert aria-hidden className="size-3" />
                                Python Downgraded: {downgrade.raw.status} → {downgrade.final_status}
                              </span>
                            )}
                            {addedByChecklist && (
                              <span className="inline-flex items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-3">
                                <ListPlus aria-hidden className="size-3" />
                                Added by checklist
                              </span>
                            )}
                          </div>
                        </div>
                        <StatusBadge status={f.status} isConflict={isConflict} />
                      </div>

                      {f.value && (
                        <p className="mt-2 text-sm text-ink-2">{decodeDisplayText(f.value)}</p>
                      )}

                      {f.source_quote ? (
                        <div className="mt-2 space-y-1.5">
                          <blockquote className="rounded-md border border-line bg-inset px-2.5 py-1.5 font-mono text-xs leading-5 text-ink">
                            “{f.source_quote}”
                          </blockquote>
                          {f.additional_quotes?.map((quote, idx) => {
                            const extraSpan = f.additional_spans?.[idx];
                            return (
                              <blockquote
                                key={idx}
                                className="rounded-md border border-line bg-inset px-2.5 py-1.5 font-mono text-xs leading-5 text-ink"
                              >
                                {extraSpan && (
                                  <span className="mr-1.5 font-sans text-[10px] font-medium text-ink-3">
                                    [{docLabel(extraSpan.doc)}]
                                  </span>
                                )}
                                “{quote}”
                              </blockquote>
                            );
                          })}
                          {f.history_quotes && f.history_quotes.length > 0 && (
                            <div className="space-y-1 pt-1">
                              <div className="text-[11px] font-medium text-ink-3">
                                Earlier history (superseded)
                              </div>
                              {f.history_quotes.map((quote, idx) => {
                                const histSpan = f.history_spans?.[idx];
                                return (
                                  <blockquote
                                    key={`hist-${idx}`}
                                    className="rounded-md border border-dashed border-line bg-canvas px-2.5 py-1 font-mono text-[11px] leading-5 text-ink-3"
                                  >
                                    {histSpan && (
                                      <span className="mr-1.5 font-sans text-[10px] font-medium text-ink-3">
                                        [{docLabel(histSpan.doc)}]
                                      </span>
                                    )}
                                    “{quote}”
                                  </blockquote>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="mt-2 text-xs text-ink-3">No source quote in the client text.</p>
                      )}

                      {f.vague_terms.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-ink-3">
                          Vague terms:
                          {f.vague_terms.map((t) => (
                            <span
                              key={t}
                              className="rounded border border-status-warning-border bg-status-warning-bg px-1.5 py-0.5 font-mono text-[11px] text-status-warning"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      )}

                      {downgrade?.reason && (
                        <p className="mt-2 text-xs text-ink-3">Verifier: {downgrade.reason}</p>
                      )}

                      {change && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-medium text-status-info">{changeLabel(change)}</span>
                          <span className="font-mono text-status-error line-through">{changeBefore(change)}</span>
                          <ArrowRight aria-hidden className="size-3 text-ink-3" />
                          <span
                            className={cn(
                              "font-mono",
                              change.after_status === "Confirmed"
                                ? "text-status-success"
                                : change.after_status === "Unclear"
                                  ? "text-status-warning"
                                  : "text-status-error",
                            )}
                          >
                            {changeAfter(change)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
