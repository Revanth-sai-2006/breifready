import { MongoClient, type Db } from "mongodb";

type G = { _mongo?: Promise<MongoClient> };

export function dbConfigured(): boolean {
  return !!process.env.MONGODB_URI;
}

/** Connects once per warm function. A failed connect is not cached, so the next request retries. */
export async function getDb(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI not set");
  const g = globalThis as unknown as G;
  if (!g._mongo) {
    g._mongo = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 }).connect();
    g._mongo.catch(() => {
      g._mongo = undefined;
    });
  }
  const c = await g._mongo;
  return c.db(process.env.MONGODB_DB || "briefready");
}

/** Short, secret-free reason a database call failed, for logs and the health check. */
export function dbErrorKind(e: unknown): string {
  const m = String((e as { message?: string })?.message || e).toLowerCase();
  if (m.includes("auth") || m.includes("password") || m.includes("credentials")) return "auth";
  if (m.includes("whitelist") || m.includes("ip address") || m.includes("server selection") || m.includes("timed out") || m.includes("econnrefused")) return "network";
  if (m.includes("invalid") || m.includes("parse") || m.includes("scheme") || m.includes("uri")) return "uri";
  return "other";
}

/** Pings the database; returns null when healthy, otherwise the error kind. */
export async function dbPing(): Promise<string | null> {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return null;
  } catch (e) {
    return dbErrorKind(e);
  }
}
