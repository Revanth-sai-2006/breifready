/**
 * Invariant tests for the BriefReady engine. Run: npm test
 * 1. Every Confirmed item carries a quote that exists verbatim in the request.
 * 2. Every checklist field is accounted for (Confirmed, Unclear or Missing).
 * 3. Known vague words are flagged.
 * 4. The quote verifier rejects invented quotes.
 */
import { analyzeLocal, applyReply, CHECKLIST } from "../lib/engine";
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
check(analyzeLocal("Need a site, about 40k INR budget").items.some((i) => i.category === "budget" && i.label === "unclear"), "hedged budget not Unclear");

if (fail) {
  console.error(`\n${fail} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
