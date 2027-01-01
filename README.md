# BriefReady

**Turn one pasted vague client request into a source-grounded project brief.** Every requirement is deterministically verified against the client's exact words and labelled **Confirmed**, **Unclear**, or **Missing**—never silently assumed.

- **Live Frontend (Vercel):** `<TBD — fill in after Vercel deploy>`
- **Live Backend API (Railway):** `<TBD — fill in after Railway deploy>`
- **Health Check:** `<RAILWAY_URL>/api/health`

---

## 1. Architecture & Deterministic Verification Gate

BriefReady separates **LLM extraction** from **pure-Python verification**. No claim reaches the user as `Confirmed` unless the deterministic verifier proves its `source_quote` exists verbatim in the client's text.

```text
  Client Request (<= 6,000 chars)
                |
                v
  +-------------------------------------+
  | Groq Structured Output (JSON Schema)|  <untrusted_client_request>
  | openai/gpt-oss-120b -> 20b on 429   |  strict: true, reasoning_effort: low
  +-------------------------------------+
                |  raw LLMOutput (untrusted)
                v
  +-------------------------------------------------------------+
  | Pure-Python Verification Gate (backend/app/verifier.py)     |
  | 1. Quote match (case/whitespace/smart-quote) -> UTF-16 span |
  | 2. Unmatched/missing quote -> downgrade to Missing (null)   |
  | 3. Vague-only Confirmed quote -> downgrade to Unclear       |
  | 4. _scan_uncovered_vague_terms -> flag any missed vague word|
  | 5. Fill absent checklist keys as Missing + reconcile Qs     |
  +-------------------------------------------------------------+
                |
                v
  Verified Findings + Source Spans + Questions + Verifier Audit
```

**How `verifier.py` prevents silent assumptions:**
- **Quote grounding & UTF-16 spans:** Every `Confirmed` or `Unclear` claim must match a verbatim substring (ignoring case, whitespace, and smart quotes) and receives exact UTF-16 code-unit offsets (`Span(doc, start, end)`) for JavaScript string slicing, including multi-byte emoji.
- **Unverified downgrades:** Claims whose quote is missing or unfound are downgraded to `Missing` (`value=null`). Unverified non-checklist keys invented by the model are dropped from `findings` and `questions` while still logged in `audit`.
- **Vague-term scanning (`_scan_uncovered_vague_terms`):** Deterministically scans the client text for 12 whole-word vague terms (`modern`, `simple`, `ASAP`, `fast`, `quickly`, `quick`, `clean`, `tight`, `user-friendly`, `soon`, `affordable`, `scalable`). Any `Confirmed` quote containing only vague/filler words is downgraded to `Unclear`, and any vague term missed by the model is surfaced as an `Unclear` finding automatically.
- **Built-in "Test the gate" (`gate_test=true`):** Injects one synthetic ungrounded `Confirmed` claim before verification and displays its rejection inside the Verifier Audit drawer (never in `findings`).
- **Honest limitation:** A matched quote proves the exact words exist in the client's message and prevents fabricated facts, while the human reviewer still verifies semantic meaning and intent.
- **Known limitation:** when a reply replaces part of a multi-item requirement, BriefReady keeps both excerpts, marks it Unclear and asks for confirmation rather than guessing what to delete. Conflicts resolve only when the client explicitly restates the final requirement. A restatement such as 'we only need X' is treated as the complete requirement, so check the Changed history. Benchmarks were measured before later fixes.

---

## 2. Three Named Improvements Delivered (Final Round)

1. **Client-Reply Re-Review Loop (`POST /api/re-review`)**
   - Supports pasting up to 5 follow-up client replies (`documents[2..6]`).
   - Treats client-submitted `previous` claims as untrusted and re-verifies them against earlier documents; new claims must quote the newest reply verbatim; unverified claims never overwrite verified ones.
   - Tracks `resolved` and `changed` transitions (`old -> new`) per reply and preserves any superseded manual edits as a visible `"Your earlier edit"` note.
2. **Audience-Ready Export Kit & Scope Templates**
   - Dedicated required checklists for **Website**, **Web App**, and **Automation** across all 5 categories (`deliverable`, `feature`, `constraint`, `date`, `responsibility`).
   - Clarifying questions formatted for **WhatsApp** or **Email** (sorted High → Medium), **Copy Markdown**, **Copy Questions**, and **Print / PDF** (renders the full brief from any active tab).
3. **Hallucination Regression & 10-Case Unseen-Request Evaluation Suite**
   - 68 backend tests (`backend/tests/`), 13 frontend unit tests (`frontend/lib/*.test.ts`), 11/11 Playwright E2E suite (`scripts/e2e_test.py`), and a frozen 10-case unseen evaluation benchmark (`backend/tests/eval_suite.py`) surfaced in-app via the **Benchmarks** modal.

---

## 3. Raw Evaluation Results (10 Unseen Requests)

Run live (`cached=False`) on `2026-12-31T08:10:29Z` against `openai/gpt-oss-120b` (10/10 succeeded, 0 failed; cases and expected labels frozen and committed in `139c887` before the first live run). Full per-case breakdown: [`EVALUATION.md`](EVALUATION.md).

| Metric | Raw Count | Rate / Value |
| --- | --- | --- |
| Quote-Citation Match Rate | 41 / 45 | 91.1% |
| Unsupported Confirmations Caught (Verifier) | 4 | vague downgrades: 0 |
| Surviving Unverified Confirmations | 0 | must be 0 |
| Vague-Term Detection Recall | 23 / 23 | 100.0% |
| Control-Request Over-Flag Rate (3 clean controls) | 2 / 20 | 10.0% |
| Average Latency per Request | — | 1694 ms |

---

## 4. User Testing & Feedback Log

| Tester | Role / Context | Scenario Tested | Friction / Feedback Noted | UX Fix Applied |
| --- | --- | --- | --- | --- |
| | | | | |
| | | | | |
| | | | | |

---

## 5. Local Setup & Verification Commands

### Backend (`backend/`, Python 3.12+ pinned via `.python-version`)
```bash
cd backend
cp .env.example .env          # add your GROQ_API_KEY
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### Frontend (`frontend/`, Node.js 20+)
```bash
cd frontend
cp .env.example .env.local    # NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev
```

### Verification Commands
```bash
# 1. Backend unit & API tests (no Groq calls)
cd backend && python -m pytest -v

# 2. Live 10-case unseen evaluation suite (~30s spacing; writes EVALUATION.md & frontend/lib/eval_results.json)
cd backend && python -m tests.eval_suite

# 3. Frontend lint & production build
cd frontend && npm run lint && npm run build

# 4. End-to-end Playwright suite (starts backend + production frontend automatically; requires built frontend & Playwright Chromium)
python scripts/e2e_test.py
```

---

## 6. Submission Integrity & Disclosures

- **Open-Source Stack:** FastAPI, Pydantic v2, Uvicorn, HTTPX, pytest (backend); Next.js App Router, React, TypeScript, Tailwind CSS, lucide-react (frontend). No database and no paid/third-party integrations beyond free Groq and Railway/Vercel hosting.
- **Model & API Usage:** Groq Chat Completions API with `openai/gpt-oss-120b` (`strict: true` JSON Schema, `reasoning_effort: low`, `max_completion_tokens: 2500`) and automatic single fallback to `openai/gpt-oss-20b` on HTTP 429.
- **AI Coding Assistance Disclosure:** AI coding assistants were used during implementation, auditing, and test generation; all architecture decisions, verification invariants, live Groq evaluation runs, and final code reviews were directed and verified by the author.
- **Privacy & Storage:** The backend is stateless and never logs or stores client text or API keys. On the frontend, drafts and the latest session state are kept locally in browser `localStorage` (`briefready:v1`) until the user clicks **Reset**.
- **Individual Contributions:**
  - **Aritra Das:** Complete full-stack engineering for the final round (FastAPI backend, pure-Python verification gate, Groq structured-output integration, Next.js frontend, security audit hardening, 10-case unseen evaluation suite, and Playwright E2E suite).
  - **Vaishnavi Sriram:** `<Placeholder — Round 1 contribution>`
