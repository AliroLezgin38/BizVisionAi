import { bootstrapDatabase } from "./bootstrap.js";
import { runDailyJobs } from "./modules/jobs/daily.js";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { closeMongo } from "./lib/mongo.js";

async function bootstrap() {
  const db = await bootstrapDatabase();
  console.log(`[db] connected (${db.kind})`);

  const jobs = () => void runDailyJobs(db).catch((error) => console.error("[jobs]", error));
  jobs();
  setInterval(jobs, 6 * 60 * 60 * 1000).unref();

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
