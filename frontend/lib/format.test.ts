import assert from "node:assert/strict";
import test from "node:test";
import {
  briefMarkdown,
  changeAfter,
  changeBefore,
  decodeDisplayText,
  questionsText,
  type ResultState,
} from "./format";

test("decodes hex numeric entities such as &#x33;1 and &#x63;lient", () => {
  assert.equal(decodeDisplayText("&#x33;1 January 2027"), "31 January 2027");
  assert.equal(decodeDisplayText("&#x63;lient will provide logo"), "client will provide logo");
  assert.equal(decodeDisplayText("Budget &#x20B9;50,000"), "Budget ₹50,000");
});

test("decodes decimal and common named HTML entities", () => {
  assert.equal(decodeDisplayText("Client&#39;s site &amp; CMS"), "Client's site & CMS");
  assert.equal(decodeDisplayText("&#8377;50,000 &mdash; fixed"), "₹50,000 — fixed");
  assert.equal(decodeDisplayText("&ldquo;Modern&rdquo; &amp; &quot;clean&quot;"), '“Modern” & "clean"');
});

test("never double-decodes nested entities", () => {
  assert.equal(decodeDisplayText("&amp;#x33;1"), "&#x33;1");
  assert.equal(decodeDisplayText("&amp;#x63;lient"), "&#x63;lient");
  assert.equal(decodeDisplayText("&amp;lt;script&amp;gt;"), "&lt;script&gt;");
});

test("leaves control, surrogate, out-of-range, and unknown entities untouched", () => {
  assert.equal(decodeDisplayText("a&#x00;b"), "a&#x00;b");
  assert.equal(decodeDisplayText("a&#x1f;b"), "a&#x1f;b");
  assert.equal(decodeDisplayText("a&#x7f;b"), "a&#x7f;b");
  assert.equal(decodeDisplayText("a&#xD800;b"), "a&#xD800;b");
  assert.equal(decodeDisplayText("a&#x110000;b"), "a&#x110000;b");
  assert.equal(decodeDisplayText("&unknownentity;"), "&unknownentity;");
});

test("briefMarkdown and questionsText decode entities without mutating underlying claims", () => {
  const result: ResultState = {
    projectType: "website",
    documents: ["Build a website", "Launch by 31 January 2027. Client will provide logo."],
    findings: [
      {
        key: "launch_date",
        category: "date",
        label: "Target launch date",
        value: "&#x33;1 January 2027",
        status: "Confirmed",
        source_quote: "Launch by 31 January 2027.",
        span: { doc: 1, start: 0, end: 26 },
        vague_terms: [],
      },
      {
        key: "content_owner",
        category: "responsibility",
        label: "Content ownership",
        value: "&#x63;lient will provide logo",
        status: "Confirmed",
        source_quote: "Client will provide logo.",
        span: { doc: 1, start: 27, end: 52 },
        vague_terms: [],
      },
    ],
    questions: [
      {
        key: "budget",
        text: "What is the &#x63;lient&#39;s approved budget?",
        priority: "High",
      },
    ],
    audit: {
      total_claims: 2,
      quotes_matched: 2,
      quotes_unmatched: 0,
      vague_downgrades: 0,
      unverified_downgrades: 0,
      entries: [],
    },
    cached: false,
    changes: [
      {
        key: "launch_date",
        before_status: "Missing",
        before_value: null,
        after_status: "Confirmed",
        after_value: "&#x33;1 January 2027",
        kind: "resolved",
        doc: 1,
      },
    ],
    lastRun: "re-review",
  };

  const md = briefMarkdown(result, {});
  assert.match(md, /Target launch date\*\* \(Confirmed\): 31 January 2027/);
  assert.match(md, /Content ownership\*\* \(Confirmed\): client will provide logo/);
  assert.match(md, /Resolved in Reply 1: Missing -> 31 January 2027/);
  assert.match(md, /What is the client's approved budget\?/);

  const wa = questionsText(result.questions, "whatsapp");
  assert.match(wa, /What is the client's approved budget\?/);

  assert.equal(changeBefore(result.changes[0]), "Missing");
  assert.equal(changeAfter(result.changes[0]), "31 January 2027");

  // Underlying verified claim values remain completely unmutated.
  assert.equal(result.findings[0].value, "&#x33;1 January 2027");
  assert.equal(result.findings[1].value, "&#x63;lient will provide logo");
});

test("briefMarkdown includes additional verified source excerpts when present", () => {
  const result: ResultState = {
    projectType: "website",
    documents: [
      "Clients can book appointments online. Opening soon. We want customers to see our services and contact us easily.",
    ],
    findings: [
      {
        key: "core_features",
        category: "feature",
        label: "Core features",
        value: "Book appointments online; View services, Contact form",
        status: "Confirmed",
        source_quote: "book appointments online",
        span: { doc: 0, start: 12, end: 36 },
        vague_terms: [],
        additional_quotes: ["We want customers to see our services and contact us easily."],
        additional_spans: [{ doc: 0, start: 52, end: 112 }],
      },
    ],
    questions: [],
    audit: {
      total_claims: 2,
      quotes_matched: 2,
      quotes_unmatched: 0,
      vague_downgrades: 0,
      unverified_downgrades: 0,
      entries: [],
    },
    cached: false,
    changes: [],
    lastRun: "analyze",
  };

  const md = briefMarkdown(result, {});
  assert.match(md, /Source \(Original request\): "book appointments online"/);
  assert.match(
    md,
    /Additional source \(Original request\): "We want customers to see our services and contact us easily\."/,
  );
});

test("briefMarkdown orders High priority questions before Medium to match UI and Print/PDF", () => {
  const result: ResultState = {
    projectType: "website",
    documents: ["Need a website"],
    findings: [],
    questions: [
      { key: "content_owner", text: "Who provides copy?", priority: "Medium" },
      { key: "budget", text: "What is your budget?", priority: "High" },
    ],
    audit: {
      total_claims: 0,
      quotes_matched: 0,
      quotes_unmatched: 0,
      vague_downgrades: 0,
      unverified_downgrades: 0,
      entries: [],
    },
    cached: false,
    changes: [],
    lastRun: "analyze",
  };

  const md = briefMarkdown(result, {});
  const highPos = md.indexOf("1. [High] What is your budget?");
  const medPos = md.indexOf("2. [Medium] Who provides copy?");
  assert.ok(highPos > -1 && medPos > highPos);
});

test("briefMarkdown excludes superseded history_quotes from active brief output", () => {
  const result: ResultState = {
    projectType: "website",
    documents: [
      "Need online payments and appointment booking.",
      "We no longer need online payments.",
      "To clarify, remove online payments completely. We only need appointment booking.",
    ],
    findings: [
      {
        key: "core_features",
        category: "feature",
        label: "Core features",
        value: "appointment booking",
        status: "Confirmed",
        source_quote:
          "To clarify, remove online payments completely. We only need appointment booking.",
        span: { doc: 2, start: 0, end: 80 },
        vague_terms: [],
        additional_quotes: [],
        additional_spans: [],
        history_quotes: [
          "online payments and appointment booking",
          "We no longer need online payments.",
        ],
        history_spans: [
          { doc: 0, start: 5, end: 44 },
          { doc: 1, start: 0, end: 34 },
        ],
      },
    ],
    questions: [],
    audit: {
      total_claims: 1,
      quotes_matched: 1,
      quotes_unmatched: 0,
      vague_downgrades: 0,
      unverified_downgrades: 0,
      entries: [],
    },
    cached: false,
    changes: [
      {
        key: "core_features",
        before_status: "Unclear",
        before_value: "Conflict requires review: Online payments vs. No online payments",
        after_status: "Confirmed",
        after_value: "appointment booking",
        kind: "changed",
        doc: 2,
      },
    ],
    lastRun: "re-review",
  };

  const md = briefMarkdown(result, {});
  assert.match(md, /\*\*Core features\*\* \(Confirmed\): appointment booking/);
  assert.match(md, /Source \(Reply 2\): "To clarify, remove online payments completely\. We only need appointment booking\."/);
  assert.doesNotMatch(md, /Additional source/);
  assert.doesNotMatch(md, /Source \(Original request\)/);
  assert.doesNotMatch(md, /Source \(Reply 1\)/);
});
