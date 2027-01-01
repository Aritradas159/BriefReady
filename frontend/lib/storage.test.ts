import assert from "node:assert/strict";
import test from "node:test";
import { isValidResult } from "./storage";

function validSample() {
  return {
    projectType: "website",
    documents: ["Need a website", "Budget is $5,000"],
    findings: [
      {
        key: "budget",
        category: "constraint",
        label: "Budget",
        value: "$5,000",
        status: "Confirmed",
        source_quote: "Budget is $5,000",
        span: { doc: 1, start: 0, end: 16 },
        vague_terms: [],
      },
    ],
    questions: [{ key: "launch_date", text: "When should it launch?", priority: "High" }],
    audit: {
      total_claims: 1,
      quotes_matched: 1,
      quotes_unmatched: 0,
      vague_downgrades: 0,
      unverified_downgrades: 0,
      entries: [
        {
          raw: {
            key: "budget",
            category: "constraint",
            label: "Budget",
            value: "$5,000",
            status: "Confirmed",
            source_quote: "Budget is $5,000",
          },
          final_status: "Confirmed",
          reason: null,
        },
      ],
    },
    cached: false,
    changes: [
      {
        key: "budget",
        before_status: "Missing",
        before_value: null,
        after_status: "Confirmed",
        after_value: "$5,000",
        kind: "resolved",
        doc: 1,
      },
    ],
    lastRun: "re-review",
  };
}

test("isValidResult accepts a well-formed persisted ResultState", () => {
  assert.equal(isValidResult(validSample()), true);
});

test("isValidResult rejects malformed findings, out-of-bounds spans, empty documents, and bad audit entries", () => {
  // Missing vague_terms on a finding would crash FindingsTab on hydration
  const missingVague = validSample();
  delete (missingVague.findings[0] as Record<string, unknown>).vague_terms;
  assert.equal(isValidResult(missingVague), false);

  // Out-of-bounds span doc index
  const badSpanDoc = validSample();
  badSpanDoc.findings[0].span.doc = 5;
  assert.equal(isValidResult(badSpanDoc), false);

  // Inverted span bounds
  const invertedSpan = validSample();
  invertedSpan.findings[0].span = { doc: 1, start: 10, end: 5 };
  assert.equal(isValidResult(invertedSpan), false);

  // Empty documents array
  const emptyDocs = validSample();
  emptyDocs.documents = [];
  assert.equal(isValidResult(emptyDocs), false);

  // Malformed audit entry missing raw claim
  const badAudit = validSample();
  (badAudit.audit as Record<string, unknown>).entries = [{ final_status: "Confirmed", reason: null }];
  assert.equal(isValidResult(badAudit), false);

  // Malformed change doc index (0 is not a reply)
  const badChange = validSample();
  badChange.changes[0].doc = 0;
  assert.equal(isValidResult(badChange), false);
});
