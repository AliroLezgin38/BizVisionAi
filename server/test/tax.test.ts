import { describe, expect, it } from "vitest";
import {
  buildObligations,
  payrollForSalary,
  reservePlan,
  sumSales,
  type SalesRow,
} from "../src/modules/tax/engine";
import { percent, splitVat, toQepik, formatQepik } from "../src/lib/money";
import { nextBusinessDay, quarterRange, monthRange } from "../src/lib/dates";

const vatProfile = {
  tax_mode: "vat",
  is_vat_payer: 1,
  monthly_payroll: 0,
  employees_count: 0,
};

function sale(amount: number, vatRate = 18, date = "2026-11-10"): SalesRow {
  return {
    amount,
    vat_amount: percent(amount, vatRate),
    vat_rate: vatRate,
    status: "paid",
    occurred_on: date,
  };
}

describe("money", () => {
  it("parses Azerbaijani decimal input", () => {
    expect(toQepik("1 250,50")).toBe(125050);
    expect(toQepik("1250.5")).toBe(125050);
    expect(toQepik(89)).toBe(8900);
  });

  it("formats qəpik", () => {
    expect(formatQepik(4825000, 2)).toBe("48,250.00");
    expect(formatQepik(-199999, 2)).toBe("-1,999.99");
  });

  it("splits VAT from a gross amount", () => {
    expect(splitVat(11800, 18)).toEqual({ net: 10000, vat: 1800 });
  });

  it("rounds percentages half-up", () => {
    expect(percent(10001, 18)).toBe(1800);
    expect(percent(250, 2)).toBe(5);
  });
});

describe("payroll (private non-oil sector, 2026)", () => {
  it("applies the 3% band with the 200 AZN exemption up to 2,500", () => {
    const result = payrollForSalary(150000); // 1,500 AZN
    expect(result.incomeTax).toBe(0); // 45 AZN tax fully covered by the 200 AZN exemption
    expect(result.socialEmployee).toBe(13600); // 3% of 200 + 10% of 1,300
    expect(result.socialEmployer).toBe(23900); // 22% of 200 + 15% of 1,300
    expect(result.unemployment).toBe(750);
    expect(result.health).toBe(3000);
  });

  it("uses the 10% band between 2,500 and 8,000", () => {
    const result = payrollForSalary(400000); // 4,000 AZN
    expect(result.incomeTax).toBe(22500); // 75 + 10% of 1,500
    expect(result.socialEmployer).toBe(61400); // 44 + 15% of 3,800
    expect(result.health).toBe(5750); // 2% of 2,500 + 0.5% of 1,500
  });

  it("uses the 14% band above 8,000", () => {
    const result = payrollForSalary(1000000); // 10,000 AZN
    expect(result.incomeTax).toBe(90500); // 625 + 14% of 2,000
    expect(result.socialEmployer).toBe(143400); // 1,214 + 11% of 2,000
  });
});

describe("VAT obligations", () => {
  it("sums output VAT for the month and uses the 20th as due date", () => {
    const sales = [sale(100000), sale(250000), sale(50000, 18, "2026-10-30")];
    expect(sumSales(sales).vat).toBe(72000);

    const [obligation] = buildObligations(vatProfile, sales, 0, "2026-11-01");
    expect(obligation.ruleCode).toBe("VAT_MONTHLY");
    expect(obligation.amountDue).toBe(63000); // 18% of the 350,000 qəpik sold in November
    expect(obligation.dueDate).toBe("2026-12-21"); // 20 Dec 2026 is a Sunday
  });

  it("excludes cancelled sales", () => {
    const sales = [{ ...sale(100000), status: "cancelled" }];
    expect(sumSales(sales).vat).toBe(0);
  });

  it("does not create VAT obligations for simplified taxpayers", () => {
    const drafts = buildObligations({ ...vatProfile, tax_mode: "simplified" }, [sale(100000)], 0, "2026-11-01");
    expect(drafts.some((d) => d.ruleCode === "VAT_MONTHLY")).toBe(false);
  });
});

describe("simplified tax", () => {
  it("charges 2% of quarterly turnover and is due on the 20th", () => {
    const sales = [sale(1000000, 0, "2026-11-05"), sale(500000, 0, "2026-10-05")];
    const drafts = buildObligations({ ...vatProfile, tax_mode: "simplified" }, sales, 0, "2026-11-01");
    const obligation = drafts.find((d) => d.ruleCode === "SIMPLIFIED_QUARTERLY");
    expect(obligation?.amountDue).toBe(30000); // 2% of 1,500,000 qəpik
    expect(obligation?.dueDate).toBe("2027-01-21"); // 20 January is a public holiday
  });

  it("charges 8% for catering", () => {
    const drafts = buildObligations(
      { ...vatProfile, tax_mode: "simplified_catering" },
      [sale(1000000, 0, "2026-11-05")],
      0,
      "2026-11-01",
    );
    const obligation = drafts.find((d) => d.ruleCode === "SIMPLIFIED_CATERING_QUARTERLY");
    expect(obligation?.amountDue).toBe(80000);
  });
});

describe("profit tax", () => {
  it("computes a quarterly advance at 20% of profit", () => {
    const drafts = buildObligations(
      { ...vatProfile, tax_mode: "profit" },
      [sale(1000000, 0, "2026-11-05")],
      200000,
      "2026-11-01",
    );
    const obligation = drafts.find((d) => d.ruleCode === "PROFIT_QUARTERLY_ADVANCE");
    expect(obligation?.amountDue).toBe(160000); // 20% of 800,000
    expect(obligation?.dueDate).toBe("2027-01-15");
  });
});

describe("payroll obligation", () => {
  it("is added when the profile declares payroll", () => {
    const drafts = buildObligations(
      { ...vatProfile, monthly_payroll: 1200000, employees_count: 3 },
      [],
      0,
      "2026-11-01",
    );
    const obligation = drafts.find((d) => d.ruleCode === "PAYROLL_MONTHLY");
    expect(obligation).toBeDefined();
    expect(obligation!.amountDue).toBeGreaterThan(0);
    expect(obligation!.dueDate).toBe("2026-12-15");
  });
});

describe("reserve planner", () => {
  it("recommends two months of expected tax plus a 10% margin", () => {
    const plan = reservePlan(vatProfile, [
      { month: "2026-09", net: 1000000, vat: 180000 },
      { month: "2026-10", net: 1000000, vat: 180000 },
      { month: "2026-11", net: 1000000, vat: 180000 },
    ], [{ due_date: "2026-12-20", amount_due: 180000 }]);
    expect(plan.recommendedReserve).toBe(396000);
    expect(plan.nextDueDate).toBe("2026-12-20");
  });
});

describe("dates", () => {
  it("moves deadlines off weekends and holidays", () => {
    expect(nextBusinessDay("2026-12-20")).toBe("2026-12-21");
    expect(nextBusinessDay("2026-03-20")).toBe("2026-03-25"); // Novruz holidays
  });

  it("builds quarter and month ranges", () => {
    expect(quarterRange(2026, 4)).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    expect(monthRange(2026, 2)).toEqual({ start: "2026-02-01", end: "2026-02-28" });
  });
});
