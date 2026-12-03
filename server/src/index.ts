import { getDb } from "./db/client.js";
import { migrate } from "./db/migrate.js";
import { ensureDemoContent, seedDemo, seedKnowledge } from "./db/seed.js";
import { seedTaxRules } from "./routes/tax.js";
import { seedContractTemplates } from "./routes/documents.js";
import { sendDueReminders } from "./routes/commerce.js";
import { collectSignals, generateRecommendations } from "./routes/ai.js";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { closeMongo, isMongoConfigured, mongoStatus } from "./lib/mongo.js";

async function bootstrap() {
  const db = await getDb();
  // eslint-disable-next-line no-console
  console.log(`[db] connected (${db.kind})`);

  await migrate(db);
  await seedTaxRules(db);
  await seedContractTemplates(db);
  await seedKnowledge(db);

  if (env.nodeEnv !== "production") {
    const demo = await seedDemo(db);
    if (demo) {
      // eslint-disable-next-line no-console
      console.log(`[seed] demo hesab yaradıldı: ${demo.email} / ${demo.password}`);
    }
    // Existing databases also get the richer dataset and fresh AI signals.
    const scope = await ensureDemoContent(db);
    if (scope) {
      await collectSignals(db, scope.orgId).catch(() => []);
      await generateRecommendations(db, scope.orgId).catch(() => []);
    }
  }

  await sendDueReminders(db).catch(() => 0);
  setInterval(
    () => {
      void sendDueReminders(db).catch(() => 0);
    },
    6 * 60 * 60 * 1000,
  ).unref();

  if (isMongoConfigured) {
    const status = await mongoStatus();
    // eslint-disable-next-line no-console
    console.log(
      status.connected
        ? `[mongo] connected (${status.database}) — ${status.collections.length} kolleksiya`
        : `[mongo] bağlantı qurulmadı: ${status.error ?? "naməlum xəta"}`,
    );
  }

  const app = createApp(db);
  const server = app.listen(env.port, "127.0.0.1", () => {
    // eslint-disable-next-line no-console
    console.log(`[api] BizVision API listening on http://127.0.0.1:${env.port}/api/v1`);
  });

  const shutdown = async () => {
    server.close();
    await closeMongo().catch(() => undefined);
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("[boot] failed:", error);
  process.exit(1);
});
