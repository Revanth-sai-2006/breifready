/**
 * Invariant tests for the BriefReady engine. Run: npm test
 * 1. Every Confirmed item carries a quote that exists verbatim in the request.
 * 2. Every checklist field is accounted for (Confirmed, Unclear or Missing).
 * 3. Known vague words are flagged.
 * 4. The quote verifier rejects invented quotes.
 */
import { analyzeLocal, CHECKLIST } from "../lib/engine";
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

if (fail) {
  console.error(`\n${fail} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
