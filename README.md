# BriefReady

**Source-Grounded Project Brief Review Workspace** — *MeetAndHack 2026–27 Final Round · Team Codexa*

> **LLM proposes. Deterministic Python verifies.**

BriefReady transforms vague client requests into structured, evidence-backed project briefs. Every requirement is classified as **Confirmed**, **Unclear**, or **Missing**, with confirmed claims anchored to verbatim spans from the original source text.

<p align="center">
  <a href="https://briefready-codexa.vercel.app/">
    <img src="https://img.shields.io/badge/Live%20Demo-Try%20BriefReady-7C5CFC?style=for-the-badge" alt="Live Demo">
  </a>
  <a href="https://github.com/Aritradas159/BriefReady">
    <img src="https://img.shields.io/badge/Source%20Code-GitHub-181717?style=for-the-badge&logo=github" alt="GitHub">
  </a>
  <a href="https://drive.google.com/file/d/1CGd33uRUwrSGmiBAChysav-_QSHwtVY5/view">
    <img src="https://img.shields.io/badge/Pitch%20Deck-PDF-EA4335?style=for-the-badge&logo=googledrive&logoColor=white" alt="Pitch Deck">
  </a>
</p>

---

## Live Links

| Resource | URL |
| --- | --- |
| **Live Web App** | [briefready-codexa.vercel.app](https://briefready-codexa.vercel.app/) |
| **Backend API Health** | [Railway API](https://briefready-production-85779167.up.railway.app/api/health) |
| **Final Pitch Deck** | [View PDF](https://drive.google.com/file/d/1CGd33uRUwrSGmiBAChysav-_QSHwtVY5/view) |
| **GitHub Repository** | [Aritradas159/BriefReady](https://github.com/Aritradas159/BriefReady) |

## Product Preview

<p align="center">
  <img src="docs/assets/briefready-overview.png" alt="BriefReady workspace showing client messages, vague requirements, and evidence-backed findings" width="100%">
</p>

*BriefReady's split-pane workspace: original client messages and follow-up replies on the left, with structured findings and evidence on the right.*

---

## The Problem

Client requirements rarely arrive as complete specifications.

They arrive through emails, WhatsApp messages, informal conversations, and successive revisions. Important details are missing, vague language creates uncertainty, and new instructions can contradict earlier decisions.

Standard LLM wrappers can turn vague messages such as *"Build a modern website quickly"* into fabricated scope—making up page counts, budgets, deadlines, or technical requirements and presenting them as facts.

**BriefReady refuses to invent scope.**

- Anchors every **Confirmed** detail to an exact, verbatim quote in the client's text.
- Flags ambiguous phrasing such as *"modern"*, *"quickly"*, and *"scalable"* as **Unclear**.
- Marks unstated essentials such as budget, features, deadlines, and ownership as **Missing / To be confirmed**.
- Generates prioritized, ready-to-send client follow-up questions.
- Tracks changes across successive client replies without silently discarding earlier evidence.

---

## Key Features

### 1. Evidence-Backed Requirement Extraction

Every extracted requirement is associated with source evidence. Claims without verified supporting quotes cannot remain Confirmed.

### 2. Three-State Verification

| Status | Meaning |
| --- | --- |
| <span style="color:green">Confirmed</span> | Supported by verified source evidence |
| <span style="color:orange">Unclear</span> | Ambiguous, vague, or conflicting information |
| <span style="color:red">Missing</span> | Information not supplied by the client |

### 3. Two-Way Source Highlighting

Click any finding or inline highlight to jump to its exact source match. UTF-16 span indexing keeps emojis, smart quotes, and other Unicode characters aligned.

### 4. Four One-Click Judge Presets

- `Official Anchor`
- `Salon Booking`
- `SaaS / Automation`
- `Clean Control`

### 5. Verifier Audit and "Test the Gate"

Inspect matched, unmatched, and downgraded quotes. Inject a fabricated claim during the demonstration and observe the deterministic Python verifier reject unsupported confirmation.

### 6. Client-Reply Re-Review Loop

The `/api/re-review` workflow supports up to five follow-up client replies.

It can:
- Resolve previously missing information.
- Incorporate additional requirements.
- Detect contradictory instructions.
- Replace scalar requirements such as budget or launch date.
- Resolve conflicts when the client explicitly restates the final requirement.
- Preserve superseded evidence in a separate history.
- Preserve manual edits marked as *"Your earlier edit"*.

### 7. Project-Specific Checklists and Export Kit

- Website checklist: 6 checks.
- Web App checklist: 7 checks.
- Automation checklist: 7 checks.
- WhatsApp / Email question-formatting toggle.
- One-click Copy Markdown.
- Clean white Print / PDF output using `@media print`.
- Exports available from the project workspace.

### 8. Accessible Multi-Theme Interface

Four themes, each with persistent Light and Dark modes:

- Midnight Violet
- Executive Blue
- Emerald Professional
- Warm Minimal

The theme system includes contrast checks across all eight theme/mode combinations, keyboard-accessible controls, and status indicators that do not rely on colour alone.

---

## Architecture & Verification Gate

BriefReady separates probabilistic language-model extraction from deterministic evidence verification.

```text
                 CLIENT REQUEST
                       |
                       v
              Next.js Frontend
                       |
                       v
                  FastAPI API
                       |
                       v
                  Groq LLM API
                       |
                       v
              Structured Extraction
                       |
                       v
             Deterministic Python
                  Verifier
                       |
             +---------+---------+
             |         |         |
             v         v         v
          Confirmed  Unclear   Missing
             |         |         |
             +---------+---------+
                       |
                       v
                Project Brief
                 + Questions
                 + Audit History
                 + Exports
```

### 1. Frontend — Vercel

- Next.js App Router
- React and TypeScript
- Tailwind CSS
- Browser-local draft storage
- No server-side database for client drafts

### 2. Backend — Railway

- Python and FastAPI
- Pydantic request and response validation
- Prompt isolation using `<untrusted_client_request>` and `<untrusted_prior_claims>`
- 6,000-character request cap
- Per-IP and global sliding-window rate limits
- Proxy-header trust controlled through `TRUST_PROXY_HEADERS`

### 3. LLM Inference — Groq

- Strict JSON Schema structured output.
- Primary model: `openai/gpt-oss-120b`
- Automatic HTTP 429 fallback: `openai/gpt-oss-20b`

### 4. Deterministic Python Verification

Implemented in `backend/verifier.py`.

**Rule 1 — No Verified Quote**

Any Confirmed claim with a missing or unmatched source quote is downgraded to Missing / To be confirmed.

**Rule 2 — Vague-Only Quote**

A quote containing no concrete information beyond vague terms cannot confirm a requirement. It is downgraded to Unclear. A fallback scanner covers 12 vague terms.

**Rule 3 — Conservative Conflict Handling**

Contradictory requirements are not silently merged or arbitrarily resolved. A conflict remains Unclear until the client explicitly restates the final requirement.

**Rule 4 — Evidence Preservation**

Superseded excerpts are retained separately from active evidence so that changes remain auditable without contaminating the current project brief.

> **Important:** A verified quote proves that the exact words exist in the source. It does not independently prove the client's intended business meaning. Human review remains essential.

---

## Live Evaluation — Frozen 10-Case Benchmark

The benchmark was executed live on 31 December 2026 using `openai/gpt-oss-120b`, with `cached=False`.

The evaluation suite contains seven messy client requests and three clean controls. Cases were frozen at commit `139c887`.

Full details are available in `EVALUATION.md` and the in-app **Benchmarks** modal.

| Metric | Raw Count | Result |
| --- | --- | --- |
| Cases completed | 10 / 10 | **0 failed** |
| Quote-citation match rate | 41 / 45 | **91.1%** |
| Unsupported confirmations caught | 4 | **4 caught** |
| Unsupported confirmations surviving | 0 | **0 surviving** |
| Vague-term detection recall | 23 / 23 | **100.0%** |
| Control over-flag rate | 2 / 20 | **10.0%** |
| Average latency per request | 10 runs | **1,694 ms** |

**Benchmark caveat:** These measurements were taken before subsequent verifier, conflict-resolution, and frontend improvements. They should not be interpreted as a fresh evaluation of the final code revision.

---

## Automated Verification

The final merged `main` branch passed the following regression checks:

| Suite | Result | Details |
| --- | --- | --- |
| Backend `pytest` | **68 / 68 passed** | Verifier rules, conflict resolution, API bounds, rate limits |
| Frontend unit tests | **15 / 15 passed** | Formatting, prior claims, storage, and theme tests |
| Frontend ESLint | **PASS** | 0 errors, 0 warnings |
| Next.js production build | **PASS** | 0 build errors |
| Playwright E2E | **11 / 11 passed** | 0 console errors, 0 page errors |

### Testing and Iteration Log

| Tester | Scenario Tested | Feedback Spotted | Fix Shipped |
| --- | --- | --- | --- |
| **Vaishnavi (team)** | Salon Booking preset, Brief & Checklist tab, Print/PDF export | Checked whether gaps stayed separate from confirmed facts in exports | Verified "To be confirmed" markers, checklist coverage, and clean white Print/PDF |
| **Aritra (team)** | Formatted Markdown client replies and Verifier Audit gate | Caught 0/6 quote-match failure on formatted replies; tested fabricated-claim rejection | Fixed formatted-reply quote matching (`f78cca9`); verified "Test the gate" downgrades deterministically |

---

## Security & Privacy

- Groq API credentials remain server-side and are not intended to be exposed in the browser.
- Client text is processed without server-side database persistence.
- Drafts are stored locally in the user's browser.
- Pydantic validates incoming structured requests.
- Prompt-injection isolation separates untrusted client content from system instructions.
- Rate limiting protects API endpoints.
- Extracted claims are checked against source documents before being treated as verified.
- Request validation errors avoid returning raw client input.

**Privacy boundary:** Client text is transmitted to Groq for inference. Do not paste credentials, confidential client information, or sensitive personal data into the application.

---

## Engineering Decisions

| Decision | Reason |
| --- | --- |
| LLM for extraction | Handles unstructured client language and varied phrasing |
| Deterministic verifier | Prevents unsupported claims from remaining Confirmed |
| Exact source spans | Makes findings traceable and auditable |
| Three-state classification | Keeps uncertainty visible instead of hiding it |
| Conservative conflict resolution | Avoids guessing what a client intended to replace |
| Separate evidence history | Preserves superseded requirements without treating them as active |
| Local browser drafts | Avoids server-side persistence of project drafts |
| Frozen evaluation suite | Keeps benchmark cases stable during later improvements |

---

## Known Limitations

- Conflict resolution requires an explicit final restatement. Unconventional phrasings may conservatively remain Unclear and require human confirmation.
- A restatement such as *"we only need X"* is treated as the complete requirement, so check the Changed history.
- Partial replacement of a multi-item requirement may remain Unclear rather than guessing which item should be removed.
- Exact quote matching establishes textual evidence, not necessarily the client's intended business meaning.
- Benchmark measurements predate later improvements and do not represent a fresh final-revision evaluation.
- The application is designed as a requirements review workspace, not a replacement for human approval or a complete project-management platform.

---

## Local Development

### Prerequisites

- Python
- Node.js and npm
- A Groq API key

### Backend

```bash
cd backend
pip install -r requirements.txt

# Set GROQ_API_KEY in your environment
# or use a local .env file (never commit .env)

uvicorn main:app --reload --port 8000
```

### Frontend

```bash
cd frontend
npm install

# Configure NEXT_PUBLIC_API_URL=http://localhost:8000
# in .env.local

npm run dev
```

The frontend connects to the backend through `NEXT_PUBLIC_API_URL`. Keep API credentials on the backend and never expose them through public frontend environment variables.

---

## Project Status

- [x] Core requirements extraction
- [x] Deterministic evidence verification
- [x] Confirmed / Unclear / Missing classification
- [x] Multi-reply re-review
- [x] Conflict detection and explicit resolution
- [x] Superseded evidence history
- [x] Project-specific checklists
- [x] Markdown and Print/PDF exports
- [x] Multi-theme Light/Dark interface
- [x] Frozen evaluation benchmark
- [x] Automated regression testing
- [x] Production deployment

---

## Team Codexa — Contributions & Disclosures

### Team Members

- **Aritra Das:** Backend, verification engine, integration, evaluation, and deployment.
- **Vaishnavi Sriram:** Frontend UI, pitch deck (PPT/PDF), and Round 1 proposal.

### Technology & AI Disclosures

- Uses Groq API with `openai/gpt-oss-120b` and `openai/gpt-oss-20b` fallback.
- Built using an open-source technology stack including Next.js, React, TypeScript, Tailwind CSS, FastAPI, and Pydantic.
- AI coding assistance was used during development.
- Zero third-party SaaS integrations.
- No server-side database or persistence of client text.

---

## Repository

**GitHub:** [Aritradas159/BriefReady](https://github.com/Aritradas159/BriefReady)

**Live application:** [Try BriefReady](https://briefready-codexa.vercel.app/)

*Built by Team Codexa for MeetAndHack 2026–27.*
