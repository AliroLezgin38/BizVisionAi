import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, pageParams } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, isValidIso } from "../lib/dates.js";
import { percent, toQepik } from "../lib/money.js";
import { analyticsSummary, byProduct, getProfile, monthlySeries, type ProductRef } from "../lib/store.js";
import { approvedRules, headlineRates } from "../lib/rules.js";
import { inventoryOverview, productSalesStats } from "../lib/inventory.js";
import { fireWebhooks, searchRegex } from "../lib/util.js";
import { linkSalesToProducts } from "./imports.js";

const isoDate = z.string().refine(isValidIso, "Tarix düzgün deyil");

const productSchema = z.object({
  sku: z.string().trim().max(60).default(""),
  name: z.string().trim().min(1, "Məhsulun adını yazın").max(200),
  category: z.string().trim().max(120).default(""),
  brand: z.string().trim().max(120).default(""),
  unit: z.string().trim().max(30).default("ədəd"),
  costPrice: z.number().min(0).max(1e9).default(0),
  salePrice: z.number().min(0).max(1e9).default(0),
  stockQty: z.number().min(-1e9).max(1e9).default(0),
  minStock: z.number().min(0).max(1e9).default(0),
});

const productFields = (body: z.infer<typeof productSchema>) => ({
  sku: body.sku,
  name: body.name,
  category: body.category,
  brand: body.brand,
  unit: body.unit || "ədəd",
  cost_price: toQepik(body.costPrice),
  sale_price: toQepik(body.salePrice),
  stock_qty: body.stockQty,
  min_stock: body.minStock,
  stock_tracked: 1,
});

const saleSchema = z.object({
  occurredOn: isoDate,
  customerName: z.string().trim().max(200).default(""),
  productId: z.string().nullable().optional(),
  productName: z.string().trim().min(1).max(200),
  qty: z.number().min(0.001).max(1e9).default(1),
  unitPrice: z.number().min(0).max(1e9).default(0),
  vatRate: z.number().min(0).max(100).optional(),
  channel: z.string().trim().max(60).default("manual"),
  status: z.enum(["paid", "pending", "cancelled"]).default("paid"),
});

/** `from`/`to` query parameters; defaults to the current month so far. */
function periodOf(req: Request): { from: string; to: string } {
  const today = todayIso();
  const pick = (value: unknown, fallback: string) => (isValidIso(String(value ?? "")) ? String(value) : fallback);
  return { from: pick(req.query.from, `${today.slice(0, 7)}-01`), to: pick(req.query.to, today) };
}

export function dataRoutes(db: Db): Router {
  const router = Router();

  /** One page of rows plus the row count and amount total of the whole filter. */
  async function pageWithTotal(collection: string, filter: Record<string, unknown>, req: Request) {
    const { limit, offset } = pageParams(req);
    const [rows, [totals]] = await Promise.all([
      db.collection(collection).find(filter, { sort: { occurred_on: -1, created_at: -1 }, skip: offset, limit }),
      db.collection(collection).aggregate<{ count: number; amount: number }>([
        { $match: filter },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            amount: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 0, "$amount"] } },
          },
        },
      ]),
    ]);
    return { rows, total: totals?.count ?? 0, totalAmount: totals?.amount ?? 0 };
  }

  async function profileOf(orgId: string) {
    const profile = await getProfile(db, orgId);
    if (!profile) throw notFound("Biznes profili tapılmadı");
    return profile;
  }

  // ---------------- Products ----------------
  router.get(
    "/products",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const search = String(req.query.search ?? "").trim();
      const filter: Record<string, unknown> = { org_id: auth.orgId };
      if (search) filter.$or = [{ name: searchRegex(search) }, { sku: searchRegex(search) }];
      const [products, total] = await Promise.all([
        db.collection("products").find(filter, { sort: { name: 1 }, skip: offset, limit }),
        db.collection("products").countDocuments(filter),
      ]);
      res.json({ products, total });
    }),
  );

  router.get(
    "/inventory",
    handler(async (req, res) => {
      res.json(await inventoryOverview(db, requireOrg(req).orgId));
    }),
  );

  router.get(
    "/products/:id/stats",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const months = Math.min(36, Math.max(1, Number(req.query.months) || 12));
      const stats = await productSalesStats(db, auth.orgId, String(req.params.id), months);
      if (!stats) throw notFound("Məhsul tapılmadı");
      res.json(stats);
    }),
  );

  router.post(
    "/products",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(productSchema, req.body);
      const id = randomUUID();
      await db.collection("products").insertOne({ id, org_id: auth.orgId, ...productFields(body), created_at: nowIso() });
      await Promise.all([
        linkSalesToProducts(db, auth.orgId, [{ id, name: body.name }]),
        audit(db, req, "product.create", "product", id),
      ]);
      res.status(201).json({ id });
    }),
  );

  router.put(
    "/products/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(productSchema, req.body);
      const id = String(req.params.id);
      const updated = await db.collection("products").updateOne({ id, org_id: auth.orgId }, { $set: productFields(body) });
      if (!updated) throw notFound("Məhsul tapılmadı");
      await audit(db, req, "product.update", "product", id);
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/products/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const id = String(req.params.id);
      const removed = await db.collection("products").deleteMany({ id, org_id: auth.orgId });
      if (!removed) throw notFound("Məhsul tapılmadı");
      await Promise.all([
        // Past sales stay and are grouped by their product name from now on.
        db.collection("sales").updateMany({ org_id: auth.orgId, product_id: id }, { $set: { product_id: null } }),
        db.collection("recommendations").deleteMany({ org_id: auth.orgId, product_id: id, status: "new" }),
        audit(db, req, "product.delete", "product", id),
      ]);
      res.json({ ok: true });
    }),
  );

  // ---------------- Sales ----------------
  router.get(
    "/sales",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const from = String(req.query.from ?? "");
      const to = String(req.query.to ?? "");
      const search = String(req.query.search ?? "").trim();
      const range = { ...(isValidIso(from) ? { $gte: from } : {}), ...(isValidIso(to) ? { $lte: to } : {}) };
      const filter: Record<string, unknown> = { org_id: auth.orgId };
      if (Object.keys(range).length) filter.occurred_on = range;
      if (search) filter.$or = [{ customer_name: searchRegex(search) }, { product_name: searchRegex(search) }];
      const { rows, ...totals } = await pageWithTotal("sales", filter, req);
      res.json({ sales: rows, ...totals });
    }),
  );

  router.post(
    "/sales",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(saleSchema, req.body);
      const products = db.collection<ProductRef>("products");
      const [profile, product] = await Promise.all([
        getProfile(db, auth.orgId),
        products.findOne({ org_id: auth.orgId, ...(body.productId ? { id: body.productId } : { name: body.productName }) }),
      ]);
      if (body.productId && !product) throw notFound("Məhsul tapılmadı");

      const vatRate = body.vatRate ?? (profile?.tax_mode === "vat" ? 18 : 0);
      const net = toQepik(body.qty * body.unitPrice);
      const vat = percent(net, vatRate);
      const id = randomUUID();
      const productName = product?.name ?? body.productName;
      const movesStock = product !== null && body.status !== "cancelled";
      await db.collection("sales").insertOne({
        id,
        org_id: auth.orgId,
        occurred_on: body.occurredOn,
        customer_name: body.customerName,
        product_id: product?.id ?? null,
        product_name: productName,
        qty: body.qty,
        unit_price: toQepik(body.unitPrice),
        amount: net,
        vat_amount: vat,
        vat_rate: vatRate,
        channel: body.channel,
        status: body.status,
        source: auth.via === "api_key" ? "api" : "manual",
        stock_applied: movesStock ? 1 : 0,
        created_at: nowIso(),
      });
      await Promise.all([
        movesStock && products.updateOne({ id: product.id, org_id: auth.orgId }, { $inc: { stock_qty: -body.qty } }),
        audit(db, req, "sale.create", "sale", id),
        fireWebhooks(db, auth.orgId, "sale.created", { id, productName, qty: body.qty, net, vat }),
      ]);
      res.status(201).json({ id, net, vat });
    }),
  );

  router.delete(
    "/sales/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const id = String(req.params.id);
      const sale = await db
        .collection<{ product_id: string | null; qty: number; stock_applied?: number }>("sales")
        .findOneAndDelete({ id, org_id: auth.orgId });
      if (!sale) throw notFound("Satış tapılmadı");
      if (sale.stock_applied && sale.product_id) {
        await db.collection("products").updateOne({ id: sale.product_id, org_id: auth.orgId }, { $inc: { stock_qty: sale.qty } });
      }
      await audit(db, req, "sale.delete", "sale", id);
      res.json({ ok: true });
    }),
  );

  // ---------------- Expenses ----------------
  router.get(
    "/expenses",
    handler(async (req, res) => {
      const { rows, ...totals } = await pageWithTotal("expenses", { org_id: requireOrg(req).orgId }, req);
      res.json({ expenses: rows, ...totals });
    }),
  );

  router.post(
    "/expenses",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          occurredOn: isoDate,
          category: z.string().trim().max(80).default(""),
          description: z.string().trim().max(300).default(""),
          amount: z.number().min(0.01).max(1e9),
        }),
        req.body,
      );
      const id = randomUUID();
      await db.collection("expenses").insertOne({
        id,
        org_id: auth.orgId,
        occurred_on: body.occurredOn,
        category: body.category || "digər",
        description: body.description,
        amount: toQepik(body.amount),
        created_at: nowIso(),
      });
      await audit(db, req, "expense.create", "expense", id);
      res.status(201).json({ id });
    }),
  );

  router.delete(
    "/expenses/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const id = String(req.params.id);
      const removed = await db.collection("expenses").deleteMany({ id, org_id: auth.orgId });
      if (!removed) throw notFound("Xərc tapılmadı");
      await audit(db, req, "expense.delete", "expense", id);
      res.json({ ok: true });
    }),
  );

  // ---------------- Analytics ----------------
  router.get(
    "/analytics/summary",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await profileOf(auth.orgId);
      const period = periodOf(req);
      const summary = await analyticsSummary(db, auth.orgId, profile, period.from, period.to);
      res.json({ period, summary, taxMode: profile.tax_mode });
    }),
  );

  router.get(
    "/analytics/monthly",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const months = Math.min(24, Math.max(1, Number(req.query.months) || 6));
      res.json({ months: await monthlySeries(db, auth.orgId, months) });
    }),
  );

  router.get(
    "/analytics/by-product",
    handler(async (req, res) => {
      const period = periodOf(req);
      res.json({ products: await byProduct(db, requireOrg(req).orgId, period.from, period.to), period });
    }),
  );

  router.get(
    "/analytics/tax-comparison",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await profileOf(auth.orgId);
      const { from, to } = periodOf(req);
      const [summary, rules] = await Promise.all([analyticsSummary(db, auth.orgId, profile, from, to), approvedRules(db)]);
      const rates = headlineRates(rules);
      const profitTax = percent(Math.max(0, summary.grossProfit - summary.expenses), rates.profit);
      const vat = profile.tax_mode === "vat" ? summary.vat : percent(summary.revenue, 18);
      res.json({
        comparison: [
          { mode: "simplified", label: `Sadələşdirilmiş (${rates.simplified}%)`, amount: percent(summary.revenue, rates.simplified) },
          { mode: "simplified_catering", label: `İaşə sadələşdirilmiş (${rates.catering}%)`, amount: percent(summary.revenue, rates.catering) },
          { mode: "profit", label: `Mənfəət vergisi (${rates.profit}%)`, amount: profitTax },
          { mode: "vat", label: `ƏDV rejimi (mənfəət ${rates.profit}% + ƏDV)`, amount: vat + profitTax },
        ],
        current: profile.tax_mode,
        note: "Müqayisə cari dövrün faktiki rəqəmləri əsasında aparılıb; qərar üçün mühasibə müraciət edin.",
      });
    }),
  );

  return router;
}
