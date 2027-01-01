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
  sortQuestions,
  type ResultState,
} from "@/lib/format";

/** Print-only full brief, rendered regardless of the active tab. */
export default function PrintBrief({
  result,
  edits,
}: {
  result: ResultState;
  edits: Record<string, string>;
}) {
  const counts = countStatuses(result.findings);
  const changes = latestChanges(result.changes);
  const questions = sortQuestions(result.questions);

  return (
    <div id="print-brief" className="hidden bg-white text-[11pt] leading-relaxed text-[#111827] print:block">
      <h1 className="text-xl font-semibold text-[#111827]">BriefReady: {projectTypeLabel(result.projectType)} brief</h1>
      <p className="mt-1 text-sm text-[#4B5563]">
        {counts.Confirmed} confirmed · {counts.Unclear} unclear · {counts.Missing} missing ·{" "}
        {result.documents.length > 1 ? `${result.documents.length - 1} client repl${result.documents.length > 2 ? "ies" : "y"} reviewed` : "original request only"}
      </p>

      {CATEGORY_ORDER.map((category) => {
        const items = result.findings.filter((f) => f.category === category);
        if (items.length === 0) return null;
        return (
          <section key={category} className="mt-5 break-inside-avoid">
            <h2 className="border-b border-[#D1D5DB] pb-1 text-sm font-semibold uppercase tracking-wide text-[#111827]">
              {CATEGORY_LABEL[category]}
            </h2>
            <ul className="mt-2 space-y-2">
              {items.map((f) => {
                const edit = edits[f.key];
                const change = changes.get(f.key);
                return (
                  <li key={f.key} className="break-inside-avoid">
                    <div>
                      <strong>{decodeDisplayText(f.label)}</strong> [{f.status}]
                      {edit !== undefined && <em> (Edited by you)</em>}
                    </div>
                    {f.status === "Confirmed" ? (
                      <>
                        <div>{edit ?? decodeDisplayText(f.value ?? "")}</div>
                        {f.source_quote && (
                          <div className="font-mono text-[9pt] text-[#4B5563]">
                            Source{f.span ? ` (${docLabel(f.span.doc)})` : ""}: “{f.source_quote}”
                          </div>
                        )}
                        {f.additional_quotes?.map((quote, idx) => {
                          const extraSpan = f.additional_spans?.[idx];
                          return (
                            <div key={idx} className="font-mono text-[9pt] text-[#4B5563]">
                              Source{extraSpan ? ` (${docLabel(extraSpan.doc)})` : ""}: “{quote}”
                            </div>
                          );
                        })}
                      </>
                    ) : (
                      <>
                        <div className="italic text-[#4B5563]">To be confirmed</div>
                        {edit && <div>Note: {edit}</div>}
                      </>
                    )}
                    {change && (
                      <div className="font-mono text-[9pt]">
                        {changeLabel(change)}: {changeBefore(change)} -&gt; {changeAfter(change)}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {questions.length > 0 && (
        <section className="mt-6 break-inside-avoid">
          <h2 className="border-b border-[#D1D5DB] pb-1 text-sm font-semibold uppercase tracking-wide text-[#111827]">
            Open questions
          </h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {questions.map((q, i) => (
              <li key={`${q.key}-${i}`}>
                [{q.priority}] {decodeDisplayText(q.text)}
              </li>
            ))}
          </ol>
        </section>
      )}

      <p className="mt-6 text-[9pt] text-[#6B7280]">
        Verifier: {result.audit.quotes_matched}/{result.audit.total_claims} quotes matched,{" "}
        {result.audit.quotes_unmatched} unmatched, {result.audit.vague_downgrades} vague downgrades,{" "}
        {result.audit.unverified_downgrades} unverified downgrades (last {result.lastRun}).
      </p>
    </div>
  );
}
