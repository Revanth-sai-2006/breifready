import { MongoClient, type Db } from "mongodb";

let clientPromise: Promise<MongoClient> | null = null;

export function dbConfigured(): boolean {
  return !!process.env.MONGODB_URI;
}

export async function getDb(): Promise<Db> {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI not set");
  if (!clientPromise) {
    const g = globalThis as unknown as { _mongo?: Promise<MongoClient> };
    g._mongo ??= new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 6000 }).connect();
    clientPromise = g._mongo;
  }
  const c = await clientPromise;
  return c.db(process.env.MONGODB_DB || "briefready");
}
