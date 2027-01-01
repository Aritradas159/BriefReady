"use client";

import { Check, Copy, Mail, MessageCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { decodeDisplayText, questionsText, sortQuestions, type QuestionFormat } from "@/lib/format";
import type { Finding, Question } from "@/lib/types";

export default function QuestionsTab({
  questions,
  findings,
  format,
  onFormat,
  onCopy,
  copied,
}: {
  questions: Question[];
  findings: Finding[];
  format: QuestionFormat;
  onFormat: (format: QuestionFormat) => void;
  onCopy: () => void;
  copied: boolean;
}) {
  const labelByKey = new Map(findings.map((f) => [f.key, f.label]));
  const sorted = sortQuestions(questions);

  if (questions.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-sm text-ink-3">
        No open questions. Every required item is confirmed by the client text.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="space-y-2">
        {sorted.map((q, i) => (
          <li key={`${q.key}-${i}`} className="flex gap-3 rounded-lg border border-line bg-surface p-3">
            <span className="mt-0.5 text-xs tabular-nums text-ink-3">{i + 1}.</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink">{decodeDisplayText(q.text)}</p>
              <p className="mt-1 text-xs text-ink-3">
                {decodeDisplayText(labelByKey.get(q.key) ?? q.key)}
              </p>
            </div>
            <span
              className={cn(
                "h-fit shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium",
                q.priority === "High"
                  ? "bg-ink text-surface"
                  : "border border-line bg-inset text-ink-2",
              )}
            >
              {q.priority}
            </span>
          </li>
        ))}
      </ol>

      <div className="rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
          <div role="radiogroup" aria-label="Message format" className="flex rounded-lg border border-line bg-inset p-0.5">
            {(
              [
                { value: "whatsapp", label: "WhatsApp", Icon: MessageCircle },
                { value: "email", label: "Email", Icon: Mail },
              ] as const
            ).map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={format === value}
                onClick={() => onFormat(value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-ink",
                  format === value
                    ? "border-line bg-surface text-ink shadow-xs"
                    : "border-transparent text-ink-2 hover:text-ink",
                )}
              >
                <Icon aria-hidden className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs font-medium hover:bg-inset focus-visible:outline-2 focus-visible:outline-ink"
          >
            {copied ? (
              <Check aria-hidden className="size-3.5 text-status-success" />
            ) : (
              <Copy aria-hidden className="size-3.5" />
            )}
            {copied ? "Copied" : "Copy message"}
          </button>
        </div>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words bg-inset px-3 py-2.5 font-sans text-sm leading-6 text-ink-2">
          {questionsText(questions, format)}
        </pre>
      </div>
    </div>
  );
}
