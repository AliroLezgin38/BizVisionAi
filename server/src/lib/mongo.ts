import { MongoClient, type Db as MongoDatabase } from "mongodb";
import { env } from "../env.js";

/**
 * Optional MongoDB (Atlas) integration.
 *
 * Transactional data — invoices, tax obligations, sales — stays in the
 * relational store, because money and legal documents need SQL constraints.
 * MongoDB is used as the append-only document/event store: audit trail and
 * integration payload snapshots, which are naturally schemaless and grow fast.
 *
 * Everything here degrades to a no-op when MONGODB_URI is empty or the cluster
 * is unreachable, so the API never depends on it being up.
 */

export const isMongoConfigured = Boolean(env.mongoUri);

let client: MongoClient | null = null;
let connecting: Promise<MongoClient | null> | null = null;
let lastError: string | null = null;
let lastAttemptAt = 0;
const RETRY_AFTER_MS = 30_000;

/** Last driver-level error (auth, DNS, TLS, IP allowlist) for diagnostics. */
export function lastMongoError(): string | null {
  return lastError;
}

export async function getMongo(): Promise<MongoDatabase | null> {
  if (!isMongoConfigured) return null;
  if (client) {
    try {
      await client.db(env.mongoDb).command({ ping: 1 });
      return client.db(env.mongoDb);
    } catch {
      // Connection dropped; reset and fall through to reconnect.
      try {
        await client.close();
      } catch {
        /* ignore */
      }
      client = null;
      connecting = null;
      lastError = null;
    }
  }
  // A failed attempt is cached briefly so an unreachable cluster never stalls requests.
  if (!connecting && lastError && Date.now() - lastAttemptAt < RETRY_AFTER_MS) return null;
  if (!connecting) {
    lastAttemptAt = Date.now();
    const candidate = new MongoClient(env.mongoUri, {
      serverSelectionTimeoutMS: 6000,
      connectTimeoutMS: 6000,
      appName: "bizvision-ai",
    });
    connecting = candidate
      .connect()
      .then((connected) => {
        client = connected;
        lastError = null;
        return connected;
      })
      .catch((error: unknown) => {
        lastError = error instanceof Error ? error.message : String(error);
        connecting = null;
        return null;
      });
  }
  const connected = await connecting;
  return connected ? connected.db(env.mongoDb) : null;
}

export interface MongoStatus {
  configured: boolean;
  connected: boolean;
  database: string;
  collections: { name: string; count: number }[];
  error: string | null;
}

export async function mongoStatus(): Promise<MongoStatus> {
  const base: MongoStatus = {
    configured: isMongoConfigured,
    connected: false,
    database: env.mongoDb,
    collections: [],
    error: null,
  };
  if (!isMongoConfigured) return base;

  try {
    const db = await getMongo();
    if (!db) return { ...base, error: lastError ?? "Bağlantı qurulmadı" };
    await db.command({ ping: 1 });
    const collections: { name: string; count: number }[] = [];
    for (const info of await db.listCollections().toArray()) {
      collections.push({ name: info.name, count: await db.collection(info.name).estimatedDocumentCount() });
    }
    return { ...base, connected: true, collections };
  } catch (error) {
    return { ...base, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Best-effort insert: never throws, never blocks the caller. */
export async function mongoInsert(collection: string, document: Record<string, unknown>): Promise<boolean> {
  try {
    const db = await getMongo();
    if (!db) return false;
    await db.collection(collection).insertOne({ ...document, storedAt: new Date() });
    return true;
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    return false;
  }
}

export interface AuditEvent extends Record<string, unknown> {
  id: string;
  orgId: string | null;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  meta: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

export const AUDIT_COLLECTION = "audit_events";

/** Mirrors the SQL audit row into MongoDB (fire-and-forget). */
export function recordAuditEvent(event: AuditEvent): void {
  if (!isMongoConfigured) return;
  void mongoInsert(AUDIT_COLLECTION, event);
}

export async function recentAuditEvents(orgId: string | null, limit = 20): Promise<AuditEvent[]> {
  try {
    const db = await getMongo();
    if (!db) return [];
    const filter = orgId ? { orgId } : {};
    const rows = await db
      .collection(AUDIT_COLLECTION)
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .toArray();
    return rows.map((row) => {
      const { _id, storedAt, ...rest } = row as Record<string, unknown> & { _id: unknown; storedAt?: Date };
      void _id;
      void storedAt;
      return rest as unknown as AuditEvent;
    });
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    return [];
  }
}

/** Closes the driver (used by tests and graceful shutdown). */
export async function closeMongo(): Promise<void> {
  if (!client) {
    connecting = null;
    lastError = null;
    return;
  }
  await client.close();
  client = null;
  connecting = null;
  lastError = null;
}
