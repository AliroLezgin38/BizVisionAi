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
  const hooks = await db.query<{ url: string; secret: string; events: string }>(
    `SELECT url, secret, events FROM webhooks WHERE org_id = $1 AND active = 1`,
    [orgId],
  );
  await Promise.all(
    hooks.map(async (hook) => {
      let events: string[] = [];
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
