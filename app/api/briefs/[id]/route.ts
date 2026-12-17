import { NextResponse } from "next/server";
import { dbConfigured, dbErrorKind, getDb } from "@/lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!dbConfigured()) return NextResponse.json({ error: "Saving is not enabled." }, { status: 501 });
  if (!/^[a-z0-9]{6,20}$/.test(params.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let doc;
  try {
    const db = await getDb();
    doc = await db.collection("briefs").findOne({ _id: params.id as never });
  } catch (e) {
    console.error("load brief failed:", dbErrorKind(e));
    return NextResponse.json({ error: "Could not load this brief right now. Try again in a minute." }, { status: 503 });
  }
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { _id, ...rest } = doc;
  return NextResponse.json({ id: _id, ...rest });
}
