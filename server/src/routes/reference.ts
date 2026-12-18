import { Router } from "express";
import type { Db } from "../db/client.js";
import { getReferenceGroups } from "../db/reference.js";
import { isDemoEnabled, isMailConfigured } from "../env.js";
import { handler } from "../lib/http.js";

/** Public read-only catalogs (legal forms, statuses, role labels …). */
export function referenceRoutes(db: Db): Router {
  const router = Router();

  router.get(
    "/reference",
    handler(async (_req, res) => {
      res.setHeader("cache-control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
      res.json({ groups: await getReferenceGroups(db), demo: isDemoEnabled, passwordReset: isMailConfigured });
    }),
  );

  return router;
}
