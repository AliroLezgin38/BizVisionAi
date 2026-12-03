import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, badRequest } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, monthRange, yearOf, monthOf, addMonths, MONTHS_AZ } from "../lib/dates.js";
import { pct } from "../lib/money.js";
import { getProfile, refreshObligations, monthlySeries, listSales } from "../lib/store.js";
import { DEFAULT_RULES, reservePlan } from "../modules/tax/engine.js";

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

      const obligations = await db.query(
        `SELECT * FROM tax_obligations
          WHERE org_id = $1
            AND ((period_start >= $2 AND period_start <= $3) OR (due_date >= $2 AND due_date <= $3))
          ORDER BY due_date ASC`,
        [auth.orgId, `${month}-01`, `${month}-31`],
      );
      const allPending = await db.query(
        `SELECT * FROM tax_obligations WHERE org_id = $1 AND status <> 'paid' ORDER BY due_date ASC`,
        [auth.orgId],
      );
      const summaryRow = await db.one<{ total: number | null }>(
        `SELECT SUM(amount_due) AS total FROM tax_obligations WHERE org_id = $1 AND substr(due_date,1,7) = $2 AND status <> 'paid'`,
        [auth.orgId, month],
      );
      const paidRow = await db.one<{ total: number | null; count: number }>(
        `SELECT SUM(amount_due) AS total, COUNT(*) AS count FROM tax_obligations WHERE org_id = $1 AND substr(due_date,1,7) = $2 AND status = 'paid'`,
        [auth.orgId, month],
      );

      res.json({
        month,
        taxMode: profile.tax_mode,
        obligations,
        upcoming: allPending.slice(0, 6),
        summary: {
          monthTotal: Number(summaryRow?.total ?? 0),
          paidTotal: Number(paidRow?.total ?? 0),
          paidCount: Number(paidRow?.count ?? 0),
          overdue: allPending.filter((row) => String((row as { due_date: string }).due_date) < todayIso()).length,
        },
      });
    }),
  );

  /**
   * Month-by-month tax calculation for a whole year: turnover, output VAT,
   * expenses and every obligation the engine produced, with its stored
   * computation (rate, base, legal reference). All figures come from the DB.
   */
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

      const yearsRows = await db.query<{ year: string }>(
        `SELECT DISTINCT substr(occurred_on, 1, 4) AS year FROM sales WHERE org_id = $1 ORDER BY year DESC`,
        [auth.orgId],
      );
      const availableYears = [...new Set([...yearsRows.map((row) => Number(row.year)), Number(today.slice(0, 4))])].sort(
        (a, b) => b - a,
      );

      const salesRows = await db.query<{
        month: string;
        net: number;
        vat: number;
        cogs: number;
        orders: number;
      }>(
        `SELECT substr(s.occurred_on, 1, 7) AS month,
                SUM(s.amount) AS net,
                SUM(s.vat_amount) AS vat,
                SUM(s.qty * COALESCE(p.cost_price, 0)) AS cogs,
                COUNT(*) AS orders
           FROM sales s LEFT JOIN products p ON p.id = s.product_id
          WHERE s.org_id = $1 AND s.status <> 'cancelled' AND s.occurred_on BETWEEN $2 AND $3
          GROUP BY substr(s.occurred_on, 1, 7) ORDER BY month ASC`,
        [auth.orgId, yearStart, yearEnd],
      );
      const expenseRows = await db.query<{ month: string; total: number }>(
        `SELECT substr(occurred_on, 1, 7) AS month, SUM(amount) AS total
           FROM expenses WHERE org_id = $1 AND occurred_on BETWEEN $2 AND $3
          GROUP BY substr(occurred_on, 1, 7)`,
        [auth.orgId, yearStart, yearEnd],
      );
      const salesByMonth = new Map(salesRows.map((row) => [row.month, row]));
      const expenseByMonth = new Map(expenseRows.map((row) => [row.month, Number(row.total)]));

      // Recompute (and persist) obligations for months that have already started.
      for (let m = 1; m <= 12; m += 1) {
        const key = `${year}-${String(m).padStart(2, "0")}`;
        if (key > currentMonth) break;
        await refreshObligations(db, auth.orgId, profile, `${key}-01`);
      }

      const obligations = await db.query<{
        id: string;
        rule_code: string;
        title: string;
        period_label: string;
        period_start: string;
        due_date: string;
        amount_due: number;
        status: string;
        computed: string | null;
      }>(
        `SELECT id, rule_code, title, period_label, period_start, due_date, amount_due, status, computed
           FROM tax_obligations
          WHERE org_id = $1 AND substr(period_start, 1, 4) = $2
          ORDER BY due_date ASC`,
        [auth.orgId, String(year)],
      );
      const obligationsByMonth = new Map<string, typeof obligations>();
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
        const rows = (obligationsByMonth.get(month) ?? []).map((row) => {
          let computed: Record<string, unknown> | null = null;
          if (row.computed) {
            try {
              computed = JSON.parse(row.computed) as Record<string, unknown>;
            } catch {
              computed = null;
            }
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
        const taxTotal = rows.reduce((sum, row) => sum + row.amountDue, 0);
        const paid = rows.filter((row) => row.status === "paid").reduce((sum, row) => sum + row.amountDue, 0);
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
      const obligations = await db.query<{ due_date: string; amount_due: number }>(
        `SELECT due_date, amount_due FROM tax_obligations WHERE org_id = $1 AND status <> 'paid'`,
        [auth.orgId],
      );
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
      const rows = await db.query(
        `SELECT * FROM tax_obligations WHERE org_id = $1 AND substr(due_date,1,7) = $2 ORDER BY due_date`,
        [auth.orgId, month],
      );
      res.json({ obligations: rows });
    }),
  );

  router.patch(
    "/tax/obligations/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(z.object({ status: z.enum(["pending", "paid"]) }), req.body);
      const obligation = await db.one<{ id: string }>(
        `SELECT id FROM tax_obligations WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!obligation) throw notFound("Öhdəlik tapılmadı");
      await db.query(`UPDATE tax_obligations SET status = $1, paid_at = $2 WHERE id = $3`, [
        body.status,
        body.status === "paid" ? nowIso() : null,
        obligation.id,
      ]);
      await audit(db, req, "tax.obligation.status", "tax_obligation", obligation.id, body);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/tax/rules",
    handler(async (req, res) => {
      requireOrg(req);
      const rows = await db.query(`SELECT * FROM tax_rules ORDER BY code ASC, version DESC`);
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
      const last = await db.one<{ version: number | null }>(
        `SELECT MAX(version) AS version FROM tax_rules WHERE code = $1`,
        [body.code],
      );
      const version = Number(last?.version ?? 0) + 1;
      const id = randomUUID();
      await db.query(
        `INSERT INTO tax_rules (id, code, name, tax_mode, period, rate, due_day, due_month, legal_ref,
            source_note, version, status, effective_from, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending',$12,$13)`,
        [
          id,
          body.code,
          body.name,
          body.taxMode,
          body.period,
          body.rate,
          body.dueDay,
          body.dueMonth ?? null,
          body.legalRef,
          body.sourceNote,
          version,
          todayIso(),
          body.notes,
        ],
      );
      res.status(201).json({ id, version, status: "pending" });
    }),
  );

  router.post(
    "/tax/rules/:id/approve",
    handler(async (req, res) => {
      const auth = requireRole(req, "admin");
      const rule = await db.one<{ id: string }>(`SELECT id FROM tax_rules WHERE id = $1`, [req.params.id]);
      if (!rule) throw notFound("Qayda tapılmadı");
      await db.query(`UPDATE tax_rules SET status = 'approved', approved_by = $1, approved_at = $2 WHERE id = $3`, [
        auth.userId,
        nowIso(),
        rule.id,
      ]);
      await audit(db, req, "tax.rule.approve", "tax_rule", rule.id);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/tax/upcoming",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT * FROM tax_obligations WHERE org_id = $1 AND status <> 'paid' ORDER BY due_date ASC LIMIT 12`,
        [auth.orgId],
      );
      res.json({ upcoming: rows });
    }),
  );

  return router;
}

/** Seed the approved baseline rules (idempotent). */
export async function seedTaxRules(db: Db): Promise<void> {
  for (const rule of DEFAULT_RULES) {
    const existing = await db.one(`SELECT id FROM tax_rules WHERE code = $1 AND version = 1`, [rule.code]);
    if (existing) continue;
    await db.query(
      `INSERT INTO tax_rules (id, code, name, tax_mode, period, rate, due_day, due_month, legal_ref,
          source_note, version, status, effective_from, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,'approved',$11,$12)`,
      [
        randomUUID(),
        rule.code,
        rule.name,
        rule.taxMode,
        rule.period,
        rule.rate,
        rule.dueDay,
        rule.dueMonth,
        rule.legalRef,
        rule.sourceNote,
        "2026-01-01",
        rule.notes,
      ],
    );
  }
}

export { monthRange, yearOf, monthOf, addMonths, listSales, badRequest };
