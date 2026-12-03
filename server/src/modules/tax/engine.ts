/**
 * Tax engine for the Republic of Azerbaijan (2026 rules).
 *
 * Every figure is computed deterministically in code from the organisation's
 * own data — the language model is never allowed to invent tax numbers.
 * Rules are versioned rows in `tax_rules` and only approved versions are used.
 */

import { percent, roundHalfUp } from "../../lib/money.js";
import { addDays, addMonths, monthRange, nextBusinessDay, quarterRange } from "../../lib/dates.js";

export type TaxMode = "vat" | "simplified" | "simplified_catering" | "profit";

export interface RuleDefinition {
  code: string;
  name: string;
  taxMode: TaxMode;
  period: "monthly" | "quarterly" | "annual";
  rate: number;
  dueDay: number;
  dueMonth: number | null;
  legalRef: string;
  sourceNote: string;
  notes: string;
}

export const DEFAULT_RULES: RuleDefinition[] = [
  {
    code: "VAT_MONTHLY",
    name: "ƏDV bəyannaməsi və ödənişi",
    taxMode: "vat",
    period: "monthly",
    rate: 18,
    dueDay: 20,
    dueMonth: null,
    legalRef: "Vergi Məcəlləsi m. 173.1, 177-178",
    sourceNote: "ƏDV dərəcəsi 18%; bəyannamə və ödəniş hesabat ayından sonrakı ayın 20-dək.",
    notes: "Hesablama yalnız çıxış ƏDV-ni göstərir; giriş ƏDV-nin əvəzləşdirilməsi mühasib tərəfindən aparılır.",
  },
  {
    code: "SIMPLIFIED_QUARTERLY",
    name: "Sadələşdirilmiş vergi (rüblük)",
    taxMode: "simplified",
    period: "quarterly",
    rate: 2,
    dueDay: 20,
    dueMonth: null,
    legalRef: "Vergi Məcəlləsi m. 218.1.1, 220.1",
    sourceNote: "Dövriyyədən 2%; rüblük bəyannamə hesabat dövründən sonrakı ayın 20-dək.",
    notes: "Ticarət və iaşə fəaliyyəti üçün 8% dərəcə tətbiq oluna bilər.",
  },
  {
    code: "SIMPLIFIED_CATERING_QUARTERLY",
    name: "Sadələşdirilmiş vergi — iaşə (rüblük)",
    taxMode: "simplified_catering",
    period: "quarterly",
    rate: 8,
    dueDay: 20,
    dueMonth: null,
    legalRef: "Vergi Məcəlləsi m. 218.1.2, 220.1-1",
    sourceNote: "İaşə üzrə 8%; nağdsız POS ödənişləri üzrə 6% (2026-2028).",
    notes: "Nağdsız POS dövriyyəsi üçün 6% dərəcə tətbiq edilə bilər.",
  },
  {
    code: "PROFIT_QUARTERLY_ADVANCE",
    name: "Mənfəət vergisi üzrə rüblük avans",
    taxMode: "profit",
    period: "quarterly",
    rate: 20,
    dueDay: 15,
    dueMonth: null,
    legalRef: "Vergi Məcəlləsi m. 105.1, 151",
    sourceNote: "Mənfəət vergisi 20%; rüblük avans hesabat rübündən sonrakı ayın 15-dək.",
    notes: "Avans rüblük faktiki maliyyə nəticəsi əsasında təxmin edilir.",
  },
  {
    code: "PROFIT_ANNUAL",
    name: "Mənfəət vergisi — illik bəyannamə",
    taxMode: "profit",
    period: "annual",
    rate: 20,
    dueDay: 31,
    dueMonth: 3,
    legalRef: "Vergi Məcəlləsi m. 149.2, 152.1",
    sourceNote: "İllik bəyannamə və yekun hesablaşma növbəti ilin 31 martına qədər.",
    notes: "İllik nəticə rüblük avanslarla əvəzləşdirilir.",
  },
  {
    code: "PAYROLL_MONTHLY",
    name: "Əməkhaqqı vergi və ödənişləri",
    taxMode: "vat",
    period: "monthly",
    rate: 0,
    dueDay: 15,
    dueMonth: null,
    legalRef: "VM m. 101.1-1.1; Sosial sığorta qanunu m. 14.4; İşsizlik və tibbi sığorta qanunları",
    sourceNote:
      "Gəlir vergisi 3%/10%/14%, sosial sığorta 3%+22%/15%/11%, işsizlik 0,5%+0,5%, tibbi sığorta 2%/0,5%.",
    notes: "Hesablama orta əməkhaqqı üzrə aparılır; dəqiq hesablaşma üçün işçi səviyyəsində data lazımdır.",
  },
];

export interface SalesRow {
  amount: number;
  vat_amount: number;
  vat_rate: number;
  status: string;
  occurred_on: string;
}

export interface ObligationDraft {
  ruleCode: string;
  title: string;
  periodLabel: string;
  periodStart: string;
  dueDate: string;
  amountDue: number;
  computed: Record<string, unknown>;
}

export interface PayrollBreakdown {
  perEmployee: {
    gross: number;
    incomeTax: number;
    socialEmployee: number;
    socialEmployer: number;
    unemployment: number;
    health: number;
  };
  total: number;
  employees: number;
}

/**
 * Monthly salary taxes for the private non-oil sector (2026).
 * Progressive bands per Tax Code art. 101.1-1.1 and the social/health insurance laws.
 */
export function payrollForSalary(grossMonthlyQepik: number): PayrollBreakdown["perEmployee"] {
  const g = roundHalfUp(grossMonthlyQepik);
  const adv = (value: number) => Math.max(0, value);

  // Income tax: 3% up to 2,500; then 10% up to 8,000; then 14%.
  let incomeTax: number;
  if (g <= 250000) incomeTax = percent(g, 3);
  else if (g <= 800000) incomeTax = 7500 + percent(g - 250000, 10);
  else incomeTax = 62500 + percent(g - 800000, 14);

  // 200 AZN monthly exemption at the main workplace when salary is at most 2,500 AZN.
  const exemption = g <= 250000 ? Math.min(incomeTax, 20000) : 0;
  incomeTax = adv(incomeTax - exemption);

  // Employee social insurance: 3% up to 200 AZN, 10% above.
  const socialEmployee = g <= 20000 ? percent(g, 3) : 600 + percent(g - 20000, 10);
  // Employer social insurance: 22% up to 200; 15% for 200-8,000; 11% above 8,000.
  const socialEmployer =
    g <= 20000 ? percent(g, 22) : g <= 800000 ? 4400 + percent(g - 20000, 15) : 121400 + percent(g - 800000, 11);

  const unemployment = percent(g, 0.5);
  const health = g <= 250000 ? percent(g, 2) : 5000 + percent(g - 250000, 0.5);

  return {
    gross: g,
    incomeTax,
    socialEmployee,
    socialEmployer,
    unemployment,
    health,
  };
}

export function payrollTotal(grossMonthlyQepik: number, employees: number): PayrollBreakdown {
  const per = payrollForSalary(employees > 0 ? Math.round(grossMonthlyQepik / employees) : grossMonthlyQepik);
  const count = Math.max(employees, 1);
  const total =
    (per.incomeTax + per.socialEmployee + per.socialEmployer + per.unemployment + per.health) * count;
  return { perEmployee: per, total, employees: count };
}

export interface ProfileLike {
  tax_mode: string;
  is_vat_payer: number;
  monthly_payroll: number;
  employees_count: number;
}

export function activeRulesFor(mode: string): RuleDefinition[] {
  return DEFAULT_RULES.filter((rule) => {
    if (rule.code === "PAYROLL_MONTHLY") return true;
    if (rule.code === "VAT_MONTHLY") return mode === "vat";
    if (rule.code === "PROFIT_ANNUAL" || rule.code === "PROFIT_QUARTERLY_ADVANCE") return mode === "profit";
    if (rule.code === "SIMPLIFIED_QUARTERLY") return mode === "simplified";
    if (rule.code === "SIMPLIFIED_CATERING_QUARTERLY") return mode === "simplified_catering";
    return false;
  });
}

export function isCancelled(status: string): boolean {
  return status === "cancelled" || status === "ləğv";
}

export function sumSales(sales: SalesRow[]): { net: number; vat: number; gross: number } {
  let net = 0;
  let vat = 0;
  for (const sale of sales) {
    if (isCancelled(sale.status)) continue;
    net += sale.amount;
    vat += sale.vat_amount;
  }
  return { net, vat, gross: net + vat };
}

/** Last day of the month after `iso`, then moved to the next business day. */
function monthlyDue(iso: string, dueDay: number): string {
  const next = addMonths(iso, 1);
  return nextBusinessDay(next.slice(0, 8) + `${dueDay}`.padStart(2, "0"));
}

function quarterlyDue(quarterEnd: string, dueDay: number): string {
  const next = addMonths(quarterEnd, 1);
  return nextBusinessDay(next.slice(0, 8) + `${dueDay}`.padStart(2, "0"));
}

/**
 * Build the obligations for one month: monthly taxes of that month plus any
 * quarterly/annual obligation whose period closes inside it.
 */
export function buildObligations(
  profile: ProfileLike,
  sales: SalesRow[],
  expensesTotal: number,
  isoMonth: string,
): ObligationDraft[] {
  const drafts: ObligationDraft[] = [];
  const { start, end } = monthRange(Number(isoMonth.slice(0, 4)), Number(isoMonth.slice(5, 7)));
  const monthSales = sales.filter((s) => s.occurred_on >= start && s.occurred_on <= end);
  const periodsLabel = `${start} – ${end}`;

  const rules = activeRulesFor(profile.tax_mode);

  for (const rule of rules) {
    if (rule.code === "VAT_MONTHLY") {
      const totals = sumSales(monthSales);
      drafts.push({
        ruleCode: rule.code,
        title: rule.name,
        periodLabel: `${periodsLabel} (aylıq)`,
        periodStart: start,
        dueDate: monthlyDue(start, rule.dueDay),
        amountDue: totals.vat,
        computed: {
          rate: rule.rate,
          netSales: totals.net,
          outputVat: totals.vat,
          note: "Giriş ƏDV-nin əvəzləşdirilməsi bu məbləğə daxil deyil.",
          legalRef: rule.legalRef,
        },
      });
    }

    if (rule.code === "SIMPLIFIED_QUARTERLY" || rule.code === "SIMPLIFIED_CATERING_QUARTERLY") {
      const quarter = Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1;
      const range = quarterRange(Number(start.slice(0, 4)), quarter);
      const inQuarter = sales.filter((s) => s.occurred_on >= range.start && s.occurred_on <= range.end);
      const totals = sumSales(inQuarter);
      drafts.push({
        ruleCode: rule.code,
        title: rule.name,
        periodLabel: `${range.start} – ${range.end} (${quarter}-ci rüb)`,
        periodStart: range.start,
        dueDate: quarterlyDue(range.end, rule.dueDay),
        amountDue: percent(totals.net, rule.rate),
        computed: {
          rate: rule.rate,
          turnover: totals.net,
          legalRef: rule.legalRef,
        },
      });
    }

    if (rule.code === "PROFIT_QUARTERLY_ADVANCE") {
      const quarter = Math.floor((Number(start.slice(5, 7)) - 1) / 3) + 1;
      const range = quarterRange(Number(start.slice(0, 4)), quarter);
      const inQuarter = sales.filter((s) => s.occurred_on >= range.start && s.occurred_on <= range.end);
      const totals = sumSales(inQuarter);
      const payroll = payrollTotal(profile.monthly_payroll, profile.employees_count).total * 3;
      const profit = Math.max(0, totals.net - expensesTotal - payroll);
      drafts.push({
        ruleCode: rule.code,
        title: rule.name,
        periodLabel: `${range.start} – ${range.end} (${quarter}-ci rüb)`,
        periodStart: range.start,
        dueDate: quarterlyDue(range.end, rule.dueDay),
        amountDue: percent(profit, rule.rate),
        computed: {
          rate: rule.rate,
          revenue: totals.net,
          expenses: expensesTotal,
          payrollEstimate: payroll,
          taxableProfit: profit,
          legalRef: rule.legalRef,
          note: "Avans faktiki rüblük maliyyə nəticəsi əsasında təxmin edilir.",
        },
      });
    }

    if (rule.code === "PROFIT_ANNUAL" && start.slice(5, 7) === "12") {
      const year = start.slice(0, 4);
      const inYear = sales.filter((s) => s.occurred_on.startsWith(year));
      const totals = sumSales(inYear);
      const payroll = payrollTotal(profile.monthly_payroll, profile.employees_count).total * 12;
      const profit = Math.max(0, totals.net - expensesTotal * 12 - payroll);
      drafts.push({
        ruleCode: rule.code,
        title: rule.name,
        periodLabel: `${year} (illik)`,
        periodStart: `${year}-01-01`,
        dueDate: nextBusinessDay(`${Number(year) + 1}-03-31`),
        amountDue: percent(profit, rule.rate),
        computed: {
          rate: rule.rate,
          revenue: totals.net,
          taxableProfit: profit,
          legalRef: rule.legalRef,
        },
      });
    }

    if (rule.code === "PAYROLL_MONTHLY" && profile.monthly_payroll > 0) {
      const payroll = payrollTotal(profile.monthly_payroll, profile.employees_count);
      drafts.push({
        ruleCode: rule.code,
        title: rule.name,
        periodLabel: `${periodsLabel} (aylıq)`,
        periodStart: start,
        dueDate: monthlyDue(start, rule.dueDay),
        amountDue: payroll.total,
        computed: {
          employees: payroll.employees,
          gross: profile.monthly_payroll,
          breakdown: payroll.perEmployee,
          legalRef: rule.legalRef,
          note: "Orta əməkhaqqı üzrə hesablanmış təxmin; dəqiq hesablaşma işçi səviyyəsində aparılır.",
        },
      });
    }
  }

  return drafts.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export interface ReservePlan {
  months: { month: string; turnover: number; expectedTax: number }[];
  recommendedReserve: number;
  basis: string;
  nextDueDate: string | null;
  nextDueAmount: number;
}

/**
 * "Untouchable tax reserve": expected tax on the next two months of turnover,
 * estimated from the average of the last three months, plus a 10% safety margin.
 */
export function reservePlan(
  profile: ProfileLike,
  monthlyTurnover: { month: string; net: number; vat: number }[],
  obligations: { due_date: string; amount_due: number }[],
): ReservePlan {
  const recent = monthlyTurnover.slice(-3);
  const avgNet = recent.length ? Math.round(recent.reduce((sum, m) => sum + m.net, 0) / recent.length) : 0;
  const avgVat = recent.length ? Math.round(recent.reduce((sum, m) => sum + m.vat, 0) / recent.length) : 0;

  const effectiveRate =
    profile.tax_mode === "vat"
      ? 0
      : profile.tax_mode === "simplified_catering"
        ? 8
        : profile.tax_mode === "simplified"
          ? 2
          : 20;

  const payroll = payrollTotal(profile.monthly_payroll, profile.employees_count).total;

  const months = [1, 2].map((offset) => ({
    month: offset === 1 ? "Növbəti ay" : "Sonrakı ay",
    turnover: avgNet,
    expectedTax:
      profile.tax_mode === "vat" ? avgVat + payroll : percent(avgNet, effectiveRate) + payroll,
  }));

  const base = months.reduce((sum, m) => sum + m.expectedTax, 0);
  const recommendedReserve = roundHalfUp(base * 1.1);

  const upcoming = obligations
    .filter((o) => o.due_date >= new Date().toISOString().slice(0, 10))
    .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];

  return {
    months,
    recommendedReserve,
    basis:
      profile.tax_mode === "vat"
        ? "Son 3 ayın orta çıxış ƏDV-si + əməkhaqqı ödənişləri, 10% ehtiyat marjası ilə."
        : `Son 3 ayın orta dövriyyəsi × ${effectiveRate}% + əməkhaqqı ödənişləri, 10% ehtiyat marjası ilə.`,
    nextDueDate: upcoming?.due_date ?? null,
    nextDueAmount: upcoming?.amount_due ?? 0,
  };
}

export { percent, roundHalfUp, addDays };
