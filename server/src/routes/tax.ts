/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, MONTHS_AZ } from "../lib/dates.js";
import { pct } from "../lib/money.js";
import { getProfile, refreshObligations, monthlySeries } from "../lib/store.js";
import { DEFAULT_RULES, reservePlan } from "../modules/tax/engine.js";

export const DEFAULT_TAX_MODES = [
  { value: "vat", label: "ƏDV ödəyicisi" },
  { value: "simplified", label: "Sadələşdirilmiş (2%)" },
  { value: "simplified_catering", label: "Sadələşdirilmiş — iaşə (8%)" },
  { value: "profit", label: "Mənfəət vergisi (20%)" },
];

export function taxRoutes(db: Db): Router {
  const router = Router();

  router.get(
    "/tax/calendar",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month ?? ""))
        ? String(req.query.month)
        : todayIso().slice(0, 7);
      const start = `${month}-01`;

      await refreshObligations(db, auth.orgId, profile, start);

      const allObl = await db.collection<any>("tax_obligations").find({ org_id: auth.orgId });
      const obligations = allObl
        .filter((o: any) => (o.period_start >= `${month}-01` && o.period_start <= `${month}-31`) || (o.due_date >= `${month}-01` && o.due_date <= `${month}-31`))
        .sort((a: any, b: any) => (a.due_date < b.due_date ? -1 : 1));
      const allPending = allObl.filter((o: any) => o.status !== "paid").sort((a: any, b: any) => (a.due_date < b.due_date ? -1 : 1));
      const summaryRow = allObl.filter((o: any) => o.status !== "paid" && String(o.due_date).slice(0, 7) === month).reduce((a: number, o: any) => a + (o.amount_due ?? 0), 0);
      const paidRows = allObl.filter((o: any) => o.status === "paid" && String(o.due_date).slice(0, 7) === month);
      const paidTotal = paidRows.reduce((a: number, o: any) => a + (o.amount_due ?? 0), 0);

      res.json({
        month,
        taxMode: profile.tax_mode,
        obligations,
        upcoming: allPending.slice(0, 6),
        summary: {
          monthTotal: summaryRow,
          paidTotal,
          paidCount: paidRows.length,
          overdue: allPending.filter((row: any) => String(row.due_date) < todayIso()).length,
        },
      });
    }),
  );

  router.get(
    "/tax/months",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");

      const today = todayIso();
      const currentMonth = today.slice(0, 7);
      const requested = String(req.query.year ?? "");
      const year = /^\d{4}$/.test(requested) ? Number(requested) : Number(today.slice(0, 4));
      const yearStart = `${year}-01-01`;
      const yearEnd = `${year}-12-31`;

      const salesAll = await db.collection<any>("sales").find({ org_id: auth.orgId });
      const yearsSet = new Set(salesAll.filter((s: any) => s.status !== "cancelled").map((s: any) => String(s.occurred_on).slice(0, 4)));
      const availableYears = [...new Set([...yearsSet, today.slice(0, 4)])].map(Number).sort((a, b) => b - a);

      // sales by month
      const salesByMonth = new Map<string, { month: string; net: number; vat: number; cogs: number; orders: number }>();
      const products = await db.collection<any>("products").find({ org_id: auth.orgId });
      const productMap = new Map(products.map((p: any) => [p.id, p]));
      for (const s of salesAll) {
        if (s.status === "cancelled") continue;
        if (s.occurred_on < yearStart || s.occurred_on > yearEnd) continue;
        const m = String(s.occurred_on).slice(0, 7);
        const cur = salesByMonth.get(m) ?? { month: m, net: 0, vat: 0, cogs: 0, orders: 0 };
        cur.net += s.amount ?? 0;
        cur.vat += s.vat_amount ?? 0;
        cur.cogs += (s.qty ?? 0) * (productMap.get(s.product_id)?.cost_price ?? 0);
        cur.orders += 1;
        salesByMonth.set(m, cur);
      }
      const expensesAll = await db.collection<any>("expenses").find({ org_id: auth.orgId });
      const expenseByMonth = new Map<string, number>();
      for (const e of expensesAll) {
        if (e.occurred_on < yearStart || e.occurred_on > yearEnd) continue;
        const m = String(e.occurred_on).slice(0, 7);
        expenseByMonth.set(m, (expenseByMonth.get(m) ?? 0) + (e.amount ?? 0));
      }

      // Only the current month can change since the last run; earlier months are already persisted.
      const refreshMonth = year < Number(currentMonth.slice(0, 4))
        ? `${year}-12-01`
        : year > Number(currentMonth.slice(0, 4))
          ? null
          : `${currentMonth}-01`;
      if (refreshMonth) await refreshObligations(db, auth.orgId, profile, refreshMonth);

      const oblAll = await db.collection<any>("tax_obligations").find({ org_id: auth.orgId });
      const obligations = oblAll.filter((o: any) => String(o.period_start).slice(0, 4) === String(year));
      const obligationsByMonth = new Map<string, any[]>();
      for (const row of obligations) {
        const key = row.period_start.slice(0, 7);
        const list = obligationsByMonth.get(key) ?? [];
        list.push(row);
        obligationsByMonth.set(key, list);
      }

      const months = Array.from({ length: 12 }, (_, index) => {
        const month = `${year}-${String(index + 1).padStart(2, "0")}`;
        const sales = salesByMonth.get(month);
        const net = Number(sales?.net ?? 0);
        const vat = Number(sales?.vat ?? 0);
        const cogs = Number(sales?.cogs ?? 0);
        const expenses = expenseByMonth.get(month) ?? 0;
        const rows = (obligationsByMonth.get(month) ?? []).map((row: any) => {
          let computed: Record<string, unknown> | null = null;
          if (row.computed) {
            try { computed = JSON.parse(row.computed) as Record<string, unknown>; } catch { computed = null; }
          }
          return {
            id: row.id,
            ruleCode: row.rule_code,
            title: row.title,
            periodLabel: row.period_label,
            dueDate: row.due_date,
            amountDue: Number(row.amount_due),
            status: row.status,
            legalRef: typeof computed?.legalRef === "string" ? computed.legalRef : null,
            computed,
          };
        });
        const taxTotal = rows.reduce((sum: number, row: any) => sum + row.amountDue, 0);
        const paid = rows.filter((row: any) => row.status === "paid").reduce((sum: number, row: any) => sum + row.amountDue, 0);
        const profit = net - cogs - expenses;
        return {
          month,
          label: `${MONTHS_AZ[index]} ${year}`,
          hasActivity: net !== 0 || expenses !== 0 || rows.length > 0,
          sales: { net, vat, gross: net + vat, cogs, orders: Number(sales?.orders ?? 0) },
          expenses,
          profit,
          margin: pct(profit, net),
          obligations: rows,
          totals: { tax: taxTotal, paid, pending: taxTotal - paid },
        };
      });

      const activeMonths = months.filter((row) => row.hasActivity);
      const summary = {
        net: months.reduce((sum, row) => sum + row.sales.net, 0),
        vat: months.reduce((sum, row) => sum + row.sales.vat, 0),
        cogs: months.reduce((sum, row) => sum + row.sales.cogs, 0),
        expenses: months.reduce((sum, row) => sum + row.expenses, 0),
        tax: months.reduce((sum, row) => sum + row.totals.tax, 0),
        paid: months.reduce((sum, row) => sum + row.totals.paid, 0),
        pending: months.reduce((sum, row) => sum + row.totals.pending, 0),
        months: activeMonths.length,
        obligations: months.reduce((sum, row) => sum + row.obligations.length, 0),
      };

      res.json({
        year,
        taxMode: profile.tax_mode,
        availableYears,
        months,
        summary: {
          ...summary,
          profit: summary.net - summary.cogs - summary.expenses,
          margin: pct(summary.net - summary.cogs - summary.expenses, summary.net),
          effectiveRate: summary.net > 0 ? pct(summary.tax, summary.net) : 0,
        },
      });
    }),
  );

  router.get(
    "/tax/reserve",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const series = await monthlySeries(db, auth.orgId, 6);
      const oblAll = await db.collection<any>("tax_obligations").find({ org_id: auth.orgId });
      const obligations = oblAll.filter((o: any) => o.status !== "paid").map((o: any) => ({ due_date: o.due_date, amount_due: o.amount_due }));
      const plan = reservePlan(profile, series, obligations);
      res.json({ reserve: plan, taxMode: profile.tax_mode });
    }),
  );

  router.post(
    "/tax/recompute",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const month = /^\d{4}-\d{2}$/.test(String(req.body?.month ?? ""))
        ? String(req.body.month)
        : todayIso().slice(0, 7);
      await refreshObligations(db, auth.orgId, profile, `${month}-01`);
      const rows = (await db.collection<any>("tax_obligations").find({ org_id: auth.orgId }))
        .filter((o: any) => String(o.due_date).slice(0, 7) === month)
        .sort((a: any, b: any) => (a.due_date < b.due_date ? -1 : 1));
      res.json({ obligations: rows });
    }),
  );

  router.patch(
    "/tax/obligations/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(z.object({ status: z.enum(["pending", "paid"]) }), req.body);
      const obligation = await db.collection<any>("tax_obligations").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!obligation) throw notFound("Öhdəlik tapılmadı");
      await db.collection("tax_obligations").updateOne({ id: obligation.id }, { $set: { status: body.status, paid_at: body.status === "paid" ? nowIso() : null } });
      await audit(db, req, "tax.obligation.status", "tax_obligation", obligation.id, body);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/tax/rules",
    handler(async (req, res) => {
      requireOrg(req);
      const rows = await db.collection<any>("tax_rules").find({});
      rows.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : (b.version - a.version)));
      res.json({ rules: rows });
    }),
  );

  router.post(
    "/tax/rules",
    handler(async (req, res) => {
      requireRole(req, "admin");
      const body = parse(
        z.object({
          code: z.string().min(2).max(60),
          name: z.string().min(2).max(200),
          taxMode: z.enum(["vat", "simplified", "simplified_catering", "profit"]),
          period: z.enum(["monthly", "quarterly", "annual"]),
          rate: z.number().min(0).max(100),
          dueDay: z.number().int().min(1).max(31),
          dueMonth: z.number().int().min(1).max(12).nullable().optional(),
          legalRef: z.string().max(200).default(""),
          sourceNote: z.string().max(500).default(""),
          notes: z.string().max(500).default(""),
        }),
        req.body,
      );
      const existing = await db.collection<any>("tax_rules").find({ code: body.code });
      const maxVersion = existing.reduce((m: number, r: any) => Math.max(m, r.version ?? 0), 0);
      const version = maxVersion + 1;
      const id = randomUUID();
      await db.collection("tax_rules").insertOne({
        id,
        code: body.code,
        name: body.name,
        tax_mode: body.taxMode,
        period: body.period,
        rate: body.rate,
        due_day: body.dueDay,
        due_month: body.dueMonth ?? null,
        legal_ref: body.legalRef,
        source_note: body.sourceNote,
        version,
        status: "pending",
        effective_from: todayIso(),
        notes: body.notes,
      });
      res.status(201).json({ id, version, status: "pending" });
    }),
  );

  router.post(
    "/tax/rules/:id/approve",
    handler(async (req, res) => {
      const auth = requireRole(req, "admin");
      const rule = await db.collection<any>("tax_rules").findOne({ id: req.params.id });
      if (!rule) throw notFound("Qayda tapılmadı");
      await db.collection("tax_rules").updateOne({ id: rule.id }, { $set: { status: "approved", approved_by: auth.userId, approved_at: nowIso() } });
      await audit(db, req, "tax.rule.approve", "tax_rule", rule.id);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/tax/modes",
    handler(async (_req, res) => {
      const rows = await db.collection<any>("tax_modes").find({});
      rows.sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || (a.value < b.value ? -1 : 1));
      res.json({ modes: rows.map((r: any) => ({ value: r.value, label: r.label })) });
    }),
  );

  router.get(
    "/tax/upcoming",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = (await db.collection<any>("tax_obligations").find({ org_id: auth.orgId }))
        .filter((o: any) => o.status !== "paid")
        .sort((a: any, b: any) => (a.due_date < b.due_date ? -1 : 1))
        .slice(0, 12);
      res.json({ upcoming: rows });
    }),
  );

  return router;
}

export async function seedTaxRules(db: Db): Promise<void> {
  for (const rule of DEFAULT_RULES) {
    const existing = await db.collection<any>("tax_rules").findOne({ code: rule.code, version: 1 });
    if (existing) continue;
    await db.collection("tax_rules").insertOne({
      id: randomUUID(),
      code: rule.code,
      name: rule.name,
      tax_mode: rule.taxMode,
      period: rule.period,
      rate: rule.rate,
      due_day: rule.dueDay,
      due_month: rule.dueMonth,
      legal_ref: rule.legalRef,
      source_note: rule.sourceNote,
      version: 1,
      status: "approved",
      effective_from: "2026-01-01",
      notes: rule.notes,
    });
  }
}

export async function seedTaxModes(db: Db): Promise<void> {
  const count = await db.collection("tax_modes").countDocuments({});
  if (count > 0) return;
  for (let i = 0; i < DEFAULT_TAX_MODES.length; i += 1) {
    const mode = DEFAULT_TAX_MODES[i];
    await db.collection("tax_modes").insertOne({ value: mode.value, label: mode.label, sort_order: i });
  }
}
