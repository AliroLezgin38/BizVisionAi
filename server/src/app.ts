import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { Db } from "./db/client.js";
import { env, isProduction } from "./env.js";
import { HttpError, forbidden, handler } from "./lib/http.js";
import { pingMongo } from "./lib/mongo.js";
import { runDailyJobs } from "./modules/jobs/daily.js";
import { authMiddleware, optionalAuthMiddleware } from "./lib/auth.js";
import { coreRoutes } from "./routes/core.js";
import { dataRoutes } from "./routes/data.js";
import { importRoutes } from "./routes/imports.js";
import { taxRoutes } from "./routes/tax.js";
import { documentsRoutes } from "./routes/documents.js";
import { aiRoutes } from "./routes/ai.js";
import { commerceRoutes, handleEpointWebhook } from "./routes/commerce.js";
import { referenceRoutes } from "./routes/reference.js";

export function createApp(db: Db) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: false,
      contentSecurityPolicy: false,
    }),
  );
  app.use(express.json({ limit: "2mb" }));
  // The payment provider posts its callback as a form.
  app.use("/api/v1/billing/webhook", express.urlencoded({ extended: false, limit: "64kb" }));
  app.use(cookieParser());

  app.use((req, res, next) => {
    const origin = req.header("origin");
    const allowed =
      origin &&
      (origin === env.appOrigin ||
        !isProduction);
    if (allowed) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "origin");
      res.setHeader("access-control-allow-credentials", "true");
      res.setHeader("access-control-allow-headers", "content-type, authorization");
      res.setHeader("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });

  const authLimiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Çox sayda cəhd. Bir az sonra yenidən yoxlayın.", code: "rate_limited" },
  });
  // Only credential checks are limited; /auth/me runs on every page load.
  for (const path of ["login", "register", "forgot", "reset"]) app.use(`/api/v1/auth/${path}`, authLimiter);

  app.get("/api/v1/health", handler(async (_req, res) => {
    const connected = await pingMongo();
    res.status(connected ? 200 : 503).json({ ok: connected, service: "bizvision-api", db: db.kind, time: new Date().toISOString() });
  }));

  // Vercel Cron sends CRON_SECRET as a bearer token.
  app.get("/api/v1/cron/daily", handler(async (req, res) => {
    if (!env.cronSecret || req.header("authorization") !== `Bearer ${env.cronSecret}`) throw forbidden();
    res.json({ ok: true, ...(await runDailyJobs(db)) });
  }));

  // API responses are per-company and must never be stored by shared caches;
  // the public catalogs override this header themselves.
  app.use("/api/v1", (_req, res, next) => {
    res.setHeader("cache-control", "private, no-store");
    next();
  });

  const requireAuth = authMiddleware(db);
  const attachAuth = optionalAuthMiddleware(db);

  // Only the provider callback is public; everything else needs a session or API key.
  app.post("/api/v1/billing/webhook", handler(async (req, res) => {
    await handleEpointWebhook(db, (req.body ?? {}) as Record<string, unknown>);
    res.json({ ok: true });
  }));

  app.use("/api/v1", (req, res, next) => {
    const path = req.originalUrl.split("?")[0] ?? "";
    // /auth/me and /auth/logout resolve the session but never reject an anonymous visitor.
    if (path === "/api/v1/auth/me" || path === "/api/v1/auth/logout") return attachAuth(req, res, next);
    if (
      path.startsWith("/api/v1/auth/") ||
      path === "/api/v1/health" ||
      path === "/api/v1/tax/modes" ||
      path === "/api/v1/billing/plans" ||
      path === "/api/v1/reference"
    )
      return next();
    return requireAuth(req, res, next);
  });

  app.use(
    "/api/v1",
    coreRoutes(db),
    dataRoutes(db),
    importRoutes(db),
    taxRoutes(db),
    documentsRoutes(db),
    aiRoutes(db),
    commerceRoutes(db),
    referenceRoutes(db),
  );

  app.use((req, res) => {
    res.status(404).json({ error: "Endpoint tapılmadı", code: "not_found", path: req.path });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    void _next;
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, code: error.code, details: error.details });
      return;
    }
    const { name, type, message } = error as { name?: string; type?: string; message?: string };
    if (name === "MulterError") {
      res.status(400).json({ error: "Fayl qəbul edilmədi: ölçü 4 MB-dan çox olmamalıdır.", code: "bad_upload" });
      return;
    }
    if (type === "entity.parse.failed" || type === "entity.too.large") {
      res.status(400).json({ error: "Sorğu oxunmadı", code: "bad_request" });
      return;
    }
    console.error("[api] unhandled error:", error);
    res.status(500).json({ error: "Daxili server xətası", code: "internal_error", ...(isProduction ? {} : { detail: message }) });
  });

  return app;
}
