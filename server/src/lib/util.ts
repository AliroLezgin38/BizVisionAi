/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHmac } from "node:crypto";
import type { Db } from "../db/client.js";

/** Strip characters that would break naive text matching. */
export function sqliteSafe(value: string): string {
  return value.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

export async function fireWebhooks(
  db: Db,
  orgId: string,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const hooks = (await db.collection<any>("webhooks").find({ org_id: orgId })).filter((h: any) => h.active === 1);
  await Promise.all(
    hooks.map(async (hook) => {
      let events: string[];
      try {
        events = JSON.parse(hook.events) as string[];
      } catch {
        events = [];
      }
      if (events.length && !events.includes(event) && !events.includes("*")) return;
      const body = JSON.stringify({ event, occurredAt: new Date().toISOString(), data: payload });
      const signature = createHmac("sha256", hook.secret || "bizvision").update(body).digest("hex");
      try {
        await fetch(hook.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-bizvision-signature": signature },
          body,
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        // Webhook delivery is best-effort; failures are visible in the API log.
      }
    }),
  );
}
