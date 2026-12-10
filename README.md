# BriefReady

**Turn a vague client request into a brief you can quote from. No quote, no confirmation.**

Paste a project request exactly as the client sent it. BriefReady returns:

- **Review**: every point labelled **Confirmed**, **Unclear** or **Missing**. Each Confirmed point carries the exact quote it came from, highlighted in the original request.
- **Vague-term flags**: words like *modern, simple, ASAP, quickly, cheap, user-friendly, like Swiggy* are flagged, with why each is ambiguous.
- **Draft brief**: built only from Confirmed items. Every unresolved field reads **To be confirmed**.
- **Deliverables checklist**: confirmed deliverables plus TBC items.
- **Client questions**: prioritised (Must ask / Should ask / Nice to know), with one-click **Copy for WhatsApp** or **Copy as email**.

Everything is editable: relabel items, change categories, add or delete items, then click **Update brief, checklist & questions**. Copy the brief as Markdown, download a `.md` file, or print / save as PDF. Briefs autosave to local history in the browser.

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
```

The rules engine needs no API key, so the core workflow always works. If the server can't be reached, the same engine runs in the browser.

## Tech

Next.js 14 (App Router) · React 18 · TypeScript · Tailwind CSS · Node.js API routes · Zod · MongoDB (optional share links) · Vercel.

## Run locally

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # engine invariant checks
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

## AI disclosure

AI coding assistance was used while building this project. The product itself uses an optional LLM pass, and every AI output is checked by the quote verifier.
