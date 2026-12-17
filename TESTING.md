# Testing

## Automated: `npm test`

`scripts/eval.ts` runs the rules engine on five realistic requests and checks invariants that must always hold, then one block per Round 3 improvement. 45 checks; all pass on the final commit.

**Invariants on every sample**
- Every Confirmed item carries a quote that exists in the request (quote verifier).
- Every one of the 13 checklist fields is Confirmed, Unclear or Missing (nothing silently dropped).
- The draft brief is built only from Confirmed items; every other field reads "To be confirmed".
- Every Missing field produces a client question; questions are de-duplicated.

| Sample | Result |
|---|---|
| One-liner ("need an app like uber but for dogs. cheap. asap") | 1 confirmed · 2 unclear · 10 missing · 12 questions |
| Bakery website | 11 confirmed · 6 unclear · 3 missing · 10 questions |
| College fest app | 6 confirmed · 5 unclear · 7 missing · 15 questions |
| Dental clinic | 14 confirmed · 1 unclear · 4 missing · 8 questions |
| Clothing store | 10 confirmed · 3 unclear · 5 missing · 10 questions |

**Improvement 1: clarification loop**: a reply moves the right items to Confirmed, each quote is verified against the reply (never the original request), answered questions drop away, and a hedged reply ("around 15k") stays Unclear.

**Improvement 2: versions and diff**: versions are capped at 20 with v1 kept; the diff reports "Scope grew: +1 page, +1 feature, budget changed" and the clarity delta (+16 on the test pair).

**Improvement 3: Safe to quote**: "Around 5 pages" and "about 40k" are Unclear; "We have a logo" is credited; the hedged bakery brief is 54% Not safe, and after one reply it is 77% Quote with caveats with no blockers. Threshold checks: 100% → Safe; no budget → caveats; empty → Not safe. Markdown has no doubled labels.

## Edge cases

| Input | Expected | Result |
|---|---|---|
| Empty / whitespace only | No request sent; "Paste a project request first" shown | Pass |
| Emoji only (🙂🎂🍰) | No crash, everything Missing | Pass |
| Hindi text with a rupee budget | No crash | Pass |
| Gibberish ("asdf qwer zxcv") | No crash, all Missing | Pass |
| 12,500 characters | Analyses without freezing (30 ms engine time) | Pass |
| Double-click Analyse | One request, one History row | Pass |
| Slow or failed API | Same engine runs in the browser | Pass |
| AI key not set (live demo) | Rules engine only, full workflow | Pass |
| Reload mid-review | Current brief restored | Pass |
| Print / Save PDF | View stays intact, client PDF layout | Pass |

## Manual QA on the live site (17 Dec 2026)

Done with a browser on https://breifready-virid.vercel.app/: reload restore, reply box (bakery sample: 4 items moved, questions 9 → 7, Missing 3 → 1), review items, print, history (one row). Browsers: Chrome desktop (1366px) and headless Chromium at 390px mobile width: no sideways scrolling on the Review, Client questions or Versions tabs (Versions was fixed for this in Round 3).
