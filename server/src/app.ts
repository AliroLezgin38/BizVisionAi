import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const helmet = require("helmet") as (options?: Record<string, unknown>) => (req: unknown, res: unknown, next: (err?: unknown) => void) => void;
const rateLimit = require("express-rate-limit") as (options?: Record<string, unknown>) => (req: unknown, res: unknown, next: (err?: unknown) => void) => void;
import type { Db } from "./db/client.js";
import { env } from "./env.js";
import { HttpError, handler } from "./lib/http.js";
import { authMiddleware, optionalAuthMiddleware } from "./lib/auth.js";
import { coreRoutes } from "./routes/core.js";
import { dataRoutes } from "./routes/data.js";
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
  app.use(cookieParser());

  app.use((req, res, next) => {
    const origin = req.header("origin");
    const allowed =
      origin &&
      (origin === env.appOrigin ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
        env.nodeEnv !== "production");
    if (allowed) {
      res.setHeader("access-control-allow-origin", origin);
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
  app.use("/api/v1/auth", authLimiter);

  app.get("/api/v1/health", (_req, res) => {
    res.json({ ok: true, service: "bizvision-api", db: db.kind, time: new Date().toISOString() });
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
      path === "/api/v1/reference"
    )
      return next();
    return requireAuth(req, res, next);
  });

  app.use(
    "/api/v1",
    coreRoutes(db),
    dataRoutes(db),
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
    const message = error instanceof Error ? error.message : "Gözlənilməz xəta";
    console.error("[api] unhandled error:", error);
    res.status(500).json({ error: "Daxili server xətası", code: "internal_error", detail: message });
  });

  return app;
}
