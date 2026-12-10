import type { Span } from "./types";

export interface Clause extends Span {
  text: string;
}

/** Split text into sentence-like clauses, keeping exact character offsets. */
export function clauses(text: string): Clause[] {
  const out: Clause[] = [];
  let start = 0;
  const push = (end: number) => {
    let s = start;
    let e = end;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ start: s, end: e, text: text.slice(s, e) });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1] ?? "";
    let boundary = false;
    if (c === "\n" || c === ";" || c === "!" || c === "?") boundary = true;
    else if (c === "." && (next === "" || /\s/.test(next))) {
      // don't split "Rs. 5000" or "e.g. this"
      const before = text.slice(Math.max(0, i - 4), i).toLowerCase();
      if (!/(rs|e\.g|i\.e|etc|approx|no)$/.test(before)) boundary = true;
    }
    if (boundary) {
      push(c === "\n" ? i : i + 1);
      start = i + 1;
    }
  }
  push(text.length);
  return out;
}

const MAX_QUOTE = 150;

/**
 * The quote shown as evidence for a match: the clause it sits in, trimmed to a
 * readable fragment. Always an exact substring of the original text.
 */
export function quoteFor(text: string, span: Span, all?: Clause[]): { quote: string; qspan: Span } {
  const cl = (all ?? clauses(text)).find((c) => span.start >= c.start && span.start < c.end) ?? {
    start: span.start,
    end: span.end,
    text: text.slice(span.start, span.end),
  };
  let s = cl.start;
  let e = cl.end;
  if (e - s > MAX_QUOTE) {
    // narrow to comma-separated segment(s) around the match
    const segRx = /,|\s(?:and|but|also|plus)\s/gi;
    const cuts: number[] = [cl.start];
    let m: RegExpExecArray | null;
    while ((m = segRx.exec(cl.text))) cuts.push(cl.start + m.index + (m[0] === "," ? 1 : 0));
    cuts.push(cl.end);
    for (let i = 0; i < cuts.length - 1; i++) {
      if (span.start >= cuts[i] && span.start < cuts[i + 1]) {
        s = cuts[i];
        e = Math.max(cuts[i + 1], Math.min(span.end, cl.end));
        break;
      }
    }
    if (e - s > MAX_QUOTE) {
      s = Math.max(cl.start, span.start - 60);
      e = Math.min(cl.end, span.end + 60);
      while (s > cl.start && /\S/.test(text[s - 1])) s--;
      while (e < cl.end && /\S/.test(text[e])) e++;
    }
  }
  while (s < e && /[\s,]/.test(text[s])) s++;
  while (e > s && /[\s,]/.test(text[e - 1])) e--;
  return { quote: text.slice(s, e), qspan: { start: s, end: e } };
}

/**
 * Verify that `quote` really exists in `text`. Exact match first; then a
 * tolerant match that only forgives case, whitespace and curly quotes.
 * Returns the span in the original text, or null if the quote is invented.
 */
export function locateQuote(text: string, quote: string | undefined | null): Span | null {
  if (!quote) return null;
  const q = quote.trim().replace(/^["'“”‘’]+|["'“”‘’.]+$/g, "");
  if (q.length < 2) return null;
  const exact = text.indexOf(q);
  if (exact >= 0) return { start: exact, end: exact + q.length };
  // tolerant: build a map from normalised text to original offsets
  const norm = (ch: string) => ch.toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  const map: number[] = [];
  let nt = "";
  let lastSpace = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (lastSpace) continue;
      nt += " ";
      map.push(i);
      lastSpace = true;
    } else {
      nt += norm(ch);
      map.push(i);
      lastSpace = false;
    }
  }
  const nq = q.replace(/\s+/g, " ").split("").map(norm).join("");
  const idx = nt.indexOf(nq);
  if (idx < 0) return null;
  const start = map[idx];
  const end = map[idx + nq.length - 1] + 1;
  return { start, end };
}

export function uid(prefix = "i"): string {
  return prefix + "_" + Math.random().toString(36).slice(2, 9);
}

export function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
