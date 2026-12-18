import { describe, expect, it } from "vitest";
import { parseNumber, toQepik } from "../src/lib/money";
import { computeSummary } from "../src/lib/store";
import { guessMapping, parseDateCell, parseSales, readSheet } from "../src/modules/imports/parse";
import { activeRulesFor, buildObligations, DEFAULT_RULES } from "../src/modules/tax/engine";
import { trendsFromTimeline } from "../src/modules/trends/serpapi";

describe("numbers typed by people", () => {
  it.each([
    ["1 250,50", 1250.5],
    ["1.250,50", 1250.5],
    ["1,250.50", 1250.5],
    ["1,250", 1250],
    ["12,5", 12.5],
    ["₼ 99", 99],
    ["-5", -5],
  ])("%s", (input, expected) => expect(parseNumber(input)).toBe(expected));

  it("rejects text", () => {
    expect(parseNumber("abc")).toBeNull();
    expect(toQepik("abc")).toBe(0);
  });
});

describe("import parsing", () => {
  it.each([
    ["05.03.2026", "2026-03-05"],
    ["5/3/2026", "2026-03-05"],
    ["2026-03-05", "2026-03-05"],
    ["2026-03-05T10:00:00Z", "2026-03-05"],
    [46086, "2026-03-05"],
    ["31.02.2026", null],
    ["sabah", null],
  ])("date %s", (input, expected) => expect(parseDateCell(input)).toBe(expected));

  it("recognises Azerbaijani headers", () => {
    expect(guessMapping("sales", ["TARİX", "Məhsulun adı", "Miqdarı", "ƏDV məbləği", "Müştəri"])).toEqual({
      date: 0, product: 1, qty: 2, vatAmount: 3, customer: 4,
    });
  });

  it("keeps decimal commas in semicolon files", async () => {
    const sheet = await readSheet(Buffer.from("\ufeffTarix;Məhsul;Miqdar;Məbləğ\n05.03.2026;\"Boya; ağ\";1,5;30,75\n"), "a.csv");
    const { records, errors } = parseSales(sheet, guessMapping("sales", sheet.headers), 18);
    expect(errors).toEqual([]);
    expect(records).toMatchObject([{ occurred_on: "2026-03-05", product_name: "Boya; ağ", qty: 1.5, amount: 3075, vat_amount: 554 }]);
  });

  it("uses the company's default VAT rate and reads VAT amounts as amounts", () => {
    const sheet = { headers: ["Tarix", "Məhsul", "Məbləğ", "ƏDV məbləği"], rows: [["05.03.2026", "A", 100, ""], ["05.03.2026", "A", 100, 18]] };
    const { records } = parseSales(sheet, guessMapping("sales", sheet.headers), 0);
    expect(records.map((r) => [r.vat_amount, r.vat_rate])).toEqual([[0, 0], [1800, 18]]);
  });
});

describe("profit and loss", () => {
  const rates = { simplified: 2, catering: 8, profit: 20 };
  it("keeps losses negative and untaxed", () => {
    const result = computeSummary({ revenue: 1000, vat: 180, cogs: 700, expenses: 500 }, "vat", rates);
    expect(result).toMatchObject({ grossProfit: 300, taxEstimate: 0, netProfit: -200, margin: -20 });
  });
  it("charges turnover tax even on a loss", () => {
    expect(computeSummary({ revenue: 1000, vat: 0, cogs: 700, expenses: 500 }, "simplified", rates).netProfit).toBe(-220);
  });
});

describe("profit tax periods", () => {
  const profile = { tax_mode: "profit", is_vat_payer: 0, monthly_payroll: 0, employees_count: 0 };
  const sale = (occurred_on: string, amount: number, cost = 0) => ({ occurred_on, amount, cost, vat_amount: 0, vat_rate: 0, status: "paid" });
  const expenses = [{ occurred_on: "2026-02-01", amount: 5000 }, { occurred_on: "2026-11-01", amount: 1000 }];

  it("deducts only the quarter's own expenses and the cost of goods", () => {
    const [advance] = buildObligations(profile, [sale("2026-11-05", 10000, 4000)], expenses, "2026-11-01");
    expect(advance.computed).toMatchObject({ expenses: 1000, costOfGoods: 4000, taxableProfit: 5000 });
    expect(advance.amountDue).toBe(1000);
  });

  it("uses the real yearly expenses for the annual return", () => {
    const annual = buildObligations(profile, [sale("2026-03-05", 20000)], expenses, "2026-12-01").find((d) => d.ruleCode === "PROFIT_ANNUAL");
    expect(annual?.amountDue).toBe(2800); // 20% of 20,000 − 6,000
  });
});

it("takes rates from the approved rule set", () => {
  const rules = DEFAULT_RULES.map((rule) => (rule.code === "SIMPLIFIED_QUARTERLY" ? { ...rule, rate: 4 } : rule));
  expect(activeRulesFor("simplified", rules).find((r) => r.code === "SIMPLIFIED_QUARTERLY")?.rate).toBe(4);
});

it("ignores keywords with almost no search volume", () => {
  const points = [0, 0, 0, 0, 0, 0.3].map((value) => ({ values: [{ extracted_value: value }] }));
  expect(trendsFromTimeline(["Makita"], points)).toEqual([]);
});

it("turns a Google Trends timeline into directions", () => {
  const points = [10, 10, 10, 10, 20, 20].map((up) => ({ values: [{ extracted_value: up }, { extracted_value: 30 - up }, { extracted_value: 0 }] }));
  expect(trendsFromTimeline(["Makita", "Total", "Heç"], points)).toMatchObject([
    { keyword: "Makita", direction: "up" },
    { keyword: "Total", direction: "down" },
  ]);
});
