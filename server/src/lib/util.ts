import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import type { Db } from "../db/client.js";

/** Escapes user text so it can be matched literally inside a RegExp. */
export function searchRegex(text: string): RegExp {
  return new RegExp(text.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

const privateRanges = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3],
] as const) privateRanges.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) {
  privateRanges.addSubnet(net, prefix, "ipv6");
}

function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const ip = mapped ? mapped[1] : address;
  return privateRanges.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
}

/** Webhooks may only reach public HTTPS hosts, never the internal network. */
export async function isPublicHttpsUrl(raw: string): Promise<boolean> {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return false;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    return addresses.length > 0 && addresses.every(({ address }) => !isPrivateAddress(address));
  } catch {
    return false;
  }
}

interface WebhookRow {
  url: string;
  secret: string;
  events: string;
}

/** Delivers an event to the organisation's webhooks. Best effort: never throws. */
export async function fireWebhooks(db: Db, orgId: string, event: string, payload: Record<string, unknown>): Promise<void> {
  try {
    const hooks = await db.collection<WebhookRow>("webhooks").find({ org_id: orgId, active: 1 });
    await Promise.all(
      hooks.map(async (hook) => {
        const events = JSON.parse(hook.events || "[]") as string[];
        if (events.length && !events.includes(event) && !events.includes("*")) return;
        if (!(await isPublicHttpsUrl(hook.url))) return;
        const body = JSON.stringify({ event, occurredAt: new Date().toISOString(), data: payload });
        const signature = createHmac("sha256", hook.secret || "bizvision").update(body).digest("hex");
        await fetch(hook.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-bizvision-signature": signature },
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(4000),
        });
      }),
    );
  } catch (error) {
    console.warn(`[webhook] ${event}:`, error instanceof Error ? error.message : error);
  }
}

/** Runs `task` over the items with at most `size` in flight. */
export async function inBatches<T>(items: T[], size: number, task: (item: T) => Promise<unknown>): Promise<void> {
  for (let start = 0; start < items.length; start += size) {
    await Promise.all(items.slice(start, start + size).map(task));
  }
}
