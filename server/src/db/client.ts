import { getMongo, lastMongoError } from "../lib/mongo.js";

export type Param = unknown;

/**
 * Lightweight Mongo-backed data access. Collections are lazily created.
 * The `Db` interface keeps a small SQL-like surface for compatibility with
 * existing callers that only need collection-level access via `collection()`.
 */
export interface Db {
  readonly kind: "mongo";
  collection<T = Record<string, unknown>>(name: string): MongoCollection<T>;
  close(): Promise<void>;
}

export interface MongoCollection<T> {
  find(filter?: Record<string, unknown>, options?: { sort?: Record<string, 1 | -1>; limit?: number; skip?: number }): Promise<T[]>;
  findOne(filter: Record<string, unknown>): Promise<T | null>;
  insertOne(doc: T): Promise<{ insertedId: string }>;
  insertMany(docs: T[]): Promise<void>;
  updateOne(filter: Record<string, unknown>, update: Record<string, unknown>, options?: { upsert?: boolean }): Promise<void>;
  updateMany(filter: Record<string, unknown>, update: Record<string, unknown>): Promise<void>;
  deleteOne(filter: Record<string, unknown>): Promise<void>;
  deleteMany(filter: Record<string, unknown>): Promise<void>;
  countDocuments(filter?: Record<string, unknown>): Promise<number>;
  aggregate(pipeline: Record<string, unknown>[]): Promise<Record<string, unknown>[]>;
}

class MongoCollectionImpl<T> implements MongoCollection<T> {
  constructor(private name: string) {}
  private async col() {
    const db = await getMongo();
    if (!db) throw new Error("MongoDB not connected");
    return db.collection(this.name);
  }
  async find(filter = {}, options: { sort?: Record<string, 1 | -1>; limit?: number; skip?: number } = {}) {
    const col = await this.col();
    let cursor = col.find(filter);
    if (options.sort) cursor = cursor.sort(options.sort);
    if (options.skip) cursor = cursor.skip(options.skip);
    if (options.limit) cursor = cursor.limit(options.limit);
    return (await cursor.toArray()) as T[];
  }
  async findOne(filter: Record<string, unknown>) {
    const col = await this.col();
    return (await col.findOne(filter)) as T | null;
  }
  async insertOne(doc: T) {
    const col = await this.col();
    const r = await col.insertOne(doc as Record<string, unknown>);
    return { insertedId: String(r.insertedId) };
  }
  async insertMany(docs: T[]) {
    if (!docs.length) return;
    const col = await this.col();
    await col.insertMany(docs as Record<string, unknown>[]);
  }
  async updateOne(filter: Record<string, unknown>, update: Record<string, unknown>, options?: { upsert?: boolean }) {
    const col = await this.col();
    await col.updateOne(filter, update, options);
  }
  async updateMany(filter: Record<string, unknown>, update: Record<string, unknown>) {
    const col = await this.col();
    await col.updateMany(filter, update);
  }
  async deleteOne(filter: Record<string, unknown>) {
    const col = await this.col();
    await col.deleteOne(filter);
  }
  async deleteMany(filter: Record<string, unknown>) {
    const col = await this.col();
    await col.deleteMany(filter);
  }
  async countDocuments(filter: Record<string, unknown> = {}) {
    const col = await this.col();
    return col.countDocuments(filter);
  }
  async aggregate(pipeline: Record<string, unknown>[]) {
    const col = await this.col();
    return (await col.aggregate(pipeline).toArray()) as Record<string, unknown>[];
  }
}

let dbPromise: Promise<Db> | null = null;

export async function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const mongo = await getMongo();
      if (!mongo) {
        // Surface the driver error (auth, DNS, TLS, Atlas IP allowlist) instead
        // of a bare "not connected", which hides the real cause in deploys.
        const cause = lastMongoError();
        throw new Error(cause ? `MongoDB-yə qoşulmaq alınmadı: ${cause}` : "MongoDB is required but not connected");
      }
      return {
        kind: "mongo" as const,
        collection<T = Record<string, unknown>>(name: string) {
          return new MongoCollectionImpl<T>(name);
        },
        async close() {},
      };
    })().catch((error: unknown) => {
      // A serverless instance stays warm between requests, so a failure must not
      // be cached: the next invocation retries the connection instead of
      // returning 503 until the container is recycled.
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

// Re-export for compatibility
export { env } from "../env.js";
