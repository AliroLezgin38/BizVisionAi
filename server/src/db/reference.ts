/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Db } from "./client.js";
import { nowIso } from "../lib/dates.js";

/**
 * Reference catalogs that used to live as static JSON inside the frontend or
 * route modules. They are seeded into the `reference_data` collection and read
 * back through `GET /reference`, so every list the UI renders comes from Mongo.
 */
export const REFERENCE_DATA: Record<string, any[]> = {
  legal_forms: [
    { value: "MMC", label: "MMC" },
    { value: "Fərdi sahibkar", label: "Fərdi sahibkar" },
    { value: "ASC", label: "ASC" },
    { value: "QSC", label: "QSC" },
  ],
  integration_kinds: [
    { value: "erp", label: "ERP / 1C" },
    { value: "crm", label: "CRM" },
    { value: "pos", label: "POS / kassa" },
  ],
  vat_rates: [
    { value: "18", label: "18%" },
    { value: "8", label: "8%" },
    { value: "0", label: "0% / azad" },
  ],
  sale_statuses: [
    { value: "paid", label: "Ödənilib", tone: "green" },
    { value: "pending", label: "Gözləyir", tone: "amber" },
    { value: "cancelled", label: "Ləğv", tone: "gray" },
  ],
  invoice_kinds: [
    { value: "default", label: "Adi qaimə" },
    { value: "advance", label: "Avans qaiməsi" },
    { value: "credit", label: "Kredit qeydiyyatı" },
  ],
  invoice_statuses: [
    { value: "draft", label: "Qaralama", tone: "gray" },
    { value: "issued", label: "Verilib", tone: "blue" },
    { value: "confirmed", label: "Təsdiqlənib", tone: "green" },
    { value: "cancelled", label: "Ləğv", tone: "amber" },
  ],
  contract_statuses: [
    { value: "draft", label: "Qaralama" },
    { value: "pending", label: "İmzaya hazır" },
    { value: "signed", label: "İmzalanıb" },
  ],
  counterparty_statuses: [
    { value: "active", label: "Aktiv" },
    { value: "risky", label: "Riskli" },
    { value: "inactive", label: "Aktiv deyil" },
    { value: "unknown", label: "Bilinmir" },
  ],
  org_roles: [
    { value: "owner", label: "Sahib", tone: "blue" },
    { value: "accountant", label: "Mühasib", tone: "green" },
    { value: "viewer", label: "İzləyici", tone: "gray" },
  ],
  import_fields: [
    { kind: "sales", field: "date", label: "Tarix", required: true },
    { kind: "sales", field: "product", label: "Məhsul", required: true },
    { kind: "sales", field: "qty", label: "Miqdar" },
    { kind: "sales", field: "price", label: "Vahid qiymət (ƏDV-siz)" },
    { kind: "sales", field: "amount", label: "Məbləğ (ƏDV-siz)" },
    { kind: "sales", field: "vat", label: "ƏDV dərəcəsi (%)" },
    { kind: "sales", field: "vatAmount", label: "ƏDV məbləği" },
    { kind: "sales", field: "customer", label: "Müştəri" },
    { kind: "sales", field: "channel", label: "Kanal" },
    { kind: "sales", field: "status", label: "Status" },
    { kind: "products", field: "name", label: "Məhsulun adı", required: true },
    { kind: "products", field: "sku", label: "SKU / kod" },
    { kind: "products", field: "category", label: "Kateqoriya" },
    { kind: "products", field: "brand", label: "Marka" },
    { kind: "products", field: "unit", label: "Vahid" },
    { kind: "products", field: "cost", label: "Maya dəyəri" },
    { kind: "products", field: "price", label: "Satış qiyməti" },
    { kind: "products", field: "stock", label: "Stok qalığı" },
    { kind: "products", field: "minStock", label: "Minimum stok" },
    { kind: "expenses", field: "date", label: "Tarix", required: true },
    { kind: "expenses", field: "amount", label: "Məbləğ", required: true },
    { kind: "expenses", field: "category", label: "Kateqoriya" },
    { kind: "expenses", field: "description", label: "Təsvir" },
    { kind: "counterparties", field: "name", label: "Ad", required: true },
    { kind: "counterparties", field: "voen", label: "VÖEN", required: true },
    { kind: "counterparties", field: "notes", label: "Qeyd" },
  ],
  assignable_roles: [
    { value: "viewer", label: "İzləyici" },
    { value: "accountant", label: "Mühasib" },
  ],
  notification_kinds: [
    { value: "reminder", label: "Xatırlatma", tone: "amber" },
    { value: "success", label: "Uğur", tone: "green" },
    { value: "info", label: "Məlumat", tone: "blue" },
  ],
  recommendation_kinds: [
    { value: "stock", label: "Stok", tone: "blue" },
    { value: "price", label: "Qiymət", tone: "purple" },
    { value: "supplier", label: "Tədarükçü", tone: "amber" },
    { value: "product", label: "Yeni məhsul", tone: "green" },
  ],
  trend_directions: [
    { value: "up", label: "Yüksəlir" },
    { value: "down", label: "Azalır" },
    { value: "flat", label: "Sabit" },
  ],
  role_permissions: [
    { action: "Hesablamalar və hesabatlar", owner: true, accountant: true, viewer: true },
    { action: "Satış/qaimə/müqavilə yaratmaq", owner: true, accountant: true, viewer: false },
    { action: "Komanda və abunəlik idarəetməsi", owner: true, accountant: false, viewer: false },
    { action: "Məlumat ixracı / hesabın silinməsi", owner: true, accountant: false, viewer: false },
  ],
  landing_hero: [
    {
      title: "Biznesiniz bir baxışda",
      subtitle: "Son 6 ay",
      series: [26, 28, 25, 34, 31, 40, 36, 44, 41, 48, 45, 51],
      labels: ["İyn", "İyl", "Avq", "Sen", "Okt", "Noy"],
    },
  ],
  obligation_statuses: [
    { value: "paid", label: "Ödənilib", tone: "green" },
    { value: "overdue", label: "Gecikmiş", tone: "amber" },
    { value: "pending", label: "Gözləyir", tone: "blue" },
  ],
  template_statuses: [
    { value: "approved", label: "Təsdiqlənib", tone: "green" },
    { value: "pending", label: "Gözləyir", tone: "amber" },
  ],
  erp_contract: [
    {
      version: "1.0",
      description: "1C/ERP/CRM sistemləri üçün REST kontraktı. Autentifikasiya: Authorization: Bearer <api_key>.",
      auth: {
        type: "bearer",
        header: "Authorization: Bearer bvk_...",
        keyManagement: "POST /api/v1/api-keys (yalnız sahib rolu)",
      },
      endpoints: [
        { method: "GET", path: "/api/v1/products", description: "Məhsul kataloqu" },
        { method: "POST", path: "/api/v1/products", description: "Məhsul yaratmaq" },
        { method: "GET", path: "/api/v1/sales?from=YYYY-MM-DD&to=YYYY-MM-DD", description: "Satışların çəkilməsi" },
        { method: "POST", path: "/api/v1/sales", description: "Satışın ERP-dən ötürülməsi" },
        { method: "GET", path: "/api/v1/analytics/summary", description: "Maliyyə xülasəsi" },
        { method: "GET", path: "/api/v1/tax/upcoming", description: "Yaxınlaşan vergi öhdəlikləri" },
        { method: "POST", path: "/api/v1/invoices", description: "Qaimə yaratmaq" },
      ],
      webhooks: {
        events: ["sale.created", "sales.imported", "invoice.created", "obligation.due", "recommendation.generated"],
        signature: "x-bizvision-signature: HMAC-SHA256(body, secret)",
      },
    },
  ],
  inventory_filters: [
    { value: "all", label: "Hamısı" },
    { value: "ok", label: "Stokda" },
    { value: "low", label: "Azalır" },
    { value: "out", label: "Bitib" },
  ],
  inventory_sorts: [
    { value: "revenue30", label: "30 günlük gəlir" },
    { value: "revenue", label: "Ümumi gəlir" },
    { value: "sold30", label: "30 günlük satış" },
    { value: "margin", label: "Marja" },
    { value: "stock", label: "Stok dəyəri" },
    { value: "name", label: "Ad (A–Z)" },
  ],
  stock_statuses: [
    { value: "ok", label: "Stokda", tone: "green" },
    { value: "low", label: "Azalır", tone: "amber" },
    { value: "out", label: "Bitib", tone: "gray" },
  ],
  analytics_periods: [
    { value: "6", label: "Son 6 ay" },
    { value: "12", label: "Son 12 ay" },
    { value: "24", label: "Son 24 ay" },
  ],
  tax_field_labels: [
    { value: "rate", label: "Dərəcə (%)" },
    { value: "netSales", label: "Xalis satış (baza)" },
    { value: "outputVat", label: "Çıxış ƏDV" },
    { value: "turnover", label: "Dövriyyə (baza)" },
    { value: "revenue", label: "Gəlir (baza)" },
    { value: "costOfGoods", label: "Satılan malın mayası" },
    { value: "expenses", label: "Xərclər" },
    { value: "payrollEstimate", label: "Əməkhaqqı fondu (təxmin)" },
    { value: "taxableProfit", label: "Vergiyə cəlb olunan mənfəət" },
    { value: "employees", label: "İşçi sayı" },
    { value: "gross", label: "Aylıq əməkhaqqı fondu" },
  ],
  tax_payroll_labels: [
    { value: "gross", label: "Əməkhaqqı (brutto)" },
    { value: "incomeTax", label: "Gəlir vergisi" },
    { value: "socialEmployee", label: "Sosial sığorta (işçi)" },
    { value: "socialEmployer", label: "Sosial sığorta (işəgötürən)" },
    { value: "unemployment", label: "İşsizlik sığortası" },
    { value: "health", label: "Tibbi sığorta" },
  ],
  privacy_notes: [
    { value: "consent", label: "Qeydiyyatda fərdi məlumatların işlənməsinə razılıq alınır və `consents` cədvəlində saxlanılır." },
    { value: "ai", label: "AI modelinə yalnız rəqəmsal göstəricilər və seçilmiş sənəd parçaları göndərilir; xarici model üçün razılıq tələb olunur." },
    { value: "sla", label: "Sorğular 7 iş günü ərzində cavablandırılır; məlumatların xaricə ötürülməsi məhdudlaşdırılır." },
    { value: "audit", label: "Bütün əməliyyatlar audit jurnalında qeyd olunur." },
  ],
  contract_variables: [
    "muqavile_nomresi",
    "tarix",
    "yer",
    "satici",
    "satici_voen",
    "satici_unvan",
    "alici",
    "alici_voen",
    "alici_unvan",
    "predmet",
    "mebleg",
    "edv_qeyd",
    "odenis_seraiti",
    "muddet",
    "gecikme_faiz",
  ],
};

export async function seedReference(db: Db): Promise<void> {
  const updated_at = nowIso();
  await db.collection("reference_data").bulkWrite(
    Object.entries(REFERENCE_DATA).map(([key, items]) => ({
      updateOne: { filter: { key }, update: { $set: { key, items, updated_at } }, upsert: true },
    })),
  );
  cache = null;
}

const CACHE_MS = 5 * 60_000;
let cache: { groups: Record<string, any[]>; expires: number } | null = null;

/** All catalogs at once, kept in memory: they only change with a deploy. */
export async function getReferenceGroups(db: Db): Promise<Record<string, any[]>> {
  if (cache && cache.expires > Date.now()) return cache.groups;
  const rows = await db.collection<{ key: string; items: any[] }>("reference_data").find({});
  const groups = { ...REFERENCE_DATA };
  for (const row of rows) if (Array.isArray(row.items)) groups[row.key] = row.items;
  cache = { groups, expires: Date.now() + CACHE_MS };
  return groups;
}

export async function getReference<T = any>(db: Db, key: string): Promise<T[]> {
  return ((await getReferenceGroups(db))[key] ?? []) as T[];
}
