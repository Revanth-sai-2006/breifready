import { NextResponse } from "next/server";
import { dbConfigured, getDb } from "@/lib/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { id: string } }) {
  if (!dbConfigured()) return NextResponse.json({ error: "Saving is not enabled." }, { status: 501 });
  if (!/^[a-z0-9]{6,20}$/.test(params.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const db = await getDb();
  const doc = await db.collection("briefs").findOne({ _id: params.id as never });
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { _id, ...rest } = doc;
  return NextResponse.json({ id: _id, ...rest });
}
