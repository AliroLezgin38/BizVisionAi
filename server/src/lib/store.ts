import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { nowIso, todayIso } from "./dates.js";
import { pct, roundHalfUp } from "./money.js";
import { buildObligations, type ProfileLike, type SalesRow } from "../modules/tax/engine.js";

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
}

export async function getProfile(db: Db, orgId: string): Promise<Profile | null> {
  return db.one<Profile>(`SELECT * FROM business_profiles WHERE org_id = $1`, [orgId]);
}

export async function getOrgName(db: Db, orgId: string): Promise<string> {
  const row = await db.one<{ name: string }>(`SELECT name FROM organizations WHERE id = $1`, [orgId]);
  return row?.name ?? "Biznes";
}

export async function listSales(
  db: Db,
  orgId: string,
  range?: { from?: string; to?: string },
  limit = 2000,
): Promise<SalesRow[]> {
  const params: (string | number)[] = [orgId];
  let sql = `SELECT amount, vat_amount, vat_rate, status, occurred_on FROM sales WHERE org_id = $1`;
  if (range?.from) {
    params.push(range.from);
    sql += ` AND occurred_on >= $${params.length}`;
  }
  if (range?.to) {
    params.push(range.to);
    sql += ` AND occurred_on <= $${params.length}`;
  }
  sql += ` ORDER BY occurred_on ASC LIMIT ${limit}`;
  return db.query<SalesRow>(sql, params);
}

export interface Summary {
  revenue: number;
  vat: number;
  expenses: number;
  cogs: number;
  grossProfit: number;
  taxEstimate: number;
  netProfit: number;
  margin: number;
  orders: number;
  averageOrder: number;
  previous: { revenue: number; netProfit: number; margin: number };
  change: { revenue: number; netProfit: number; margin: number };
}

/**
 * Net profit is computed after cost of goods, expenses and the tax that the
 * active regime actually charges on that revenue — never an LLM estimate.
 */
export function computeSummary(
  sales: { amount: number; vat_amount: number; qty: number; cost: number | null; status: string }[],
  expenses: number,
  profile: { tax_mode: string; monthly_payroll: number; employees_count: number },
): { revenue: number; vat: number; cogs: number; grossProfit: number; taxEstimate: number; netProfit: number; margin: number } {
  let revenue = 0;
  let vat = 0;
  let cogs = 0;
  for (const sale of sales) {
    if (sale.status === "cancelled") continue;
    revenue += sale.amount;
    vat += sale.vat_amount;
    cogs += Number(sale.cost ?? 0);
  }
  const grossProfit = revenue - cogs;
  const base = Math.max(0, grossProfit - expenses);
  let taxEstimate: number;
  if (profile.tax_mode === "vat") taxEstimate = base > 0 ? roundHalfUp(base * 0.2) : 0;
  else if (profile.tax_mode === "simplified") taxEstimate = roundHalfUp(revenue * 0.02);
  else if (profile.tax_mode === "simplified_catering") taxEstimate = roundHalfUp(revenue * 0.08);
  else taxEstimate = base > 0 ? roundHalfUp(base * 0.2) : 0;

  const netProfit = base - taxEstimate;
  return {
    revenue,
    vat,
    cogs,
    grossProfit,
    taxEstimate,
    netProfit,
    margin: pct(netProfit, revenue),
  };
}

export async function analyticsSummary(
  db: Db,
  orgId: string,
  profile: Profile,
  from: string,
  to: string,
): Promise<Summary> {
  const rows = await db.query<{ amount: number; vat_amount: number; qty: number; status: string; cost: number | null }>(
    `SELECT s.amount, s.vat_amount, s.qty, s.status, (s.qty * COALESCE(p.cost_price, 0)) AS cost
       FROM sales s LEFT JOIN products p ON p.id = s.product_id
      WHERE s.org_id = $1 AND s.occurred_on BETWEEN $2 AND $3`,
    [orgId, from, to],
  );
  const expensesRow = await db.one<{ total: number | null }>(
    `SELECT SUM(amount) AS total FROM expenses WHERE org_id = $1 AND occurred_on BETWEEN $2 AND $3`,
    [orgId, from, to],
  );
  const expenses = Number(expensesRow?.total ?? 0);
  const summary = computeSummary(rows, expenses, profile);

  const dayCount = Math.max(
    1,
    Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000) + 1,
  );
  const prevTo = new Date(new Date(from).getTime() - 86_400_000).toISOString().slice(0, 10);
  const prevFrom = new Date(new Date(prevTo).getTime() - (dayCount - 1) * 86_400_000).toISOString().slice(0, 10);
  const prevRows = await db.query<{ amount: number; vat_amount: number; qty: number; status: string; cost: number | null }>(
    `SELECT s.amount, s.vat_amount, s.qty, s.status, (s.qty * COALESCE(p.cost_price, 0)) AS cost
       FROM sales s LEFT JOIN products p ON p.id = s.product_id
      WHERE s.org_id = $1 AND s.occurred_on BETWEEN $2 AND $3`,
    [orgId, prevFrom, prevTo],
  );
  const prevExpensesRow = await db.one<{ total: number | null }>(
    `SELECT SUM(amount) AS total FROM expenses WHERE org_id = $1 AND occurred_on BETWEEN $2 AND $3`,
    [orgId, prevFrom, prevTo],
  );
  const previous = computeSummary(prevRows, Number(prevExpensesRow?.total ?? 0), profile);

  const change = (current: number, prev: number) =>
    prev === 0 ? (current > 0 ? 100 : 0) : Math.round(((current - prev) / prev) * 1000) / 10;

  return {
    revenue: summary.revenue,
    vat: summary.vat,
    expenses,
    cogs: summary.cogs,
    grossProfit: summary.grossProfit,
    taxEstimate: summary.taxEstimate,
    netProfit: summary.netProfit,
    margin: summary.margin,
    orders: rows.filter((r) => r.status !== "cancelled").length,
    averageOrder: rows.length ? Math.round(summary.revenue / Math.max(1, rows.length)) : 0,
    previous: {
      revenue: previous.revenue,
      netProfit: previous.netProfit,
      margin: previous.margin,
    },
    change: {
      revenue: change(summary.revenue, previous.revenue),
      netProfit: change(summary.netProfit, previous.netProfit),
      margin: Math.round((summary.margin - previous.margin) * 10) / 10,
    },
  };
}

export async function monthlySeries(
  db: Db,
  orgId: string,
  months: number,
): Promise<{ month: string; net: number; vat: number; expense: number; profit: number }[]> {
  const rows = await db.query<{ month: string; net: number; vat: number }>(
    `SELECT substr(occurred_on, 1, 7) AS month, SUM(amount) AS net, SUM(vat_amount) AS vat
       FROM sales WHERE org_id = $1 AND status <> 'cancelled'
      GROUP BY substr(occurred_on, 1, 7) ORDER BY month DESC LIMIT $2`,
    [orgId, months],
  );
  const expenses = await db.query<{ month: string; total: number }>(
    `SELECT substr(occurred_on, 1, 7) AS month, SUM(amount) AS total
       FROM expenses WHERE org_id = $1 GROUP BY substr(occurred_on, 1, 7)`,
    [orgId],
  );
  const expenseMap = new Map(expenses.map((e) => [e.month, Number(e.total)]));
  return rows
    .map((row) => {
      const net = Number(row.net);
      const vat = Number(row.vat);
      const expense = expenseMap.get(row.month) ?? 0;
      return {
        month: row.month,
        net,
        vat,
        expense,
        profit: net - expense,
      };
    })
    .reverse();
}

export async function byProduct(db: Db, orgId: string, from: string, to: string) {
  const rows = await db.query<{
    product_id: string | null;
    name: string;
    qty: number;
    revenue: number;
    cost: number;
    stock_qty: number | null;
    min_stock: number | null;
    sale_price: number | null;
    category: string | null;
  }>(
    `SELECT s.product_id, s.product_name AS name, SUM(s.qty) AS qty, SUM(s.amount) AS revenue,
            SUM(s.qty * COALESCE(p.cost_price, 0)) AS cost,
            MAX(p.stock_qty) AS stock_qty, MAX(p.min_stock) AS min_stock,
            MAX(p.sale_price) AS sale_price, MAX(p.category) AS category
       FROM sales s LEFT JOIN products p ON p.id = s.product_id
      WHERE s.org_id = $1 AND s.occurred_on BETWEEN $2 AND $3 AND s.status <> 'cancelled'
      GROUP BY s.product_id, s.product_name
      ORDER BY revenue DESC`,
    [orgId, from, to],
  );
  return rows.map((row) => ({
    productId: row.product_id,
    name: row.name,
    qty: Number(row.qty),
    revenue: Number(row.revenue),
    cost: Number(row.cost),
    profit: Number(row.revenue) - Number(row.cost),
    margin: pct(Number(row.revenue) - Number(row.cost), Number(row.revenue)),
    stockQty: row.stock_qty === null ? null : Number(row.stock_qty),
    minStock: row.min_stock === null ? null : Number(row.min_stock),
    salePrice: row.sale_price === null ? null : Number(row.sale_price),
    category: row.category ?? "",
  }));
}

/** Recompute and upsert tax obligations for a month; paid rows are preserved. */
export async function refreshObligations(db: Db, orgId: string, profile: Profile, monthIso: string) {
  const sales = await listSales(db, orgId);
  const expenseRow = await db.one<{ total: number | null }>(
    `SELECT SUM(amount) AS total FROM expenses WHERE org_id = $1 AND occurred_on <= $2`,
    [orgId, `${monthIso.slice(0, 7)}-31`],
  );
  const drafts = buildObligations(profile, sales, Number(expenseRow?.total ?? 0), monthIso);

  for (const draft of drafts) {
    const existing = await db.one<{ id: string; status: string }>(
      `SELECT id, status FROM tax_obligations
        WHERE org_id = $1 AND rule_code = $2 AND period_start = $3`,
      [orgId, draft.ruleCode, draft.periodStart],
    );
    if (existing) {
      if (existing.status === "paid") continue;
      await db.query(
        `UPDATE tax_obligations SET title = $1, period_label = $2, due_date = $3, amount_due = $4, computed = $5
          WHERE id = $6`,
        [
          draft.title,
          draft.periodLabel,
          draft.dueDate,
          draft.amountDue,
          JSON.stringify(draft.computed),
          existing.id,
        ],
      );
    } else {
      await db.query(
        `INSERT INTO tax_obligations
          (id, org_id, rule_code, title, period_label, period_start, due_date, amount_due, status, computed, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10)`,
        [
          randomUUID(),
          orgId,
          draft.ruleCode,
          draft.title,
          draft.periodLabel,
          draft.periodStart,
          draft.dueDate,
          draft.amountDue,
          JSON.stringify(draft.computed),
          nowIso(),
        ],
      );
    }
  }

  for (const row of await db.query<{ id: string; due_date: string; status: string }>(
    `SELECT id, due_date, status FROM tax_obligations WHERE org_id = $1`,
    [orgId],
  )) {
    const overdue = row.status === "pending" && row.due_date < todayIso();
    if (overdue) await db.query(`UPDATE tax_obligations SET status = 'overdue' WHERE id = $1`, [row.id]);
  }
}

export async function nextInvoiceNumber(db: Db, orgId: string, series = "BVA"): Promise<string> {
  const row = await db.one<{ count: number | null }>(
    `SELECT COUNT(*) AS count FROM invoices WHERE org_id = $1 AND series = $2`,
    [orgId, series],
  );
  const next = Number(row?.count ?? 0) + 1;
  return `${String(next).padStart(6, "0")}`;
}

export async function ensureSubscription(db: Db, orgId: string): Promise<void> {
  const existing = await db.one(`SELECT id FROM subscriptions WHERE org_id = $1`, [orgId]);
  if (existing) return;
  await db.query(
    `INSERT INTO subscriptions (id, org_id, plan, status, provider, created_at, updated_at)
     VALUES ($1,$2,'starter','trialing','none',$3,$4)`,
    [randomUUID(), orgId, nowIso(), nowIso()],
  );
}
