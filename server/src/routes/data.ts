import { Router } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, badRequest, notFound, pageParams, forbidden } from "../lib/http.js";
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

  // ---------------- Products ----------------
  router.get(
    "/products",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const search = String(req.query.search ?? "").trim();
      const params: (string | number)[] = [auth.orgId];
      let where = `org_id = $1`;
      if (search) {
        params.push(`%${search.toLowerCase()}%`);
        where += ` AND (LOWER(name) LIKE $${params.length} OR LOWER(sku) LIKE $${params.length})`;
      }
      const rows = await db.query(
        `SELECT * FROM products WHERE ${where} ORDER BY name ASC LIMIT ${limit} OFFSET ${offset}`,
        params,
      );
      const total = await db.one<{ count: number }>(
        `SELECT COUNT(*) AS count FROM products WHERE ${where}`,
        params,
      );
      res.json({ products: rows, total: Number(total?.count ?? 0) });
    }),
  );

  /** Inventory screen: stock on hand plus sales figures per product. */
  router.get(
    "/inventory",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      res.json(await inventoryOverview(db, auth.orgId));
    }),
  );

  /** Detail drill-down for one product: history, monthly trend, channels, buyers. */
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
      await db.query(
        `INSERT INTO products (id, org_id, sku, name, category, brand, unit, cost_price, sale_price, stock_qty, min_stock, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          id,
          auth.orgId,
          body.sku,
          body.name,
          body.category,
          body.brand,
          body.unit,
          toQepik(body.costPrice),
          toQepik(body.salePrice),
          body.stockQty,
          body.minStock,
          nowIso(),
        ],
      );
      await audit(db, req, "product.create", "product", id);
      res.status(201).json({ id });
    }),
  );

  router.put(
    "/products/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(productSchema, req.body);
      const existing = await db.one(`SELECT id FROM products WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!existing) throw notFound("Məhsul tapılmadı");
      await db.query(
        `UPDATE products SET sku=$1, name=$2, category=$3, brand=$4, unit=$5, cost_price=$6,
            sale_price=$7, stock_qty=$8, min_stock=$9 WHERE id=$10`,
        [
          body.sku,
          body.name,
          body.category,
          body.brand,
          body.unit,
          toQepik(body.costPrice),
          toQepik(body.salePrice),
          body.stockQty,
          body.minStock,
          req.params.id,
        ],
      );
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/products/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.query(`DELETE FROM products WHERE id = $1 AND org_id = $2`, [req.params.id, auth.orgId]);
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
      const params: (string | number)[] = [auth.orgId];
      let where = `org_id = $1`;
      if (from) {
        params.push(from);
        where += ` AND occurred_on >= $${params.length}`;
      }
      if (to) {
        params.push(to);
        where += ` AND occurred_on <= $${params.length}`;
      }
      if (search) {
        params.push(`%${search.toLowerCase()}%`);
        where += ` AND (LOWER(customer_name) LIKE $${params.length} OR LOWER(product_name) LIKE $${params.length})`;
      }
      const rows = await db.query(
        `SELECT * FROM sales WHERE ${where} ORDER BY occurred_on DESC, created_at DESC LIMIT ${limit} OFFSET ${offset}`,
        params,
      );
      const total = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM sales WHERE ${where}`, params);
      res.json({ sales: rows, total: Number(total?.count ?? 0) });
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
      await db.query(
        `INSERT INTO sales (id, org_id, occurred_on, customer_name, product_id, product_name, qty, unit_price,
            amount, vat_amount, vat_rate, channel, status, source, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'manual',$14)`,
        [
          id,
          auth.orgId,
          body.occurredOn,
          body.customerName,
          body.productId ?? null,
          body.productName,
          body.qty,
          toQepik(body.unitPrice),
          net,
          vat,
          body.vatRate,
          body.channel,
          body.status,
          nowIso(),
        ],
      );
      if (body.productId && body.status !== "cancelled") {
        await db.query(`UPDATE products SET stock_qty = stock_qty - $1 WHERE id = $2 AND org_id = $3`, [
          body.qty,
          body.productId,
          auth.orgId,
        ]);
      }
      res.status(201).json({ id, net, vat });
    }),
  );

  router.delete(
    "/sales/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.query(`DELETE FROM sales WHERE id = $1 AND org_id = $2`, [req.params.id, auth.orgId]);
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

        await db.query(
          `INSERT INTO sales (id, org_id, occurred_on, customer_name, product_name, qty, unit_price,
              amount, vat_amount, vat_rate, channel, status, source, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'import',$13)`,
          [
            randomUUID(),
            auth.orgId,
            date,
            String(get("customer") ?? "").trim(),
            productName,
            qty,
            price || Math.round(amount / qty),
            amount,
            vat,
            vatRate,
            String(get("channel") ?? "import").trim() || "import",
            status,
            nowIso(),
          ],
        );
        okCount += 1;
      }

      const importId = randomUUID();
      await db.query(
        `INSERT INTO imports (id, org_id, filename, row_count, ok_count, error_count, errors, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          importId,
          auth.orgId,
          name,
          totalRows,
          okCount,
          errors.length,
          JSON.stringify(errors.slice(0, 100)),
          auth.userId,
          nowIso(),
        ],
      );
      await audit(db, req, "sales.import", "import", importId, { okCount, errors: errors.length });
      res.status(201).json({ importId, rowCount: totalRows, okCount, errorCount: errors.length, errors: errors.slice(0, 50) });
    }),
  );

  router.get(
    "/imports",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT * FROM imports WHERE org_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [auth.orgId],
      );
      res.json({ imports: rows });
    }),
  );

  // ---------------- Expenses ----------------
  router.get(
    "/expenses",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT * FROM expenses WHERE org_id = $1 ORDER BY occurred_on DESC LIMIT 100`,
        [auth.orgId],
      );
      res.json({ expenses: rows });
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
      await db.query(
        `INSERT INTO expenses (id, org_id, occurred_on, category, description, amount, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, auth.orgId, body.occurredOn, body.category, body.description, toQepik(body.amount), nowIso()],
      );
      res.status(201).json({ id });
    }),
  );

  router.delete(
    "/expenses/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      await db.query(`DELETE FROM expenses WHERE id = $1 AND org_id = $2`, [req.params.id, auth.orgId]);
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
