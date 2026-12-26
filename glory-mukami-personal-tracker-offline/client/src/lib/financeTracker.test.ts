import { describe, expect, it } from "vitest";
import {
  cashFlowCsv,
  cashFlowSummary,
  cashOutByCategory,
  entriesForPeriod,
  formatMoney,
  periodWindowDescription,
  roundMoney,
  runningBalanceSeries,
  type CashFlowEntry,
} from "./financeTracker";

const entries: CashFlowEntry[] = [
  {
    id: "1",
    title: "Pay",
    amount: 100,
    direction: "in",
    category: "Income",
    date: "2026-08-26",
    note: "",
    recurring: false,
  },
  {
    id: "2",
    title: "Bus",
    amount: 10,
    direction: "out",
    category: "Transport",
    date: "2026-08-26",
    note: "",
    recurring: false,
  },
  {
    id: "3",
    title: "Lunch",
    amount: 15,
    direction: "out",
    category: "Food",
    date: "2026-08-25",
    note: "",
    recurring: false,
  },
];

describe("finance cash-flow helpers", () => {
  it("calculates a factual balance from opening, money in, and money out", () => {
    expect(cashFlowSummary(20, entries)).toEqual({
      openingAmount: 20,
      moneyIn: 100,
      moneyOut: 25,
      currentBalance: 95,
    });
  });

  it("filters the current period, groups money out, and creates a running balance", () => {
    expect(
      entriesForPeriod(entries, "daily", new Date(2026, 7, 26)).map(
        entry => entry.id
      )
    ).toEqual(["1", "2"]);
    expect(cashOutByCategory(entries)).toEqual([
      { category: "Food", amount: 15 },
      { category: "Transport", amount: 10 },
    ]);
    expect(
      runningBalanceSeries(20, entries).map(point => point.balance)
    ).toEqual([5, 105, 95]);
  });

  it("keeps money to two decimals so float noise never shows", () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(1.005)).toBe(1.01);
    expect(formatMoney(1234.5, "kes")).toBe("KES 1,234.50");
    expect(formatMoney(7, "")).toBe("7.00");
    const summary = cashFlowSummary(0.1, [
      { ...entries[0], amount: 0.2, direction: "in" },
    ]);
    expect(summary.currentBalance).toBe(0.3);
  });

  it("describes what a period window covers", () => {
    expect(periodWindowDescription("weekly", new Date(2026, 7, 26))).toMatch(
      /Monday 24 Aug|Monday Aug 24/
    );
    expect(periodWindowDescription("monthly", new Date(2026, 7, 26))).toMatch(
      /August 2026/
    );
  });

  it("exports a CSV with quoted fields and two-decimal amounts", () => {
    const csv = cashFlowCsv(
      [{ ...entries[0], title: 'Pay, "August"', note: "line\nbreak" }],
      "KES"
    );
    const [header, row] = csv.split("\n");
    expect(header).toBe(
      "date,direction,title,amount,currency,category,recurring,note"
    );
    expect(row).toContain('"Pay, ""August"""');
    expect(row).toContain(",100.00,KES,");
  });
});

describe("QA 26 Dec: money is exact to the cent", () => {
  it("rounds half away from zero, including values floats store just below the half", async () => {
    const { roundMoney, toCents } = await import("./financeTracker");
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(roundMoney(1.004)).toBe(1);
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(0)).toBe(0);
    expect(toCents(1e-7)).toBe(0);
    expect(Number.isNaN(toCents(Number.NaN))).toBe(true);
  });

  it("sums in cents: 0.1 + 0.2 is 0.3 and order never changes a total", async () => {
    const { sumMoney } = await import("./financeTracker");
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    // Property check over seeded pseudo-random lists of two-decimal amounts.
    let seed = 42;
    const next = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let run = 0; run < 200; run += 1) {
      const values = Array.from({ length: 1 + Math.floor(next() * 40) }, () => Math.round(next() * 1_000_000) / 100);
      const cents = values.reduce((total, value) => total + Math.round(value * 100), 0);
      const shuffled = [...values].sort(() => next() - 0.5);
      expect(sumMoney(values)).toBe(cents / 100);
      expect(sumMoney(shuffled)).toBe(sumMoney(values));
    }
  });

  it("keeps the summary, category totals and running balance free of float noise", async () => {
    const { cashFlowSummary, cashOutByCategory, runningBalanceSeries } = await import("./financeTracker");
    const entry = (id: string, amount: number, direction: "in" | "out", category = "Food") => ({
      id, title: id, amount, direction, category, date: `2027-01-0${id.length}`, note: "", recurring: false,
    });
    const entries = Array.from({ length: 10 }, (_, i) => entry(`e${i}`, 0.1, "out"));
    expect(cashFlowSummary(1, entries)).toEqual({ openingAmount: 1, moneyIn: 0, moneyOut: 1, currentBalance: 0 });
    expect(cashOutByCategory(entries)).toEqual([{ category: "Food", amount: 1 }]);
    expect(runningBalanceSeries(1, entries).at(-1)?.balance).toBe(0);
    // An entry that is not money out never changes the category totals.
    expect(cashOutByCategory([...entries, entry("pay", 500, "in")])).toEqual(cashOutByCategory(entries));
  });

  it("exports text that a spreadsheet cannot run as a formula", async () => {
    const { cashFlowCsv } = await import("./financeTracker");
    const csv = cashFlowCsv(
      [{ id: "1", title: "=HYPERLINK(\"x\")", amount: 5, direction: "out", category: "+cmd", date: "2027-01-01", note: "@sum", recurring: false }],
      "usd"
    );
    const row = csv.split("\n")[1];
    expect(row).toContain("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(row).toContain("'+cmd");
    expect(row).toContain("'@sum");
    expect(row).toContain("5.00,USD");
  });
});
