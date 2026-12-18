import type { AnyBulkWriteOperation, Document } from "mongodb";
import { getMongo, lastMongoError } from "../lib/mongo.js";

/** Thin typed wrapper over the MongoDB driver used by every route and module. */
export interface Db {
  readonly kind: "mongo";
  collection<T = Record<string, unknown>>(name: string): MongoCollection<T>;
  close(): Promise<void>;
}

export interface FindOptions {
  sort?: Record<string, 1 | -1>;
  limit?: number;
  skip?: number;
  projection?: Record<string, 0 | 1>;
}

type Filter = Record<string, unknown>;

const isDuplicateKey = (error: unknown) => (error as { code?: number } | null)?.code === 11000;

export class MongoCollection<T> {
  constructor(private readonly name: string) {}

  private async col() {
    const db = await getMongo();
    if (!db) throw new Error(`MongoDB-yə qoşulmaq alınmadı: ${lastMongoError() ?? "bağlantı yoxdur"}`);
    return db.collection(this.name);
  }

  async find(filter: Filter = {}, options: FindOptions = {}): Promise<T[]> {
    const col = await this.col();
    // `_id` is internal; documents are addressed by their own `id`.
    let cursor = col.find(filter, { projection: options.projection ? { _id: 0, ...options.projection } : { _id: 0 } });
    if (options.sort) cursor = cursor.sort(options.sort);
    if (options.skip) cursor = cursor.skip(options.skip);
    if (options.limit) cursor = cursor.limit(options.limit);
    return (await cursor.toArray()) as T[];
  }

  async findOne(filter: Filter, options: { sort?: Record<string, 1 | -1> } = {}): Promise<T | null> {
    const col = await this.col();
    return (await col.findOne(filter, { projection: { _id: 0 }, sort: options.sort })) as T | null;
  }

  async insertOne(doc: T): Promise<void> {
    const col = await this.col();
    // The driver adds `_id` to the object it is given, so hand it a copy.
    await col.insertOne({ ...(doc as Document) });
  }

  async insertMany(docs: T[]): Promise<void> {
    const col = await this.col();
    for (let start = 0; start < docs.length; start += 1000) {
      await col.insertMany(docs.slice(start, start + 1000).map((doc) => ({ ...(doc as Document) })), { ordered: false });
    }
  }

  async updateOne(filter: Filter, update: Record<string, unknown>, options?: { upsert?: boolean }): Promise<number> {
    const col = await this.col();
    return (await col.updateOne(filter, update, options)).matchedCount;
  }

  async updateMany(filter: Filter, update: Record<string, unknown>): Promise<number> {
    const col = await this.col();
    return (await col.updateMany(filter, update)).modifiedCount;
  }

  async findOneAndUpdate(filter: Filter, update: Record<string, unknown>): Promise<T | null> {
    const col = await this.col();
    return (await col.findOneAndUpdate(filter, update, { returnDocument: "after", projection: { _id: 0 } })) as T | null;
  }

  async findOneAndDelete(filter: Filter): Promise<T | null> {
    const col = await this.col();
    return (await col.findOneAndDelete(filter, { projection: { _id: 0 } })) as T | null;
  }

  async bulkWrite(operations: AnyBulkWriteOperation[]): Promise<void> {
    if (!operations.length) return;
    const col = await this.col();
    await col.bulkWrite(operations, { ordered: false });
  }

  /** Inserts unless a unique index says the row already exists. */
  async insertIfMissing(doc: T): Promise<void> {
    try {
      await this.insertOne(doc);
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
    }
  }

  async deleteMany(filter: Filter): Promise<number> {
    const col = await this.col();
    return (await col.deleteMany(filter)).deletedCount;
  }

  async deleteOne(filter: Filter): Promise<number> {
    const col = await this.col();
    return (await col.deleteOne(filter)).deletedCount;
  }

  async countDocuments(filter: Filter = {}): Promise<number> {
    const col = await this.col();
    return col.countDocuments(filter);
  }

  async aggregate<R = Record<string, unknown>>(pipeline: Record<string, unknown>[]): Promise<R[]> {
    const col = await this.col();
    return (await col.aggregate(pipeline).toArray()) as R[];
  }

  async createIndex(keys: Record<string, 1 | -1>, options: { unique?: boolean; partialFilterExpression?: Document } = {}): Promise<void> {
    const col = await this.col();
    await col.createIndex(keys, options);
  }
}

const db: Db = {
  kind: "mongo",
  collection<T = Record<string, unknown>>(name: string) {
    return new MongoCollection<T>(name);
  },
  async close() {},
};

export async function getDb(): Promise<Db> {
  if (!(await getMongo())) {
    // Surface the driver error (auth, DNS, TLS, Atlas IP allowlist) instead of a
    // bare "not connected", which hides the real cause in deploys.
    const cause = lastMongoError();
    throw new Error(cause ? `MongoDB-yə qoşulmaq alınmadı: ${cause}` : "MongoDB is required but not connected");
  }
  return db;
}
