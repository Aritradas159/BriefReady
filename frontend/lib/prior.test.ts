import assert from "node:assert/strict";
import test from "node:test";
import { toPriorClaims } from "./prior";
import {
  MAX_PRIOR_EXCERPT_CHARS,
  MAX_PRIOR_VALUE_CHARS,
  type Finding,
} from "./types";

test("toPriorClaims omits Missing findings and packs 5 replies of accumulated excerpts per key", () => {
  const findings: Finding[] = [
    {
      key: "primary_deliverable",
      category: "deliverable",
      label: "Primary deliverable",
      value: "Booking website",
      status: "Confirmed",
      source_quote: "booking website",
      span: { doc: 0, start: 7, end: 22 },
      vague_terms: [],
    },
    {
      key: "content_owner",
      category: "responsibility",
      label: "Content & copy ownership",
      value:
        "Priya provides text and photos; Meera approves design; Salon supplies portraits; Anita handles price list; Dev reviews invoices; Front desk uploads hours",
      status: "Confirmed",
      source_quote: "Our manager Priya will provide all text and photos.",
      span: { doc: 0, start: 29, end: 80 },
      vague_terms: [],
      additional_quotes: [
        "our owner Meera will approve the design before launch.",
        "the salon team will supply staff portraits by March.",
        "Anita handles the price list and service descriptions.",
        "our accountant Dev reviews the invoices each month.",
        "the front desk will upload weekly opening hours.",
      ],
      additional_spans: [
        { doc: 1, start: 13, end: 67 },
        { doc: 2, start: 13, end: 65 },
        { doc: 3, start: 15, end: 69 },
        { doc: 4, start: 14, end: 65 },
        { doc: 5, start: 14, end: 62 },
      ],
    },
    {
      key: "vague_modern",
      category: "constraint",
      label: 'Vague term: "modern"',
      value: '"modern" needs concrete acceptance criteria',
      status: "Unclear",
      source_quote: "modern",
      span: { doc: 0, start: 0, end: 6 },
      vague_terms: ["modern"],
    },
    {
      key: "budget",
      category: "constraint",
      label: "Budget",
      value: null,
      status: "Missing",
      source_quote: null,
      span: null,
      vague_terms: [],
    },
  ];

  const res = toPriorClaims(findings);
  assert.deepEqual(res.unsendable, []);
  assert.equal(res.claims.length, 3);
  assert.deepEqual(
    res.claims.map((c) => c.key),
    ["primary_deliverable", "content_owner", "vague_modern"],
  );

  const owner = res.claims[1];
  assert.equal(owner.doc, 0);
  assert.equal(owner.additional_quotes?.length, 5);
  assert.deepEqual(owner.additional_docs, [1, 2, 3, 4, 5]);
});

test("toPriorClaims never silently truncates findings that exceed backend limits", () => {
  const oversizedValue: Finding = {
    key: "core_features",
    category: "feature",
    label: "Core features",
    value: "x".repeat(MAX_PRIOR_VALUE_CHARS + 1),
    status: "Confirmed",
    source_quote: "online booking",
    span: { doc: 0, start: 0, end: 14 },
    vague_terms: [],
  };
  const oversizedQuote: Finding = {
    key: "design_constraints",
    category: "constraint",
    label: "Design constraints",
    value: "Clean layout",
    status: "Confirmed",
    source_quote: "q".repeat(MAX_PRIOR_EXCERPT_CHARS + 1),
    span: { doc: 0, start: 0, end: 10 },
    vague_terms: [],
  };

  const res = toPriorClaims([oversizedValue, oversizedQuote]);
  assert.equal(res.claims.length, 0);
  assert.deepEqual(res.unsendable, ["core_features", "design_constraints"]);
});

test("toPriorClaims preserves history_quotes and history_docs for resolved conflicts", () => {
  const resolved: Finding = {
    key: "core_features",
    category: "feature",
    label: "Core features",
    value: "appointment booking",
    status: "Confirmed",
    source_quote: "We only need appointment booking.",
    span: { doc: 2, start: 0, end: 33 },
    vague_terms: [],
    history_quotes: ["online payments", "We no longer need online payments."],
    history_spans: [
      { doc: 0, start: 0, end: 15 },
      { doc: 1, start: 0, end: 34 },
    ],
  };

  const res = toPriorClaims([resolved]);
  assert.deepEqual(res.unsendable, []);
  assert.equal(res.claims.length, 1);
  assert.deepEqual(res.claims[0].history_quotes, [
    "online payments",
    "We no longer need online payments.",
  ]);
  assert.deepEqual(res.claims[0].history_docs, [0, 1]);
});
