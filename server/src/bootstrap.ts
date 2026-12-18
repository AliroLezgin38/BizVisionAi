import { createHash } from "node:crypto";
import { getDb, type Db } from "./db/client.js";
import { INDEXES, migrate } from "./db/migrate.js";
import { REFERENCE_DATA, seedReference } from "./db/reference.js";
import { ensureDemoContent, seedDemo, seedKnowledge } from "./db/seed.js";
import { env, isDemoEnabled } from "./env.js";
import { collectSignals, generateRecommendations } from "./modules/ai/insights.js";
import { DEFAULT_RULES } from "./modules/tax/engine.js";
import { DEFAULT_SUGGESTIONS, seedAiSuggestions } from "./routes/ai.js";
import { DEFAULT_PLANS, seedPlans } from "./routes/commerce.js";
import { DEFAULT_TEMPLATES, seedContractTemplates } from "./routes/documents.js";
import { DEFAULT_TAX_MODES, seedTaxModes, seedTaxRules } from "./routes/tax.js";

/** Changes whenever the indexes or any seeded content change. */
const SEED_VERSION = createHash("sha1")
  .update(
    JSON.stringify([INDEXES, REFERENCE_DATA, DEFAULT_RULES, DEFAULT_TAX_MODES, DEFAULT_TEMPLATES, DEFAULT_PLANS, DEFAULT_SUGGESTIONS, isDemoEnabled]),
  )
  .digest("hex");

/** Indexes and platform content. Idempotent. */
export async function seedPlatform(db: Db): Promise<void> {
  await migrate(db);
  await Promise.all([
    seedReference(db),
    seedTaxRules(db),
    seedTaxModes(db),
    seedContractTemplates(db),
    seedPlans(db),
    seedAiSuggestions(db),
    seedKnowledge(db),
  ]);
}

/**
 * Startup shared by the long-running server (`index.ts`) and the Vercel function
 * (`serverless.ts`). The full seed runs once per release; every later cold start
 * costs a single read.
 */
export async function bootstrapDatabase(): Promise<Db> {
  const db = await getDb();
  const meta = await db.collection<{ key: string; version: string }>("system_meta").findOne({ key: "seed" });
  if (meta?.version === SEED_VERSION) return db;

  await seedPlatform(db);
  if (isDemoEnabled) {
    const demo = await seedDemo(db);
    if (demo) console.log(`[seed] demo hesab yaradıldı: ${demo.email}`);
    const scope = await ensureDemoContent(db);
    if (scope) {
      await collectSignals(db, scope.orgId).catch((error) => console.warn("[seed] siqnallar:", error));
      await generateRecommendations(db, scope.orgId).catch((error) => console.warn("[seed] tövsiyələr:", error));
    }
  }
  await db
    .collection("system_meta")
    .updateOne({ key: "seed" }, { $set: { version: SEED_VERSION, env: env.nodeEnv, at: new Date().toISOString() } }, { upsert: true });
  return db;
}
