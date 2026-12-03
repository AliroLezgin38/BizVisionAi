import { Router } from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, forbidden, badRequest, unavailable, pageParams } from "../lib/http.js";
import { requireOrg, requireRole, audit, notify } from "../lib/auth.js";
import { nowIso, todayIso, monthRange, formatAzMonth, formatAzDate, addDays, yearOf, monthOf, daysBetween } from "../lib/dates.js";
import { formatQepik, azn } from "../lib/money.js";
import { getOrgName, getProfile, monthlySeries, byProduct, analyticsSummary } from "../lib/store.js";
import { renderMonthlyReportPdf } from "../lib/pdf.js";
import { fireWebhooks } from "../lib/util.js";
import { mongoStatus, recentAuditEvents } from "../lib/mongo.js";
import { env, isBillingConfigured } from "../env.js";

export const PLANS = [
  {
    id: "starter",
    name: "Starter",
    priceAzn: 4900,
    features: ["Müqavilə generatoru", "Vergi xəbərdarlıqları", "Əsas satış analitikası", "2 istifadəçi"],
  },
  {
    id: "pro",
    name: "Pro",
    priceAzn: 9900,
    features: [
      "Starter-ın bütün imkanları",
      "Kontragent risk yoxlanışı",
      "AI trend araşdırması",
      "Məhsul tövsiyələri",
      "Limitsiz satış qeydi",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    priceAzn: 19900,
    features: [
      "Pro-nun bütün imkanları",
      "ERP/1C inteqrasiyaları",
      "Fərdi AI modelləri",
      "Prioritet hüquq/vergi dəstəyi",
    ],
  },
];

async function requireAdmin(req: Parameters<typeof requireOrg>[0]): Promise<void> {
  if (!req.auth) throw forbidden();
  const { getDb } = await import("../db/client.js");
  const db = await getDb();
  const user = await db.one<{ role: string }>(`SELECT role FROM users WHERE id = $1`, [req.auth.userId]);
  if (user?.role !== "admin") throw forbidden("Yalnız platforma administratoru bu bölməyə girə bilər");
}

const VOEN_RE = /^\d{10}$/;

export function commerceRoutes(db: Db): Router {
  const router = Router();

  // ---------------- Counterparties ----------------
  router.get(
    "/counterparties",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const search = String(req.query.search ?? "").trim();
      const params: (string | number)[] = [auth.orgId];
      let where = `org_id = $1`;
      if (search) {
        params.push(`%${search.toLowerCase()}%`);
        where += ` AND (LOWER(name) LIKE $${params.length} OR voen LIKE $${params.length})`;
      }
      const rows = await db.query(
        `SELECT * FROM counterparties WHERE ${where} ORDER BY name ASC LIMIT ${limit} OFFSET ${offset}`,
        params,
      );
      const total = await db.one<{ count: number }>(
        `SELECT COUNT(*) AS count FROM counterparties WHERE ${where}`,
        params,
      );
      res.json({ counterparties: rows, total: Number(total?.count ?? 0) });
    }),
  );

  router.post(
    "/counterparties",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          name: z.string().min(2).max(200),
          voen: z.string().regex(VOEN_RE, "VÖEN 10 rəqəmdən ibarət olmalıdır"),
          notes: z.string().max(500).default(""),
        }),
        req.body,
      );
      const id = randomUUID();
      await db.query(
        `INSERT INTO counterparties (id, org_id, name, voen, status, verification_status, notes, created_at)
         VALUES ($1,$2,$3,$4,'unknown','format_only',$5,$6)`,
        [id, auth.orgId, body.name, body.voen, body.notes, nowIso()],
      );
      res.status(201).json({ id });
    }),
  );

  router.put(
    "/counterparties/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          name: z.string().min(2).max(200),
          voen: z.string().regex(VOEN_RE, "VÖEN 10 rəqəmdən ibarət olmalıdır"),
          status: z.enum(["unknown", "active", "risky", "inactive"]).default("unknown"),
          notes: z.string().max(500).default(""),
        }),
        req.body,
      );
      const existing = await db.one(`SELECT id FROM counterparties WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!existing) throw notFound("Kontragent tapılmadı");
      await db.query(
        `UPDATE counterparties SET name=$1, voen=$2, status=$3, notes=$4, verification_status='manual' WHERE id=$5`,
        [body.name, body.voen, body.status, body.notes, req.params.id],
      );
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/counterparties/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.query(`DELETE FROM counterparties WHERE id = $1 AND org_id = $2`, [req.params.id, auth.orgId]);
      res.json({ ok: true });
    }),
  );

  /**
   * Format validation always runs. Live status lookup is disabled by default
   * because the State Tax Service publishes no machine API — enable
   * VOEN_AUTOCHECK only after a legal review of the portal's terms.
   */
  router.post(
    "/counterparties/:id/verify",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const row = await db.one<{ id: string; voen: string; name: string }>(
        `SELECT id, voen, name FROM counterparties WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!row) throw notFound("Kontragent tapılmadı");
      if (!VOEN_RE.test(row.voen)) {
        await db.query(`UPDATE counterparties SET status='risky', verification_status='invalid_voen' WHERE id=$1`, [
          row.id,
        ]);
        return res.json({
          status: "risky",
          verified: false,
          message: "VÖEN formatı yanlışdır (10 rəqəm tələb olunur).",
          manualUrl: "https://new.e-taxes.gov.az/etaxes/services/taxpayer-info",
        });
      }

      if (!env.voenAutocheck) {
        await db.query(`UPDATE counterparties SET verification_status='format_only', last_checked_at=$1 WHERE id=$2`, [
          nowIso(),
          row.id,
        ]);
        await audit(db, req, "counterparty.verify.format", "counterparty", row.id);
        return res.json({
          status: "unknown",
          verified: false,
          message:
            "VÖEN formatı düzgündür. Rəsmi statusun avtomatik yoxlanması üçün DVX portalında əl ilə yoxlama aparılmalıdır (açıq maşın API-si yoxdur).",
          manualUrl: "https://new.e-taxes.gov.az/etaxes/services/taxpayer-info",
        });
      }

      try {
        const url = `https://new.e-taxes.gov.az/etaxes/services/taxpayer-info?tin=${encodeURIComponent(row.voen)}`;
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
        const html = await response.text();
        const isRisky = /Riskli vergi ödəyicisi deyildir/i.test(html) ? false : /riskli/i.test(html);
        const isActive = /Aktiv/i.test(html);
        const vatRegistered = /ƏDV qeydiyyatındadır/i.test(html);
        const active = isActive && !isRisky;
        await db.query(
          `UPDATE counterparties SET status=$1, vat_registered=$2, last_checked_at=$3,
              verification_source='e-taxes', verification_status='auto' WHERE id=$4`,
          [active ? "active" : "risky", vatRegistered ? 1 : 0, nowIso(), row.id],
        );
        res.json({
          status: active ? "active" : "risky",
          verified: true,
          vatRegistered,
          message: active ? "Vergi ödəyicisi aktivdir." : "Riskli və ya aktiv olmayan vergi ödəyicisi.",
          manualUrl: url,
        });
      } catch {
        res.json({
          status: "unknown",
          verified: false,
          message: "Avtomatik yoxlama alınmadı. DVX portalında əl ilə yoxlayın.",
          manualUrl: `https://new.e-taxes.gov.az/etaxes/services/taxpayer-info?tin=${row.voen}`,
        });
      }
    }),
  );

  // ---------------- Billing ----------------
  router.get(
    "/billing/plans",
    handler(async (_req, res) => {
      res.json({ plans: PLANS, currency: "AZN", billingConfigured: isBillingConfigured });
    }),
  );

  router.get(
    "/billing/subscription",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const subscription = await db.one(
        `SELECT * FROM subscriptions WHERE org_id = $1`,
        [auth.orgId],
      );
      const payments = await db.query(
        `SELECT id, amount, currency, status, provider, paid_at FROM payments WHERE org_id = $1 ORDER BY paid_at DESC LIMIT 12`,
        [auth.orgId],
      );
      res.json({ subscription, payments, billingConfigured: isBillingConfigured, plans: PLANS });
    }),
  );

  router.post(
    "/billing/checkout",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(z.object({ plan: z.enum(["starter", "pro", "enterprise"]) }), req.body);
      const plan = PLANS.find((item) => item.id === body.plan);
      if (!plan) throw badRequest("Plan tapılmadı");

      if (!isBillingConfigured) {
        throw unavailable(
          "Ödəniş provayderi (Epoint) konfiqurasiya olunmayıb. EPOINT_PUBLIC_KEY və EPOINT_PRIVATE_KEY əlavə edin.",
        );
      }

      const orderId = randomUUID();
      const payload = {
        public_key: env.epoint.publicKey,
        amount: (plan.priceAzn / 100).toFixed(2),
        currency: "AZN",
        language: "az",
        order_id: orderId,
        description: `BizVision ${plan.name} abunəliyi`,
        success_redirect_url: `${env.appOrigin}/settings?payment=success`,
        error_redirect_url: `${env.appOrigin}/settings?payment=error`,
        result_url: `${env.appOrigin.replace(/\/$/, "")}/api/v1/billing/webhook`,
      };
      const signature = createHash("sha1")
        .update(
          `${payload.public_key}${payload.amount}${payload.currency}${payload.order_id}${payload.description}${payload.success_redirect_url}${payload.error_redirect_url}${env.epoint.privateKey}`,
        )
        .digest("base64");

      const response = await fetch(`${env.epoint.baseUrl}/request`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, signature }),
      });
      const data = (await response.json().catch(() => ({}))) as { redirect_url?: string; status?: string };

      await db.query(
        `INSERT INTO payments (id, org_id, amount, currency, status, provider, provider_ref, raw)
         VALUES ($1,$2,$3,'AZN','pending','epoint',$4,$5)`,
        [randomUUID(), auth.orgId, plan.priceAzn, orderId, JSON.stringify(data)],
      );
      if (data.status !== "success" || !data.redirect_url) {
        throw badRequest("Ödəniş səhifəsi yaradılmadı. Zəhmət olmasa sonra yenidən cəhd edin.");
      }
      res.json({ redirectUrl: data.redirect_url, orderId });
    }),
  );

  router.post(
    "/billing/webhook",
    handler(async (req, res) => {
      await handleEpointWebhook(db, (req.body ?? {}) as Record<string, unknown>);
      res.json({ ok: true });
    }),
  );

  /** Development-only plan activation; disabled in production. */
  router.post(
    "/billing/dev-activate",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      if (env.nodeEnv === "production") throw forbidden("İstehsalda əl ilə aktivləşdirmə mümkün deyil");
      const body = parse(z.object({ plan: z.enum(["starter", "pro", "enterprise"]) }), req.body);
      const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
      await db.query(
        `UPDATE subscriptions SET plan = $1, status = 'active', provider = 'manual',
            current_period_end = $2, updated_at = $3 WHERE org_id = $4`,
        [body.plan, end, nowIso(), auth.orgId],
      );
      await audit(db, req, "billing.dev_activate", "subscription", auth.orgId, body);
      res.json({ ok: true, plan: body.plan, currentPeriodEnd: end });
    }),
  );

  // ---------------- Integrations ----------------
  router.get(
    "/integrations",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const [integrations, apiKeys, webhooks] = await Promise.all([
        db.query(`SELECT id, kind, name, status, last_sync_at, created_at FROM integrations WHERE org_id = $1`, [
          auth.orgId,
        ]),
        db.query(
          `SELECT id, name, prefix, last_used_at, revoked_at, created_at FROM api_keys WHERE org_id = $1 ORDER BY created_at DESC`,
          [auth.orgId],
        ),
        db.query(`SELECT id, url, events, active, created_at FROM webhooks WHERE org_id = $1`, [auth.orgId]),
      ]);
      res.json({ integrations, apiKeys, webhooks, contract: erpContract(env.appOrigin) });
    }),
  );

  router.post(
    "/integrations",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(
        z.object({
          kind: z.enum(["erp", "crm", "pos"]),
          name: z.string().min(2).max(120),
          config: z.record(z.string()).default({}),
        }),
        req.body,
      );
      const id = randomUUID();
      await db.query(
        `INSERT INTO integrations (id, org_id, kind, name, config, status, created_at)
         VALUES ($1,$2,$3,$4,$5,'connected',$6)`,
        [id, auth.orgId, body.kind, body.name, JSON.stringify(body.config), nowIso()],
      );
      res.status(201).json({ id });
    }),
  );

  router.post(
    "/integrations/:id/sync",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const integration = await db.one<{ id: string; kind: string }>(
        `SELECT id, kind FROM integrations WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!integration) throw notFound("İnteqrasiya tapılmadı");
      await db.query(`UPDATE integrations SET last_sync_at = $1, status = 'connected' WHERE id = $2`, [
        nowIso(),
        integration.id,
      ]);
      await fireWebhooks(db, auth.orgId, "integration.sync", { integrationId: integration.id });
      const products = await db.query(
        `SELECT sku, name, category, brand, unit, cost_price, sale_price, stock_qty FROM products WHERE org_id = $1`,
        [auth.orgId],
      );
      res.json({ ok: true, syncedAt: nowIso(), products: products.length });
    }),
  );

  router.post(
    "/api-keys",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(z.object({ name: z.string().min(2).max(80) }), req.body);
      const raw = `bvk_${randomBytes(24).toString("base64url")}`;
      const keyHash = createHash("sha256").update(`${raw}${env.authSecret}`).digest("hex");
      await db.query(
        `INSERT INTO api_keys (id, org_id, name, key_hash, prefix, created_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        [randomUUID(), auth.orgId, body.name, keyHash, raw.slice(0, 12), nowIso()],
      );
      await audit(db, req, "api_key.create", "api_key", null, { name: body.name });
      res.status(201).json({ key: raw, note: "Bu açar yalnız bir dəfə göstərilir." });
    }),
  );

  router.delete(
    "/api-keys/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      await db.query(`UPDATE api_keys SET revoked_at = $1 WHERE id = $2 AND org_id = $3`, [
        nowIso(),
        req.params.id,
        auth.orgId,
      ]);
      res.json({ ok: true });
    }),
  );

  router.post(
    "/webhooks",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(
        z.object({
          url: z.string().url(),
          events: z.array(z.string()).default(["*"]),
          secret: z.string().max(120).default(""),
        }),
        req.body,
      );
      const id = randomUUID();
      await db.query(
        `INSERT INTO webhooks (id, org_id, url, secret, events, active, created_at) VALUES ($1,$2,$3,$4,$5,1,$6)`,
        [id, auth.orgId, body.url, body.secret, JSON.stringify(body.events), nowIso()],
      );
      res.status(201).json({ id });
    }),
  );

  router.delete(
    "/webhooks/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      await db.query(`DELETE FROM webhooks WHERE id = $1 AND org_id = $2`, [req.params.id, auth.orgId]);
      res.json({ ok: true });
    }),
  );

  // ---------------- Reports ----------------
  router.get(
    "/reports/monthly",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month ?? ""))
        ? String(req.query.month)
        : todayIso().slice(0, 7);
      const range = monthRange(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
      const summary = await analyticsSummary(db, auth.orgId, profile, range.start, range.end);
      const products = await byProduct(db, auth.orgId, range.start, range.end);
      const obligations = await db.query<{ title: string; due_date: string; amount_due: number }>(
        `SELECT title, due_date, amount_due FROM tax_obligations WHERE org_id = $1 AND status <> 'paid' ORDER BY due_date LIMIT 6`,
        [auth.orgId],
      );
      const recs = await db.query<{ title: string; action: string }>(
        `SELECT title, action FROM recommendations WHERE org_id = $1 AND status = 'new' ORDER BY score DESC LIMIT 5`,
        [auth.orgId],
      );

      if (req.query.format === "pdf") {
        const buffer = await renderMonthlyReportPdf({
          orgName: profile.legal_name,
          voen: profile.voen,
          monthLabel: formatAzMonth(range.start),
          summary: [
            { label: "Ümumi satış", value: azn(summary.revenue) },
            { label: "ƏDV", value: azn(summary.vat) },
            { label: "Xərclər", value: azn(summary.expenses) },
            { label: "Maya dəyəri", value: azn(summary.cogs) },
            { label: "Vergi (təxmini)", value: azn(summary.taxEstimate) },
            { label: "Xalis mənfəət", value: azn(summary.netProfit) },
            { label: "Marja", value: `${summary.margin}%` },
          ],
          products: products.map((p) => ({
            name: p.name,
            qty: p.qty,
            revenue: azn(p.revenue),
            profit: azn(p.profit),
          })),
          obligations: obligations.map((o) => ({
            title: o.title,
            dueDate: formatAzDate(o.due_date),
            amount: azn(Number(o.amount_due)),
          })),
          recommendations: recs.map((r) => ({ title: r.title, action: r.action })),
        });
        res.setHeader("content-type", "application/pdf");
        res.setHeader("content-disposition", `attachment; filename="bizvision-${month}.pdf"`);
        res.send(buffer);
        return;
      }

      res.json({ month, period: range, summary, products, obligations, recommendations: recs });
    }),
  );

  // ---------------- Admin ----------------
  router.get(
    "/admin/overview",
    handler(async (req, res) => {
      await requireAdmin(req);
      const [orgs, users, invoices, rules, templates] = await Promise.all([
        db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM organizations`),
        db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM users`),
        db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM invoices`),
        db.query(`SELECT id, code, name, version, status, legal_ref FROM tax_rules ORDER BY code, version DESC`),
        db.query(`SELECT id, code, name, version, status, legal_ref FROM contract_templates ORDER BY name`),
      ]);
      res.json({
        organizations: Number(orgs?.count ?? 0),
        users: Number(users?.count ?? 0),
        invoices: Number(invoices?.count ?? 0),
        rules,
        templates,
      });
    }),
  );

  router.get(
    "/admin/pending",
    handler(async (req, res) => {
      await requireAdmin(req);
      const rules = await db.query(`SELECT * FROM tax_rules WHERE status = 'pending' ORDER BY code`);
      const templates = await db.query(`SELECT * FROM contract_templates WHERE status = 'pending' ORDER BY name`);
      res.json({ rules, templates });
    }),
  );

  router.patch(
    "/admin/users/:id/role",
    handler(async (req, res) => {
      await requireAdmin(req);
      const body = parse(z.object({ role: z.enum(["user", "admin"]) }), req.body);
      await db.query(`UPDATE users SET role = $1 WHERE id = $2`, [body.role, req.params.id]);
      res.json({ ok: true });
    }),
  );

  /** MongoDB Atlas status + the audit events mirrored into the document store. */
  router.get(
    "/integrations/database",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const status = await mongoStatus();
      const events = status.connected ? await recentAuditEvents(auth.orgId, 20) : [];
      res.json({
        ...status,
        clusterHint: env.mongoUri ? maskMongoUri(env.mongoUri) : null,
        recentEvents: events,
        role: "audit və hadisə jurnalı (tranzaksiya məlumatları SQL bazasında qalır)",
      });
    }),
  );

  router.get(
    "/integrations/contract",
    handler(async (req, res) => {
      requireOrg(req);
      res.json(erpContract(env.appOrigin));
    }),
  );

  return router;
}

/** Public Epoint callback: updates the payment and activates the plan. */
export async function handleEpointWebhook(db: Db, body: Record<string, unknown>): Promise<void> {
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  if (!orderId) return;
  const payment = await db.one<{ id: string; org_id: string; amount: number }>(
    `SELECT id, org_id, amount FROM payments WHERE provider_ref = $1`,
    [orderId],
  );
  if (!payment) return;
  const status = String(body.status ?? "");
  const paid = status === "success" || status === "paid";
  await db.query(`UPDATE payments SET status = $1, paid_at = $2, raw = $3 WHERE id = $4`, [
    paid ? "paid" : "failed",
    paid ? nowIso() : null,
    JSON.stringify(body),
    payment.id,
  ]);
  if (!paid) return;
  const plan = payment.amount >= 19900 ? "enterprise" : payment.amount >= 9900 ? "pro" : "starter";
  const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
  await db.query(
    `UPDATE subscriptions SET plan = $1, status = 'active', provider = 'epoint',
        current_period_end = $2, updated_at = $3 WHERE org_id = $4`,
    [plan, end, nowIso(), payment.org_id],
  );
  await notify(db, payment.org_id, "Abunəlik aktivdir", `${plan} planı üçün ödəniş uğurla tamamlandı.`, "success");
}

function maskMongoUri(uri: string): string {
  try {
    const parsed = new URL(uri);
    const host = parsed.host;
    const user = parsed.username ? `${parsed.username.slice(0, 3)}***` : "";
    return `mongodb+srv://${user}${user ? "@" : ""}${host}`;
  } catch {
    return "mongodb+srv://***";
  }
}

function erpContract(origin: string) {
  return {
    version: "1.0",
    description:
      "1C/ERP/CRM sistemləri üçün REST kontraktı. Autentifikasiya: Authorization: Bearer <api_key>.",
    auth: {
      type: "bearer",
      header: "Authorization: Bearer bvk_...",
      keyManagement: "POST /api/v1/api-keys (yalnız sahib rolu)",
    },
    endpoints: [
      { method: "GET", path: "/api/v1/products", description: "Məhsul kataloqu" },
      { method: "POST", path: "/api/v1/products", description: "Məhsul yaratmaq (upsert üçün əvvəl GET)" },
      { method: "GET", path: "/api/v1/sales?from=YYYY-MM-DD&to=YYYY-MM-DD", description: "Satışların çəkilməsi" },
      { method: "POST", path: "/api/v1/sales", description: "Satışın ERP-dən ötürülməsi" },
      { method: "GET", path: "/api/v1/analytics/summary", description: "Maliyyə xülasəsi" },
      { method: "GET", path: "/api/v1/tax/upcoming", description: "Yaxınlaşan vergi öhdəlikləri" },
      { method: "POST", path: "/api/v1/invoices", description: "Qaimə yaratmaq" },
    ],
    webhooks: {
      events: ["sale.created", "invoice.created", "obligation.due", "recommendation.generated"],
      signature: "x-bizvision-signature: HMAC-SHA256(body, secret)",
    },
    baseUrl: origin,
  };
}

/** Cron-style reminder job: notifies 7 and 1 day before a due date. */
export async function sendDueReminders(db: Db): Promise<number> {
  const obligations = await db.query<{
    id: string;
    org_id: string;
    title: string;
    due_date: string;
    amount_due: number;
  }>(`SELECT id, org_id, title, due_date, amount_due FROM tax_obligations WHERE status <> 'paid'`);
  let sent = 0;
  for (const obligation of obligations) {
    const days = daysBetween(todayIso(), obligation.due_date);
    if (days !== 7 && days !== 1 && days !== 0) continue;
    const existing = await db.one(
      `SELECT id FROM notifications WHERE org_id = $1 AND kind = 'reminder' AND body LIKE $2`,
      [obligation.org_id, `%${obligation.id}%`],
    );
    if (existing) continue;
    await notify(
      db,
      obligation.org_id,
      days === 0 ? "Bu gün vergi ödənişi var" : `${days} gün sonra vergi ödənişi`,
      `${obligation.title} — ${formatAzDate(obligation.due_date)}, məbləğ ${formatQepik(Number(obligation.amount_due))} AZN. [${obligation.id}]`,
      "reminder",
    );
    sent += 1;
  }
  return sent;
}

export { addDays, yearOf, monthOf };
