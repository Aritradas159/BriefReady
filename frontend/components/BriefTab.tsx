"use client";

import { useState } from "react";
import { ArrowRight, Check, Pencil, Undo2, X } from "lucide-react";
import StatusBadge from "./StatusBadge";
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  changeAfter,
  changeBefore,
  changeLabel,
  countStatuses,
  decodeDisplayText,
  docLabel,
  latestChanges,
  projectTypeLabel,
  type ResultState,
} from "@/lib/format";

export default function BriefTab({
  result,
  edits,
  clearedEdits,
  onEdit,
  onDismissClearedEdit,
}: {
  result: ResultState;
  edits: Record<string, string>;
  clearedEdits: Record<string, string>;
  onEdit: (key: string, value: string | null) => void;
  onDismissClearedEdit: (key: string) => void;
}) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const changes = latestChanges(result.changes);
  const counts = countStatuses(result.findings);
  const total = result.findings.length;

  const startEdit = (key: string, initial: string) => {
    setEditingKey(key);
    setEditValue(initial);
  };
  const save = () => {
    if (editingKey === null) return;
    const trimmed = editValue.trim();
    onEdit(editingKey, trimmed ? trimmed : null);
    setEditingKey(null);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-line bg-inset p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{projectTypeLabel(result.projectType)} brief</h2>
          <span className="text-xs tabular-nums text-ink-2">
            {counts.Confirmed}/{total} confirmed · {counts.Unclear} unclear · {counts.Missing} missing
          </span>
        </div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-surface" aria-hidden>
          <div className="bg-status-success" style={{ width: `${(counts.Confirmed / Math.max(total, 1)) * 100}%` }} />
          <div className="bg-status-warning" style={{ width: `${(counts.Unclear / Math.max(total, 1)) * 100}%` }} />
          <div className="bg-status-error" style={{ width: `${(counts.Missing / Math.max(total, 1)) * 100}%` }} />
        </div>
        <p className="mt-2 text-xs text-ink-3">
          Only verified items are stated as facts. Your edits are labelled and never change a status.
        </p>
      </div>

      {CATEGORY_ORDER.map((category) => {
        const items = result.findings.filter((f) => f.category === category);
        if (items.length === 0) return null;
        return (
          <section key={category}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-3">
              {CATEGORY_LABEL[category]}
            </h3>
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
              {items.map((f) => {
                const edit = edits[f.key];
                const change = changes.get(f.key);
                const isEditing = editingKey === f.key;
                const confirmed = f.status === "Confirmed";
                const isConflict = Boolean(f.value && f.value.startsWith("Conflict requires review:"));
                return (
                  <li key={f.key} className="p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="text-sm font-medium">{decodeDisplayText(f.label)}</span>
                        {edit !== undefined && (
                          <span className="rounded border border-line bg-inset px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
                            Edited by you
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <StatusBadge status={f.status} isConflict={isConflict} />
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() =>
                              startEdit(
                                f.key,
                                edit ?? (confirmed ? decodeDisplayText(f.value ?? "") : ""),
                              )
                            }
                            className="rounded-md p-1 text-ink-3 hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                            aria-label={`Edit ${f.label}`}
                          >
                            <Pencil aria-hidden className="size-3.5" />
                          </button>
                        )}
                        {!isEditing && edit !== undefined && (
                          <button
                            type="button"
                            onClick={() => onEdit(f.key, null)}
                            className="rounded-md p-1 text-ink-3 hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
                            aria-label={`Revert edit for ${f.label}`}
                          >
                            <Undo2 aria-hidden className="size-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="mt-2 flex items-start gap-2">
                        <textarea
                          autoFocus
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
                            if (e.key === "Escape") setEditingKey(null);
                          }}
                          rows={2}
                          aria-label={`Edit text for ${f.label}`}
                          placeholder={confirmed ? "Edit wording" : "Add a note (status stays the same)"}
                          className="min-w-0 flex-1 resize-y rounded-md border border-line bg-surface px-2 py-1.5 text-sm outline-none focus:border-ink/50"
                        />
                        <button
                          type="button"
                          onClick={save}
                          className="rounded-md border border-line p-1.5 hover:bg-inset"
                          aria-label="Save edit"
                        >
                          <Check aria-hidden className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="rounded-md border border-line p-1.5 hover:bg-inset"
                          aria-label="Cancel edit"
                        >
                          <X aria-hidden className="size-4" />
                        </button>
                      </div>
                    ) : confirmed ? (
                      <div className="mt-1.5 space-y-1.5">
                        <p className="text-sm text-ink-2">
                          {edit ?? decodeDisplayText(f.value ?? "")}
                        </p>
                        {f.source_quote && (
                          <p className="font-mono text-xs leading-5 text-ink-3">
                            Source{f.span ? ` (${docLabel(f.span.doc)})` : ""}: “{f.source_quote}”
                          </p>
                        )}
                        {f.additional_quotes?.map((quote, idx) => {
                          const extraSpan = f.additional_spans?.[idx];
                          return (
                            <p key={idx} className="font-mono text-xs leading-5 text-ink-3">
                              Source{extraSpan ? ` (${docLabel(extraSpan.doc)})` : ""}: “{quote}”
                            </p>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-1.5 space-y-1">
                        <p className="text-sm italic text-ink-3">To be confirmed</p>
                        {edit && <p className="text-sm text-ink-2">Note: {edit}</p>}
                      </div>
                    )}

                    {clearedEdits[f.key] && (
                      <div className="mt-2 flex items-start justify-between gap-2 rounded-md border border-line bg-inset px-2 py-1 text-xs text-ink-2">
                        <span>
                          <span className="font-medium text-ink">Your earlier edit:</span>{" "}
                          {clearedEdits[f.key]}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDismissClearedEdit(f.key)}
                          className="shrink-0 rounded p-0.5 text-ink-3 hover:bg-surface hover:text-ink"
                          aria-label={`Dismiss earlier edit for ${f.label}`}
                        >
                          <X aria-hidden className="size-3.5" />
                        </button>
                      </div>
                    )}

                    {change && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md border border-status-info-border bg-status-info-bg px-2 py-1 text-xs">
                        <span className="font-medium text-status-info">{changeLabel(change)}</span>
                        <span className="font-mono text-status-error line-through">{changeBefore(change)}</span>
                        <ArrowRight aria-hidden className="size-3 text-ink-3" />
                        <span
                          className={
                            change.after_status === "Confirmed"
                              ? "font-mono text-status-success"
                              : change.after_status === "Unclear"
                                ? "font-mono text-status-warning"
                                : "font-mono text-status-error"
                          }
                        >
                          {changeAfter(change)}
                        </span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
