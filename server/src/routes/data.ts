/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, badRequest, notFound, pageParams } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, monthRange, isValidIso, monthOf, yearOf } from "../lib/dates.js";
import { percent, toQepik, num } from "../lib/money.js";
import { analyticsSummary, byProduct, getProfile, monthlySeries } from "../lib/store.js";
import { inventoryOverview, productSalesStats } from "../lib/inventory.js";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const productSchema = z.object({
  sku: z.string().max(60).default(""),
  name: z.string().min(1).max(200),
  category: z.string().max(120).default(""),
  brand: z.string().max(120).default(""),
  unit: z.string().max(30).default("ədəd"),
  costPrice: z.number().min(0).default(0),
  salePrice: z.number().min(0).default(0),
  stockQty: z.number().min(0).default(0),
  minStock: z.number().min(0).default(0),
});

const saleSchema = z.object({
  occurredOn: z.string().refine(isValidIso, "Tarix GG.AA.İİİİ formatında olmalıdır"),
  customerName: z.string().max(200).default(""),
  productId: z.string().nullable().optional(),
  productName: z.string().min(1).max(200),
  qty: z.number().min(0.001).default(1),
  unitPrice: z.number().min(0).default(0),
  vatRate: z.number().min(0).max(100).default(18),
  channel: z.string().max(60).default("manual"),
  status: z.enum(["paid", "pending", "cancelled"]).default("paid"),
});

function normaliseHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/ə/g, "e")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/[^a-z0-9]/g, "");
}

const HEADER_ALIASES: Record<string, string[]> = {
  date: ["tarix", "date", "tarixi", "satistarixi", "gun"],
  product: ["mehsul", "product", "mehsulad", "malinadi", "mal", "ad"],
  qty: ["miqdar", "miqdari", "qty", "quantity", "eded", "say"],
  price: ["qiymet", "vahidqiymet", "price", "unitprice", "qiymeti"],
  amount: ["mebleg", "meblag", "amount", "total", "cemi", "yekun"],
  vat: ["edv", "vat", "edvmeblegi", "vergi"],
  customer: ["musteri", "customer", "alici", "client"],
  channel: ["kanal", "channel", "menbe", "source"],
  status: ["status", "veziyyet", "state"],
};

function mapHeaders(headers: string[]): Record<string, number> {
  const map: Record<string, number> = {};
  headers.forEach((header, index) => {
    const normalised = normaliseHeader(header);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (map[field] === undefined && aliases.includes(normalised)) map[field] = index;
    }
  });
  return map;
}

function parseDateCell(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) {
      return `${parsed.y}-${String(parsed.m).padStart(2, "0")}-${String(parsed.d).padStart(2, "0")}`;
    }
  }
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (isValidIso(text)) return text;
  const dotted = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})$/.exec(text);
  if (dotted) {
    return `${dotted[3]}-${dotted[2].padStart(2, "0")}-${dotted[1].padStart(2, "0")}`;
  }
  return null;
}

export function dataRoutes(db: Db): Router {
  const router = Router();

  router.get(
    "/products",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const search = String(req.query.search ?? "").trim();
      const filter: Record<string, unknown> = { org_id: auth.orgId };
      if (search) {
        const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        filter.$or = [{ name: rx }, { sku: rx }];
      }
      const all = await db.collection<any>("products").find(filter);
      all.sort((a, b) => (a.name < b.name ? -1 : 1));
      const total = all.length;
      const products = all.slice(offset, offset + limit);
      res.json({ products, total });
    }),
  );

  router.get(
    "/inventory",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      res.json(await inventoryOverview(db, auth.orgId));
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
      await db.collection("products").insertOne({
        id,
        org_id: auth.orgId,
        sku: body.sku,
        name: body.name,
        category: body.category,
        brand: body.brand,
        unit: body.unit,
        cost_price: toQepik(body.costPrice),
        sale_price: toQepik(body.salePrice),
        stock_qty: body.stockQty,
        min_stock: body.minStock,
        created_at: nowIso(),
      });
      await audit(db, req, "product.create", "product", id);
      res.status(201).json({ id });
    }),
  );

  router.put(
    "/products/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(productSchema, req.body);
      const existing = await db.collection("products").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!existing) throw notFound("Məhsul tapılmadı");
      await db.collection("products").updateOne({ id: req.params.id }, { $set: {
        sku: body.sku,
        name: body.name,
        category: body.category,
        brand: body.brand,
        unit: body.unit,
        cost_price: toQepik(body.costPrice),
        sale_price: toQepik(body.salePrice),
        stock_qty: body.stockQty,
        min_stock: body.minStock,
      } });
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/products/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.collection("products").deleteMany({ id: req.params.id, org_id: auth.orgId });
      res.json({ ok: true });
    }),
  );

  // ---------------- Sales ----------------
  router.get(
    "/sales",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const from = String(req.query.from ?? "");
      const to = String(req.query.to ?? "");
      const search = String(req.query.search ?? "").trim();
      const filter: Record<string, unknown> = { org_id: auth.orgId };
      if (from) filter.occurred_on = { ...(filter.occurred_on as object), $gte: from };
      if (to) filter.occurred_on = { ...(filter.occurred_on as object), $lte: to };
      if (search) {
        const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        filter.$or = [{ customer_name: rx }, { product_name: rx }];
      }
      const all = await db.collection<any>("sales").find(filter);
      all.sort((a, b) => (a.occurred_on < b.occurred_on ? 1 : a.occurred_on > b.occurred_on ? -1 : (a.created_at < b.created_at ? 1 : -1)));
      const total = all.length;
      const sales = all.slice(offset, offset + limit);
      res.json({ sales, total });
    }),
  );

  router.post(
    "/sales",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(saleSchema, req.body);
      const net = toQepik(body.qty * body.unitPrice);
      const vat = percent(net, body.vatRate);
      const id = randomUUID();
      await db.collection("sales").insertOne({
        id,
        org_id: auth.orgId,
        occurred_on: body.occurredOn,
        customer_name: body.customerName,
        product_id: body.productId ?? null,
        product_name: body.productName,
        qty: body.qty,
        unit_price: toQepik(body.unitPrice),
        amount: net,
        vat_amount: vat,
        vat_rate: body.vatRate,
        channel: body.channel,
        status: body.status,
        source: "manual",
        created_at: nowIso(),
      });
      if (body.productId && body.status !== "cancelled") {
        const p = await db.collection<any>("products").findOne({ id: body.productId, org_id: auth.orgId });
        if (p) await db.collection("products").updateOne({ id: body.productId }, { $set: { stock_qty: (p.stock_qty ?? 0) - body.qty } });
      }
      res.status(201).json({ id, net, vat });
    }),
  );

  router.delete(
    "/sales/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.collection("sales").deleteMany({ id: req.params.id, org_id: auth.orgId });
      res.json({ ok: true });
    }),
  );

  router.post(
    "/sales/import",
    upload.single("file"),
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      if (!req.file) throw badRequest("Fayl seçilməyib");
      const name = req.file.originalname || "import.xlsx";
      let workbook: XLSX.WorkBook;
      try {
        if (name.toLowerCase().endsWith(".csv")) {
          let text = req.file.buffer.toString("utf8");
          const firstLine = text.split(/\r?\n/)[0] ?? "";
          if (!firstLine.includes(",") && firstLine.includes(";")) {
            text = text
              .split(/\r?\n/)
              .map((line) => line.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/g, ","))
              .join("\n");
          }
          workbook = XLSX.read(text, { type: "string" });
        } else {
          workbook = XLSX.read(req.file.buffer, { type: "buffer" });
        }
      } catch {
        throw badRequest("Fayl oxuna bilmədi. CSV və ya XLSX yükləyin.");
      }
      const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
      if (!sheet) throw badRequest("Faylda iş vərəqi tapılmadı");
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      if (!rows.length) throw badRequest("Fayl boşdur");

      const headers = Object.keys(rows[0]);
      const columnMap = mapHeaders(headers);
      if (columnMap.date === undefined || columnMap.product === undefined) {
        throw badRequest("Faylda 'tarix' və 'məhsul' sütunları tapılmadı", {
          detectedColumns: headers,
          expected: ["tarix", "məhsul", "miqdar", "qiymət"],
        });
      }
      const headerNames = headers;

      const errors: { row: number; message: string }[] = [];
      let okCount = 0;
      let totalRows = 0;

      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        totalRows += 1;
        const get = (field: string): unknown => {
          const position = columnMap[field];
          if (position === undefined) return "";
          return row[headerNames[position] ?? ""];
        };
        const date = parseDateCell(get("date"));
        const productName = String(get("product") ?? "").trim();
        if (!date) {
          errors.push({ row: index + 2, message: "Tarix oxunmadı" });
          continue;
        }
        if (!productName) {
          errors.push({ row: index + 2, message: "Məhsul adı boşdur" });
          continue;
        }
        const qty = num(get("qty"), 1) || 1;
        const price = toQepik(num(get("price"), 0));
        let amount = toQepik(num(get("amount"), 0));
        if (!amount) amount = Math.round(qty * price);
        if (amount <= 0) {
          errors.push({ row: index + 2, message: "Məbləğ və ya qiymət göstərilməyib" });
          continue;
        }
        const rawVat = String(get("vat") ?? "").trim();
        const vatRate = rawVat === "" ? 18 : num(rawVat, 18);
        const vat = rawVat === "" ? percent(amount, 18) : percent(amount, vatRate);
        const statusText = String(get("status") ?? "").toLowerCase();
        const status = statusText.includes("ləğv") || statusText.includes("cancel") ? "cancelled" : statusText.includes("gözl") ? "pending" : "paid";

        await db.collection("sales").insertOne({
          id: randomUUID(),
          org_id: auth.orgId,
          occurred_on: date,
          customer_name: String(get("customer") ?? "").trim(),
          product_name: productName,
          qty,
          unit_price: price || Math.round(amount / qty),
          amount,
          vat_amount: vat,
          vat_rate: vatRate,
          channel: String(get("channel") ?? "import").trim() || "import",
          status,
          source: "import",
          created_at: nowIso(),
        });
        okCount += 1;
      }

      const importId = randomUUID();
      await db.collection("imports").insertOne({
        id: importId,
        org_id: auth.orgId,
        filename: name,
        row_count: totalRows,
        ok_count: okCount,
        error_count: errors.length,
        errors: JSON.stringify(errors.slice(0, 100)),
        created_by: auth.userId,
        created_at: nowIso(),
      });
      await audit(db, req, "sales.import", "import", importId, { okCount, errors: errors.length });
      res.status(201).json({ importId, rowCount: totalRows, okCount, errorCount: errors.length, errors: errors.slice(0, 50) });
    }),
  );

  router.get(
    "/imports",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.collection<any>("imports").find({ org_id: auth.orgId });
      rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      res.json({ imports: rows.slice(0, 20) });
    }),
  );

  // ---------------- Expenses ----------------
  router.get(
    "/expenses",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.collection<any>("expenses").find({ org_id: auth.orgId });
      rows.sort((a, b) => (a.occurred_on < b.occurred_on ? 1 : -1));
      res.json({ expenses: rows.slice(0, 100) });
    }),
  );

  router.post(
    "/expenses",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          occurredOn: z.string().refine(isValidIso, "Tarix düzgün deyil"),
          category: z.string().max(80).default("digər"),
          description: z.string().max(300).default(""),
          amount: z.number().min(0.01),
        }),
        req.body,
      );
      const id = randomUUID();
      await db.collection("expenses").insertOne({
        id,
        org_id: auth.orgId,
        occurred_on: body.occurredOn,
        category: body.category,
        description: body.description,
        amount: toQepik(body.amount),
        created_at: nowIso(),
      });
      res.status(201).json({ id });
    }),
  );

  router.delete(
    "/expenses/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.collection("expenses").deleteMany({ id: req.params.id, org_id: auth.orgId });
      res.json({ ok: true });
    }),
  );

  // ---------------- Analytics ----------------
  router.get(
    "/analytics/summary",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const today = todayIso();
      const from = String(req.query.from ?? monthRange(yearOf(today), monthOf(today)).start);
      const to = String(req.query.to ?? today);
      const summary = await analyticsSummary(db, auth.orgId, profile, from, to);
      res.json({ period: { from, to }, summary, taxMode: profile.tax_mode });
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
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const today = todayIso();
      const from = String(req.query.from ?? monthRange(yearOf(today), monthOf(today)).start);
      const to = String(req.query.to ?? today);
      const rows = await byProduct(db, auth.orgId, from, to);
      res.json({ products: rows, period: { from, to } });
    }),
  );

  router.get(
    "/analytics/tax-comparison",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const today = todayIso();
      const from = String(req.query.from ?? monthRange(yearOf(today), monthOf(today)).start);
      const to = String(req.query.to ?? today);
      const summary = await analyticsSummary(db, auth.orgId, profile, from, to);
      const base = Math.max(0, summary.grossProfit - summary.expenses);
      const modes = [
        { mode: "simplified", label: "Sadələşdirilmiş (2%)", amount: percent(summary.revenue, 2) },
        { mode: "simplified_catering", label: "İaşə sadələşdirilmiş (8%)", amount: percent(summary.revenue, 8) },
        { mode: "profit", label: "Mənfəət vergisi (20%)", amount: percent(base, 20) },
        { mode: "vat", label: "ƏDV rejimi (mənfəət 20% + ƏDV)", amount: summary.vat + percent(base, 20) },
      ];
      res.json({ comparison: modes, current: profile.tax_mode, note: "Müqayisə cari dövrün faktiki rəqəmləri əsasında aparılıb; qərar üçün mühasibə müraciət edin." });
    }),
  );

  return router;
}
