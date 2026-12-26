export type CashFlowPeriod = "daily" | "weekly" | "monthly";
export type CashFlowEntry = {
  id: string;
  title: string;
  amount: number;
  direction: "in" | "out";
  category: string;
  date: string;
  note: string;
  recurring: boolean;
};

function dayStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function parseLocalDate(value: string) {
  return new Date(`${value}T12:00:00`);
}

/**
 * An amount in whole cents, rounded half away from zero. Shifting the decimal
 * point through the number's own decimal text ("1.005" -> "100.5") rather
 * than multiplying by 100 keeps values like 1.005 from landing on 100.4999…
 * and rounding the wrong way.
 */
export function toCents(value: number): number {
  if (!Number.isFinite(value)) return NaN;
  const sign = value < 0 ? -1 : 1;
  const text = String(Math.abs(value));
  const shifted = text.includes("e") ? Math.abs(value) * 100 : Number(`${text}e2`);
  return sign * Math.round(shifted);
}

/** Two decimal places, half away from zero, applied at every boundary. */
export function roundMoney(value: number) {
  return toCents(value) / 100;
}

/** Adds amounts in whole cents, so 0.1 + 0.2 is exactly 0.3 and the order of
 * the list never changes the total. */
export function sumMoney(values: number[]) {
  return values.reduce((cents, value) => cents + toCents(value), 0) / 100;
}

/** A spreadsheet treats a cell starting with = + - @ (or a tab/return) as a
 * formula. Text fields from the journal are prefixed with ' so an exported
 * title can never run as one. */
function spreadsheetSafe(text: string) {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** Formats an amount with exactly two decimals and the user's own currency
 * code (or none). Uses the locale's grouping, never its currency symbol
 * table, so an unknown or empty code is fine. */
export function formatMoney(value: number, currency: string) {
  const number = roundMoney(value).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const code = currency.trim().toUpperCase();
  return code ? `${code} ${number}` : number;
}

/** Plain-language description of what a period contains. */
export function periodWindowDescription(
  period: CashFlowPeriod,
  reference = new Date()
) {
  const ref = dayStart(reference);
  const fmt = (date: Date) =>
    date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  if (period === "daily") return `today, ${fmt(ref)}`;
  if (period === "weekly") {
    const start = new Date(ref);
    start.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return `Monday ${fmt(start)} to Sunday ${fmt(end)}`;
  }
  return `the calendar month of ${ref.toLocaleDateString(undefined, { month: "long", year: "numeric" })}`;
}

export function cashFlowCsv(entries: CashFlowEntry[], currency: string) {
  const escape = (value: string | number | boolean) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = [
    "date",
    "direction",
    "title",
    "amount",
    "currency",
    "category",
    "recurring",
    "note",
  ];
  const rows = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .map(entry =>
      [
        entry.date,
        entry.direction,
        spreadsheetSafe(entry.title),
        roundMoney(entry.amount).toFixed(2),
        spreadsheetSafe(currency.trim().toUpperCase()),
        spreadsheetSafe(entry.category),
        entry.recurring ? "yes" : "no",
        spreadsheetSafe(entry.note),
      ]
        .map(escape)
        .join(",")
    );
  return [header.join(","), ...rows].join("\n");
}

export function periodLabel(period: CashFlowPeriod) {
  return period === "daily"
    ? "Today"
    : period === "weekly"
      ? "This week"
      : "This month";
}

export function entriesForPeriod(
  entries: CashFlowEntry[],
  period: CashFlowPeriod,
  reference = new Date()
): CashFlowEntry[] {
  const ref = dayStart(reference);
  return entries.filter(entry => {
    const date = parseLocalDate(entry.date);
    if (period === "daily") return dayStart(date).getTime() === ref.getTime();
    if (period === "weekly") {
      const start = new Date(ref);
      start.setDate(ref.getDate() - ((ref.getDay() + 6) % 7));
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      return date >= start && date < end;
    }
    return (
      date.getFullYear() === ref.getFullYear() &&
      date.getMonth() === ref.getMonth()
    );
  });
}

export function cashFlowSummary(
  openingAmount: number,
  entries: CashFlowEntry[]
) {
  const moneyIn = sumMoney(entries.filter(entry => entry.direction === "in").map(entry => entry.amount));
  const moneyOut = sumMoney(entries.filter(entry => entry.direction === "out").map(entry => entry.amount));
  return {
    openingAmount: roundMoney(openingAmount),
    moneyIn,
    moneyOut,
    currentBalance: sumMoney([openingAmount, moneyIn, -moneyOut]),
  };
}

export function cashOutByCategory(entries: CashFlowEntry[]) {
  const cents = new Map<string, number>();
  entries
    .filter(entry => entry.direction === "out")
    .forEach(entry =>
      cents.set(entry.category, (cents.get(entry.category) || 0) + toCents(entry.amount))
    );
  return Array.from(cents.entries())
    .map(([category, total]) => ({ category, amount: total / 100 }))
    .sort((a, b) => b.amount - a.amount);
}

export function runningBalanceSeries(
  openingAmount: number,
  entries: CashFlowEntry[]
) {
  let cents = toCents(openingAmount);
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .map(entry => {
      cents += entry.direction === "in" ? toCents(entry.amount) : -toCents(entry.amount);
      return { id: entry.id, date: entry.date, balance: cents / 100 };
    });
}
