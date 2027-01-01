# BriefReady

**Source-Grounded Project Brief Review Workspace** — *MeetAndHack 2026–27 Final Round (Team Codexa)*

> **LLM proposes. Deterministic Python verifies.**
> Turns one vague client request into a structured project brief where every requirement is **Confirmed**, **Unclear**, or **Missing**—anchored to verbatim spans from the source text.

---

## Live Links

| Resource | URL |
| --- | --- |
| **Live Web App (Vercel)** | https://briefready-codexa.vercel.app/ |
| **Backend API Health (Railway)** | https://briefready-production-85779167.up.railway.app/api/health |
| **Final Pitch Deck (PDF)** | https://drive.google.com/file/d/1CGd33uRUwrSGmiBAChysav-_QSHwtVY5/view |
| **GitHub Repository** | https://github.com/Aritradas159/BriefReady |

---

## The Problem

Standard LLM wrappers turn vague client messages (e.g., *"Build a modern website quickly"*) into invented scope—fabricating page counts, budgets, and deadlines and presenting them as fact.

**BriefReady** refuses to invent scope:
- Anchors every **Confirmed** detail to an exact verbatim quote in the client's text.
- Flags ambiguous phrasing (e.g., *"modern"*, *"quickly"*, *"scalable"*) as **Unclear**.
- Marks unstated essentials (budget, features, ownership) as **Missing / To be confirmed** and generates ready-to-send client follow-up questions.

---

## Key Features

- **Two-Way Source Highlighting:** Click any finding or inline highlight to jump to its exact match. UTF-16 span indexing keeps emojis and smart quotes aligned.
- **4 One-Click Judge Presets:** `Official Anchor`, `Salon Booking`, `SaaS / Automation`, and `Clean Control`.
- **Verifier Audit + "Test the gate":** Inspect matched, unmatched, and downgraded quotes—or inject a fabricated claim live and watch deterministic Python reject it.
- **Client-Reply Re-Review Loop (`/api/re-review`):** Paste up to 5 follow-up client replies to resolve open gaps with deterministic conflict resolution, history excerpts, and preserved manual edits (*"Your earlier edit"*).
- **Project-Specific Checklists & Export Kit:**
  - Tailored checklists for **Website** (6 checks), **Web App** (7 checks), and **Automation** (7 checks).
  - **WhatsApp / Email** question formatter toggle, one-click **Copy Markdown**, and clean white **Print / PDF** (`@media print`) from any tab.
- **Accessible 4-Theme Light/Dark UI:** Midnight Violet, Executive Blue, Emerald Professional, and Warm Minimal—each with persistent Light and Dark modes, contrast `>= 4.5:1` across all 8 combinations, keyboard navigation, modal focus traps, and non-color-only status badges.

---

## Architecture & Verification Gate

1. **Next.js UI (Vercel):** App Router, TypeScript, Tailwind CSS. Local browser drafts only (`No server DB • Local draft`).
2. **FastAPI + Prompt Isolation (Railway):** Pydantic validation, `<untrusted_client_request>` and `<untrusted_prior_claims>` prompt isolation, 6,000-character cap, and per-IP + global sliding-window rate limits (`TRUST_PROXY_HEADERS` gated).
3. **Groq Strict JSON:** JSON Schema on `openai/gpt-oss-120b` with automatic `429` fallback to `openai/gpt-oss-20b`.
4. **Deterministic Python Gate (`backend/verifier.py`):**
   - **Rule 1 — No Verified Quote:** Any `Confirmed` claim with a missing or unmatched quote is downgraded to `Missing / To be confirmed`.
   - **Rule 2 — Vague-Only Quote:** A quote with no concrete content beyond vague terms cannot confirm and is downgraded to `Unclear` (fallback scanner covers 12 vague terms).

*Honest caveat: a verified quote proves the exact words exist in the source; the human still confirms business intent.*

---

## Live Evaluation (10 Unseen Requests)

Evaluated live (`cached=False`) on `openai/gpt-oss-120b` on 31 Dec 2026 across 7 messy requests + 3 clean controls (cases frozen at commit `139c887`; full details in `EVALUATION.md` and the in-app **Benchmarks** modal).

| Metric | Raw Count | Result |
| --- | --- | --- |
| Cases completed | 10 / 10 | **0 failed** |
| Quote-citation match rate | 41 / 45 | **91.1%** |
| Unsupported confirmations caught / surviving | 4 caught | **0 surviving** |
| Vague-term detection recall | 23 / 23 | **100.0%** |
| Control over-flag rate (Website 0/6, Web App 2/7, Automation 0/7) | 2 / 20 | **10.0%** |
| Average latency per request | 10 runs | **1,694 ms** |

---

## Automated Verification

| Suite | Result | Details |
| --- | --- | --- |
| Backend `pytest` | **68 / 68 passed** | Verifier rules, conflict resolution, API bounds, rate limits |
| Frontend unit tests | **15 / 15 passed** | `format.test.ts`, `prior.test.ts`, `storage.test.ts`, `theme.test.ts` |
| Frontend ESLint & Next.js build | **PASS** | `0` ESLint errors, `0` build errors |
| Playwright E2E (`scripts/e2e_test.py`) | **11 / 11 passed** | `0` console errors, `0` page errors |

---

## Testing & Iteration Log

| Tester | Scenario Tested | Feedback Spotted | Fix Shipped |
| --- | --- | --- | --- |
| **Vaishnavi (team)** | Salon Booking preset, Brief & Checklist tab, and Print/PDF export | Checked whether gaps stayed separate from confirmed facts in exports | Verified `"To be confirmed"` markers, checklist coverage, and clean white Print/PDF |
| **Aritra (team)** | Formatted Markdown client replies and Verifier Audit gate | Caught `0/6` quote-match failure on formatted replies; tested fabricated-claim rejection | Fixed formatted-reply quote matching (`f78cca9`); verified `"Test the gate"` downgrades deterministically |

---

## Local Development

### Backend
```bash
cd backend
pip install -r requirements.txt
# Set GROQ_API_KEY in your environment or a local .env file (never commit .env)
uvicorn main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
# Set NEXT_PUBLIC_API_URL=http://localhost:8000 in .env.local
npm run dev
```

---

## Team Codexa — Contributions & Disclosures

- **Aritra Das:** Backend, verification engine, integration, evals & deployment
- **Vaishnavi Sriram:** Frontend UI, pitch deck (PPT/PDF) & Round 1 proposal

**Disclosures:** Uses Groq API (`openai/gpt-oss-120b` with `openai/gpt-oss-20b` fallback) and an open-source stack (Next.js, TypeScript, Tailwind CSS, FastAPI, Pydantic). AI coding assistance was used during development. Zero third-party SaaS integrations; no server-side database or storage of client text.
