import { bootstrapDatabase } from "./bootstrap.js";
import { sendDueReminders } from "./routes/commerce.js";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { closeMongo, isMongoConfigured, mongoStatus } from "./lib/mongo.js";

async function bootstrap() {
  const db = await bootstrapDatabase();
  console.log(`[db] connected (${db.kind})`);

  await sendDueReminders(db).catch(() => 0);
  setInterval(
    () => {
      void sendDueReminders(db).catch(() => 0);
    },
    6 * 60 * 60 * 1000,
  ).unref();

  if (isMongoConfigured) {
    const status = await mongoStatus();
    console.log(
      status.connected
        ? `[mongo] connected (${status.database}) — ${status.collections.length} kolleksiya`
        : `[mongo] bağlantı qurulmadı: ${status.error ?? "naməlum xəta"}`,
    );
  }

  const app = createApp(db);
  const server = app.listen(env.port, "127.0.0.1", () => {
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
  console.error("[boot] failed:", error);
  process.exit(1);
});
