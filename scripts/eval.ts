/**
 * Invariant tests for the BriefReady engine. Run: npm test
 * 1. Every Confirmed item carries a quote that exists verbatim in the request.
 * 2. Every checklist field is accounted for (Confirmed, Unclear or Missing).
 * 3. Known vague words are flagged.
 * 4. The quote verifier rejects invented quotes.
 */
import { analyzeLocal, applyReply, briefMarkdown, itemText, CHECKLIST, clarityScore, diffVersions, pushVersion, quoteVerdict } from "../lib/engine";
import { locateQuote } from "../lib/text";
import { SAMPLES } from "../lib/samples";

let fail = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    fail++;
    console.error("FAIL:", msg);
  }
};

for (const s of SAMPLES) {
  const a = analyzeLocal(s.text);
  for (const i of a.items.filter((x) => x.label === "confirmed")) {
    check(!!i.quote && s.text.includes(i.quote), `[${s.label}] confirmed item without verbatim quote: ${i.text}`);
  }
  for (const c of CHECKLIST) check(a.items.some((i) => i.category === c), `[${s.label}] checklist field ${c} unaccounted`);
  check(a.questions.length > 0, `[${s.label}] no questions`);
  check(a.brief.every((b) => b.tbc === /^To be confirmed/.test(b.value)), `[${s.label}] brief TBC flag mismatch`);
  console.log(`ok  ${s.label.padEnd(18)} ${a.items.filter((i) => i.label === "confirmed").length} confirmed · ${a.items.filter((i) => i.label === "unclear").length} unclear · ${a.items.filter((i) => i.label === "missing").length} missing · ${a.questions.length} questions`);
}

const one = analyzeLocal("Build a modern website quickly.");
check(one.flags.some((f) => f.term === "modern") && one.flags.some((f) => f.term === "quickly"), "vague words not flagged in one-liner");
check(!one.items.some((i) => i.category === "scope" && i.label === "confirmed"), "invented pages in one-liner");

check(locateQuote("Need a site for my bakery", "for my bakery") !== null, "verifier missed a real quote");
check(locateQuote("Need a site for my bakery", "with a 5-page layout") === null, "verifier accepted an invented quote");
check(locateQuote("Need a  site\nfor my Bakery", "site for my bakery") !== null, "verifier not tolerant to case/whitespace");

// ---- Upgrade 1: clarification loop
{
  const bakery = SAMPLES.find((x) => /bakery/i.test(x.label))!;
  const a = analyzeLocal(bakery.text);
  const reply = "Hosting on our GoDaddy domain, and 3 months support please";
  const { analysis: b, change } = applyReply(a, reply);
  const lab = (x: typeof a, c: string) => x.items.filter((i) => i.category === c).map((i) => i.label);
  check(lab(a, "tech").includes("missing") && !lab(b, "tech").includes("missing"), "reply did not resolve tech");
  check(lab(a, "maintenance").includes("missing") && lab(b, "maintenance").every((l) => l === "confirmed"), "reply did not resolve maintenance");
  check(b.items.filter((i) => i.reply).every((i) => reply.includes(i.reply!.quote)), "reply item quote not verbatim in the reply");
  check(b.items.filter((i) => i.label === "confirmed" && !i.reply).every((i) => !!i.quote && bakery.text.includes(i.quote)), "request quotes broken after reply");
  check(b.questions.length < a.questions.length && change.answered > 0, "answered questions not removed");
  check(change.moved.some((m) => m.category === "tech" && m.from === "missing"), "What changed panel missing tech");
  check(b.replies?.length === 1, "reply not recorded");
  for (const c of CHECKLIST) check(b.items.some((i) => i.category === c), `after reply: checklist field ${c} unaccounted`);
  // a firm new budget replaces the old one
  const { analysis: c2, change: ch2 } = applyReply(analyzeLocal("Website for my gym, budget 20k"), "Budget is 35k now");
  check(c2.items.filter((i) => i.category === "budget" && i.label === "confirmed").length === 1 && ch2.replaced.length === 1, "budget not replaced");
  // a hedged reply stays Unclear
  const { analysis: d } = applyReply(a, "Budget is maybe around 40k");
  check(d.items.some((i) => i.category === "budget" && i.label === "unclear" && i.reply), "hedged reply not Unclear");
  // junk replies never throw and change nothing
  for (const t of ["", "   ", "🙂🙂🙂", "हमें जल्दी चाहिए", "asdkjh qwe zzz", "x".repeat(10000)]) {
    try {
      applyReply(a, t);
    } catch (e) {
      check(false, `applyReply threw on ${JSON.stringify(t.slice(0, 20))}`);
    }
  }
  console.log(`ok  Clarification loop  ${change.moved.length} moved · ${change.answered} questions answered`);
}
// ---- Upgrade 2: versions and scope diff
{
  let v = pushVersion(analyzeLocal("Website for my gym with home, about and contact pages, budget 20k, by March 5"), "analyse");
  check(v.versions?.length === 1 && v.versions[0].n === 1, "first version not saved");
  v = applyReply(v, "Budget is 35k now. Also add a blog page and online booking please. Hosting on Hostinger.").analysis;
  const vs = v.versions!;
  check(vs.length === 2 && vs[1].reason === "reply", "reply did not add a version");
  const d = diffVersions(vs[0], vs[1]);
  check(d.changes.some((c) => c.category === "scope" && c.added.some((t) => /blog/i.test(t))), "diff missed the added page");
  check(d.changes.some((c) => c.category === "budget" && c.removed.length && c.added.length), "diff missed the budget change");
  check(d.scopeChanged && /Scope grew/.test(d.summary) && /\+1 page/.test(d.summary), `bad scope summary: ${d.summary}`);
  check(d.scoreDelta === vs[1].score - vs[0].score && d.scoreDelta > 0, "score delta wrong");
  check(diffVersions(vs[0], vs[0]).changes.length === 0, "self-diff not empty");
  let many = v;
  for (let i = 0; i < 30; i++) many = pushVersion(many, "edit");
  check(many.versions!.length === 20 && many.versions![0].n === 1, "versions not capped at 20 keeping v1");
  console.log(`ok  Versions + diff     ${d.summary} · clarity +${d.scoreDelta}`);
}
// ---- clarity score maths
check(clarityScore([]) === 0, "empty score not 0");
check(clarityScore(CHECKLIST.map((c) => ({ id: c, category: c, label: "confirmed" as const, text: c, source: "rules" as const }))) === 100, "full score not 100");
check(clarityScore([{ id: "x", category: "budget", label: "confirmed", text: "b", source: "rules" }, { id: "y", category: "budget", label: "confirmed", text: "c", source: "rules" }]) === 8, "score counts items, not fields");

check(analyzeLocal("Need a site, about 40k INR budget").items.some((i) => i.category === "budget" && i.label === "unclear"), "hedged budget not Unclear");

// ---- Upgrade 3: hedges, logo credit, Safe to quote
{
  const r = "Hi! We need a website for our bakery in Pune. Around 5 pages: home, menu, about, gallery, contact. We'd like online cake orders with UPI payment. Budget is about 40k INR and we want it live before 15 January. We have a logo but no photos yet.";
  const a = analyzeLocal(r);
  check(a.items.some((i) => i.category === "scope" && i.label === "unclear" && /approximate/.test(i.text)), "'Around 5 pages' not Unclear");
  check(a.items.some((i) => i.category === "budget" && i.label === "unclear"), "'about 40k' not Unclear");
  check(a.items.some((i) => i.category === "design" && i.label === "confirmed" && /logo/i.test(i.text)), "'we have a logo' not credited in Design");
  const v0 = quoteVerdict(a.items);
  check(v0.verdict !== "safe" && v0.blockers.length >= 2, "hedged brief should not be Safe to quote");
  const b = applyReply(a, "Exactly 5 pages. Budget is 40k INR fixed. Hosting on our GoDaddy domain, and 3 months support please").analysis;
  check(b.items.filter((i) => i.category === "tech" && i.label === "confirmed").length === 1, "tech split into several items");
  check(quoteVerdict(b.items).blockers.length === 0, "reply did not clear the quote blockers");
  const md = briefMarkdown(b);
  check(!/Budget: Budget:/.test(md) && !/To be confirmed _\(to be confirmed\)_/.test(md), "markdown doubles labels");
  check(/Clarity \d+%/.test(md), "markdown missing clarity line");
  check(!b.questions.some((q) => /Which payment methods/.test(q.text)), "asks for payment methods after the client said UPI");
  check(/^5 pages: Home, Menu, About, Gallery, Contact$/.test(b.brief.find((f) => f.key === "scope")!.value), "scope line not merged: " + b.brief.find((f) => f.key === "scope")!.value);
  // verdict thresholds
  const all = CHECKLIST.map((c) => ({ id: c, category: c, label: "confirmed" as const, text: c, quote: c, source: "rules" as const }));
  check(quoteVerdict(all).verdict === "safe", "100% brief not Safe");
  check(quoteVerdict(all.filter((i) => i.category !== "budget")).verdict === "caveats", "missing budget must block Safe");
  check(quoteVerdict([]).verdict === "not", "empty brief must be Not safe");
  console.log(`ok  Safe to quote       before ${v0.score}% (${v0.verdict}) → after ${quoteVerdict(b.items).score}% (${quoteVerdict(b.items).verdict})`);
}
check(itemText("budget", "Budget: 40k INR") === "40k INR" && itemText("design", "Colours: red") === "Colours: red", "itemText strips only a repeated label");
// ---- robustness: odd inputs never throw
for (const t of ["", "   \n  ", "🙂🎂🍰", "हमें एक वेबसाइट चाहिए, बजट 20000 रुपये", "asdf qwer zxcv", "word ".repeat(2000)]) {
  try {
    const x = analyzeLocal(t);
    briefMarkdown(x);
    quoteVerdict(x.items);
  } catch (e) {
    check(false, `threw on ${JSON.stringify(t.slice(0, 20))}: ${(e as Error).message}`);
  }
}

if (fail) {
  console.error(`\n${fail} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
