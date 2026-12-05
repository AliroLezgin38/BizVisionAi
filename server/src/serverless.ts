import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "./app.js";
import { bootstrapDatabase } from "./bootstrap.js";
import { env } from "./env.js";

/**
 * Vercel Function entry point (mounted by `api/[...path].js`).
 *
 * The whole Express API runs inside a single serverless function, so the UI and
 * the API ship together as one Vercel project. Bootstrap runs once per cold
 * start and is cached for warm invocations, which also reuses the Mongo pool.
 */
type AppHandler = (req: IncomingMessage, res: ServerResponse) => unknown;

let ready: Promise<AppHandler> | null = null;

function bootstrap(): Promise<AppHandler> {
  return bootstrapDatabase().then((db) => createApp(db) as unknown as AppHandler);
}

/** Human-readable cause, with any connection string scrubbed out. */
function failureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const safe = raw.replace(/mongodb(\+srv)?:\/\/\S+/gi, "mongodb://***");
  if (!env.mongoUri) {
    return "MONGODB_URI təyin olunmayıb — Vercel → Settings → Environment Variables bölməsində əlavə edib yenidən deploy edin.";
  }
  const message = safe.startsWith("MongoDB") ? safe : `MongoDB-yə qoşulmaq alınmadı: ${safe}`;
  // The most common deploy-only failure: the Atlas cluster does not allow Vercel.
  if (/timed out|Server selection|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|allowlist|could not connect to any servers/i.test(safe)) {
    return `${message} — Atlas → Network Access bölməsində 0.0.0.0/0 (any IP) icazəsi əlavə edin.`;
  }
  if (/authentication failed|bad auth|SCRAM/i.test(safe)) {
    return `${message} — Atlas istifadəçi adı/parolu və MONGODB_URI dəyərini yoxlayın.`;
  }
  return message;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!ready) ready = bootstrap();

  let app: AppHandler;
  try {
    app = await ready;
  } catch (error) {
    // A failed bootstrap (database unreachable, bad credentials) is retried on
    // the next invocation instead of being cached for the instance lifetime.
    ready = null;
    console.error("[api] bootstrap failed:", error);
    if (!res.headersSent) {
      res.statusCode = 503;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      res.end(
        JSON.stringify({
          error: "Servis hazır deyil. Bir az sonra yenidən yoxlayın.",
          code: "service_unavailable",
          detail: failureMessage(error),
        }),
      );
    }
    return;
  }

  await (app(req, res) as unknown);
}
