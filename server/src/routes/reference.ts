import { Router } from "express";
import type { Db } from "../db/client.js";
import { handler } from "../lib/http.js";
import { getReference, REFERENCE_DATA } from "../db/reference.js";

/**
 * Public read-only reference catalogs (legal forms, statuses, role labels …).
 * The site renders these lists from MongoDB instead of hardcoded arrays.
 */
export function referenceRoutes(db: Db): Router {
  const router = Router();

  router.get(
    "/reference",
    handler(async (_req, res) => {
      const keys = Object.keys(REFERENCE_DATA);
      const groups: Record<string, unknown[]> = {};
      for (const key of keys) {
        groups[key] = await getReference(db, key, REFERENCE_DATA[key]);
      }
      res.json({ groups });
    }),
  );

  return router;
}
