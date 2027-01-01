"use client";

import { useEffect, useRef } from "react";
import { ArrowRight, FlaskConical, Loader2, X } from "lucide-react";
import StatusBadge from "./StatusBadge";
import { cn } from "@/lib/cn";
import { ERROR_COPY, type ApiError } from "@/lib/api";
import { decodeDisplayText } from "@/lib/format";
import type { Audit, AuditEntry } from "@/lib/types";
import { GATE_TEST_KEY } from "@/lib/types";

function isGateEntry(e: AuditEntry): boolean {
  return e.raw.key === GATE_TEST_KEY || e.raw.label === "Gate test";
}

function Counts({ audit }: { audit: Audit }) {
  const items: [string, number][] = [
    ["Claims", audit.total_claims],
    ["Quotes matched", audit.quotes_matched],
    ["Quotes unmatched", audit.quotes_unmatched],
    ["Vague downgrades", audit.vague_downgrades],
    ["Unverified downgrades", audit.unverified_downgrades],
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-lg border border-line bg-surface px-2.5 py-2">
          <dt className="text-[11px] text-ink-3">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EntryRow({ entry }: { entry: AuditEntry }) {
  const gate = isGateEntry(entry);
  const changed = entry.raw.status !== entry.final_status;
  return (
    <li className={cn("rounded-lg border bg-surface p-3", gate ? "border-ink/60" : "border-line")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{decodeDisplayText(entry.raw.label)}</span>
        <span className="font-mono text-[11px] text-ink-3">{entry.raw.key}</span>
        {gate && (
          <span className="inline-flex items-center gap-1 rounded bg-ink px-1.5 py-0.5 text-[11px] font-medium text-surface">
            <FlaskConical aria-hidden className="size-3" />
            Injected claim (gate test)
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
        <span>Raw</span>
        <StatusBadge status={entry.raw.status} />
        <ArrowRight aria-hidden className="size-3.5" />
        <span>Final</span>
        <StatusBadge status={entry.final_status} />
        {!changed && <span>(kept)</span>}
      </div>
      {entry.reason && <p className="mt-2 text-xs text-ink-2">{entry.reason}</p>}
      {entry.raw.source_quote && (
        <p className="mt-2 rounded-md bg-inset px-2 py-1 font-mono text-[11px] leading-5 text-ink-2">
          Model quote: “{entry.raw.source_quote}”
        </p>
      )}
    </li>
  );
}

export default function AuditDrawer({
  open,
  onClose,
  audit,
  lastRun,
  latestDoc,
  gate,
  gateBusy,
  gateError,
  onRunGate,
}: {
  open: boolean;
  onClose: () => void;
  audit: Audit | null;
  lastRun: "analyze" | "re-review" | null;
  latestDoc: number;
  gate: { audit: Audit; cached: boolean } | null;
  gateBusy: boolean;
  gateError: ApiError | null;
  onRunGate: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previousFocus.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const gateEntry = gate?.audit.entries.find(isGateEntry) ?? null;
  const gatePassed = gateEntry?.final_status === "Missing";

  return (
    <div className="fixed inset-0 z-50 print:hidden">
      <div className="absolute inset-0 bg-scrim" onClick={onClose} aria-hidden />
      <aside
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-title"
        className="absolute inset-y-0 right-0 flex w-full max-w-2xl flex-col border-l border-line bg-canvas"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-4">
          <h2 id="audit-title" className="text-sm font-semibold">
            Verifier Audit
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-2 hover:bg-inset focus-visible:outline-2 focus-visible:outline-ink"
          >
            <X aria-hidden className="size-4" />
            Close (Esc)
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-4">
          {audit && (
            <section className="space-y-3">
              <p className="text-xs text-ink-2">
                {lastRun === "re-review"
                  ? `Last run: re-review of Reply ${latestDoc}. Only claims extracted from the newest reply are audited here; earlier items were re-verified against their own documents.`
                  : "Last run: analyze. Every raw model claim and the status Python gave it after checking the quote."}
              </p>
              <Counts audit={audit} />
              {audit.entries.length === 0 ? (
                <p className="text-sm text-ink-3">The model returned no claims.</p>
              ) : (
                <ul className="space-y-2">
                  {audit.entries.map((e, i) => (
                    <EntryRow key={`${e.raw.key}-${i}`} entry={e} />
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="space-y-3 rounded-lg border border-line bg-surface p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Test the gate</h3>
                <p className="mt-0.5 text-xs text-ink-2">
                  Re-runs the original request with one fake Confirmed claim injected before verification.
                  Its quote is not in the text, so Python must downgrade it to Missing. It appears only here,
                  never in findings.
                </p>
              </div>
              <button
                type="button"
                onClick={onRunGate}
                disabled={gateBusy}
                className="inline-flex items-center gap-1.5 rounded-md bg-ink px-3 py-1.5 text-xs font-medium text-surface hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
              >
                {gateBusy ? (
                  <Loader2 aria-hidden className="size-3.5 animate-spin" />
                ) : (
                  <FlaskConical aria-hidden className="size-3.5" />
                )}
                Test the gate
              </button>
            </div>

            {gateError && (
              <div role="alert" className="rounded-md border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error">
                <span className="font-medium">{ERROR_COPY[gateError.code].title}.</span> {gateError.message}
              </div>
            )}

            {gate && (
              <div className="space-y-3">
                <div
                  role="status"
                  className={cn(
                    "rounded-md border px-3 py-2 text-sm font-medium",
                    gatePassed
                      ? "border-status-success-border bg-status-success-bg text-status-success"
                      : "border-status-error-border bg-status-error-bg text-status-error",
                  )}
                >
                  {gatePassed
                    ? "Gate held: the injected claim was downgraded to Missing."
                    : "Gate failed: the injected claim was not downgraded."}
                  {gate.cached && <span className="ml-1 font-normal">(cached model output, verifier ran live)</span>}
                </div>
                <Counts audit={gate.audit} />
                <ul className="space-y-2">
                  {[...gate.audit.entries]
                    .sort((a, b) => Number(isGateEntry(b)) - Number(isGateEntry(a)))
                    .map((e, i) => (
                      <EntryRow key={`gate-${e.raw.key}-${i}`} entry={e} />
                    ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
