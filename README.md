# BriefReady

**Turn a vague client request into a brief you can quote from. No quote, no confirmation.**

Paste a project request exactly as the client sent it. BriefReady returns:

- **Review**: every point labelled **Confirmed**, **Unclear** or **Missing**. Each Confirmed point carries the exact quote it came from, highlighted in the original request.
- **Vague-term flags**: words like *modern, simple, ASAP, quickly, cheap, user-friendly, like Swiggy* are flagged, with why each is ambiguous.
- **Draft brief**: built only from Confirmed items. Every unresolved field reads **To be confirmed**.
- **Deliverables checklist**: confirmed deliverables plus TBC items.
- **Client questions**: prioritised (Must ask / Should ask / Nice to know), with one-click **Copy for WhatsApp** or **Copy as email**.

Everything is editable: relabel items, change categories, add or delete items, then click **Update brief, checklist & questions**. Copy the brief as Markdown, download a `.md` file, or print / save as PDF. Briefs autosave to local history in the browser.

## Round 3: the three improvements promised at Round 2

| Promised at Round 2 | Delivered | Where to see it |
|---|---|---|
| **1. Clarification loop**: paste the client's reply and the brief updates itself | `applyReply()` runs the reply through the same rules engine. Every new quote is verified against the **reply** text. Missing / Unclear items the reply answers move to Confirmed and their questions drop away. A **What changed** panel lists every move with the reply quote. | Client questions tab → "Client replied? Paste it here" |
| **2. Brief versions and scope diff** | Every analyse, edit and applied reply saves a version (cap 20, v1 always kept). Compare any two versions: added, removed and relabelled items per category, plus a "Scope grew: +1 page, +1 feature, budget changed" line and the clarity delta. Restore any version. | Versions tab |
| **3. Clarity score, "Safe to quote?" badge and client-ready PDF** | Score = Confirmed fields out of 13. **Safe to quote** needs ≥ 85% with scope, budget and deadline Confirmed and none still Unclear; 60–84% = Quote with caveats; below 60 = Not safe. The badge names the blockers. Hedges ("around 5 pages", "about 40k") are flagged Unclear. Print gives a client PDF: header, date, version, score, confirmed brief, TBC list, questions, replies and sign-off lines. | Badge above the tabs · Print / Save PDF |

Other Round 3 fixes: reload keeps the current brief; Print no longer wipes the view; History has one row per request; double-clicking Analyse is ignored and stale responses are dropped; "We have a logo" now counts for Design; related tech ("Hosting on our GoDaddy domain") is one item, not three; Markdown export no longer repeats labels.

See [TESTING.md](TESTING.md) and [ROADMAP.md](ROADMAP.md).

## How it works

```
Paste request → POST /api/analyze
  1. Rules engine   13-field brief checklist (type, goal, users, pages, features, content,
                    design, platforms, deadline, budget, tech/hosting, acceptance, support)
                    + a vague-term lexicon, date/money/page-count detection
  2. AI pass        (optional) any OpenAI-compatible model returns extra items as JSON,
                    validated with Zod
  3. Quote verifier every AI quote must exist in the request (case/whitespace tolerant only);
                    if not, Confirmed → Unclear. The AI can add, never fill a gap.
  4. Gap check      any checklist field with no evidence → Missing + a client question
  5. Builder        brief (Confirmed only), deliverables, prioritised questions
  6. Score          clarity % + Safe-to-quote verdict and blockers
  7. Version        snapshot saved (analyse / edit / reply)

Client reply → applyReply() → same rules pass on the reply → quotes verified against the reply
            → matching Missing/Unclear items become Confirmed → rebuild → new version
```

State lives in the browser (`localStorage`: current brief + history). With `MONGODB_URI` set, a brief and its versions can be saved to MongoDB and opened at `/b/<id>`.

The rules engine needs no API key, so the core workflow always works. If the server can't be reached, the same engine runs in the browser.

## Tech

Next.js 14 (App Router) · React 18 · TypeScript · Tailwind CSS · Node.js API routes · Zod · MongoDB (optional share links) · Vercel.

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # engine invariants + one test block per Round 3 improvement
```

## Environment (all optional)

| Variable | Purpose |
|---|---|
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Turns on the AI pass (OpenAI, Groq, OpenRouter, ...). Example Groq: base `https://api.groq.com/openai/v1`, model `llama-3.3-70b-versatile`. |
| `MONGODB_URI`, `MONGODB_DB` | Turns on **Save & share link** (`/b/<id>`). |

## API

- `POST /api/analyze` `{ "request": "..." }` → full analysis JSON
- `GET /api/health` → `{ ai, db }`
- `POST /api/briefs` → `{ id }` (needs MongoDB), `GET /api/briefs/:id`

## Project structure

```
app/            pages + API routes
components/     Workspace (the whole UI)
lib/engine.ts   detectors, gap check, brief/deliverables/questions builders, exports
lib/lexicon.ts  vague-term lexicon, checklist questions and priorities
lib/llm.ts      optional AI pass + merge
lib/text.ts     clause splitting, quote extraction, quote verifier
scripts/eval.ts invariant tests
```

## AI and prior-work disclosure

- AI coding assistance (Hark, an AI assistant) was used to help write and review code, tests and documentation. Every change was reviewed, run and pushed by me.
- No starter template beyond `create-next-app` defaults. The Round 2 base (commit `6ea2921`) is my own earlier hackathon code; all Round 3 work is in commits after 16 Dec 2026 23:59 IST.
- The product's optional LLM pass is off in the live demo; when on, every AI output must pass the quote verifier.
