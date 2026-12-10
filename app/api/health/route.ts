import { NextResponse } from "next/server";
import { aiConfigured } from "@/lib/llm";
import { dbConfigured } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json({ ok: true, ai: aiConfigured(), db: dbConfigured() });
}
