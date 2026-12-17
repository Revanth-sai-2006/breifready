import { NextResponse } from "next/server";
import { dbConfigured, dbErrorKind, getDb } from "@/lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 6);

export async function POST(req: Request) {
  if (!dbConfigured()) return NextResponse.json({ error: "Saving is not enabled on this deployment." }, { status: 501 });
  const doc = await req.json().catch(() => null);
  if (!doc || typeof doc.request !== "string" || !Array.isArray(doc.items)) return NextResponse.json({ error: "Invalid brief" }, { status: 400 });
  if (JSON.stringify(doc).length > 400_000) return NextResponse.json({ error: "Brief too large" }, { status: 413 });
  const id = ID();
  try {
    const db = await getDb();
    await db.collection("briefs").insertOne({ _id: id as never, ...doc, savedAt: new Date() });
    return NextResponse.json({ id });
  } catch (e) {
    const kind = dbErrorKind(e);
    console.error("save brief failed:", kind);
    return NextResponse.json({ error: "Could not save right now. Your brief is still in this browser.", kind }, { status: 503 });
  }
}
