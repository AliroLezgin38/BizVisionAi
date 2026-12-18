/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import type { Db } from "./client.js";
import { addDays, nowIso, todayIso } from "../lib/dates.js";
import { percent } from "../lib/money.js";
import { hashPassword } from "../lib/auth.js";

/**
 * Demo content generator.
 *
 * Everything the UI shows (sales, expenses, invoices, contracts, counterparties,
 * notifications, imports) lives in the database. This module fills an
 * organization with a realistic, deterministic dataset so no screen has to fall
 * back to hard-coded values.
 */

export interface SeedProduct {
  sku: string;
  name: string;
  category: string;
  brand: string;
  cost: number;
  price: number;
  stock: number;
  min: number;
}

export const PRODUCTS: SeedProduct[] = [
  { sku: "EL-1001", name: "Simsiz qulaqcıq", category: "Elektronika", brand: "SoundCore", cost: 52, price: 89, stock: 8, min: 12 },
  { sku: "EL-1002", name: "USB-C Hub 7-in-1", category: "Elektronika", brand: "Baseus", cost: 38, price: 59, stock: 16, min: 20 },
  { sku: "EL-1003", name: "SSD 512 GB", category: "Elektronika", brand: "Kingston", cost: 96, price: 129, stock: 11, min: 15 },
  { sku: "EL-1004", name: "Bluetooth dinamik", category: "Elektronika", brand: "JBL", cost: 55, price: 75, stock: 42, min: 15 },
  { sku: "EL-1005", name: "Məkan şarj cihazı 15W", category: "Elektronika", brand: "Samsung", cost: 28, price: 45, stock: 34, min: 20 },
  { sku: "EL-1006", name: "Smart saat", category: "Elektronika", brand: "Amazfit", cost: 118, price: 169, stock: 9, min: 10 },
  { sku: "EL-1007", name: "Mikrofon (streaming)", category: "Elektronika", brand: "Fifine", cost: 64, price: 99, stock: 13, min: 8 },
  { sku: "EL-1008", name: "Mexaniki klaviatura", category: "Elektronika", brand: "Redragon", cost: 74, price: 109, stock: 18, min: 10 },
  { sku: "AL-2001", name: "18V drel (brushless)", category: "Təmir alətləri", brand: "Total", cost: 120, price: 165, stock: 6, min: 10 },
  { sku: "AL-2002", name: "Akkumulyatorlu perforator", category: "Təmir alətləri", brand: "Makita", cost: 260, price: 349, stock: 4, min: 8 },
  { sku: "AL-2003", name: "Akkumulyator 20V 4Ah", category: "Təmir alətləri", brand: "Ingco", cost: 48, price: 69, stock: 24, min: 12 },
  { sku: "AL-2004", name: "Vint bağlayan dəst (120 ədəd)", category: "Təmir alətləri", brand: "Total", cost: 9, price: 17, stock: 90, min: 30 },
  { sku: "AL-2005", name: "Lazer məsafəölçən 40 m", category: "Təmir alətləri", brand: "Bosch", cost: 88, price: 129, stock: 7, min: 6 },
  { sku: "AL-2006", name: "Taşlama maşını 125 mm", category: "Təmir alətləri", brand: "DeWalt", cost: 132, price: 189, stock: 5, min: 6 },
  { sku: "AL-2007", name: "Alət çantası (professional)", category: "Təmir alətləri", brand: "Stanley", cost: 34, price: 55, stock: 36, min: 15 },
  { sku: "EV-3001", name: "LED lampa 12W (E27)", category: "Ev və bağ", brand: "Osram", cost: 4, price: 9, stock: 240, min: 60 },
  { sku: "EV-3002", name: "Ağıllı rozetka Wi-Fi", category: "Ev və bağ", brand: "Tuya", cost: 16, price: 29, stock: 52, min: 25 },
  { sku: "EV-3003", name: "Su filtrasiya sistemi", category: "Ev və bağ", brand: "Ecowell", cost: 96, price: 139, stock: 10, min: 8 },
  { sku: "EV-3004", name: "Robot tozsoran", category: "Ev və bağ", brand: "Xiaomi", cost: 340, price: 449, stock: 3, min: 5 },
  { sku: "EV-3005", name: "Elektrik çaydanı 1.7 L", category: "Ev və bağ", brand: "Philips", cost: 44, price: 69, stock: 28, min: 15 },
  { sku: "OF-4001", name: "Ofis kreslosu (ergonomik)", category: "Ofis", brand: "Nowy Styl", cost: 148, price: 219, stock: 12, min: 8 },
  { sku: "OF-4002", name: "A4 kağız (5 paket)", category: "Ofis", brand: "Xerox", cost: 22, price: 34, stock: 60, min: 30 },
  { sku: "OF-4003", name: "Lazer printer", category: "Ofis", brand: "HP", cost: 268, price: 349, stock: 4, min: 5 },
  { sku: "OF-4004", name: "Ofis masası 140 sm", category: "Ofis", brand: "Kinnarps", cost: 190, price: 279, stock: 6, min: 4 },
];

export const CUSTOMERS = [
  "Araz Market MMC",
  "Caspian Trade MMC",
  "Baku Electronics MMC",
  "Orion MMC",
  "Green Office MMC",
  "Nərgiz Əliyeva",
  "Elçin Həsənov",
  "Delta Construction MMC",
  "Şəhər Kafe MMC",
  "Absheron Logistics MMC",
];

interface SeedCounterparty {
  name: string;
  voen: string;
  status: "active" | "risky" | "unknown";
  vat: number;
  debt: number;
  notes: string;
}

export const COUNTERPARTIES: SeedCounterparty[] = [
  { name: "Araz Market MMC", voen: "1502381671", status: "active", vat: 1, debt: 0, notes: "Daimi müştəri, ödənişlər vaxtında." },
  { name: "Caspian Trade MMC", voen: "1701395271", status: "active", vat: 1, debt: 124000, notes: "30 günlük ödəniş şərti." },
  { name: "Baku Electronics MMC", voen: "1403071851", status: "active", vat: 1, debt: 0, notes: "Topdansatış alıcı." },
  { name: "Orion MMC", voen: "1009685362", status: "risky", vat: 0, debt: 480000, notes: "Gecikmiş borc, əvvəlcədən ödəniş tələb olunur." },
  { name: "Green Office MMC", voen: "1801427331", status: "active", vat: 1, debt: 0, notes: "Ofis ləvazimatı sifarişləri." },
  { name: "Delta Construction MMC", voen: "1204197051", status: "unknown", vat: 1, debt: 0, notes: "VÖEN yoxlanmalıdır." },
  { name: "Absheron Logistics MMC", voen: "1903658111", status: "active", vat: 1, debt: 32000, notes: "Daşıma xidmətləri." },
  { name: "Şəhər Kafe MMC", voen: "1602874491", status: "risky", vat: 0, debt: 96000, notes: "Nağd ödənişə keçirilib." },
  { name: "Nərgiz Əliyeva", voen: "5A7B3C2D", status: "active", vat: 0, debt: 0, notes: "Fiziki şəxs, pərakəndə alıcı." },
  { name: "Elçin Həsənov", voen: "7C1D9E4A", status: "active", vat: 0, debt: 0, notes: "Fərdi sahibkar." },
];

/** Small deterministic generator so reseeding produces stable numbers. */
function rng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

async function bulkInsert(db: Db, table: string, columns: string[], rows: unknown[][]): Promise<void> {
  if (!rows.length) return;
  const chunkSize = 120;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const docs = chunk.map((row) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((col, i) => { obj[col] = row[i]; });
      return obj;
    });
    await db.collection(table).insertMany(docs);
  }
}

const SALES_COLUMNS = [
  "id",
  "org_id",
  "occurred_on",
  "customer_name",
  "product_id",
  "product_name",
  "qty",
  "unit_price",
  "amount",
  "vat_amount",
  "vat_rate",
  "channel",
  "status",
  "source",
  "external_id",
  "created_at",
];

/** Removes everything the demo generator owns for one organization. */
export async function clearDemoContent(db: Db, orgId: string): Promise<void> {
  const invoices = await db.collection<{ id: string }>("invoices").find({ org_id: orgId }, { projection: { id: 1 } });
  await db.collection("invoice_lines").deleteMany({ invoice_id: { $in: invoices.map((row) => row.id) } });
  await db.collection("invoices").deleteMany({ org_id: orgId });
  await db.collection("sales").deleteMany({ org_id: orgId });
  await db.collection("expenses").deleteMany({ org_id: orgId });
  await db.collection("imports").deleteMany({ org_id: orgId });
  await db.collection("contracts").deleteMany({ org_id: orgId });
  await db.collection("notifications").deleteMany({ org_id: orgId });
  await db.collection("trend_signals").deleteMany({ org_id: orgId });
  await db.collection("recommendations").deleteMany({ org_id: orgId });
  await db.collection("tax_obligations").deleteMany({ org_id: orgId });
  await db.collection("counterparties").deleteMany({ org_id: orgId });
}

/** Inserts products that do not exist yet for the organization. */
export async function ensureProducts(db: Db, orgId: string): Promise<{ id: string; product: SeedProduct }[]> {
  const existing = await db.collection<any>("products").find({ org_id: orgId });
  const bySku = new Map(existing.map((row: any) => [row.sku, row.id]));
  const result: { id: string; product: SeedProduct }[] = [];
  const created: unknown[][] = [];
  const createdAt = nowIso();

  for (const product of PRODUCTS) {
    const known = bySku.get(product.sku);
    if (known) {
      result.push({ id: known, product });
      continue;
    }
    const id = randomUUID();
    created.push([
      id,
      orgId,
      product.sku,
      product.name,
      product.category,
      product.brand,
      "ədəd",
      product.cost * 100,
      product.price * 100,
      product.stock,
      product.min,
      createdAt,
    ]);
    bySku.set(product.sku, id);
    result.push({ id, product });
  }

  await bulkInsert(
    db,
    "products",
    ["id", "org_id", "sku", "name", "category", "brand", "unit", "cost_price", "sale_price", "stock_qty", "min_stock", "created_at"],
    created,
  );
  return result;
}

/** Adds accountant/viewer teammates so the team screen reflects real memberships. */
export async function ensureDemoTeam(db: Db, orgId: string): Promise<void> {
  const existingCount = await db.collection("memberships").countDocuments({ org_id: orgId });
  if (existingCount >= 3) return;

  const teammates = [
    { email: "aysel@bizvision.az", name: "Aysel Quliyeva", phone: "+994 50 234 56 78", role: "accountant" },
    { email: "rashad@bizvision.az", name: "Rəşad İsmayılov", phone: "+994 55 345 67 89", role: "viewer" },
  ];
  for (const teammate of teammates) {
    const known = await db.collection<any>("users").findOne({ email: teammate.email });
    const userId = known?.id ?? randomUUID();
    if (!known) {
      await db.collection("users").insertOne({ id: userId, email: teammate.email, password_hash: await hashPassword("Demo1234"), full_name: teammate.name, phone: teammate.phone, role: "user", email_verified: 1, created_at: nowIso() });
    }
    const existingMem = await db.collection<any>("memberships").findOne({ org_id: orgId, user_id: userId });
    if (!existingMem) {
      await db.collection("memberships").insertOne({ id: randomUUID(), org_id: orgId, user_id: userId, role: teammate.role, created_at: nowIso() });
    }
  }
}

export interface DemoContentOptions {
  orgId: string;
  userId: string;
  /** Number of days of sales history to generate (default: 240). */
  days?: number;
  /** Seeds the deterministic random generator. */
  seed?: number;
}

/**
 * Fills the organization with demo content. Call `clearDemoContent` first when
 * regenerating an existing organization.
 */
export async function seedOrgContent(db: Db, options: DemoContentOptions): Promise<void> {
  const { orgId, userId } = options;
  const days = options.days ?? 240;
  const random = rng(options.seed ?? 20260101);
  const today = todayIso();
  const createdAt = nowIso();

  const products = await ensureProducts(db, orgId);

  const partyRows = COUNTERPARTIES.map((party) => [
    randomUUID(),
    orgId,
    party.name,
    party.voen,
    party.status,
    party.vat,
    party.debt,
    addDays(today, -Math.round(random() * 40)),
    "seed",
    "manual",
    party.notes,
    createdAt,
  ]);
  await bulkInsert(
    db,
    "counterparties",
    ["id", "org_id", "name", "voen", "status", "vat_registered", "debt", "last_checked_at", "verification_source", "verification_status", "notes", "created_at"],
    partyRows,
  );

  // Sales: every day of the window, 2-6 transactions, with weekly seasonality.
  const saleRows: unknown[][] = [];
  for (let offset = days; offset >= 0; offset -= 1) {
    const date = addDays(today, -offset);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const weekendBoost = weekday === 0 || weekday === 6 ? 1.35 : 1;
    const trend = 1 + ((days - offset) / days) * 0.18;
    const seasonality = 1 + Math.sin(offset / 26) * 0.15;
    const txCount = 2 + Math.floor(random() * 5);

    for (let t = 0; t < txCount; t += 1) {
      const picked = products[Math.floor(random() * products.length)];
      const qty = 1 + Math.floor(random() * 4);
      const unitPrice = Math.round(picked.product.price * 100 * (0.96 + random() * 0.08));
      const amount = Math.round(unitPrice * qty * seasonality * weekendBoost * trend);
      const roll = random();
      const status = roll > 0.94 ? "cancelled" : roll > 0.86 ? "pending" : "paid";
      const channelRoll = random();
      const channel = channelRoll > 0.62 ? "POS" : channelRoll > 0.28 ? "manual" : "online";
      saleRows.push([
        randomUUID(),
        orgId,
        date,
        CUSTOMERS[Math.floor(random() * CUSTOMERS.length)],
        picked.id,
        picked.product.name,
        qty,
        unitPrice,
        amount,
        percent(amount, 18),
        18,
        channel,
        status,
        "seed",
        null,
        createdAt,
      ]);
    }
  }
  await bulkInsert(db, "sales", SALES_COLUMNS, saleRows);

  // Expenses: eight months of recurring costs plus one-off purchases.
  const expenseRows: unknown[][] = [];
  const recurring = [
    { category: "Kirayə", description: "Ofis və anbar kirayəsi", amount: 185000 },
    { category: "Əməkhaqqı", description: "Əməkhaqqı fondu", amount: 420000 },
    { category: "Logistika", description: "Çatdırılma xidmətləri", amount: 96000 },
    { category: "Kommunal", description: "Elektrik, su, internet", amount: 48000 },
    { category: "Marketinq", description: "Reklam və sosial media", amount: 72000 },
    { category: "Proqram təminatı", description: "CRM və bulud xidmətləri", amount: 24000 },
  ];
  for (let monthOffset = 7; monthOffset >= 0; monthOffset -= 1) {
    const month = addDays(today, -monthOffset * 30).slice(0, 7);
    // The current month's fixed costs are not due yet on the demo day.
    if (monthOffset === 0) continue;
    for (const item of recurring) {
      const variance = 0.92 + random() * 0.18;
      expenseRows.push([
        randomUUID(),
        orgId,
        `${month}-05`,
        item.category,
        item.description,
        Math.round(item.amount * variance),
        createdAt,
      ]);
    }
  }
  const oneOff = [
    { category: "Avadanlıq", description: "Anbar rəf sistemi", amount: 168000, monthOffset: 4, day: "17" },
    { category: "Təmir", description: "Ofis təmiri", amount: 92000, monthOffset: 3, day: "09" },
    { category: "Marketinq", description: "Yarmarka iştirakı", amount: 135000, monthOffset: 2, day: "21" },
    { category: "Logistika", description: "Nəqliyyat icarəsi", amount: 58000, monthOffset: 1, day: "12" },
  ];
  for (const item of oneOff) {
    const month = addDays(today, -item.monthOffset * 30).slice(0, 7);
    expenseRows.push([randomUUID(), orgId, `${month}-${item.day}`, item.category, item.description, item.amount, createdAt]);
  }
  // Small operating costs dated early in the current month, so the month-to-date
  // view is not empty on the first days of the month.
  const currentMonth = today.slice(0, 7);
  expenseRows.push(
    [randomUUID(), orgId, `${currentMonth}-02`, "Logistika", "Kuryer xidməti", 18500, createdAt],
    [randomUUID(), orgId, today, "Ofis", "Ofis ləvazimatı alışı", 12400, createdAt],
  );
  await bulkInsert(db, "expenses", ["id", "org_id", "occurred_on", "category", "description", "amount", "created_at"], expenseRows);

  // Import history so the data-import screen is not empty.
  const importRows: unknown[][] = [
    [
      randomUUID(),
      orgId,
      "satislar-noyabr.csv",
      184,
      181,
      3,
      JSON.stringify([
        { row: 12, error: "Tarix formatı yanlışdır (12.11.2026)" },
        { row: 47, error: "Məbləğ boşdur" },
        { row: 158, error: "Məhsul kodu tapılmadı: EL-9999" },
      ]),
      userId,
      addDays(today, -21),
    ],
    [randomUUID(), orgId, "satislar-oktyabr.csv", 162, 162, 0, "[]", userId, addDays(today, -52)],
    [randomUUID(), orgId, "xercler-oktyabr.xlsx", 74, 73, 1, JSON.stringify([{ row: 31, error: "Kateqoriya göstərilməyib" }]), userId, addDays(today, -55)],
  ];
  await bulkInsert(
    db,
    "imports",
    ["id", "org_id", "filename", "row_count", "ok_count", "error_count", "errors", "created_by", "created_at"],
    importRows,
  );

  // Invoices spread over the last seven months, with lines.
  const invoiceStatuses = ["confirmed", "issued", "confirmed", "draft", "issued", "confirmed", "cancelled"];
  let invoiceSeq = 0;
  for (let index = 0; index < 18; index += 1) {
    const party = COUNTERPARTIES[index % COUNTERPARTIES.length];
    const first = products[Math.floor(random() * products.length)];
    const second = products[Math.floor(random() * products.length)];
    const status = invoiceStatuses[index % invoiceStatuses.length];
    invoiceSeq += 1;
    const issuedAt = addDays(today, -(6 + index * 11));
    const id = randomUUID();

    const lines = [
      { product: first.product, qty: 1 + Math.floor(random() * 3) },
      { product: second.product, qty: 1 + Math.floor(random() * 2) },
    ].map((line, lineIndex) => {
      const unitPrice = line.product.price * 100;
      const net = unitPrice * line.qty;
      const vat = percent(net, 18);
      return {
        ordinal: lineIndex + 1,
        description: line.product.name,
        code: line.product.sku,
        qty: line.qty,
        unitPrice,
        net,
        vat,
        gross: net + vat,
      };
    });
    const netTotal = lines.reduce((sum, line) => sum + line.net, 0);
    const vatTotal = lines.reduce((sum, line) => sum + line.vat, 0);

    await db.collection("invoices").insertOne({
      id,
      org_id: orgId,
      kind: "default",
      series: "BVA",
      number: String(invoiceSeq).padStart(6, "0"),
      issued_at: issuedAt,
      operation_date: issuedAt,
      counterparty_name: party.name,
      counterparty_voen: party.voen,
      currency: "AZN",
      note: "",
      net_total: netTotal,
      vat_total: vatTotal,
      gross_total: netTotal + vatTotal,
      status,
      created_by: userId,
      created_at: createdAt,
    });

    await bulkInsert(
      db,
      "invoice_lines",
      ["id", "invoice_id", "ordinal", "description", "code", "unit", "qty", "unit_price", "net", "vat_rate", "vat_amount", "gross"],
      lines.map((line) => [
        randomUUID(),
        id,
        line.ordinal,
        line.description,
        line.code,
        "ədəd",
        line.qty,
        line.unitPrice,
        line.net,
        18,
        line.vat,
        line.gross,
      ]),
    );
  }

  // Contracts from the seeded templates.
  const allTmpl = await db.collection<any>("contract_templates").find({});
  const templates = allTmpl.filter((t: any) => t.code === "sale_goods" || t.code === "service").sort((a: any, b: any) => (a.code < b.code ? -1 : 1));
  const contractRows: unknown[][] = [];
  if (templates.length) {
    const contractSeeds = [
      { party: "Araz Market MMC", amount: 1250000, status: "signed", daysAgo: 12 },
      { party: "Caspian Trade MMC", amount: 480000, status: "signed", daysAgo: 34 },
      { party: "Baku Electronics MMC", amount: 960000, status: "draft", daysAgo: 3 },
      { party: "Green Office MMC", amount: 215000, status: "signed", daysAgo: 61 },
      { party: "Delta Construction MMC", amount: 1580000, status: "draft", daysAgo: 6 },
      { party: "Absheron Logistics MMC", amount: 320000, status: "signed", daysAgo: 88 },
    ];
    contractSeeds.forEach((seed, index) => {
      const template = templates[index % templates.length];
      contractRows.push([
        randomUUID(),
        orgId,
        template.id,
        `BVM-${today.slice(0, 4)}-${String(index + 1).padStart(4, "0")}`,
        template.name,
        seed.party,
        seed.amount,
        JSON.stringify({ counterparty: seed.party, amount: seed.amount }),
        template.body_md.replace(/\{\{[a-z0-9_]+\}\}/g, "—"),
        seed.status,
        userId,
        addDays(today, -seed.daysAgo),
      ]);
    });
  }
  await bulkInsert(
    db,
    "contracts",
    ["id", "org_id", "template_id", "number", "title", "counterparty_name", "amount", "variables", "body_md", "status", "created_by", "created_at"],
    contractRows,
  );

  await ensureDemoTeam(db, orgId);

  // Notifications that reflect what is actually in the database.
  const notifications = [
    ["warning", "ƏDV bəyannaməsi yaxınlaşır", "Cari ayın ƏDV öhdəliyi üçün son tarix ayın 20-dir."],
    ["info", "Yeni satış məlumatları yükləndi", "Son 30 gün üzrə satışlar analitikaya əlavə olundu."],
    ["warning", "Stok minimal həddən aşağıdır", `${products.filter((p) => p.product.stock < p.product.min).length} məhsul üzrə ehtiyat azalıb.`],
    ["info", "Qaimə təsdiqi gözlənilir", "Alıcı 5 gün ərzində qaiməni təsdiqləməlidir."],
    ["success", "Müqavilə imzalandı", "Araz Market MMC ilə satış müqaviləsi qüvvəyə mindi."],
    ["info", "Kontragent riski aşkarlandı", "Orion MMC üzrə borc 4 800 AZN-dir — əvvəlcədən ödəniş tövsiyə olunur."],
  ];
  await bulkInsert(
    db,
    "notifications",
    ["id", "org_id", "user_id", "kind", "title", "body", "read_at", "created_at"],
    notifications.map(([kind, title, body], index) => [
      randomUUID(),
      orgId,
      userId,
      kind,
      title,
      body,
      index > 3 ? addDays(today, -1) : null,
      addDays(today, -index),
    ]),
  );
}
