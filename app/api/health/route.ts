import { NextResponse } from "next/server";
import { aiConfigured } from "@/lib/llm";
import { dbConfigured, dbPing } from "@/lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  const configured = dbConfigured();
  const dbError = configured ? await dbPing() : null;
  return NextResponse.json({ ok: true, ai: aiConfigured(), db: configured && !dbError, ...(dbError ? { dbError } : {}) });
}
