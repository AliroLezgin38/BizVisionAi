/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Regenerates the demo organization's data in the configured database.
 *
 *   cd server && npx tsx src/scripts/reseed-demo.ts
 *
 * Destructive: it deletes the demo organization's sales, invoices, expenses,
 * contracts, counterparties, imports, notifications, trend signals and tax
 * obligations, then writes a fresh deterministic dataset. Users, sessions,
 * profile, subscription and audit log are preserved.
 */
import { getDb } from "../db/client.js";
import { seedPlatform } from "../bootstrap.js";
import { clearDemoContent, ensureDemoTeam, seedOrgContent } from "../db/demo-data.js";
import { collectSignals, generateRecommendations } from "../modules/ai/insights.js";
import { getProfile, refreshObligations } from "../lib/store.js";
import { addMonths, todayIso } from "../lib/dates.js";
import { closeMongo } from "../lib/mongo.js";

const TABLES = [
  "products",
  "sales",
  "expenses",
  "imports",
  "invoices",
  "invoice_lines",
  "contracts",
  "counterparties",
  "notifications",
  "trend_signals",
  "recommendations",
  "tax_obligations",
];

async function main() {
  const db = await getDb();
  await seedPlatform(db);

  const user = await db.collection<any>("users").findOne({ email: "demo@bizvision.az" });
  const membership = user ? await db.collection<any>("memberships").findOne({ user_id: user.id }) : null;
  const org = membership ? await db.collection<any>("organizations").findOne({ id: membership.org_id }) : null;
  const scope = (user && membership && org) ? { org_id: membership.org_id, user_id: user.id, name: org.name } : null;
  if (!scope) {
    console.error("[reseed] demo@bizvision.az tapılmadı — əvvəlcə serveri işə salın (seed yaradacaq).");
    process.exit(1);
  }

  console.log(`[reseed] ${scope.name} (${scope.org_id}) üçün məlumatlar yenilənir...`);
  await clearDemoContent(db, scope.org_id);
  await seedOrgContent(db, { orgId: scope.org_id, userId: scope.user_id });

  // Pre-compute tax obligations for the current and previous two months.
  const profile = await getProfile(db, scope.org_id);
  if (profile) {
    await refreshObligations(db, scope.org_id, profile, [0, 1, 2].map((offset) => addMonths(todayIso(), -offset).slice(0, 7)));
  }

  await ensureDemoTeam(db, scope.org_id);

  const signals = await collectSignals(db, scope.org_id).catch(() => []);
  const recommendations = await generateRecommendations(db, scope.org_id).catch(() => []);

  for (const table of TABLES) {
    const count = await db.collection(table).countDocuments({});
    console.log(`  ${table.padEnd(18)} ${count}`);
  }
  console.log(`[reseed] trend siqnalları: ${signals.length}, tövsiyələr: ${recommendations.length}`);
  console.log("[reseed] hazırdır.");

  await closeMongo().catch(() => undefined);
  await db.close();
}

main().catch((error) => {
  console.error("[reseed] alınmadı:", error);
  process.exit(1);
});
