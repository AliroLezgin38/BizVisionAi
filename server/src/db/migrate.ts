import type { Db } from "./client.js";

type Index = [collection: string, keys: Record<string, 1 | -1>, options?: { unique?: boolean }];

/** Every index the API relies on. Creating an existing index is a no-op. */
export const INDEXES: Index[] = [
  ["users", { id: 1 }, { unique: true }],
  ["users", { email: 1 }, { unique: true }],
  ["sessions", { token_hash: 1 }],
  ["sessions", { user_id: 1 }],
  ["sessions", { expires_at: 1 }],
  ["password_resets", { token_hash: 1 }],
  ["memberships", { user_id: 1, org_id: 1 }, { unique: true }],
  ["memberships", { org_id: 1 }],
  ["organizations", { id: 1 }, { unique: true }],
  ["business_profiles", { org_id: 1 }, { unique: true }],
  ["subscriptions", { org_id: 1 }],
  ["payments", { org_id: 1, created_at: -1 }],
  ["payments", { provider_ref: 1 }],
  ["api_keys", { key_hash: 1 }],
  ["api_keys", { org_id: 1 }],
  ["webhooks", { org_id: 1 }],
  ["integrations", { org_id: 1 }],
  ["products", { org_id: 1, name: 1 }],
  ["products", { id: 1 }],
  ["sales", { org_id: 1, occurred_on: -1, created_at: -1 }],
  ["sales", { org_id: 1, product_id: 1, occurred_on: -1 }],
  ["sales", { org_id: 1, import_id: 1 }],
  ["sales", { id: 1 }],
  ["expenses", { org_id: 1, occurred_on: -1 }],
  ["expenses", { org_id: 1, import_id: 1 }],
  ["imports", { org_id: 1, created_at: -1 }],
  ["contracts", { org_id: 1, created_at: -1 }],
  ["contracts", { id: 1 }],
  ["invoices", { org_id: 1, created_at: -1 }],
  ["invoices", { id: 1 }],
  ["invoice_lines", { invoice_id: 1, ordinal: 1 }],
  ["counterparties", { org_id: 1, name: 1 }],
  ["tax_obligations", { org_id: 1, rule_code: 1, period_start: 1 }, { unique: true }],
  ["tax_obligations", { status: 1, due_date: 1 }],
  ["tax_rules", { code: 1, version: 1 }, { unique: true }],
  ["tax_modes", { value: 1 }, { unique: true }],
  ["contract_templates", { code: 1, version: 1 }, { unique: true }],
  ["plans", { id: 1 }, { unique: true }],
  ["reference_data", { key: 1 }, { unique: true }],
  ["counters", { key: 1 }, { unique: true }],
  ["system_meta", { key: 1 }, { unique: true }],
  ["notifications", { org_id: 1, created_at: -1 }],
  ["trend_signals", { org_id: 1, captured_at: -1 }],
  ["recommendations", { org_id: 1, status: 1, score: -1 }],
  ["ai_documents", { org_id: 1 }],
  ["ai_chunks", { org_id: 1 }],
  ["ai_conversations", { org_id: 1, created_at: -1 }],
  ["ai_messages", { conversation_id: 1, created_at: 1 }],
  ["audit_log", { org_id: 1, created_at: -1 }],
  ["feedback", { created_at: -1 }],
];

/**
 * Creates the indexes. A unique index that clashes with legacy duplicates is
 * created as a plain one instead, so old data never blocks a deploy.
 */
export async function migrate(db: Db): Promise<void> {
  await Promise.all(
    INDEXES.map(async ([name, keys, options]) => {
      const collection = db.collection(name);
      try {
        await collection.createIndex(keys, options);
      } catch (error) {
        console.warn(`[migrate] ${name} ${JSON.stringify(keys)}:`, error instanceof Error ? error.message : error);
        if (options?.unique) await collection.createIndex(keys).catch(() => undefined);
      }
    }),
  );
}
