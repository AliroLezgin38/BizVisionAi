import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { env } from "../env.js";

export type Param = unknown;

export interface Db {
  readonly kind: "pglite" | "pg";
  query<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T | null>;
  close(): Promise<void>;
}

/**
 * All timestamps are stored as ISO-8601 TEXT and all money as INTEGER qəpik,
 * so the embedded PGlite driver and a real PostgreSQL behave identically.
 */
function wrapPglite(db: PGlite): Db {
  return {
    kind: "pglite",
    async query<T>(sql: string, params: Param[] = []) {
      const res = await db.query<T>(sql, params);
      return res.rows;
    },
    async one<T>(sql: string, params: Param[] = []) {
      const res = await db.query<T>(sql, params);
      return res.rows[0] ?? null;
    },
    async close() {
      await db.close();
    },
  };
}

function wrapPg(pool: pg.Pool): Db {
  return {
    kind: "pg",
    async query<T>(sql: string, params: Param[] = []) {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    async one<T>(sql: string, params: Param[] = []) {
      const res = await pool.query(sql, params);
      return (res.rows[0] as T) ?? null;
    },
    async close() {
      await pool.end();
    },
  };
}

let dbPromise: Promise<Db> | null = null;

export async function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      if (env.databaseUrl) {
        const pool = new pg.Pool({
          connectionString: env.databaseUrl,
          ssl: env.databaseUrl.includes("sslmode=disable") ? false : { rejectUnauthorized: false },
          max: 10,
        });
        await pool.query("SELECT 1");
        return wrapPg(pool);
      }
      const dataDir = new URL("../../data/pglite", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
      mkdirSync(dataDir, { recursive: true });
      const pglite = new PGlite(dataDir);
      await pglite.waitReady;
      return wrapPglite(pglite);
    })();
  }
  return dbPromise;
}
