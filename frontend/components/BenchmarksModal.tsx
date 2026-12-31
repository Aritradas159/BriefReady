"use client";

import { useEffect, useRef } from "react";
import { BarChart3, X } from "lucide-react";
import evalData from "@/lib/eval_results.json";

interface EvalCaseResult {
  id: string;
  title: string;
  group: string;
  project_type: string;
  status: string;
  error_code: string | null;
  model: string | null;
  latency_ms: number;
  quotes_matched?: number;
  quotes_cited?: number;
  unverified_downgrades?: number;
  surviving_unverified_confirmations?: number;
  seeded_vague_terms: string[];
  flagged_seeded_vague_terms?: string[];
  control_total_keys?: number;
  control_overflagged_keys?: string[];
  control_extra_unclear?: string[];
}

export default function BenchmarksModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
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

  const { metrics, cases, run_at, succeeded_cases, total_cases, failed_cases, models_used } =
    evalData;
  const typedCases = cases as EvalCaseResult[];
  const modelSummary = Object.entries(models_used as Record<string, number>)
    .map(([model, count]) => `${model} (${count})`)
    .join(", ");

  const cards: { label: string; primary: string; sub: string }[] = [
    {
      label: "Quote-Citation Match Rate",
      primary:
        metrics.quote_citation_match_rate_pct !== null
          ? `${metrics.quote_citation_match_rate_pct}%`
          : "N/A",
      sub: `${metrics.quote_citation_matched}/${metrics.quote_citation_total} cited quotes matched`,
    },
    {
      label: "Unsupported Caught",
      primary: String(metrics.unsupported_confirmations_caught),
      sub: `${metrics.surviving_unverified_confirmations} surviving unverified`,
    },
    {
      label: "Vague-Term Recall",
      primary:
        metrics.vague_term_recall_pct !== null ? `${metrics.vague_term_recall_pct}%` : "N/A",
      sub: `${metrics.vague_terms_flagged}/${metrics.vague_terms_seeded} seeded terms flagged`,
    },
    {
      label: "Control Over-Flag Rate",
      primary:
        metrics.control_overflag_rate_pct !== null
          ? `${metrics.control_overflag_rate_pct}%`
          : "N/A",
      sub: `${metrics.control_overflagged_count}/${metrics.control_total_keys} clean-control keys`,
    },
    {
      label: "Avg Latency",
      primary: metrics.avg_latency_ms !== null ? `${metrics.avg_latency_ms} ms` : "N/A",
      sub: `${succeeded_cases}/${total_cases} ok · ${failed_cases} failed`,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden">
      <div className="absolute inset-0 bg-black/20" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="benchmarks-title"
        className="relative flex max-h-[85vh] w-full max-w-4xl flex-col rounded-xl border border-line bg-canvas shadow-xs"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-4 rounded-t-xl">
          <div className="flex items-center gap-2">
            <BarChart3 aria-hidden className="size-4 text-ink" />
            <h2 id="benchmarks-title" className="text-sm font-semibold text-ink">
              Benchmarks (10 Unseen Cases)
            </h2>
          </div>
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

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-2">
            <p>Raw counts from live Groq + Python verifier runs on 10 unseen requests.</p>
            <span className="font-mono text-[11px] text-ink-3">
              UTC {run_at} · {modelSummary || "no models"}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {cards.map((c) => (
              <div key={c.label} className="rounded-lg border border-line bg-surface p-3">
                <dt className="text-[11px] text-ink-3">{c.label}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums text-ink">{c.primary}</dd>
                <p className="mt-0.5 text-[11px] text-ink-2">{c.sub}</p>
              </div>
            ))}
          </dl>

          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-line bg-inset text-[11px] font-medium text-ink-2">
                <tr>
                  <th className="px-3 py-2">Case</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Group</th>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2 text-right">Latency</th>
                  <th className="px-3 py-2 text-right">Quotes</th>
                  <th className="px-3 py-2 text-right">Caught</th>
                  <th className="px-3 py-2 text-right">Vague</th>
                  <th className="px-3 py-2 text-right">Ctrl Over-Flag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {typedCases.map((c) => {
                  const ok = c.status === "ok";
                  const ctrlOver =
                    (c.control_overflagged_keys?.length ?? 0) +
                    (c.control_extra_unclear?.length ?? 0);
                  return (
                    <tr key={c.id} className="hover:bg-canvas">
                      <td className="px-3 py-2 font-medium text-ink">
                        <div>{c.title}</div>
                        <div className="font-mono text-[10px] text-ink-3">{c.id}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-ink-2">
                        {c.project_type}
                      </td>
                      <td className="px-3 py-2 text-ink-2">{c.group}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-ink-2">
                        {c.model ?? "none"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-2">
                        {c.latency_ms} ms
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">
                        {ok ? `${c.quotes_matched}/${c.quotes_cited}` : `ERR (${c.error_code})`}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">
                        {ok ? c.unverified_downgrades : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">
                        {ok && c.seeded_vague_terms.length > 0
                          ? `${c.flagged_seeded_vague_terms?.length ?? 0}/${c.seeded_vague_terms.length}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink">
                        {ok && c.group === "control" ? `${ctrlOver}/${c.control_total_keys}` : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
