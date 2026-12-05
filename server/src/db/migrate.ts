import type { Db } from "./client.js";

/** MongoDB is schemaless; nothing to migrate. Kept for compatibility. */
export async function migrate(_db: Db): Promise<void> {
  void _db;
  return;
}
