import { Router, type Request } from "express";
import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { audit, requireOrg, requireRole } from "../lib/auth.js";
import { nowIso } from "../lib/dates.js";
import { badRequest, conflict, handler, notFound } from "../lib/http.js";
import { getProfile, type ProductRef } from "../lib/store.js";
import { fireWebhooks } from "../lib/util.js";
import {
  cleanMapping,
  guessMapping,
  IMPORT_KINDS,
  parseCounterparties,
  parseExpenses,
  parseProducts,
  parseSales,
  readSheet,
  REQUIRED,
  TEMPLATES,
  type ColumnMapping,
  type ImportKind,
  type RowError,
  type SheetData,
} from "../modules/imports/parse.js";

/** Vercel rejects request bodies over 4.5 MB before they reach the function. */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024, files: 1 } });

const nameKey = (name: string) => name.trim().toLocaleLowerCase("az");

function kindOf(req: Request): ImportKind {
  const kind = String(req.params.kind) as ImportKind;
  if (!IMPORT_KINDS.includes(kind)) throw notFound("Bu növ idxal dəstəklənmir");
  return kind;
}

/** Attaches uncatalogued sales to products that now exist under the same name. */
export async function linkSalesToProducts(db: Db, orgId: string, products: { id: string; name: string }[]): Promise<void> {
  const loose = await db
    .collection("sales")
    .aggregate<{ _id: string }>([{ $match: { org_id: orgId, product_id: null } }, { $group: { _id: "$product_name" } }]);
  if (!loose.length) return;
  const byName = new Map(products.map((row) => [nameKey(row.name), row.id]));
  await db.collection("sales").bulkWrite(
    loose.flatMap(({ _id: name }) => {
      const id = byName.get(nameKey(String(name ?? "")));
      return id ? [{ updateMany: { filter: { org_id: orgId, product_id: null, product_name: name }, update: { $set: { product_id: id } } } }] : [];
    }),
  );
}

interface ImportContext {
  orgId: string;
  importId: string;
  createProducts: boolean;
}

interface ImportOutcome {
  ok: number;
  errors: RowError[];
  createdProducts: number;
}

async function importSales(db: Db, sheet: SheetData, mapping: ColumnMapping, ctx: ImportContext): Promise<ImportOutcome> {
  const [profile, catalogue] = await Promise.all([
    getProfile(db, ctx.orgId),
    db.collection<ProductRef>("products").find({ org_id: ctx.orgId }, { projection: { id: 1, name: 1, sku: 1 } }),
  ]);
  const { records, errors } = parseSales(sheet, mapping, profile?.tax_mode === "vat" ? 18 : 0);
  const byKey = new Map<string, string>();
  for (const row of catalogue) {
    if (row.sku) byKey.set(nameKey(row.sku), row.id);
    byKey.set(nameKey(row.name), row.id);
  }
  const created_at = nowIso();
  const created: Record<string, unknown>[] = [];
  if (ctx.createProducts) {
    for (const row of records) {
      const key = nameKey(row.product_name);
      if (byKey.has(key)) continue;
      const id = randomUUID();
      byKey.set(key, id);
      created.push({
        id, org_id: ctx.orgId, sku: "", name: row.product_name, category: "", brand: "", unit: "ədəd",
        cost_price: 0, sale_price: row.unit_price, stock_qty: 0, min_stock: 0,
        // Stock and cost are unknown until the owner fills them in.
        stock_tracked: 0, import_id: ctx.importId, created_at,
      });
    }
    await db.collection("products").insertMany(created);
  }
  await db.collection("sales").insertMany(
    records.map((row) => ({
      id: randomUUID(), org_id: ctx.orgId, ...row, product_id: byKey.get(nameKey(row.product_name)) ?? null,
      source: "import", import_id: ctx.importId, created_at,
    })),
  );
  return { ok: records.length, errors, createdProducts: created.length };
}

async function importProducts(db: Db, sheet: SheetData, mapping: ColumnMapping, ctx: ImportContext): Promise<ImportOutcome> {
  const { records, errors } = parseProducts(sheet, mapping);
  const existing = await db.collection<ProductRef>("products").find({ org_id: ctx.orgId }, { projection: { id: 1, name: 1, sku: 1 } });
  const bySku = new Map(existing.filter((row) => row.sku).map((row) => [nameKey(row.sku), row.id]));
  const byName = new Map(existing.map((row) => [nameKey(row.name), row.id]));
  const created_at = nowIso();
  let createdProducts = 0;
  const products = new Map(existing.map((row) => [row.id, { id: row.id, name: row.name }]));
  const operations = records.map((row) => {
    const sku = String(row.fields.sku ?? "");
    const known = (sku && bySku.get(nameKey(sku))) || byName.get(nameKey(row.name));
    const id = known ?? randomUUID();
    if (!known) createdProducts += 1;
    if (sku) bySku.set(nameKey(sku), id);
    byName.set(nameKey(row.name), id);
    products.set(id, { id, name: row.name });
    const set: Record<string, unknown> = { name: row.name, ...row.fields, ...("stock_qty" in row.fields ? { stock_tracked: 1 } : {}) };
    const defaults: Record<string, unknown> = {
      sku: "", category: "", brand: "", unit: "ədəd", cost_price: 0, sale_price: 0, stock_qty: 0, min_stock: 0, stock_tracked: 0,
      import_id: ctx.importId, created_at,
    };
    for (const key of Object.keys(set)) delete defaults[key];
    return { updateOne: { filter: { org_id: ctx.orgId, id }, update: { $set: set, $setOnInsert: defaults }, upsert: true } };
  });
  await db.collection("products").bulkWrite(operations);
  await linkSalesToProducts(db, ctx.orgId, [...products.values()]);
  return { ok: records.length, errors, createdProducts };
}

async function importSimple(
  db: Db,
  collection: "expenses" | "counterparties",
  sheet: SheetData,
  mapping: ColumnMapping,
  ctx: ImportContext,
): Promise<ImportOutcome> {
  const base = { org_id: ctx.orgId, import_id: ctx.importId, created_at: nowIso() };
  if (collection === "expenses") {
    const { records, errors } = parseExpenses(sheet, mapping);
    await db.collection("expenses").insertMany(records.map((row) => ({ id: randomUUID(), ...base, ...row })));
    return { ok: records.length, errors, createdProducts: 0 };
  }
  const { records, errors } = parseCounterparties(sheet, mapping);
  const known = new Set(
    (await db.collection<{ voen: string }>("counterparties").find({ org_id: ctx.orgId }, { projection: { voen: 1 } })).map((row) => row.voen),
  );
  const fresh = records.filter((row) => !known.has(row.voen) && known.add(row.voen));
  await db.collection("counterparties").insertMany(
    fresh.map((row) => ({ id: randomUUID(), ...base, ...row, status: "unknown", verification_status: "unverified", vat_registered: 0 })),
  );
  return { ok: records.length, errors, createdProducts: 0 };
}

export function importRoutes(db: Db): Router {
  const router = Router();

  router.get(
    "/imports",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const imports = await db.collection("imports").find({ org_id: auth.orgId }, { sort: { created_at: -1 }, limit: 20 });
      res.json({ imports });
    }),
  );

  router.get(
    "/imports/:kind/template",
    handler(async (req, res) => {
      const kind = kindOf(req);
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.aoa_to_sheet(TEMPLATES[kind]);
      sheet["!cols"] = TEMPLATES[kind][0].map((title) => ({ wch: Math.max(14, String(title).length + 4) }));
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "Data");
      res.setHeader("content-type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("content-disposition", `attachment; filename="numune-${kind}.xlsx"`);
      res.send(XLSX.write(book, { type: "buffer", bookType: "xlsx" }));
    }),
  );

  /** Reads the header and first rows so the user can confirm the column mapping. */
  router.post(
    "/imports/:kind/preview",
    upload.single("file"),
    handler(async (req, res) => {
      requireRole(req, "accountant");
      const kind = kindOf(req);
      if (!req.file) throw badRequest("Fayl seçilməyib");
      const sheet = await readSheet(req.file.buffer, req.file.originalname);
      res.json({
        headers: sheet.headers,
        mapping: guessMapping(kind, sheet.headers),
        sample: sheet.rows.slice(0, 5).map((row) => sheet.headers.map((_, index) => String(row[index] ?? ""))),
        rowCount: sheet.rows.length,
      });
    }),
  );

  const runImport = async (req: Request, kind: ImportKind) => {
    const auth = requireRole(req, "accountant");
    if (!req.file) throw badRequest("Fayl seçilməyib");
    const filename = Buffer.from(req.file.originalname, "latin1").toString("utf8").slice(0, 200);
    const sheet = await readSheet(req.file.buffer, filename);

    let mapping = guessMapping(kind, sheet.headers);
    if (typeof req.body?.mapping === "string" && req.body.mapping) {
      try {
        mapping = cleanMapping(kind, JSON.parse(req.body.mapping), sheet.headers.length);
      } catch {
        throw badRequest("Sütun uyğunlaşdırması oxunmadı");
      }
    }
    if (REQUIRED[kind].some((field) => mapping[field] === undefined)) {
      throw badRequest("Məcburi sütunlar tapılmadı — sütunları əl ilə uyğunlaşdırın", {
        detectedColumns: sheet.headers,
        missing: REQUIRED[kind].filter((field) => mapping[field] === undefined),
      });
    }

    const hash = createHash("sha256").update(req.file.buffer).digest("hex");
    // Products and counterparties are merged by key, so repeating them is harmless.
    if ((kind === "sales" || kind === "expenses") && String(req.body?.force) !== "1") {
      const same = await db.collection<{ created_at: string }>("imports").findOne({ org_id: auth.orgId, kind, hash });
      if (same) throw conflict("Bu fayl artıq idxal edilib. Təkrar idxal məlumatları ikiqat artıracaq.", { duplicate: true });
    }

    const importId = randomUUID();
    const ctx: ImportContext = { orgId: auth.orgId, importId, createProducts: String(req.body?.createProducts ?? "1") !== "0" };
    const result =
      kind === "sales"
        ? await importSales(db, sheet, mapping, ctx)
        : kind === "products"
          ? await importProducts(db, sheet, mapping, ctx)
          : await importSimple(db, kind, sheet, mapping, ctx);

    const rowCount = result.ok + result.errors.length;
    await Promise.all([
      db.collection("imports").insertOne({
        id: importId, org_id: auth.orgId, kind, hash, filename, row_count: rowCount, ok_count: result.ok,
        error_count: result.errors.length, errors: JSON.stringify(result.errors.slice(0, 100)), created_by: auth.userId, created_at: nowIso(),
      }),
      audit(db, req, `${kind}.import`, "import", importId, { okCount: result.ok, errors: result.errors.length }),
      kind === "sales" && result.ok > 0
        ? fireWebhooks(db, auth.orgId, "sales.imported", { importId, count: result.ok })
        : undefined,
    ]);
    return {
      importId, rowCount, okCount: result.ok, errorCount: result.errors.length,
      createdProducts: result.createdProducts, errors: result.errors.slice(0, 50),
    };
  };

  router.post("/imports/:kind", upload.single("file"), handler(async (req, res) => {
    res.status(201).json(await runImport(req, kindOf(req)));
  }));
  // Kept for existing API clients.
  router.post("/sales/import", upload.single("file"), handler(async (req, res) => {
    res.status(201).json(await runImport(req, "sales"));
  }));

  /** Undoes a sales or expense import. */
  router.delete(
    "/imports/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const row = await db.collection<{ id: string; kind?: string }>("imports").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!row) throw notFound("İdxal tapılmadı");
      if (row.kind !== "sales" && row.kind !== "expenses") throw badRequest("Yalnız satış və xərc idxalı geri qaytarıla bilər");
      const removed = await db.collection(row.kind).deleteMany({ org_id: auth.orgId, import_id: row.id });
      await db.collection("imports").deleteOne({ id: row.id, org_id: auth.orgId });
      await audit(db, req, "import.undo", "import", row.id, { removed });
      res.json({ ok: true, removed });
    }),
  );

  return router;
}
