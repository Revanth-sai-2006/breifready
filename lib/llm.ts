import { z } from "zod";
import type { Category, ReviewItem } from "./types";
import { CATEGORY_LABEL } from "./lexicon";
import { locateQuote, uid } from "./text";

/**
 * Optional AI pass. Works with any OpenAI-compatible chat API
 * (OpenAI, Groq, OpenRouter, Together...). If no key is configured the
 * product runs on the deterministic rules engine alone.
 *
 * The AI can only ADD items. Every item it returns goes through the quote
 * verifier: a "confirmed" item whose quote isn't found word-for-word in the
 * request is downgraded to "unclear". The AI can never fill a gap.
 */

const CATS = ["type", "goal", "audience", "scope", "features", "content", "design", "platforms", "deadline", "budget", "tech", "acceptance", "maintenance"] as const;

const AiItem = z.object({
  category: z.enum(CATS),
  label: z.enum(["confirmed", "unclear"]),
  text: z.string().min(2).max(140),
  quote: z.string().max(400).optional().nullable(),
  question: z.string().max(300).optional().nullable(),
});
const AiOut = z.object({ items: z.array(AiItem).max(40) });

export function aiConfigured(): boolean {
  return !!process.env.LLM_API_KEY;
}

const SYSTEM = `You extract requirements from a client's project request for a freelance developer.
Return ONLY JSON: {"items":[{"category","label","text","quote","question"}]}.
Rules:
- category is one of: ${CATS.join(", ")}.
- label "confirmed" ONLY when the request explicitly states it. "quote" MUST be copied character-for-character from the request (a short phrase, max ~15 words).
- label "unclear" when something is mentioned but ambiguous or open to interpretation; include the quote and a specific question to ask the client.
- NEVER invent requirements, numbers, dates, pages or features that are not in the request. Do not output missing items; they are handled elsewhere.
- "text" is a short, plain statement (e.g. "Feature: cake pre-orders with pickup date").
- Prefer specific items the simple keyword rules would miss (domain-specific features, constraints, responsibilities).`;

export interface AiMergeResult {
  items: ReviewItem[];
  added: number;
  downgraded: number;
  rejected: number;
  model: string;
}

function similar(a: string, b: string): boolean {
  const n = (s: string) => s.toLowerCase().replace(/^(feature|page|budget|deadline)\s*:\s*/, "").replace(/[^a-z0-9 ]/g, "").trim();
  const x = n(a);
  const y = n(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const wx = new Set(x.split(" ").filter((w) => w.length > 3));
  const wy = y.split(" ").filter((w) => w.length > 3);
  const common = wy.filter((w) => wx.has(w)).length;
  return common >= 2 && common / Math.max(wx.size, wy.length) >= 0.6;
}

export async function aiEnrich(request: string, ruleItems: ReviewItem[]): Promise<AiMergeResult> {
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.LLM_MODEL || "gpt-4o-mini";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let raw: unknown;
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.LLM_API_KEY}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `Project request:\n"""\n${request}\n"""` },
        ],
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    const content: string = data?.choices?.[0]?.message?.content ?? "";
    raw = JSON.parse(content.replace(/^```(?:json)?|```$/g, "").trim());
  } finally {
    clearTimeout(timer);
  }
  const parsed = AiOut.safeParse(raw);
  if (!parsed.success) throw new Error("LLM output failed schema validation");

  const out: ReviewItem[] = [];
  let downgraded = 0;
  let rejected = 0;
  for (const ai of parsed.data.items) {
    const existing = [...ruleItems, ...out].filter((i) => i.category === ai.category && i.label !== "missing");
    if (existing.some((e) => similar(e.text, ai.text))) continue; // rules already have it
    const span = locateQuote(request, ai.quote);
    if (!span) {
      if (ai.label === "confirmed") {
        // No quote, no confirmation.
        downgraded++;
        if (!ai.question) {
          rejected++;
          continue;
        }
      }
    }
    const label = span ? ai.label : "unclear";
    out.push({
      id: uid("a"),
      category: ai.category as Category,
      label,
      text: ai.text.replace(new RegExp(`^${CATEGORY_LABEL[ai.category as Category]}\\s*:\\s*`, "i"), ""),
      quote: span ? request.slice(span.start, span.end) : undefined,
      span: span ?? undefined,
      note: span
        ? ai.label === "confirmed"
          ? "Found by AI; quote verified in the request."
          : "Found by AI as ambiguous; quote verified."
        : "AI suggested this, but its quote was NOT found in the request, so it can't be Confirmed.",
      source: "ai",
      question: ai.question ?? undefined,
      questionPriority: label === "confirmed" ? "should" : undefined,
    });
  }
  return { items: out, added: out.length, downgraded, rejected, model };
}
