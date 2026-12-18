import { randomUUID } from "node:crypto";
import type { AnyBulkWriteOperation } from "mongodb";
import type { Db } from "../db/client.js";
import { addDays, addMonths, daysBetween, nowIso, quarterOf, quarterRange, todayIso, yearOf } from "./dates.js";
import { pct, percent } from "./money.js";
import { approvedRules, headlineRates } from "./rules.js";
import { buildObligations, type ExpenseRow, type ProfileLike, type SalesRow } from "../modules/tax/engine.js";

export interface Profile extends ProfileLike {
  org_id: string;
  legal_name: string;
  voen: string;
  legal_form: string;
  tax_mode: string;
  sector: string;
  address: string;
  email: string;
  phone: string;
  currency: string;
  employees_count: number;
  monthly_payroll: number;
  updated_at: string;
  /** Undefined means enabled. */
  email_reminders?: boolean;
}

const ACTIVE = { $ne: "cancelled" };

export async function getProfile(db: Db, orgId: string): Promise<Profile | null> {
  return db.collection<Profile>("business_profiles").findOne({ org_id: orgId });
}

export async function getOrgName(db: Db, orgId: string): Promise<string> {
  const row = await db.collection<{ name: string }>("organizations").findOne({ id: orgId });
  return row?.name ?? "Biznes";
}

export interface ProductRef {
  id: string;
  name: string;
  sku: string;
  category: string;
  cost_price: number;
  sale_price: number;
  stock_qty: number;
  min_stock: number;
}

async function productMap(db: Db, orgId: string): Promise<Map<string | null, ProductRef>> {
  const rows = await db.collection<ProductRef>("products").find(
    { org_id: orgId },
    { projection: { id: 1, name: 1, sku: 1, category: 1, cost_price: 1, sale_price: 1, stock_qty: 1, min_stock: 1 } },
  );
  return new Map(rows.map((row) => [row.id, row]));
}

interface SalesGroup<K> {
  _id: K;
  net: number;
  vat: number;
  qty: number;
  orders: number;
}

const SALES_SUMS = {
  net: { $sum: "$amount" },
  vat: { $sum: "$vat_amount" },
  qty: { $sum: "$qty" },
  orders: { $sum: 1 },
};

async function expenseTotal(db: Db, orgId: string, from: string, to: string): Promise<number> {
  const [row] = await db.collection("expenses").aggregate<{ total: number }>([
    { $match: { org_id: orgId, occurred_on: { $gte: from, $lte: to } } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  return row?.total ?? 0;
}

export interface PeriodResult {
  revenue: number;
  vat: number;
  cogs: number;
  grossProfit: number;
  taxEstimate: number;
  netProfit: number;
  margin: number;
}

/** Profit and loss of a period; losses stay negative and are not taxed. */
export function computeSummary(
  totals: { revenue: number; vat: number; cogs: number; expenses: number },
  taxMode: string,
  rates: { simplified: number; catering: number; profit: number },
): PeriodResult {
  const { revenue, vat, expenses } = totals;
  const cogs = Math.round(totals.cogs);
  const grossProfit = revenue - cogs;
  const beforeTax = grossProfit - expenses;
  const taxEstimate =
    taxMode === "simplified"
      ? percent(revenue, rates.simplified)
      : taxMode === "simplified_catering"
        ? percent(revenue, rates.catering)
        : percent(Math.max(0, beforeTax), rates.profit);
  const netProfit = beforeTax - taxEstimate;
  return { revenue, vat, cogs, grossProfit, taxEstimate, netProfit, margin: pct(netProfit, revenue) };
}

export interface Summary extends PeriodResult {
  expenses: number;
  orders: number;
  averageOrder: number;
  previous: { revenue: number; netProfit: number; margin: number };
  change: { revenue: number; netProfit: number; margin: number };
}

export async function analyticsSummary(db: Db, orgId: string, profile: Profile, from: string, to: string): Promise<Summary> {
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -Math.max(0, daysBetween(from, to)));
  const salesOf = (start: string, end: string) =>
    db.collection("sales").aggregate<SalesGroup<string | null>>([
      { $match: { org_id: orgId, occurred_on: { $gte: start, $lte: end }, status: ACTIVE } },
      { $group: { _id: "$product_id", ...SALES_SUMS } },
    ]);

  const [products, sales, prevSales, expenses, prevExpenses, rules] = await Promise.all([
    productMap(db, orgId),
    salesOf(from, to),
    salesOf(prevFrom, prevTo),
    expenseTotal(db, orgId, from, to),
    expenseTotal(db, orgId, prevFrom, prevTo),
    approvedRules(db),
  ]);

  const rates = headlineRates(rules);
  const resultOf = (groups: SalesGroup<string | null>[], spent: number) =>
    computeSummary(
      {
        revenue: groups.reduce((sum, g) => sum + g.net, 0),
        vat: groups.reduce((sum, g) => sum + g.vat, 0),
        cogs: groups.reduce((sum, g) => sum + g.qty * (products.get(g._id)?.cost_price ?? 0), 0),
        expenses: spent,
      },
      profile.tax_mode,
      rates,
    );
  const current = resultOf(sales, expenses);
  const previous = resultOf(prevSales, prevExpenses);
  const orders = sales.reduce((sum, g) => sum + g.orders, 0);
  const change = (now: number, before: number) =>
    before === 0 ? (now > 0 ? 100 : now < 0 ? -100 : 0) : Math.round(((now - before) / Math.abs(before)) * 1000) / 10;

  return {
    ...current,
    expenses,
    orders,
    averageOrder: orders ? Math.round(current.revenue / orders) : 0,
    previous: { revenue: previous.revenue, netProfit: previous.netProfit, margin: previous.margin },
    change: {
      revenue: change(current.revenue, previous.revenue),
      netProfit: change(current.netProfit, previous.netProfit),
      margin: Math.round((current.margin - previous.margin) * 10) / 10,
    },
  };
}

export interface MonthResult {
  month: string;
  net: number;
  vat: number;
  cogs: number;
  expense: number;
  profit: number;
  orders: number;
}

/** Month-by-month sales, cost and expenses between two dates, oldest first. */
export async function monthlyResults(db: Db, orgId: string, from: string, to: string): Promise<MonthResult[]> {
  const range = { org_id: orgId, occurred_on: { $gte: from, $lte: to } };
  const month = { $substrBytes: ["$occurred_on", 0, 7] };
  const [products, sales, expenses] = await Promise.all([
    productMap(db, orgId),
    db.collection("sales").aggregate<SalesGroup<{ month: string; product: string | null }>>([
      { $match: { ...range, status: ACTIVE } },
      { $group: { _id: { month, product: "$product_id" }, ...SALES_SUMS } },
    ]),
    db.collection("expenses").aggregate<{ _id: string; total: number }>([
      { $match: range },
      { $group: { _id: month, total: { $sum: "$amount" } } },
    ]),
  ]);
  const months = new Map<string, MonthResult>();
  const at = (key: string) => {
    const row = months.get(key) ?? { month: key, net: 0, vat: 0, cogs: 0, expense: 0, profit: 0, orders: 0 };
    months.set(key, row);
    return row;
  };
  for (const group of sales) {
    const row = at(group._id.month);
    row.net += group.net;
    row.vat += group.vat;
    row.orders += group.orders;
    row.cogs += group.qty * (products.get(group._id.product ?? null)?.cost_price ?? 0);
  }
  for (const group of expenses) at(group._id).expense += group.total;
  return [...months.values()]
    .map((row) => ({ ...row, cogs: Math.round(row.cogs), profit: row.net - Math.round(row.cogs) - row.expense }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** The last `count` months that have any activity. */
export async function monthlySeries(db: Db, orgId: string, count: number): Promise<MonthResult[]> {
  const today = todayIso();
  const from = addMonths(`${today.slice(0, 7)}-01`, -(count - 1));
  return monthlyResults(db, orgId, from, `${today.slice(0, 7)}-31`);
}

export async function byProduct(db: Db, orgId: string, from: string, to: string) {
  const [products, groups] = await Promise.all([
    productMap(db, orgId),
    db.collection("sales").aggregate<SalesGroup<{ id: string | null; name: string | null }> & { name: string }>([
      { $match: { org_id: orgId, occurred_on: { $gte: from, $lte: to }, status: ACTIVE } },
      {
        $group: {
          // Sales without a catalogue product are grouped by the typed name.
          _id: { id: { $ifNull: ["$product_id", null] }, name: { $cond: [{ $ifNull: ["$product_id", false] }, null, "$product_name"] } },
          name: { $last: "$product_name" },
          ...SALES_SUMS,
        },
      },
      { $sort: { net: -1 } },
    ]),
  ]);
  return groups.map((g) => {
    const product = products.get(g._id.id);
    const cost = Math.round(g.qty * (product?.cost_price ?? 0));
    return {
      productId: g._id.id,
      name: product?.name ?? g.name,
      qty: g.qty,
      revenue: g.net,
      cost,
      profit: g.net - cost,
      margin: pct(g.net - cost, g.net),
      stockQty: product ? Number(product.stock_qty) : null,
      minStock: product ? Number(product.min_stock) : null,
      salePrice: product ? Number(product.sale_price) : null,
      category: product?.category ?? "",
    };
  });
}

export interface ObligationRow {
  id: string;
  org_id: string;
  rule_code: string;
  title: string;
  period_label: string;
  period_start: string;
  due_date: string;
  amount_due: number;
  status: "pending" | "overdue" | "paid";
  computed: string;
  created_at: string;
  paid_at?: string | null;
}

/**
 * Recomputes the obligations of the given months from current sales and returns
 * every obligation of the organisation ordered by due date. Only rows that
 * actually changed are written, so repeated page views cost reads only.
 */
export async function refreshObligations(db: Db, orgId: string, profile: Profile, months: string[]): Promise<ObligationRow[]> {
  const today = todayIso();
  const currentMonth = today.slice(0, 7);
  const sorted = [...new Set(months.map((m) => m.slice(0, 7)))].sort();
  const collection = db.collection<ObligationRow>("tax_obligations");
  const load = () => collection.find({ org_id: orgId }, { sort: { due_date: 1, rule_code: 1 } });
  if (!sorted.length) return load();

  // Quarterly rules need the whole quarter, the annual one (December) the whole year.
  const quarterStart = (m: string) => quarterRange(yearOf(`${m}-01`), quarterOf(`${m}-01`)).start;
  const annual = profile.tax_mode === "profit" && sorted.find((m) => m.endsWith("-12"));
  const from = [quarterStart(sorted[0]), annual ? `${annual.slice(0, 4)}-01-01` : "9999"].sort()[0];
  const last = sorted[sorted.length - 1];
  const to = quarterRange(yearOf(`${last}-01`), quarterOf(`${last}-01`)).end;
  const range = { org_id: orgId, occurred_on: { $gte: from, $lte: to } };

  const [rules, products, sales, expenses, existing] = await Promise.all([
    approvedRules(db),
    profile.tax_mode === "profit" ? productMap(db, orgId) : new Map<string | null, ProductRef>(),
    db.collection("sales").aggregate<SalesGroup<{ day: string; product: string | null }>>([
      { $match: { ...range, status: ACTIVE } },
      { $group: { _id: { day: "$occurred_on", product: profile.tax_mode === "profit" ? "$product_id" : null }, ...SALES_SUMS } },
    ]),
    db.collection<ExpenseRow>("expenses").find(range, { projection: { occurred_on: 1, amount: 1 } }),
    load(),
  ]);
  const rows: SalesRow[] = sales.map((g) => ({
    occurred_on: g._id.day,
    amount: g.net,
    vat_amount: g.vat,
    vat_rate: 0,
    status: "paid",
    cost: g.qty * (products.get(g._id.product ?? null)?.cost_price ?? 0),
  }));

  const keyOf = (code: string, periodStart: string) => `${code}|${periodStart}`;
  const known = new Map(existing.map((row) => [keyOf(row.rule_code, row.period_start), row]));
  const drafted = new Set<string>();
  const operations: AnyBulkWriteOperation[] = [];

  for (const month of sorted) {
    for (const draft of buildObligations(profile, rows, expenses, `${month}-01`, rules)) {
      const key = keyOf(draft.ruleCode, draft.periodStart);
      if (drafted.has(key)) continue;
      drafted.add(key);
      const row = known.get(key);
      if (row?.status === "paid") continue;
      // An imported history should not create a pile of zero-amount "overdue" rows.
      if (!row && draft.amountDue === 0 && draft.dueDate < today) continue;
      const next = {
        title: draft.title,
        period_label: draft.periodLabel,
        due_date: draft.dueDate,
        amount_due: draft.amountDue,
        computed: JSON.stringify(draft.computed),
      };
      if (row && (Object.keys(next) as (keyof typeof next)[]).every((field) => row[field] === next[field])) continue;
      operations.push({
        updateOne: {
          filter: { org_id: orgId, rule_code: draft.ruleCode, period_start: draft.periodStart },
          update: {
            $set: next,
            $setOnInsert: { id: randomUUID(), status: draft.dueDate < today ? "overdue" : "pending", created_at: nowIso() },
          },
          upsert: true,
        },
      });
    }
  }

  // After a tax-mode or payroll change the current period's obsolete rows go away.
  const stale = sorted.includes(currentMonth)
    ? existing.filter(
        (row) =>
          row.status !== "paid" &&
          !drafted.has(keyOf(row.rule_code, row.period_start)) &&
          row.period_start.slice(0, 7) === currentMonth,
      )
    : [];
  if (stale.length) operations.push({ deleteMany: { filter: { org_id: orgId, id: { $in: stale.map((row) => row.id) } } } });
  if (existing.some((row) => row.status === "pending" && row.due_date < today)) {
    operations.push({
      updateMany: { filter: { org_id: orgId, status: "pending", due_date: { $lt: today } }, update: { $set: { status: "overdue" } } },
    });
  }
  if (!operations.length) return existing;
  await collection.bulkWrite(operations);
  return load();
}

/** The months whose taxes are due around now: last month's and this month's. */
export function taxMonthsAround(month: string): string[] {
  return [addMonths(`${month}-01`, -1).slice(0, 7), month];
}

/**
 * Next number of a per-organisation series. Atomic, and never reuses a number
 * after a deletion. `currentMax` seeds the counter from existing documents.
 */
export async function nextSequence(db: Db, key: string, currentMax: () => Promise<number>): Promise<number> {
  const counters = db.collection<{ key: string; seq: number }>("counters");
  const bump = () => counters.findOneAndUpdate({ key }, { $inc: { seq: 1 } });
  let row = await bump();
  if (!row) {
    await counters.insertIfMissing({ key, seq: await currentMax() });
    row = await bump();
  }
  return row!.seq;
}

export async function nextInvoiceNumber(db: Db, orgId: string, series = "BVA"): Promise<string> {
  const seq = await nextSequence(db, `invoice:${orgId}:${series}`, async () => {
    const last = await db.collection<{ number: string }>("invoices").findOne({ org_id: orgId, series }, { sort: { number: -1 } });
    return Number(last?.number) || 0;
  });
  return String(seq).padStart(6, "0");
}

export async function nextContractNumber(db: Db, orgId: string): Promise<string> {
  const prefix = `BVM-${todayIso().slice(0, 4)}-`;
  const seq = await nextSequence(db, `contract:${orgId}:${prefix}`, async () => {
    const last = await db
      .collection<{ number: string }>("contracts")
      .findOne({ org_id: orgId, number: { $regex: `^${prefix}` } }, { sort: { number: -1 } });
    return Number(last?.number.slice(prefix.length)) || 0;
  });
  return `${prefix}${String(seq).padStart(4, "0")}`;
}
