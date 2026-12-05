import { getDb, type Db } from "./db/client.js";
import { migrate } from "./db/migrate.js";
import { seedReference } from "./db/reference.js";
import { ensureDemoContent, seedDemo, seedKnowledge } from "./db/seed.js";
import { env } from "./env.js";
import { collectSignals, generateRecommendations, seedAiSuggestions } from "./routes/ai.js";
import { seedPlans } from "./routes/commerce.js";
import { seedContractTemplates } from "./routes/documents.js";
import { seedTaxModes, seedTaxRules } from "./routes/tax.js";

/**
 * Shared startup sequence for the long-running server (`index.ts`) and for the
 * Vercel function (`serverless.ts`): connect to MongoDB, make sure reference
 * data exists and re-index knowledge chunks when the embedding model changed.
 * Every seed step is idempotent, so a cold start on Vercel is safe.
 */
export async function bootstrapDatabase(): Promise<Db> {
  const db = await getDb();

  await migrate(db);
  await seedReference(db);
  await seedTaxRules(db);
  await seedTaxModes(db);
  await seedContractTemplates(db);
  await seedPlans(db);
  await seedAiSuggestions(db);
  await seedKnowledge(db);

  // Demo data is a development convenience; on Vercel set SEED_DEMO=true when
  // the deployed instance should expose the demo account too.
  if (env.nodeEnv !== "production" || env.seedDemo) {
    const demo = await seedDemo(db);
    if (demo) {
      console.log(`[seed] demo hesab yaradıldı: ${demo.email} / ${demo.password}`);
    }
    // Existing databases also get the richer dataset and fresh AI signals.
    const scope = await ensureDemoContent(db);
    if (scope) {
      await collectSignals(db, scope.orgId).catch(() => []);
      await generateRecommendations(db, scope.orgId).catch(() => []);
    }
  }

  return db;
}
