import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "./app.js";
import { bootstrapDatabase } from "./bootstrap.js";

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
      res.end(
        JSON.stringify({
          error: "Servis hazır deyil. Bir az sonra yenidən yoxlayın.",
          code: "service_unavailable",
          detail: error instanceof Error ? error.message : "naməlum xəta",
        }),
      );
    }
    return;
  }

  await (app(req, res) as unknown);
}
