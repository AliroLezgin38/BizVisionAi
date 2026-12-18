import { isValidIso } from "../../lib/dates.js";
import { badRequest } from "../../lib/http.js";
import { parseNumber, percent, toQepik } from "../../lib/money.js";

export const IMPORT_KINDS = ["sales", "products", "expenses", "counterparties"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** Zero-based column index for every recognised field. */
export type ColumnMapping = Record<string, number>;

export interface SheetData {
  headers: string[];
  rows: unknown[][];
}

export interface RowError {
  row: number;
  message: string;
}

export interface ParsedRows<T> {
  records: T[];
  errors: RowError[];
}

const MAX_ROWS = 20_000;

/** Header spellings (normalised to ASCII) recognised without manual mapping. */
const ALIASES: Record<ImportKind, Record<string, string[]>> = {
  sales: {
    date: ["tarix", "date", "tarixi", "satistarixi", "gun", "emeliyyattarixi"],
    product: ["mehsul", "product", "mehsulad", "mehsulunadi", "malinadi", "mal", "ad", "mehsuladi"],
    qty: ["miqdar", "miqdari", "qty", "quantity", "eded", "say", "sayi"],
    price: ["qiymet", "vahidqiymet", "vahidqiymeti", "price", "unitprice", "qiymeti"],
    amount: ["mebleg", "meblag", "amount", "total", "cemi", "cem", "yekun"],
    vat: ["edv", "vat", "edvderecesi", "vergi", "vatrate", "edvfaiz"],
    vatAmount: ["edvmeblegi", "vatamount", "edvcemi"],
    customer: ["musteri", "customer", "alici", "client", "musterininadi"],
    channel: ["kanal", "channel", "menbe", "source"],
    status: ["status", "veziyyet", "state"],
  },
  products: {
    name: ["mehsul", "ad", "name", "product", "mehsulunadi", "malinadi", "mehsulad", "mehsuladi", "mal"],
    sku: ["sku", "kod", "code", "artikul", "barkod", "barcode", "mehsulkodu"],
    category: ["kateqoriya", "category", "qrup", "bolme"],
    brand: ["marka", "brand", "brend"],
    unit: ["vahid", "unit", "olcuvahidi"],
    cost: ["maya", "mayadeyeri", "cost", "costprice", "alisqiymeti", "alis"],
    price: ["qiymet", "satisqiymeti", "price", "saleprice", "satis"],
    stock: ["stok", "qaliq", "stokqaligi", "stock", "stockqty", "miqdar"],
    minStock: ["minimumstok", "minstok", "minstock", "minimum", "min"],
  },
  expenses: {
    date: ["tarix", "date", "gun"],
    amount: ["mebleg", "meblag", "amount", "cemi", "cem", "total", "yekun"],
    category: ["kateqoriya", "category", "nov", "maddə", "xercnovu"],
    description: ["tesvir", "description", "qeyd", "teyinat", "izah"],
  },
  counterparties: {
    name: ["ad", "name", "sirket", "kontragent", "qarsiteref", "adi"],
    voen: ["voen", "tin", "vergikodu"],
    notes: ["qeyd", "notes", "note", "serh"],
  },
};

export const REQUIRED: Record<ImportKind, string[]> = {
  sales: ["date", "product"],
  products: ["name"],
  expenses: ["date", "amount"],
  counterparties: ["name", "voen"],
};

/** Example files offered for download. */
export const TEMPLATES: Record<ImportKind, (string | number)[][]> = {
  sales: [
    ["Tarix", "Məhsul", "Miqdar", "Vahid qiymət", "ƏDV %", "Müştəri", "Kanal", "Status"],
    ["05.11.2026", "18V drel (brushless)", 2, 165, 18, "Araz Market MMC", "POS", "Ödənilib"],
    ["06.11.2026", "LED lampa 12W", 10, 9, 18, "", "online", "Ödənilib"],
  ],
  products: [
    ["SKU", "Məhsul", "Kateqoriya", "Marka", "Vahid", "Maya dəyəri", "Satış qiyməti", "Stok", "Minimum stok"],
    ["AL-2001", "18V drel (brushless)", "Təmir alətləri", "Total", "ədəd", 120, 165, 25, 10],
  ],
  expenses: [
    ["Tarix", "Kateqoriya", "Təsvir", "Məbləğ"],
    ["05.11.2026", "Kirayə", "Mağaza kirayəsi", 1850],
  ],
  counterparties: [
    ["Ad", "VÖEN", "Qeyd"],
    ["Araz Market MMC", "1301234561", "Topdan alıcı"],
  ],
};

export function normaliseHeader(value: unknown): string {
  const ascii: Record<string, string> = { ə: "e", ı: "i", ö: "o", ü: "u", ş: "s", ç: "c", ğ: "g" };
  return String(value ?? "")
    .toLocaleLowerCase("az")
    .normalize("NFC")
    .replace(/[əıöüşçğ]/g, (char) => ascii[char])
    .replace(/i\u0307/g, "i")
    .replace(/[^a-z0-9]/g, "");
}

export function guessMapping(kind: ImportKind, headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  headers.forEach((header, index) => {
    const normalised = normaliseHeader(header);
    const field = Object.keys(ALIASES[kind]).find(
      (name) => mapping[name] === undefined && ALIASES[kind][name].some((alias) => normaliseHeader(alias) === normalised),
    );
    if (field) mapping[field] = index;
  });
  return mapping;
}

/** Keeps only known fields that point at an existing column. */
export function cleanMapping(kind: ImportKind, raw: unknown, columns: number): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const [field, index] of Object.entries((raw ?? {}) as Record<string, unknown>)) {
    if (ALIASES[kind][field] && Number.isInteger(index) && Number(index) >= 0 && Number(index) < columns) mapping[field] = Number(index);
  }
  return mapping;
}

function decodeCsv(buffer: Buffer): string {
  const utf8 = buffer.toString("utf8").replace(/^\ufeff/, "");
  // Excel on a Turkish/Azerbaijani Windows often saves CSV in cp1254.
  return utf8.includes("\ufffd") ? new TextDecoder("windows-1254").decode(buffer) : utf8;
}

function csvSeparator(text: string): string {
  const line = (text.split(/\r?\n/, 1)[0] ?? "").replace(/"[^"]*"/g, "");
  return [";", "\t", ","].map((s) => [s, line.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
}

export async function readSheet(buffer: Buffer, filename: string): Promise<SheetData> {
  const XLSX = await import("xlsx");
  let table: unknown[][];
  try {
    const isCsv = /\.(csv|txt)$/i.test(filename);
    const text = isCsv ? decodeCsv(buffer) : "";
    // `raw` keeps CSV cells as typed, so 05.03.2026 is never read as May 3.
    const workbook = isCsv
      ? XLSX.read(text, { type: "string", raw: true, FS: csvSeparator(text) })
      : XLSX.read(buffer, { type: "buffer", sheetRows: MAX_ROWS + 2 });
    const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
    table = sheet ? XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", blankrows: true }) : [];
  } catch {
    throw badRequest("Fayl oxuna bilmədi. CSV və ya Excel (XLSX) faylı yükləyin.");
  }
  const [headerRow, ...rows] = table;
  if (!headerRow?.length || !rows.length) throw badRequest("Fayl boşdur: birinci sətir sütun adları, sonrakılar data olmalıdır.");
  if (rows.length > MAX_ROWS) throw badRequest(`Bir faylda ən çox ${MAX_ROWS} sətir ola bilər. Faylı hissələrə bölün.`);
  return { headers: headerRow.map((cell) => String(cell ?? "").trim()), rows };
}

export function parseDateCell(value: unknown): string | null {
  if (typeof value === "number" && value > 0 && value < 2_958_466) {
    // Excel serial day number (day 25569 is 1970-01-01).
    const iso = new Date(Math.floor(value - 25_569) * 86_400_000).toISOString().slice(0, 10);
    return iso >= "1990-01-01" && iso < "2100-01-01" ? iso : null;
  }
  const text = String(value ?? "").trim();
  const ymd = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[T\s].*)?$/.exec(text);
  const dmy = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:\s.*)?$/.exec(text);
  const parts = ymd ? [ymd[1], ymd[2], ymd[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : null;
  if (!parts) return null;
  const iso = `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
  return isValidIso(iso) ? iso : null;
}

type Cell = (field: string) => unknown;

/** Runs `convert` for every non-empty row; a thrown string becomes that row's error. */
function eachRow<T>(sheet: SheetData, mapping: ColumnMapping, convert: (cell: Cell) => T): ParsedRows<T> {
  const records: T[] = [];
  const errors: RowError[] = [];
  sheet.rows.forEach((row, index) => {
    if (!row.some((cell) => String(cell ?? "").trim())) return;
    try {
      records.push(convert((field) => (mapping[field] === undefined ? "" : (row[mapping[field]] ?? ""))));
    } catch (error) {
      if (typeof error !== "string") throw error;
      errors.push({ row: index + 2, message: error });
    }
  });
  return { records, errors };
}

const text = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);

/** Empty cells become null; unreadable ones reject the row instead of silently turning into 0. */
function numeric(value: unknown, label: string): number | null {
  if (!String(value ?? "").trim()) return null;
  const n = parseNumber(value);
  if (n === null) throw `${label} rəqəm deyil: «${text(value, 40)}»`;
  return n;
}

function requiredDate(value: unknown): string {
  const date = parseDateCell(value);
  if (!date) throw `Tarix oxunmadı: «${text(value, 40)}» (GG.AA.İİİİ formatında olmalıdır)`;
  return date;
}

function saleStatus(value: unknown): "paid" | "pending" | "cancelled" {
  const status = normaliseHeader(value);
  if (/legv|cancel|qaytar|iade/.test(status)) return "cancelled";
  return /gozl|pending|borc|odenilmeyib/.test(status) ? "pending" : "paid";
}

export interface SaleRecord {
  occurred_on: string;
  product_name: string;
  customer_name: string;
  qty: number;
  unit_price: number;
  amount: number;
  vat_amount: number;
  vat_rate: number;
  channel: string;
  status: "paid" | "pending" | "cancelled";
}

export function parseSales(sheet: SheetData, mapping: ColumnMapping, defaultVatRate: number): ParsedRows<SaleRecord> {
  return eachRow(sheet, mapping, (cell) => {
    const occurred_on = requiredDate(cell("date"));
    const product_name = text(cell("product"));
    if (!product_name) throw "Məhsul adı boşdur";
    const qty = numeric(cell("qty"), "Miqdar") ?? 1;
    if (qty <= 0) throw "Miqdar sıfırdan böyük olmalıdır";
    const price = numeric(cell("price"), "Qiymət");
    const total = numeric(cell("amount"), "Məbləğ");
    const amount = toQepik(total ?? qty * (price ?? 0));
    if (amount <= 0) throw "Məbləğ və ya qiymət göstərilməyib";
    const vatSum = numeric(cell("vatAmount"), "ƏDV məbləği");
    let vat_rate = numeric(cell("vat"), "ƏDV dərəcəsi") ?? defaultVatRate;
    // Excel stores a "18%" cell as 0.18.
    if (vat_rate > 0 && vat_rate < 1) vat_rate = Math.round(vat_rate * 100);
    if (vat_rate < 0 || vat_rate > 100) throw `ƏDV dərəcəsi 0–100 aralığında olmalıdır: ${vat_rate}`;
    if (vatSum !== null) vat_rate = Math.round((toQepik(vatSum) / amount) * 100);
    return {
      occurred_on,
      product_name,
      customer_name: text(cell("customer")),
      qty,
      unit_price: price === null ? Math.round(amount / qty) : toQepik(price),
      amount,
      vat_amount: vatSum === null ? percent(amount, vat_rate) : toQepik(vatSum),
      vat_rate,
      channel: text(cell("channel"), 60) || "import",
      status: saleStatus(cell("status")),
    };
  });
}

export interface ProductRecord {
  name: string;
  /** Only the columns present in the file, so a partial file never wipes other fields. */
  fields: Record<string, string | number>;
}

export function parseProducts(sheet: SheetData, mapping: ColumnMapping): ParsedRows<ProductRecord> {
  const amounts = { cost: ["cost_price", "Maya dəyəri"], price: ["sale_price", "Satış qiyməti"] } as const;
  const counts = { stock: ["stock_qty", "Stok"], minStock: ["min_stock", "Minimum stok"] } as const;
  return eachRow(sheet, mapping, (cell) => {
    const name = text(cell("name"));
    if (!name) throw "Məhsul adı boşdur";
    const fields: ProductRecord["fields"] = {};
    for (const field of ["sku", "category", "brand", "unit"]) {
      const value = text(cell(field), 120);
      if (value) fields[field] = value;
    }
    for (const [field, [column, label]] of Object.entries({ ...amounts, ...counts })) {
      const value = numeric(cell(field), label);
      if (value === null) continue;
      if (value < 0) throw `${label} mənfi ola bilməz`;
      fields[column] = field in amounts ? toQepik(value) : value;
    }
    return { name, fields };
  });
}

export function parseExpenses(sheet: SheetData, mapping: ColumnMapping) {
  return eachRow(sheet, mapping, (cell) => {
    const occurred_on = requiredDate(cell("date"));
    const amount = toQepik(numeric(cell("amount"), "Məbləğ") ?? 0);
    if (amount <= 0) throw "Məbləğ sıfırdan böyük olmalıdır";
    return { occurred_on, amount, category: text(cell("category"), 80) || "digər", description: text(cell("description"), 300) };
  });
}

export function parseCounterparties(sheet: SheetData, mapping: ColumnMapping) {
  return eachRow(sheet, mapping, (cell) => {
    const name = text(cell("name"));
    if (name.length < 2) throw "Ad boşdur";
    // Excel drops the leading zero of a VÖEN stored as a number.
    const raw = cell("voen");
    const voen = typeof raw === "number" ? String(raw).padStart(10, "0") : text(raw).replace(/\s/g, "");
    if (!/^\d{10}$/.test(voen)) throw `VÖEN 10 rəqəmdən ibarət olmalıdır: «${text(raw, 40)}»`;
    return { name, voen, notes: text(cell("notes"), 500) };
  });
}
