import { Router, type Request } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound } from "../lib/http.js";
import { requireOrg, requirePlatformAdmin, requireRole, audit } from "../lib/auth.js";
import { isValidIso, nowIso, todayIso, MONTHS_AZ } from "../lib/dates.js";
import { pct } from "../lib/money.js";
import { approvedRules, invalidateTaxRules } from "../lib/rules.js";
import { getProfile, monthlyResults, monthlySeries, refreshObligations, taxMonthsAround, type ObligationRow } from "../lib/store.js";
import { DEFAULT_RULES, reservePlan } from "../modules/tax/engine.js";

export const DEFAULT_TAX_MODES = [
  { value: "vat", label: "ƏDV ödəyicisi" },
  { value: "simplified", label: "Sadələşdirilmiş (2%)" },
  { value: "simplified_catering", label: "Sadələşdirilmiş — iaşə (8%)" },
  { value: "profit", label: "Mənfəət vergisi (20%)" },
];

const monthOf = (value: unknown) => (isValidIso(`${value}-01`) ? String(value) : todayIso().slice(0, 7));

function parseComputed(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Adds the legal basis shown next to each obligation. */
const withLegalRef = (row: ObligationRow) => ({ ...row, legal_ref: parseComputed(row.computed)?.legalRef ?? null });

export function taxRoutes(db: Db): Router {
  const router = Router();

  async function orgProfile(req: Request) {
    const { orgId } = requireOrg(req);
    const profile = await getProfile(db, orgId);
    if (!profile) throw notFound("Biznes profili tapılmadı");
    return { orgId, profile };
  }

  router.get(
    "/tax/calendar",
    handler(async (req, res) => {
      const { orgId, profile } = await orgProfile(req);
      const today = todayIso();
      const month = monthOf(req.query.month);
      const all = await refreshObligations(db, orgId, profile, taxMonthsAround(month));
      const unpaid = all.filter((row) => row.status !== "paid");
      const dueThisMonth = all.filter((row) => row.due_date.startsWith(month));
      const paid = dueThisMonth.filter((row) => row.status === "paid");
      const total = (rows: ObligationRow[]) => rows.reduce((sum, row) => sum + row.amount_due, 0);

      res.json({
        month,
        taxMode: profile.tax_mode,
        // Everything accruing in or payable during the month, including the open quarter.
        obligations: all.filter((row) => row.period_start <= `${month}-31` && row.due_date >= `${month}-01`).map(withLegalRef),
        upcoming: unpaid.filter((row) => row.due_date >= today).slice(0, 6).map(withLegalRef),
        summary: {
          monthTotal: total(dueThisMonth) - total(paid),
          paidTotal: total(paid),
          paidCount: paid.length,
          overdue: unpaid.filter((row) => row.due_date < today && row.amount_due > 0).length,
        },
      });
    }),
  );

  router.get(
    "/tax/months",
    handler(async (req, res) => {
      const { orgId, profile } = await orgProfile(req);
      const currentMonth = todayIso().slice(0, 7);
      const currentYear = Number(currentMonth.slice(0, 4));
      const requested = Number(req.query.year);
      const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : currentYear;

      const [results, saleYears] = await Promise.all([
        monthlyResults(db, orgId, `${year}-01-01`, `${year}-12-31`),
        db.collection("sales").aggregate<{ _id: string }>([
          { $match: { org_id: orgId, status: { $ne: "cancelled" } } },
          { $group: { _id: { $substrBytes: ["$occurred_on", 0, 4] } } },
        ]),
      ]);
      const byMonth = new Map(results.map((row) => [row.month, row]));

      // Imported history can change any past month, so every active month is checked.
      const active = results.map((row) => row.month).filter((month) => month <= currentMonth);
      if (year === currentYear) active.push(currentMonth);
      const all = await refreshObligations(db, orgId, profile, active);

      const months = MONTHS_AZ.map((name, index) => {
        const month = `${year}-${String(index + 1).padStart(2, "0")}`;
        const result = byMonth.get(month);
        const { net = 0, vat = 0, cogs = 0, orders = 0, expense: expenses = 0, profit = 0 } = result ?? {};
        const obligations = all
          .filter((row) => row.period_start.startsWith(month))
          .map((row) => {
            const computed = parseComputed(row.computed);
            return {
              id: row.id,
              ruleCode: row.rule_code,
              title: row.title,
              periodLabel: row.period_label,
              dueDate: row.due_date,
              amountDue: row.amount_due,
              status: row.status,
              legalRef: typeof computed?.legalRef === "string" ? computed.legalRef : null,
              computed,
            };
          });
        const tax = obligations.reduce((sum, row) => sum + row.amountDue, 0);
        const paid = obligations.reduce((sum, row) => (row.status === "paid" ? sum + row.amountDue : sum), 0);
        return {
          month,
          label: `${name} ${year}`,
          hasActivity: net !== 0 || expenses !== 0 || obligations.length > 0,
          sales: { net, vat, gross: net + vat, cogs, orders },
          expenses,
          profit,
          margin: pct(profit, net),
          obligations,
          totals: { tax, paid, pending: tax - paid },
        };
      });

      const sum = (pick: (row: (typeof months)[number]) => number) => months.reduce((total, row) => total + pick(row), 0);
      const net = sum((row) => row.sales.net);
      const tax = sum((row) => row.totals.tax);
      const profit = sum((row) => row.profit);
      res.json({
        year,
        taxMode: profile.tax_mode,
        availableYears: [...new Set([currentYear, ...saleYears.map((row) => Number(row._id))])].sort((a, b) => b - a),
        months,
        summary: {
          net,
          vat: sum((row) => row.sales.vat),
          cogs: sum((row) => row.sales.cogs),
          expenses: sum((row) => row.expenses),
          tax,
          paid: sum((row) => row.totals.paid),
          pending: sum((row) => row.totals.pending),
          months: months.filter((row) => row.hasActivity).length,
          obligations: sum((row) => row.obligations.length),
          profit,
          margin: pct(profit, net),
          effectiveRate: pct(tax, net),
        },
      });
    }),
  );

  router.get(
    "/tax/reserve",
    handler(async (req, res) => {
      const { orgId, profile } = await orgProfile(req);
      const [series, obligations, rules] = await Promise.all([
        monthlySeries(db, orgId, 6),
        db.collection<ObligationRow>("tax_obligations").find({ org_id: orgId, status: { $ne: "paid" }, amount_due: { $gt: 0 } }),
        approvedRules(db),
      ]);
      res.json({ reserve: reservePlan(profile, series, obligations, rules), taxMode: profile.tax_mode });
    }),
  );

  router.post(
    "/tax/recompute",
    handler(async (req, res) => {
      requireRole(req, "accountant");
      const { orgId, profile } = await orgProfile(req);
      const month = monthOf(req.body?.month);
      const all = await refreshObligations(db, orgId, profile, taxMonthsAround(month));
      res.json({ obligations: all.filter((row) => row.due_date.startsWith(month)) });
    }),
  );

  router.patch(
    "/tax/obligations/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(z.object({ status: z.enum(["pending", "paid"]) }), req.body);
      const updated = await db
        .collection("tax_obligations")
        .updateOne(
          { id: req.params.id, org_id: auth.orgId },
          { $set: { status: body.status, paid_at: body.status === "paid" ? nowIso() : null } },
        );
      if (!updated) throw notFound("Öhdəlik tapılmadı");
      await audit(db, req, "tax.obligation.status", "tax_obligation", String(req.params.id), body);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/tax/upcoming",
    handler(async (req, res) => {
      const { orgId, profile } = await orgProfile(req);
      const today = todayIso();
      const all = await refreshObligations(db, orgId, profile, taxMonthsAround(today.slice(0, 7)));
      res.json({ upcoming: all.filter((row) => row.status !== "paid" && row.due_date >= today).slice(0, 12) });
    }),
  );

  // ---------------- Rules ----------------
  router.get(
    "/tax/rules",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      // Drafts stay invisible to companies until an expert approves them.
      const filter = auth.platformAdmin ? {} : { status: "approved" };
      res.json({ rules: await db.collection("tax_rules").find(filter, { sort: { code: 1, version: -1 } }) });
    }),
  );

  router.post(
    "/tax/rules",
    handler(async (req, res) => {
      const auth = requirePlatformAdmin(req);
      const body = parse(
        z.object({
          // The calculation itself is code; a version changes its rate, dates and legal basis.
          code: z.string().refine((code) => DEFAULT_RULES.some((rule) => rule.code === code), "Belə qayda kodu yoxdur"),
          rate: z.number().min(0).max(100),
          dueDay: z.number().int().min(1).max(31),
          legalRef: z.string().trim().min(3, "Hüquqi əsası göstərin").max(200),
          sourceNote: z.string().trim().max(500).default(""),
          notes: z.string().trim().max(500).default(""),
          effectiveFrom: z.string().refine(isValidIso, "Tarix düzgün deyil").optional(),
        }),
        req.body,
      );
      const base = DEFAULT_RULES.find((rule) => rule.code === body.code)!;
      const latest = await db.collection<{ version: number }>("tax_rules").findOne({ code: body.code }, { sort: { version: -1 } });
      const version = (latest?.version ?? 0) + 1;
      const id = randomUUID();
      await db.collection("tax_rules").insertOne({
        id,
        code: base.code,
        name: base.name,
        tax_mode: base.taxMode,
        period: base.period,
        rate: body.rate,
        due_day: body.dueDay,
        due_month: base.dueMonth,
        legal_ref: body.legalRef,
        source_note: body.sourceNote,
        notes: body.notes,
        version,
        status: "pending",
        effective_from: body.effectiveFrom ?? todayIso(),
        created_by: auth.userId,
        created_at: nowIso(),
      });
      await audit(db, req, "tax.rule.create", "tax_rule", id, { code: base.code, version });
      res.status(201).json({ id, version, status: "pending" });
    }),
  );

  router.post(
    "/tax/rules/:id/approve",
    handler(async (req, res) => {
      const auth = requirePlatformAdmin(req);
      const id = String(req.params.id);
      const updated = await db
        .collection("tax_rules")
        .updateOne({ id }, { $set: { status: "approved", approved_by: auth.userId, approved_at: nowIso() } });
      if (!updated) throw notFound("Qayda tapılmadı");
      invalidateTaxRules();
      await audit(db, req, "tax.rule.approve", "tax_rule", id);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/tax/modes",
    handler(async (_req, res) => {
      const modes = await db
        .collection("tax_modes")
        .find({}, { sort: { sort_order: 1 }, projection: { value: 1, label: 1 } });
      res.setHeader("cache-control", "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400");
      res.json({ modes: modes.length ? modes : DEFAULT_TAX_MODES });
    }),
  );

  return router;
}

export async function seedTaxRules(db: Db): Promise<void> {
  const rules = db.collection("tax_rules");
  await Promise.all(
    DEFAULT_RULES.map(async (rule) => {
      if (await rules.findOne({ code: rule.code, version: 1 })) return;
      await rules.insertIfMissing({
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
    }),
  );
}

export async function seedTaxModes(db: Db): Promise<void> {
  await db.collection("tax_modes").bulkWrite(
    DEFAULT_TAX_MODES.map((mode, index) => ({
      updateOne: { filter: { value: mode.value }, update: { $setOnInsert: { ...mode, sort_order: index } }, upsert: true },
    })),
  );
}
