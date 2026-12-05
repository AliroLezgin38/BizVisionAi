/* eslint-disable @typescript-eslint/no-explicit-any */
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
  return db.collection<Profile>("business_profiles").findOne({ org_id: orgId });
}

export async function getOrgName(db: Db, orgId: string): Promise<string> {
  const row = await db.collection<{ name: string }>("organizations").findOne({ id: orgId });
  return row?.name ?? "Biznes";
}

export async function listSales(
  db: Db,
  orgId: string,
  range?: { from?: string; to?: string },
  limit = 2000,
): Promise<SalesRow[]> {
  const filter: Record<string, unknown> = { org_id: orgId };
  if (range?.from) filter.occurred_on = { ...(filter.occurred_on as object), $gte: range.from };
  if (range?.to) filter.occurred_on = { ...(filter.occurred_on as object), $lte: range.to };
  const rows = await db.collection<SalesRow>("sales").find(filter, { sort: { occurred_on: 1 } });
  return rows.slice(0, limit);
}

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
  return { revenue, vat, cogs, grossProfit, taxEstimate, netProfit, margin: pct(netProfit, revenue) };
}

export async function analyticsSummary(
  db: Db,
  orgId: string,
  profile: Profile,
  from: string,
  to: string,
): Promise<import("./store.js").Summary> {
  const sales = await db.collection<any>("sales").find({ org_id: orgId, occurred_on: { $gte: from, $lte: to } });
  const products = await db.collection<any>("products").find({ org_id: orgId });
  const productMap = new Map(products.map((p: any) => [p.id, p]));
  const rows = sales.map((s: any) => ({
    amount: s.amount,
    vat_amount: s.vat_amount,
    qty: s.qty,
    status: s.status,
    cost: (s.qty ?? 1) * (productMap.get(s.product_id)?.cost_price ?? 0),
  }));
  const expensesRows = await db.collection<any>("expenses").find({ org_id: orgId, occurred_on: { $gte: from, $lte: to } });
  const expenses = expensesRows.reduce((a: number, e: any) => a + (e.amount ?? 0), 0);
  const summary = computeSummary(rows, expenses, profile);

  // previous period
  const dayCount = Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000) + 1);
  const prevTo = new Date(new Date(from).getTime() - 86_400_000).toISOString().slice(0, 10);
  const prevFrom = new Date(new Date(prevTo).getTime() - (dayCount - 1) * 86_400_000).toISOString().slice(0, 10);
  const prevSales = await db.collection<any>("sales").find({ org_id: orgId, occurred_on: { $gte: prevFrom, $lte: prevTo } });
  const prevRows = prevSales.map((s: any) => ({
    amount: s.amount,
    vat_amount: s.vat_amount,
    qty: s.qty,
    status: s.status,
    cost: (s.qty ?? 1) * (productMap.get(s.product_id)?.cost_price ?? 0),
  }));
  const prevExpensesRows = await db.collection<any>("expenses").find({ org_id: orgId, occurred_on: { $gte: prevFrom, $lte: prevTo } });
  const prevExpenses = prevExpensesRows.reduce((a: number, e: any) => a + (e.amount ?? 0), 0);
  const previous = computeSummary(prevRows, prevExpenses, profile);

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
    orders: rows.filter((r: any) => r.status !== "cancelled").length,
    averageOrder: rows.length ? Math.round(summary.revenue / Math.max(1, rows.length)) : 0,
    previous: { revenue: previous.revenue, netProfit: previous.netProfit, margin: previous.margin },
    change: { revenue: change(summary.revenue, previous.revenue), netProfit: change(summary.netProfit, previous.netProfit), margin: Math.round((summary.margin - previous.margin) * 10) / 10 },
  };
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

export async function monthlySeries(
  db: Db,
  orgId: string,
  months: number,
): Promise<{ month: string; net: number; vat: number; expense: number; profit: number }[]> {
  const sales = await db.collection<any>("sales").find({ org_id: orgId, status: { $ne: "cancelled" } });
  const byMonth = new Map<string, { net: number; vat: number }>();
  for (const s of sales) {
    const m = String(s.occurred_on).slice(0, 7);
    const cur = byMonth.get(m) ?? { net: 0, vat: 0 };
    cur.net += s.amount ?? 0;
    cur.vat += s.vat_amount ?? 0;
    byMonth.set(m, cur);
  }
  const expenses = await db.collection<any>("expenses").find({ org_id: orgId });
  const expByMonth = new Map<string, number>();
  for (const e of expenses) {
    const m = String(e.occurred_on).slice(0, 7);
    expByMonth.set(m, (expByMonth.get(m) ?? 0) + (e.amount ?? 0));
  }
  const monthsList = [...byMonth.keys()].sort().reverse().slice(0, months);
  return monthsList
    .map((m) => {
      const v = byMonth.get(m)!;
      const expense = expByMonth.get(m) ?? 0;
      return { month: m, net: v.net, vat: v.vat, expense, profit: v.net - expense };
    })
    .reverse();
}

export async function byProduct(db: Db, orgId: string, from: string, to: string) {
  const sales = await db.collection<any>("sales").find({ org_id: orgId, occurred_on: { $gte: from, $lte: to }, status: { $ne: "cancelled" } });
  const products = await db.collection<any>("products").find({ org_id: orgId });
  const productMap = new Map(products.map((p: any) => [p.id, p]));
  const groups = new Map<string, any>();
  for (const s of sales) {
    const key = s.product_id ?? s.product_name;
    const g = groups.get(key) ?? { product_id: s.product_id, name: s.product_name, qty: 0, revenue: 0, cost: 0 };
    g.qty += s.qty ?? 0;
    g.revenue += s.amount ?? 0;
    g.cost += (s.qty ?? 0) * (productMap.get(s.product_id)?.cost_price ?? 0);
    groups.set(key, g);
  }
  const result = [...groups.values()].map((g: any) => {
    const p = productMap.get(g.product_id);
    return {
      productId: g.product_id,
      name: g.name,
      qty: g.qty,
      revenue: g.revenue,
      cost: g.cost,
      profit: g.revenue - g.cost,
      margin: pct(g.revenue - g.cost, g.revenue),
      stockQty: p ? Number(p.stock_qty) : null,
      minStock: p ? Number(p.min_stock) : null,
      salePrice: p ? Number(p.sale_price) : null,
      category: p?.category ?? "",
    };
  });
  result.sort((a, b) => b.revenue - a.revenue);
  return result;
}

export async function refreshObligations(db: Db, orgId: string, profile: Profile, monthIso: string) {
  const sales = await listSales(db, orgId);
  const expensesAll = await db.collection<any>("expenses").find({ org_id: orgId });
  const monthPrefix = monthIso.slice(0, 7);
  const expenseTotal = expensesAll
    .filter((e: any) => String(e.occurred_on).slice(0, 7) <= monthPrefix)
    .reduce((a: number, e: any) => a + (e.amount ?? 0), 0);
  const drafts = buildObligations(profile, sales, expenseTotal, monthIso);

  for (const draft of drafts) {
    const existing = await db.collection<any>("tax_obligations").findOne({ org_id: orgId, rule_code: draft.ruleCode, period_start: draft.periodStart });
    if (existing) {
      if (existing.status === "paid") continue;
      await db.collection("tax_obligations").updateOne(
        { id: existing.id },
        { $set: { title: draft.title, period_label: draft.periodLabel, due_date: draft.dueDate, amount_due: draft.amountDue, computed: JSON.stringify(draft.computed) } },
      );
    } else {
      await db.collection("tax_obligations").insertOne({
        id: randomUUID(),
        org_id: orgId,
        rule_code: draft.ruleCode,
        title: draft.title,
        period_label: draft.periodLabel,
        period_start: draft.periodStart,
        due_date: draft.dueDate,
        amount_due: draft.amountDue,
        status: "pending",
        computed: JSON.stringify(draft.computed),
        created_at: nowIso(),
      });
    }
  }

  const today = todayIso();
  await db
    .collection("tax_obligations")
    .updateMany({ org_id: orgId, status: "pending", due_date: { $lt: today } }, { $set: { status: "overdue" } });
}

export async function nextInvoiceNumber(db: Db, orgId: string, series = "BVA"): Promise<string> {
  const count = await db.collection("invoices").countDocuments({ org_id: orgId, series });
  const next = count + 1;
  return `${String(next).padStart(6, "0")}`;
}

export async function ensureSubscription(db: Db, orgId: string): Promise<void> {
  const existing = await db.collection("subscriptions").findOne({ org_id: orgId });
  if (existing) return;
  await db.collection("subscriptions").insertOne({
    id: randomUUID(),
    org_id: orgId,
    plan: "starter",
    status: "trialing",
    provider: "none",
    created_at: nowIso(),
    updated_at: nowIso(),
  });
}
