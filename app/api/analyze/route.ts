import { NextResponse } from "next/server";
import { analyzeRules, finalize } from "@/lib/engine";
import { aiConfigured, aiEnrich } from "@/lib/llm";
import type { Analysis } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { request?: unknown; useAi?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const request = typeof body.request === "string" ? body.request.replace(/\r\n/g, "\n").trim() : "";
  if (request.length < 8) return NextResponse.json({ error: "Paste a project request (at least a sentence)." }, { status: 400 });
  if (request.length > 8000) return NextResponse.json({ error: "Request is too long (max 8,000 characters)." }, { status: 400 });

  const t0 = Date.now();
  const { items, flags } = analyzeRules(request);
  const engine: Analysis["engine"] = { rules: true, ai: "off", aiAdded: 0, aiDowngraded: 0, aiRejected: 0, ms: 0 };
  let all = items;
  if (aiConfigured() && body.useAi !== false) {
    try {
      const r = await aiEnrich(request, items);
      all = [...items, ...r.items];
      Object.assign(engine, { ai: "used", aiModel: r.model, aiAdded: r.added, aiDowngraded: r.downgraded, aiRejected: r.rejected });
    } catch (e) {
      console.error("AI pass failed, using rules only:", e);
      engine.ai = "failed";
    }
  }
  engine.ms = Date.now() - t0;
  return NextResponse.json(finalize(request, all, flags, engine));
}
