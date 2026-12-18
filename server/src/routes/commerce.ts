/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, forbidden, badRequest, unavailable } from "../lib/http.js";
import { requireOrg, requirePlatformAdmin, requireRole, audit, notify, sha256 } from "../lib/auth.js";
import { nowIso, todayIso, monthRange, formatAzMonth, formatAzDate, isValidIso } from "../lib/dates.js";
import { azn } from "../lib/money.js";
import { getProfile, byProduct, analyticsSummary } from "../lib/store.js";
import { fireWebhooks, isPublicHttpsUrl, searchRegex } from "../lib/util.js";
import { pingMongo } from "../lib/mongo.js";
import { getReference } from "../db/reference.js";
import { env, isBillingConfigured, isProduction } from "../env.js";

export const DEFAULT_PLANS = [
  { id: "starter", name: "Starter", priceAzn: 4900, features: ["Müqavilə generatoru", "Vergi xəbərdarlıqları", "Əsas satış analitikası", "2 istifadəçi"] },
  { id: "pro", name: "Pro", priceAzn: 9900, features: ["Starter-ın bütün imkanları", "Kontragent risk yoxlanışı", "AI trend araşdırması", "Məhsul tövsiyələri", "Limitsiz satış qeydi"] },
  { id: "enterprise", name: "Enterprise", priceAzn: 19900, features: ["Pro-nun bütün imkanları", "ERP/1C inteqrasiyaları", "Fərdi AI modelləri", "Prioritet hüquq/vergi dəstəyi"] },
];

const voenSchema = z.string().regex(/^\d{10}$/, "VÖEN 10 rəqəmdən ibarət olmalıdır");
const planSchema = z.object({ plan: z.enum(["starter", "pro", "enterprise"]) });

async function planRows(db: Db) {
  const rows = await db.collection<any>("plans").find({}, { sort: { sort_order: 1 } });
  return rows.map((row) => ({ id: row.id, name: row.name, priceAzn: row.price_azn, features: JSON.parse(row.features || "[]") }));
}

async function erpContract(db: Db) {
  const [contract] = await getReference<any>(db, "erp_contract");
  return { ...contract, baseUrl: env.appOrigin };
}

/** Epoint signs every message as base64(sha1(private_key + data + private_key)). */
export function epointSignature(data: string, privateKey = env.epoint.privateKey): string {
  return createHash("sha1").update(`${privateKey}${data}${privateKey}`).digest("base64");
}

async function activatePlan(db: Db, orgId: string, plan: string, provider: string): Promise<string> {
  const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
  await db.collection("subscriptions").updateOne(
    { org_id: orgId },
    {
      $set: { plan, status: "active", provider, current_period_end: end, updated_at: nowIso() },
      $setOnInsert: { id: randomUUID(), created_at: nowIso() },
    },
    { upsert: true },
  );
  return end;
}

export function commerceRoutes(db: Db): Router {
  const router = Router();

  // ---------------- Counterparties ----------------
  router.get("/counterparties", handler(async (req, res) => {
    const auth = requireOrg(req);
    const search = String(req.query.search ?? "").trim();
    const filter: Record<string, unknown> = { org_id: auth.orgId };
    if (search) filter.$or = [{ name: searchRegex(search) }, { voen: searchRegex(search) }];
    const counterparties = await db.collection("counterparties").find(filter, { sort: { name: 1 }, limit: 1000 });
    res.json({ counterparties, total: counterparties.length });
  }));

  router.post("/counterparties", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({ name: z.string().trim().min(2).max(200), voen: voenSchema, notes: z.string().max(500).default("") }), req.body);
    const id = randomUUID();
    await db.collection("counterparties").insertOne({
      id, org_id: auth.orgId, name: body.name, voen: body.voen, notes: body.notes,
      status: "unknown", verification_status: "unverified", vat_registered: 0, created_at: nowIso(),
    });
    await audit(db, req, "counterparty.create", "counterparty", id);
    res.status(201).json({ id });
  }));

  router.put("/counterparties/:id", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({
      name: z.string().trim().min(2).max(200),
      voen: voenSchema,
      status: z.enum(["unknown", "active", "risky", "inactive"]).default("unknown"),
      notes: z.string().max(500).default(""),
    }), req.body);
    const updated = await db
      .collection("counterparties")
      .updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { ...body, verification_status: "manual", last_checked_at: nowIso() } });
    if (!updated) throw notFound("Kontragent tapılmadı");
    await audit(db, req, "counterparty.update", "counterparty", String(req.params.id), { status: body.status });
    res.json({ ok: true });
  }));

  router.delete("/counterparties/:id", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const removed = await db.collection("counterparties").deleteMany({ id: req.params.id, org_id: auth.orgId });
    if (!removed) throw notFound("Kontragent tapılmadı");
    await audit(db, req, "counterparty.delete", "counterparty", String(req.params.id));
    res.json({ ok: true });
  }));

  router.post("/counterparties/:id/verify", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const row = await db.collection<any>("counterparties").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!row) throw notFound("Kontragent tapılmadı");
    const valid = /^\d{10}$/.test(String(row.voen));
    const set = {
      verification_status: valid ? "format_only" : "invalid_voen",
      last_checked_at: nowIso(),
      ...(valid ? {} : { status: "risky" }),
    };
    await db.collection("counterparties").updateOne({ id: row.id, org_id: auth.orgId }, { $set: set });
    await audit(db, req, "counterparty.verify.format", "counterparty", row.id, { valid });
    res.json({
      status: valid ? (row.status ?? "unknown") : "risky",
      verified: false,
      message: valid
        ? "VÖEN formatı düzgündür. Rəsmi statusu DVX portalında əl ilə yoxlayın (açıq maşın API-si yoxdur) və nəticəni siyahıda qeyd edin."
        : "VÖEN formatı yanlışdır (10 rəqəm tələb olunur).",
      manualUrl: "https://new.e-taxes.gov.az/etaxes/services/taxpayer-info",
    });
  }));

  // ---------------- Billing ----------------
  router.get("/billing/plans", handler(async (_req, res) => {
    res.json({ plans: await planRows(db), currency: "AZN", billingConfigured: isBillingConfigured });
  }));

  router.get("/billing/subscription", handler(async (req, res) => {
    const auth = requireOrg(req);
    const [subscription, payments, plans] = await Promise.all([
      db.collection("subscriptions").findOne({ org_id: auth.orgId }),
      db.collection<any>("payments").find(
        { org_id: auth.orgId },
        { sort: { created_at: -1 }, limit: 50, projection: { id: 1, amount: 1, currency: 1, status: 1, provider: 1, paid_at: 1, created_at: 1 } },
      ),
      planRows(db),
    ]);
    res.json({ subscription, payments, billingConfigured: isBillingConfigured, manualActivation: !isProduction, plans });
  }));

  router.post("/billing/checkout", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(planSchema, req.body);
    const plan = (await planRows(db)).find((item) => item.id === body.plan);
    if (!plan) throw badRequest("Plan tapılmadı");
    if (!isBillingConfigured) throw unavailable("Onlayn ödəniş hələ qoşulmayıb. Plan dəyişikliyi üçün bizimlə əlaqə saxlayın.");

    const orderId = randomUUID();
    const data = Buffer.from(JSON.stringify({
      public_key: env.epoint.publicKey,
      amount: plan.priceAzn / 100,
      currency: "AZN",
      language: "az",
      order_id: orderId,
      description: `BizVision ${plan.name} abunəliyi`,
      success_redirect_url: `${env.appOrigin}/billing?payment=success`,
      error_redirect_url: `${env.appOrigin}/billing?payment=error`,
    })).toString("base64");
    // Saved first: the callback must always find the order it refers to.
    await db.collection("payments").insertOne({
      id: randomUUID(), org_id: auth.orgId, plan: plan.id, amount: plan.priceAzn, currency: "AZN",
      status: "pending", provider: "epoint", provider_ref: orderId, paid_at: null, created_at: nowIso(),
    });
    const response = await fetch(`${env.epoint.baseUrl}/request`, {
      method: "POST",
      body: new URLSearchParams({ data, signature: epointSignature(data) }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const result = (await response?.json().catch(() => null)) as { redirect_url?: string; status?: string } | null;
    if (result?.status !== "success" || !result.redirect_url) {
      await db.collection("payments").updateOne({ provider_ref: orderId }, { $set: { status: "failed", raw: JSON.stringify(result) } });
      throw badRequest("Ödəniş səhifəsi yaradılmadı. Bir az sonra yenidən cəhd edin.");
    }
    res.json({ redirectUrl: result.redirect_url, orderId });
  }));

  router.post("/billing/dev-activate", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    if (isProduction) throw forbidden("İstehsalda əl ilə aktivləşdirmə mümkün deyil");
    const body = parse(planSchema, req.body);
    const currentPeriodEnd = await activatePlan(db, auth.orgId, body.plan, "manual");
    await audit(db, req, "billing.dev_activate", "subscription", auth.orgId, body);
    res.json({ ok: true, plan: body.plan, currentPeriodEnd });
  }));

  // ---------------- Integrations / API keys / webhooks ----------------
  router.get("/integrations", handler(async (req, res) => {
    const auth = requireOrg(req);
    const filter = { org_id: auth.orgId };
    const [integrations, apiKeys, webhooks, contract] = await Promise.all([
      db.collection("integrations").find(filter),
      db.collection("api_keys").find(
        filter,
        { sort: { created_at: -1 }, projection: { id: 1, name: 1, prefix: 1, last_used_at: 1, revoked_at: 1, created_at: 1 } },
      ),
      db.collection("webhooks").find(filter, { projection: { id: 1, url: 1, events: 1, active: 1, created_at: 1 } }),
      erpContract(db),
    ]);
    res.json({ integrations, apiKeys, webhooks, contract });
  }));

  router.post("/integrations", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(z.object({ kind: z.enum(["erp", "crm", "pos"]), name: z.string().trim().min(2).max(120) }), req.body);
    const id = randomUUID();
    await db.collection("integrations").insertOne({ id, org_id: auth.orgId, kind: body.kind, name: body.name, config: "{}", status: "connected", last_sync_at: null, created_at: nowIso() });
    res.status(201).json({ id });
  }));

  router.post("/integrations/:id/sync", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const syncedAt = nowIso();
    const updated = await db
      .collection("integrations")
      .updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { last_sync_at: syncedAt, status: "connected" } });
    if (!updated) throw notFound("İnteqrasiya tapılmadı");
    const [products] = await Promise.all([
      db.collection("products").countDocuments({ org_id: auth.orgId }),
      fireWebhooks(db, auth.orgId, "integration.sync", { integrationId: req.params.id }),
    ]);
    res.json({ ok: true, syncedAt, products });
  }));

  router.delete("/integrations/:id", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const removed = await db.collection("integrations").deleteMany({ id: req.params.id, org_id: auth.orgId });
    if (!removed) throw notFound("İnteqrasiya tapılmadı");
    res.json({ ok: true });
  }));

  router.post("/api-keys", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(z.object({ name: z.string().trim().min(2).max(80) }), req.body);
    const raw = `bvk_${randomBytes(24).toString("base64url")}`;
    await db.collection("api_keys").insertOne({ id: randomUUID(), org_id: auth.orgId, name: body.name, key_hash: sha256(raw), prefix: raw.slice(0, 12), last_used_at: null, revoked_at: null, created_at: nowIso() });
    await audit(db, req, "api_key.create", "api_key", null, { name: body.name });
    res.status(201).json({ key: raw, note: "Bu açar yalnız bir dəfə göstərilir." });
  }));

  router.delete("/api-keys/:id", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    await db.collection("api_keys").updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { revoked_at: nowIso() } });
    await audit(db, req, "api_key.revoke", "api_key", String(req.params.id));
    res.json({ ok: true });
  }));

  router.post("/webhooks", handler(async (req, res) => {
    const auth = requireRole(req, "owner");
    const body = parse(z.object({ url: z.string().max(500), events: z.array(z.string().max(60)).max(20).default(["*"]) }), req.body);
    if (!(await isPublicHttpsUrl(body.url))) throw badRequest("Webhook ünvanı açıq internetdə olan https:// ünvanı olmalıdır");
    const id = randomUUID();
    const secret = randomBytes(24).toString("base64url");
    await db.collection("webhooks").insertOne({ id, org_id: auth.orgId, url: body.url, secret, events: JSON.stringify(body.events.filter(Boolean)), active: 1, created_at: nowIso() });
    await audit(db, req, "webhook.create", "webhook", id);
    res.status(201).json({ id, secret });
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
    const month = isValidIso(`${req.query.month}-01`) ? String(req.query.month) : todayIso().slice(0, 7);
    const range = monthRange(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
    const [summary, products, obligations, recommendations] = await Promise.all([
      analyticsSummary(db, auth.orgId, profile, range.start, range.end),
      byProduct(db, auth.orgId, range.start, range.end),
      db.collection<any>("tax_obligations").find(
        { org_id: auth.orgId, status: { $ne: "paid" } },
        { sort: { due_date: 1 }, limit: 6, projection: { title: 1, due_date: 1, amount_due: 1 } },
      ),
      db.collection<any>("recommendations").find(
        { org_id: auth.orgId, status: "new" },
        { sort: { score: -1 }, limit: 5, projection: { title: 1, action: 1 } },
      ),
    ]);

    if (req.query.format !== "pdf") {
      res.json({ month, period: range, summary, products, obligations, recommendations });
      return;
    }
    const { renderMonthlyReportPdf } = await import("../lib/pdf.js");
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
      products: products.map((row) => ({ name: row.name, qty: row.qty, revenue: azn(row.revenue), profit: azn(row.profit) })),
      obligations: obligations.map((row) => ({ title: row.title, dueDate: formatAzDate(row.due_date), amount: azn(row.amount_due) })),
      recommendations,
    });
    res.setHeader("content-type", "application/pdf");
    res.setHeader("content-disposition", `attachment; filename="bizvision-${month}.pdf"`);
    res.send(buffer);
  }));

  // ---------------- Platform admin ----------------
  router.get("/admin/overview", handler(async (req, res) => {
    requirePlatformAdmin(req);
    const [organizations, users, invoices, rules, templates, feedback, database] = await Promise.all([
      db.collection("organizations").countDocuments(),
      db.collection("users").countDocuments(),
      db.collection("invoices").countDocuments(),
      db.collection("tax_rules").find({}, { sort: { code: 1, version: -1 } }),
      db.collection("contract_templates").find({}, { sort: { name: 1, version: -1 }, projection: { body_md: 0, variables: 0 } }),
      db.collection("feedback").aggregate([
        { $sort: { created_at: -1 } },
        { $limit: 50 },
        { $lookup: { from: "organizations", localField: "org_id", foreignField: "id", as: "org" } },
        { $project: { _id: 0, id: 1, page: 1, message: 1, created_at: 1, org_name: { $first: "$org.name" } } },
      ]),
      pingMongo(),
    ]);
    res.json({ organizations, users, invoices, rules, templates, feedback, database });
  }));

  return router;
}

/** Public Epoint callback: verifies the signature, then settles the payment once. */
export async function handleEpointWebhook(db: Db, body: Record<string, unknown>): Promise<void> {
  if (!isBillingConfigured) throw unavailable("Ödəniş provayderi qoşulmayıb");
  const data = String(body.data ?? "");
  const given = Buffer.from(String(body.signature ?? ""));
  const expected = Buffer.from(epointSignature(data));
  if (!data || given.length !== expected.length || !timingSafeEqual(given, expected)) throw forbidden("İmza yanlışdır");

  let result: { order_id?: string; status?: string; amount?: number | string };
  try {
    result = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
  } catch {
    throw badRequest("Cavab oxunmadı");
  }
  const payments = db.collection<{ org_id: string; plan?: string; amount: number; status: string }>("payments");
  const payment = await payments.findOne({ provider_ref: String(result.order_id ?? "") });
  if (!payment) return;
  const fullAmount = result.amount === undefined || Math.round(Number(result.amount) * 100) >= payment.amount;
  const paid = result.status === "success" && fullAmount;

  // Providers repeat callbacks; only the first one changes anything.
  const settled = await payments.updateOne(
    { provider_ref: String(result.order_id), status: { $ne: "paid" } },
    { $set: { status: paid ? "paid" : "failed", paid_at: paid ? nowIso() : null, raw: JSON.stringify(result) } },
  );
  if (!paid || !settled) return;
  const plan = payment.plan ?? (payment.amount >= 19900 ? "enterprise" : payment.amount >= 9900 ? "pro" : "starter");
  await activatePlan(db, payment.org_id, plan, "epoint");
  await notify(db, payment.org_id, "Abunəlik aktivdir", `${plan} planı üçün ödəniş uğurla tamamlandı.`, "success");
}

export async function seedPlans(db: Db): Promise<void> {
  await db.collection("plans").bulkWrite(
    DEFAULT_PLANS.map((plan, index) => ({
      updateOne: {
        filter: { id: plan.id },
        update: {
          $setOnInsert: { id: plan.id, name: plan.name, price_azn: plan.priceAzn, features: JSON.stringify(plan.features), sort_order: index, created_at: nowIso() },
        },
        upsert: true,
      },
    })),
  );
}
