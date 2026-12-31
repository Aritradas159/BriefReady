import { BarChart3, FileCheck2, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Audit, ProjectType } from "@/lib/types";
import { PROJECT_TYPES } from "@/lib/types";

export default function TopBar({
  projectType,
  onProjectType,
  audit,
  onOpenAudit,
  onOpenBenchmarks,
  disabled,
}: {
  projectType: ProjectType;
  onProjectType: (type: ProjectType) => void;
  audit: Audit | null;
  onOpenAudit: () => void;
  onOpenBenchmarks: () => void;
  disabled: boolean;
}) {
  const downgrades = audit ? audit.vague_downgrades + audit.unverified_downgrades : 0;
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-line bg-surface">
      <div className="mx-auto flex h-full max-w-[1600px] items-center gap-3 overflow-x-auto px-4">
        <div className="flex shrink-0 items-center gap-2">
          <FileCheck2 aria-hidden className="size-5 text-ink" />
          <span className="text-[15px] font-semibold tracking-tight">BriefReady</span>
        </div>

        <div
          role="radiogroup"
          aria-label="Project type"
          className="ml-2 flex shrink-0 rounded-lg border border-line bg-inset p-0.5"
        >
          {PROJECT_TYPES.map((p) => {
            const active = p.value === projectType;
            return (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onProjectType(p.value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ink disabled:cursor-not-allowed",
                  active
                    ? "border border-line bg-surface text-ink shadow-xs"
                    : "border border-transparent text-ink-2 hover:text-ink",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenBenchmarks}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium text-ink-2 hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
          >
            <BarChart3 aria-hidden className="size-3.5 text-ink" />
            Benchmarks
          </button>
          <button
            type="button"
            onClick={onOpenAudit}
            disabled={!audit}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] text-ink-2 hover:bg-inset focus-visible:outline-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ShieldCheck aria-hidden className="size-4 text-ink" />
            <span className="font-medium text-ink">Verifier Audit</span>
            {audit ? (
              <span className="tabular-nums">
                {audit.quotes_matched}/{audit.total_claims} quotes matched ·{" "}
                {audit.quotes_unmatched} unmatched · {downgrades} downgraded
              </span>
            ) : (
              <span>no run yet</span>
            )}
          </button>
          <span
            title="Requests are not stored on our server. Drafts stay in your browser's localStorage until you click Reset."
            className="hidden cursor-help rounded-full border border-line bg-inset px-2.5 py-1 text-xs text-ink-3 sm:inline"
          >
            No server DB • Local draft
          </span>
        </div>
      </div>
    </header>
  );
}
