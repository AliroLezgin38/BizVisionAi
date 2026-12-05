/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, forbidden, badRequest, unavailable } from "../lib/http.js";
import { requireOrg, requireRole, audit, notify } from "../lib/auth.js";
import { nowIso, todayIso, monthRange, formatAzMonth, formatAzDate, addDays, daysBetween } from "../lib/dates.js";
import { formatQepik, azn } from "../lib/money.js";
import { getProfile, byProduct, analyticsSummary } from "../lib/store.js";
import { renderMonthlyReportPdf } from "../lib/pdf.js";
import { fireWebhooks } from "../lib/util.js";
import { mongoStatus, recentAuditEvents } from "../lib/mongo.js";
import { getReference } from "../db/reference.js";
import { env, isBillingConfigured } from "../env.js";

export const DEFAULT_PLANS = [
  { id: "starter", name: "Starter", priceAzn: 4900, features: ["Müqavilə generatoru", "Vergi xəbərdarlıqları", "Əsas satış analitikası", "2 istifadəçi"] },
  { id: "pro", name: "Pro", priceAzn: 9900, features: ["Starter-ın bütün imkanları", "Kontragent risk yoxlanışı", "AI trend araşdırması", "Məhsul tövsiyələri", "Limitsiz satış qeydi"] },
  { id: "enterprise", name: "Enterprise", priceAzn: 19900, features: ["Pro-nun bütün imkanları", "ERP/1C inteqrasiyaları", "Fərdi AI modelləri", "Prioritet hüquq/vergi dəstəyi"] },
];

const VOEN_RE = /^\d{10}$/;

async function planRows(db: Db) {
  const rows = await db.collection<any>("plans").find({});
  rows.sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  return rows.map((r: any) => ({ id: r.id, name: r.name, priceAzn: r.price_azn, features: JSON.parse(r.features || "[]") }));
}

async function erpContract(db: Db) {
  const rows = await getReference<any>(db, "erp_contract");
  const contract = rows[0] ?? { version: "", description: "", auth: {}, endpoints: [], webhooks: {} };
  return { ...contract, baseUrl: env.appOrigin };
}

function maskMongoUri(uri: string): string {
  try {
    const parsed = new URL(uri);
    const user = parsed.username ? `${parsed.username.slice(0, 3)}***` : "";
    return `mongodb+srv://${user}${user ? "@" : ""}${parsed.host}`;
  } catch {
    return "mongodb+srv://***";
  }
}

export function commerceRoutes(db: Db): Router {
  const router = Router();

  // ---------------- Counterparties ----------------
  router.get("/counterparties", handler(async (req, res) => {
    const auth = requireOrg(req);
    const search = String(req.query.search ?? "").trim().toLowerCase();
    let rows = await db.collection<any>("counterparties").find({ org_id: auth.orgId });
    if (search) rows = rows.filter((r: any) => String(r.name ?? "").toLowerCase().includes(search) || String(r.voen ?? "").includes(search));
    rows.sort((a: any, b: any) => (String(a.name) < String(b.name) ? -1 : 1));
    res.json({ counterparties: rows, total: rows.length });
  }));

  router.post("/counterparties", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({ name: z.string().min(2).max(200), voen: z.string().regex(VOEN_RE, "VÖEN 10 rəqəmdən ibarət olmalıdır"), notes: z.string().max(500).default("") }), req.body);
    const id = randomUUID();
    await db.collection("counterparties").insertOne({
      id, org_id: auth.orgId, name: body.name, voen: body.voen, notes: body.notes,
      status: "unknown", verification_status: "unverified", vat_registered: 0, created_at: nowIso(),
    });
    res.status(201).json({ id });
  }));

  router.put("/counterparties/:id", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({
      name: z.string().min(2).max(200),
      voen: z.string().regex(VOEN_RE, "VÖEN 10 rəqəmdən ibarət olmalıdır"),
      status: z.enum(["unknown", "active", "risky", "inactive"]).default("unknown"),
      notes: z.string().max(500).default(""),
    }), req.body);
    const existing = await db.collection<any>("counterparties").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!existing) throw notFound("Kontragent tapılmadı");
    await db.collection("counterparties").updateOne({ id: req.params.id }, { $set: { name: body.name, voen: body.voen, status: body.status, notes: body.notes, verification_status: "manual" } });
    res.json({ ok: true });
  }));

  router.delete("/counterparties/:id", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    await db.collection("counterparties").deleteMany({ id: req.params.id, org_id: auth.orgId });
    res.json({ ok: true });
  }));

  router.post("/counterparties/:id/verify", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const row = await db.collection<any>("counterparties").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!row) throw notFound("Kontragent tapılmadı");
    const manualUrl = "https://new.e-taxes.gov.az/etaxes/services/taxpayer-info";
    if (!VOEN_RE.test(String(row.voen))) {
      await db.collection("counterparties").updateOne({ id: row.id }, { $set: { status: "risky", verification_status: "invalid_voen", last_checked_at: nowIso() } });
      res.json({ status: "risky", verified: false, message: "VÖEN formatı yanlışdır (10 rəqəm tələb olunur).", manualUrl });
      return;
    }
    await db.collection("counterparties").updateOne({ id: row.id }, { $set: { verification_status: "format_only", last_checked_at: nowIso() } });
    await audit(db, req, "counterparty.verify.format", "counterparty", row.id);
    res.json({
      status: row.status ?? "unknown",
      verified: false,
      message: "VÖEN formatı düzgündür. Rəsmi statusun avtomatik yoxlanması üçün DVX portalında əl ilə yoxlama aparılmalıdır (açıq maşın API-si yoxdur).",
      manualUrl,
    });
  }));

  // ---------------- Billing ----------------
  router.get("/billing/plans", handler(async (_req, res) => {
    res.json({ plans: await planRows(db), currency: "AZN", billingConfigured: isBillingConfigured });
  }));

  router.get("/billing/subscription", handler(async (req, res) => {
    const auth = requireOrg(req);
    const subscription = await db.collection<any>("subscriptions").findOne({ org_id: auth.orgId });
    const payments = await db.collection<any>("payments").find({ org_id: auth.orgId });
    payments.sort((a: any, b: any) => (String(a.created_at ?? "") < String(b.created_at ?? "") ? 1 : -1));
    res.json({ subscription, payments, billingConfigured: isBillingConfigured, plans: await planRows(db) });
  }));

  router.post("/billing/checkout", handler(async (req, res) => {
    requireRole(req, "owner");
    const body = parse(z.object({ plan: z.enum(["starter", "pro", "enterprise"]) }), req.body);
    const plans = await planRows(db);
    const plan = plans.find((item: any) => item.id === body.plan);
    if (!plan) throw badRequest("Plan tapılmadı");
    if (!isBillingConfigured) {
      throw unavailable("Ödəniş provayderi (Epoint) konfiqurasiya olunmayıb. EPOINT_PUBLIC_KEY və EPOINT_PRIVATE_KEY əlavə edin.");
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
      .update(`${payload.public_key}${payload.amount}${payload.currency}${payload.order_id}${payload.description}${payload.success_redirect_url}${payload.error_redirect_url}${env.epoint.privateKey}`)
      .digest("base64");
    const response = await fetch(`${env.epoint.baseUrl}/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...payload, signature }),
    });
    const data = (await response.json().catch(() => ({}))) as { redirect_url?: string; status?: string };
    await db.collection("payments").insertOne({
      id: randomUUID(), org_id: requireOrg(req).orgId, amount: plan.priceAzn, currency: "AZN",
      status: "pending", provider: "epoint", provider_ref: orderId, raw: JSON.stringify(data), created_at: nowIso(),
    });
    if (data.status !== "success" || !data.redirect_url) throw badRequest("Ödəniş səhifəsi yaradılmadı. Zəhmət olmasa sonra yenidən cəhd edin.");
    res.json({ redirectUrl: data.redirect_url, orderId });
  }));

  router.post("/billing/dev-activate", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    if (env.nodeEnv === "production") throw forbidden("İstehsalda əl ilə aktivləşdirmə mümkün deyil");
    const body = parse(z.object({ plan: z.enum(["starter", "pro", "enterprise"]) }), req.body);
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await db.collection("subscriptions").updateOne(
      { org_id: auth.orgId },
      { $set: { plan: body.plan, status: "active", provider: "manual", current_period_end: end, updated_at: nowIso() } },
    );
    await audit(db, req, "billing.dev_activate", "subscription", auth.orgId, body);
    res.json({ ok: true, plan: body.plan, currentPeriodEnd: end });
  }));

  // ---------------- Integrations / API keys / webhooks ----------------
  router.get("/integrations", handler(async (req, res) => {
    const auth = requireOrg(req);
    const integrations = await db.collection<any>("integrations").find({ org_id: auth.orgId });
    const apiKeys = await db.collection<any>("api_keys").find({ org_id: auth.orgId });
    apiKeys.sort((a: any, b: any) => (String(a.created_at) < String(b.created_at) ? 1 : -1));
    const webhooks = await db.collection<any>("webhooks").find({ org_id: auth.orgId });
    res.json({ integrations, apiKeys, webhooks, contract: await erpContract(db) });
  }));

  router.post("/integrations", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(z.object({ kind: z.enum(["erp", "crm", "pos"]), name: z.string().min(2).max(120) }), req.body);
    const id = randomUUID();
    await db.collection("integrations").insertOne({ id, org_id: auth.orgId, kind: body.kind, name: body.name, config: "{}", status: "connected", last_sync_at: null, created_at: nowIso() });
    res.status(201).json({ id });
  }));

  router.post("/integrations/:id/sync", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const integration = await db.collection<any>("integrations").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!integration) throw notFound("İnteqrasiya tapılmadı");
    await db.collection("integrations").updateOne({ id: integration.id }, { $set: { last_sync_at: nowIso(), status: "connected" } });
    await fireWebhooks(db, auth.orgId, "integration.sync", { integrationId: integration.id });
    const products = await db.collection("products").countDocuments({ org_id: auth.orgId });
    res.json({ ok: true, syncedAt: nowIso(), products });
  }));

  router.get("/integrations/database", handler(async (req, res) => {
    const auth = requireOrg(req);
    const status = await mongoStatus();
    const events = status.connected ? await recentAuditEvents(auth.orgId, 20) : [];
    res.json({
      ...status,
      clusterHint: env.mongoUri ? maskMongoUri(env.mongoUri) : null,
      recentEvents: events,
      role: "bütün tətbiq məlumatları MongoDB-də saxlanılır",
    });
  }));

  router.get("/integrations/contract", handler(async (req, res) => {
    requireOrg(req);
    res.json(await erpContract(db));
  }));

  router.post("/api-keys", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(z.object({ name: z.string().min(2).max(80) }), req.body);
    const raw = `bvk_${randomBytes(24).toString("base64url")}`;
    const keyHash = createHash("sha256").update(`${raw}${env.authSecret}`).digest("hex");
    await db.collection("api_keys").insertOne({ id: randomUUID(), org_id: auth.orgId, name: body.name, key_hash: keyHash, prefix: raw.slice(0, 12), last_used_at: null, revoked_at: null, created_at: nowIso() });
    await audit(db, req, "api_key.create", "api_key", null, { name: body.name });
    res.status(201).json({ key: raw, note: "Bu açar yalnız bir dəfə göstərilir." });
  }));

  router.delete("/api-keys/:id", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    await db.collection("api_keys").updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { revoked_at: nowIso() } });
    res.json({ ok: true });
  }));

  router.post("/webhooks", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(z.object({ url: z.string().url(), events: z.array(z.string()).default(["*"]), secret: z.string().max(120).default("") }), req.body);
    const id = randomUUID();
    await db.collection("webhooks").insertOne({ id, org_id: auth.orgId, url: body.url, secret: body.secret, events: JSON.stringify(body.events), active: 1, created_at: nowIso() });
    res.status(201).json({ id });
  }));

  router.delete("/webhooks/:id", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    await db.collection("webhooks").deleteMany({ id: req.params.id, org_id: auth.orgId });
    res.json({ ok: true });
  }));

  // ---------------- Reports ----------------
  router.get("/reports/monthly", handler(async (req, res) => {
    const auth = requireOrg(req);
    const profile = await getProfile(db, auth.orgId);
    if (!profile) throw notFound("Biznes profili tapılmadı");
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month ?? "")) ? String(req.query.month) : todayIso().slice(0, 7);
    const range = monthRange(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
    const summary = await analyticsSummary(db, auth.orgId, profile, range.start, range.end);
    const products = await byProduct(db, auth.orgId, range.start, range.end);
    const obligations = (await db.collection<any>("tax_obligations").find({ org_id: auth.orgId }))
      .filter((o: any) => o.status !== "paid")
      .sort((a: any, b: any) => (String(a.due_date) < String(b.due_date) ? -1 : 1))
      .slice(0, 6);
    const recommendations = (await db.collection<any>("recommendations").find({ org_id: auth.orgId }))
      .filter((r: any) => r.status === "new")
      .sort((a: any, b: any) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 5);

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
        products: products.map((p: any) => ({ name: p.name, qty: p.qty, revenue: azn(p.revenue), profit: azn(p.profit) })),
        obligations: obligations.map((o: any) => ({ title: o.title, dueDate: formatAzDate(o.due_date), amount: azn(Number(o.amount_due)) })),
        recommendations: recommendations.map((r: any) => ({ title: r.title, action: r.action })),
      });
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-disposition", `attachment; filename="bizvision-${month}.pdf"`);
      res.send(buffer);
      return;
    }

    res.json({
      month,
      period: range,
      summary: {
        ...summary,
        orders: summary.orders,
        averageOrder: summary.averageOrder,
      },
      products,
      obligations,
      recommendations,
    });
  }));

  // ---------------- Admin ----------------
  router.get("/admin/overview", handler(async (req, res) => {
    requireRole(req, "admin");
    const organizations = await db.collection("organizations").countDocuments({});
    const users = await db.collection("users").countDocuments({});
    const invoices = await db.collection("invoices").countDocuments({});
    const rules = await db.collection<any>("tax_rules").find({});
    rules.sort((a: any, b: any) => (String(a.code) < String(b.code) ? -1 : 1));
    const templates = await db.collection<any>("contract_templates").find({});
    templates.sort((a: any, b: any) => (String(a.name) < String(b.name) ? -1 : 1));
    res.json({ organizations, users, invoices, rules, templates });
  }));

  router.get("/admin/stats", handler(async (req, res) => {
    requireRole(req, "admin");
    const organizations = await db.collection("organizations").countDocuments({});
    const users = await db.collection("users").countDocuments({});
    const invoices = await db.collection("invoices").countDocuments({});
    const rules = await db.collection<any>("tax_rules").find({});
    const templates = await db.collection<any>("contract_templates").find({});
    res.json({ counts: { organizations, users, invoices }, taxRules: rules, contractTemplates: templates });
  }));

  router.get("/admin/pending", handler(async (req, res) => {
    requireRole(req, "admin");
    const rules = (await db.collection<any>("tax_rules").find({})).filter((r: any) => r.status === "pending");
    const templates = (await db.collection<any>("contract_templates").find({})).filter((r: any) => r.status === "pending");
    res.json({ rules, templates });
  }));

  return router;
}

/** Public Epoint callback: updates the payment and activates the plan. */
export async function handleEpointWebhook(db: Db, body: Record<string, unknown>): Promise<void> {
  const orderId = typeof body.order_id === "string" ? body.order_id : "";
  if (!orderId) return;
  const payment = await db.collection<any>("payments").findOne({ provider_ref: orderId });
  if (!payment) return;
  const status = String(body.status ?? "");
  const paid = status === "success" || status === "paid";
  await db.collection("payments").updateOne(
    { id: payment.id },
    { $set: { status: paid ? "paid" : "failed", paid_at: paid ? nowIso() : null, raw: JSON.stringify(body) } },
  );
  if (!paid) return;
  const plan = payment.amount >= 19900 ? "enterprise" : payment.amount >= 9900 ? "pro" : "starter";
  const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
  await db.collection("subscriptions").updateOne(
    { org_id: payment.org_id },
    { $set: { plan, status: "active", provider: "epoint", current_period_end: end, updated_at: nowIso() } },
  );
  await notify(db, payment.org_id, "Abunəlik aktivdir", `${plan} planı üçün ödəniş uğurla tamamlandı.`, "success");
}

/** Cron-style reminder job: notifies 7 and 1 day before a due date. */
export async function sendDueReminders(db: Db): Promise<number> {
  const obligations = await db.collection<any>("tax_obligations").find({});
  let sent = 0;
  for (const obligation of obligations) {
    if (obligation.status === "paid") continue;
    const days = daysBetween(todayIso(), obligation.due_date);
    if (days !== 7 && days !== 1 && days !== 0) continue;
    const existing = (await db.collection<any>("notifications").find({ org_id: obligation.org_id, kind: "reminder" }))
      .find((n: any) => String(n.body ?? "").includes(`[${obligation.id}]`));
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

export { addDays };

export async function seedPlans(db: Db): Promise<void> {
  const count = await db.collection("plans").countDocuments({});
  if (count > 0) return;
  for (let i = 0; i < DEFAULT_PLANS.length; i += 1) {
    const plan = DEFAULT_PLANS[i];
    await db.collection("plans").insertOne({ id: plan.id, name: plan.name, price_azn: plan.priceAzn, features: JSON.stringify(plan.features), sort_order: i, created_at: nowIso() });
  }
}
