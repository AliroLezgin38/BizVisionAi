import { MongoClient, type Db as MongoDatabase } from "mongodb";
import { env } from "../env.js";

/**
 * MongoDB connection. One client (and therefore one connection pool) is shared
 * by the whole process; the driver reconnects and retries on its own, so no
 * per-request health check is needed.
 */

export const isMongoConfigured = Boolean(env.mongoUri);

let client: MongoClient | null = null;
let connecting: Promise<MongoClient | null> | null = null;
let lastError: string | null = null;
let lastAttemptAt = 0;
const RETRY_AFTER_MS = 5_000;

/** Last driver-level error (auth, DNS, TLS, IP allowlist) for diagnostics. */
export function lastMongoError(): string | null {
  return lastError;
}

export async function getMongo(): Promise<MongoDatabase | null> {
  if (client) return client.db(env.mongoDb);
  if (!isMongoConfigured) return null;
  // A failed attempt is cached briefly so an unreachable cluster never stalls requests.
  if (!connecting && lastError && Date.now() - lastAttemptAt < RETRY_AFTER_MS) return null;
  if (!connecting) {
    lastAttemptAt = Date.now();
    connecting = new MongoClient(env.mongoUri, {
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      // Each serverless instance has its own pool: keep it small enough for
      // Atlas connection limits, and release idle sockets of frozen instances.
      maxPoolSize: 10,
      maxIdleTimeMS: 60_000,
      appName: "bizvision-ai",
    })
      .connect()
      .then((connected) => {
        client = connected;
        lastError = null;
        return connected;
      })
      .catch((error: unknown) => {
        lastError = error instanceof Error ? error.message : String(error);
        return null;
      })
      .finally(() => {
        connecting = null;
      });
  }
  const connected = await connecting;
  return connected ? connected.db(env.mongoDb) : null;
}

export async function pingMongo(): Promise<boolean> {
  try {
    const db = await getMongo();
    if (!db) return false;
    await db.command({ ping: 1 }, { timeoutMS: 3000 });
    return true;
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    return false;
  }
}

/** Closes the driver (used by tests, scripts and graceful shutdown). */
export async function closeMongo(): Promise<void> {
  const current = client;
  client = null;
  connecting = null;
  lastError = null;
  if (current) await current.close();
}
