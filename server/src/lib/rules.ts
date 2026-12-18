import type { Db } from "../db/client.js";
import { DEFAULT_RULES, type RuleDefinition, type TaxMode } from "../modules/tax/engine.js";
import { todayIso } from "./dates.js";

interface RuleRow {
  code: string;
  name: string;
  tax_mode: TaxMode;
  period: RuleDefinition["period"];
  rate: number;
  due_day: number;
  due_month: number | null;
  legal_ref: string;
  source_note: string;
  notes: string;
  version: number;
}

let cache: { rules: RuleDefinition[]; expires: number } | null = null;

export function invalidateTaxRules(): void {
  cache = null;
}

/**
 * Latest expert-approved version of every tax rule. An unapproved draft never
 * affects calculations; the built-in rule is used until a version is approved.
 */
export async function approvedRules(db: Db): Promise<RuleDefinition[]> {
  if (cache && cache.expires > Date.now()) return cache.rules;
  const rows = await db
    .collection<RuleRow>("tax_rules")
    .find({ status: "approved", effective_from: { $lte: todayIso() } }, { sort: { version: 1 } });
  const byCode = new Map(DEFAULT_RULES.map((rule) => [rule.code, rule]));
  for (const row of rows) {
    byCode.set(row.code, {
      code: row.code,
      name: row.name,
      taxMode: row.tax_mode,
      period: row.period,
      rate: row.rate,
      dueDay: row.due_day,
      dueMonth: row.due_month,
      legalRef: row.legal_ref,
      sourceNote: row.source_note,
      notes: row.notes,
    });
  }
  const rules = [...byCode.values()];
  cache = { rules, expires: Date.now() + 60_000 };
  return rules;
}

/** Headline rates used by estimates and comparisons. */
export function headlineRates(rules: RuleDefinition[]) {
  const rate = (code: string) => rules.find((rule) => rule.code === code)?.rate ?? 0;
  return {
    simplified: rate("SIMPLIFIED_QUARTERLY"),
    catering: rate("SIMPLIFIED_CATERING_QUARTERLY"),
    profit: rate("PROFIT_QUARTERLY_ADVANCE"),
  };
}
