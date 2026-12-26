// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useMemo, useState } from "react";
import { HeartPulse, Plus } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { cashFlowCsv, cashFlowSummary, cashOutByCategory, entriesForPeriod, formatMoney, periodLabel, periodWindowDescription, roundMoney, runningBalanceSeries, sumMoney, type CashFlowEntry, type CashFlowPeriod } from "../../lib/financeTracker";
import { JournalActions, useSeeMore } from "./shared";


import { FinanceExtras } from "./FinanceExtras";
export function FinanceCashflowPage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (label: string) => void;
}) {
  const [period, setPeriod] = useState<CashFlowPeriod>("weekly");
  const [openings, setOpenings] = useState<Record<CashFlowPeriod, string>>({
    daily: "",
    weekly: "",
    monthly: "",
  });
  const [entries, setEntries] = useState<CashFlowEntry[]>([]);
  const [lastEntries, setLastEntries] = useState<CashFlowEntry[] | null>(null);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [savingIntent, setSavingIntent] = useState("");
  const [currency, setCurrency] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const auth = useAuth();
  const [draft, setDraft] = useState({
    title: "",
    amount: "",
    direction: "out" as CashFlowEntry["direction"],
    category: "Everyday",
    customCategory: "",
    date: sleepDateInputValue(new Date()),
    note: "",
    recurring: false,
  });
  useMongoJournalScope({
    scope: "finances",
    payload: {
      period,
      openings,
      entries,
      customCategories,
      savingIntent,
      currency,
    },
    hydrate: payload => {
      if (
        payload.period === "daily" ||
        payload.period === "weekly" ||
        payload.period === "monthly"
      )
        setPeriod(payload.period);
      if (payload.openings && typeof payload.openings === "object")
        setOpenings(payload.openings as Record<CashFlowPeriod, string>);
      if (Array.isArray(payload.entries))
        setEntries(payload.entries as CashFlowEntry[]);
      if (Array.isArray(payload.customCategories))
        setCustomCategories(payload.customCategories as string[]);
      if (typeof payload.savingIntent === "string")
        setSavingIntent(payload.savingIntent);
      if (typeof payload.currency === "string") setCurrency(payload.currency);
    },
  });
  const money = (value: number) => formatMoney(value, currency);
  function removeEntry(entry: CashFlowEntry) {
    setLastEntries(entries);
    setEntries(current => current.filter(item => item.id !== entry.id));
    if (editingId === entry.id) resetDraft();
    toast(`Removed ${entry.title} · ${money(entry.amount)}`);
  }
  function removeCustomCategory(name: string) {
    const inUse = entries.filter(entry => entry.category === name).length;
    setCustomCategories(current => current.filter(item => item !== name));
    toast(
      inUse
        ? `“${name}” removed from the list; ${inUse} record${inUse === 1 ? " keeps" : "s keep"} that label`
        : `“${name}” removed`
    );
  }
  function downloadCsv() {
    const csv = cashFlowCsv(entries, currency);
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" })
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cash-flow-export.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    toast(`${entries.length} record${entries.length === 1 ? "" : "s"} exported as CSV`);
  }
  const categories = [
    "Everyday",
    "Food",
    "Transport",
    "Learning",
    "Home",
    "Joy",
    "Health",
    "Income",
    ...customCategories,
  ];
  const periodEntries = useMemo(
    () => entriesForPeriod(entries, period),
    [entries, period]
  );
  // A negative opening is a real state (an overdraft, a debt); clamping it
  // to zero would silently change the user's number.
  const openingAmount = roundMoney(Number(openings[period]) || 0);
  const summary = useMemo(
    () => cashFlowSummary(openingAmount, periodEntries),
    [openingAmount, periodEntries]
  );
  const categoryTotals = useMemo(
    () => cashOutByCategory(periodEntries),
    [periodEntries]
  );
  const runningBalance = useMemo(
    () => runningBalanceSeries(openingAmount, periodEntries),
    [openingAmount, periodEntries]
  );
  const graphRange = Math.max(
    1,
    ...runningBalance.map(point => Math.abs(point.balance)),
    Math.abs(openingAmount)
  );
  function resetDraft() {
    setEditingId(null);
    setDraft({
      title: "",
      amount: "",
      direction: "out",
      category: "Everyday",
      customCategory: "",
      date: sleepDateInputValue(new Date()),
      note: "",
      recurring: false,
    });
  }
  function saveEntry(event: React.FormEvent) {
    event.preventDefault();
    // Accept "1,250.50" and "1 250,50"-style input; store to the cent.
    const amount = roundMoney(
      Number(draft.amount.replace(/\s/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", "."))
    );
    const category =
      draft.category === "Custom"
        ? draft.customCategory.trim()
        : draft.category;
    // Say why nothing was saved; what was typed stays in the form.
    const problem = !draft.title.trim()
      ? "Add what the money was for."
      : !Number.isFinite(amount) || amount <= 0
        ? "Enter an amount above zero, like 25 or 1,250.50."
        : amount > 1_000_000_000_000
          ? "That amount is too large to keep accurately."
          : !category
            ? "Name the custom category."
            : !draft.date
              ? "Choose a date."
              : "";
    setFormError(problem);
    if (problem) return;
    if (draft.category === "Custom" && !customCategories.includes(category))
      setCustomCategories(current => [...current, category]);
    const entry: CashFlowEntry = {
      id: editingId || `${Date.now()}-cashflow`,
      title: draft.title.trim(),
      amount,
      direction: draft.direction,
      category,
      date: draft.date,
      note: draft.note.trim(),
      recurring: draft.recurring,
    };
    setEntries(current =>
      editingId
        ? current.map(item => (item.id === editingId ? entry : item))
        : [entry, ...current]
    );
    if (!editingId)
      onRecord(
        `${entry.direction === "in" ? "Money in" : "Money out"} · ${entry.title}`
      );
    toast(
      `${editingId ? "Updated" : "Saved"} ${entry.direction === "in" ? "+" : "−"}${money(entry.amount)} · ${entry.title}`
    );
    resetDraft();
  }
  function editEntry(entry: CashFlowEntry) {
    setEditingId(entry.id);
    setDraft({
      title: entry.title,
      amount: String(entry.amount),
      direction: entry.direction,
      category: categories.includes(entry.category) ? entry.category : "Custom",
      customCategory: categories.includes(entry.category) ? "" : entry.category,
      date: entry.date,
      note: entry.note,
      recurring: entry.recurring,
    });
  }
  const inEntries = useMemo(() => entries.filter(e => e.direction === "in"), [entries]);
  const outEntries = useMemo(() => entries.filter(e => e.direction === "out"), [entries]);
  const inTotal = sumMoney(inEntries.map(e => e.amount));
  const outTotal = sumMoney(outEntries.map(e => e.amount));
  const inList = useSeeMore(inEntries);
  const outList = useSeeMore(outEntries);
  function beginEdit(entry: CashFlowEntry) {
    editEntry(entry);
    window.setTimeout(() => {
      document
        .querySelector(".finance-entry-form")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }
  const chartPoints = runningBalance.length
    ? runningBalance
        .map(
          (point, index) =>
            `${runningBalance.length === 1 ? 50 : 6 + index * (88 / (runningBalance.length - 1))},${88 - ((point.balance + graphRange) / (graphRange * 2)) * 76}`
        )
        .join(" ")
    : "";
  return (
    <section
      className="journal-spread finances-spread glass-scope"
      aria-labelledby="finances-title"
    >
      <div className="spread-page finances-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · finances</p>
        <h2 id="finances-title">
          Know the flow
          <br />
          <em>without the pressure.</em>
        </h2>
        <p className="page-intro">
          A private local cash-flow journal for the amounts you choose to
          record. It does not connect to a bank, give financial advice, or make
          predictions.
        </p>
        <div className="finance-privacy">
          <HeartPulse size={15} />
          <span>Private entries · no bank connection · no advice</span>
        </div>
      </div>
      <div className="spread-page finances-workbench">
        <section className="finance-period-setup">
          <div>
            <span>Set this period</span>
            <b>{periodLabel(period)}</b>
          </div>
          <p>
            Choose a rhythm, then enter the amount you started this current
            period with. {periodLabel(period)} means{" "}
            {periodWindowDescription(period)}.
          </p>
          <label className="finance-currency">
            Currency label
            <input
              value={currency}
              onChange={event => setCurrency(event.target.value.slice(0, 5))}
              placeholder="e.g. KES, USD, £"
              aria-describedby="finance-currency-help"
            />
            <small id="finance-currency-help">
              Shown before every amount. Leave blank for plain numbers.
            </small>
          </label>
          <div className="finance-period-controls">
            <button
              type="button"
              className={cn(period === "daily" && "active")}
              onClick={() => setPeriod("daily")}
            >
              Daily
            </button>
            <button
              type="button"
              className={cn(period === "weekly" && "active")}
              onClick={() => setPeriod("weekly")}
            >
              Weekly
            </button>
            <button
              type="button"
              className={cn(period === "monthly" && "active")}
              onClick={() => setPeriod("monthly")}
            >
              Monthly
            </button>
            <label>
              Opening amount
              <input
                inputMode="decimal"
                value={openings[period]}
                onChange={event =>
                  setOpenings(current => ({
                    ...current,
                    [period]: event.target.value,
                  }))
                }
                placeholder="e.g. 100"
              />
            </label>
          </div>
        </section>
        <section className="finance-balance-summary">
          <article>
            <span>Opening</span>
            <b>{openings[period].trim() ? money(openingAmount) : "Not set"}</b>
          </article>
          <article className="in">
            <span>Money in</span>
            <b>{money(summary.moneyIn)}</b>
          </article>
          <article className="out">
            <span>Money out</span>
            <b>{money(summary.moneyOut)}</b>
          </article>
          <article className="balance">
            <span>Current balance</span>
            <b>
              {openings[period].trim()
                ? money(summary.currentBalance)
                : "Set opening amount"}
            </b>
          </article>
        </section>
        <p className="finance-formula" aria-live="polite">
          {openings[period].trim()
            ? `${money(openingAmount)} opening + ${money(summary.moneyIn)} in − ${money(summary.moneyOut)} out = ${money(summary.currentBalance)}, from ${periodEntries.length} record${periodEntries.length === 1 ? "" : "s"} dated ${periodWindowDescription(period)}.`
            : `Balance = opening + money in − money out. Enter an opening amount to see it; ${periodEntries.length} record${periodEntries.length === 1 ? "" : "s"} fall in this period.`}
        </p>
        <section className="finance-entry-form">
          <div>
            <span>{editingId ? "Edit local record" : "Record cash flow"}</span>
            {editingId ? (
              <button type="button" onClick={resetDraft}>
                Cancel edit
              </button>
            ) : (
              <b>Manual only</b>
            )}
          </div>
          <form onSubmit={saveEntry}>
            <div className="finance-direction">
              <button
                type="button"
                className={cn(draft.direction === "out" && "active out")}
                onClick={() =>
                  setDraft(current => ({
                    ...current,
                    direction: "out",
                    category:
                      current.category === "Income"
                        ? "Everyday"
                        : current.category,
                  }))
                }
              >
                Money out
              </button>
              <button
                type="button"
                className={cn(draft.direction === "in" && "active in")}
                onClick={() =>
                  setDraft(current => ({
                    ...current,
                    direction: "in",
                    category:
                      current.category === "Everyday"
                        ? "Income"
                        : current.category,
                  }))
                }
              >
                Money in
              </button>
            </div>
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              aria-label="What the money was for"
              placeholder={
                draft.direction === "out"
                  ? "e.g. Transport card"
                  : "e.g. Pay or cash added"
              }
            />
            <div className="finance-entry-core">
              <label>
                Amount
                <input
                  inputMode="decimal"
                  value={draft.amount}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      amount: event.target.value,
                    }))
                  }
                  placeholder="e.g. 25"
                />
              </label>
              <label>
                Category
                <select
                  value={draft.category}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      category: event.target.value,
                    }))
                  }
                >
                  {categories.map(category => (
                    <option key={category}>{category}</option>
                  ))}
                  <option>Custom</option>
                </select>
              </label>
              <label>
                Date
                <input
                  type="date"
                  value={draft.date}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      date: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
            {draft.category === "Custom" ? (
              <input
                value={draft.customCategory}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    customCategory: event.target.value,
                  }))
                }
                placeholder="Name a category — it’s added to the list"
              />
            ) : null}
            {customCategories.length > 0 && (
              <div className="finance-custom-categories">
                <span>Your categories</span>
                {customCategories.map(name => (
                  <button
                    type="button"
                    key={name}
                    onClick={() => removeCustomCategory(name)}
                    aria-label={`Remove category ${name} from the list`}
                    title="Remove from the list (records keep their label)"
                  >
                    {name} ×
                  </button>
                ))}
              </div>
            )}
            <input
              value={draft.note}
              onChange={event =>
                setDraft(current => ({ ...current, note: event.target.value }))
              }
              aria-label="Note"
              placeholder="Optional note"
            />
            <label className="finance-recurring">
              <input
                type="checkbox"
                checked={draft.recurring}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    recurring: event.target.checked,
                  }))
                }
              />{" "}
              Recurring item <small>a label only — not re-added for you</small>
            </label>
            {formError ? (
              <small className="finance-form-error" role="alert">
                {formError}
              </small>
            ) : null}
            <button type="submit">
              <Plus size={14} /> {editingId ? "Save changes" : "Add record"}
            </button>
          </form>
        </section>
        <FinanceExtras entries={entries} categories={categories} currency={currency} />
        <section className="finance-visuals">
          <div className="finance-chart-heading">
            <div>
              <span>Balance movement</span>
              <b>{periodLabel(period)}</b>
            </div>
            <small>
              Changes only reflect the local records in this period.
            </small>
          </div>
          {runningBalance.length ? (
            <svg
              viewBox="0 0 100 100"
              role="img"
              aria-label="Local running balance chart"
            >
              <line x1="4" x2="96" y1="88" y2="88" />
              <line x1="4" x2="96" y1="50" y2="50" />
              <polyline
                points={`4,${88 - ((openingAmount + graphRange) / (graphRange * 2)) * 76} ${chartPoints}`}
              />
            </svg>
          ) : (
            <p>Add a local record to draw this period’s balance movement.</p>
          )}
          <div className="finance-category-bars">
            <div>
              <span>Spending by category</span>
              <b>{categoryTotals.length} categories</b>
            </div>
            {categoryTotals.length ? (
              categoryTotals.map(item => (
                <article key={item.category}>
                  <p>
                    <b>{item.category}</b>
                    <small>{money(item.amount)}</small>
                  </p>
                  <i>
                    <em
                      style={{
                        width: `${(item.amount / categoryTotals[0].amount) * 100}%`,
                      }}
                    />
                  </i>
                </article>
              ))
            ) : (
              <small>
                Money-out categories will appear here when you add them.
              </small>
            )}
          </div>
        </section>
        <label className="finance-saving-intention">
          Saving intention{" "}
          <small>Optional and separate from this local balance</small>
          <input
            value={savingIntent}
            onChange={event => setSavingIntent(event.target.value)}
            placeholder="e.g. Put aside for a course or weekend trip"
          />
        </label>
        <section className="finance-ledger" aria-label="Money history">
          <div className="finance-ledger-head">
            <span>Money history</span>
            <b>{entries.length} saved</b>
            <span className="finance-ledger-tools">
              {lastEntries && (
                <button
                  type="button"
                  onClick={() => {
                    setEntries(lastEntries);
                    setLastEntries(null);
                  }}
                >
                  Undo remove
                </button>
              )}
              <button
                type="button"
                onClick={downloadCsv}
                disabled={entries.length === 0}
              >
                Export CSV
              </button>
            </span>
          </div>
          {entries.length ? (
            <div className="finance-ledger-split">
              {([
                ["in", "Money in", inList, inEntries, inTotal],
                ["out", "Money out", outList, outEntries, outTotal],
              ] as const).map(([dir, label, list, all, total]) => (
                <div key={dir} className={`finance-ledger-col is-${dir}`}>
                  <div className="finance-ledger-col-head">
                    <span>{label}</span>
                    <b>
                      {dir === "in" ? "+" : "−"}
                      {money(total)}
                    </b>
                    <small>
                      {all.length} record{all.length === 1 ? "" : "s"}, all time
                    </small>
                  </div>
                  {all.length ? (
                    <ul>
                      {list.visible.map(entry => (
                        <li
                          key={entry.id}
                          className={cn(editingId === entry.id && "is-editing")}
                        >
                          <p>
                            <b>{entry.title}</b>
                            <small>
                              {entry.category} ·{" "}
                              <time dateTime={entry.date}>
                                {new Date(`${entry.date}T12:00:00`).toLocaleDateString(
                                  undefined,
                                  { weekday: "short", day: "numeric", month: "short" }
                                )}
                              </time>
                              {entry.recurring ? " · recurring" : ""}
                            </small>
                            {entry.note ? <em>{entry.note}</em> : null}
                          </p>
                          <strong
                            aria-label={`${dir === "in" ? "plus" : "minus"} ${money(entry.amount)}`}
                          >
                            {dir === "in" ? "+" : "−"}
                            {money(entry.amount)}
                          </strong>
                          <div className="finance-ledger-actions">
                            <button type="button" onClick={() => beginEdit(entry)}>
                              Edit
                            </button>
                            <button
                              type="button"
                              className="finance-ledger-remove"
                              onClick={() => removeEntry(entry)}
                              aria-label={`Remove ${entry.title}, ${money(entry.amount)}`}
                            >
                              Remove
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <small className="finance-ledger-empty">
                      {dir === "in" ? "No money in recorded yet." : "No money out recorded yet."}
                    </small>
                  )}
                  {list.control}
                </div>
              ))}
            </div>
          ) : (
            <small>
              No money records yet. Add only amounts you want this journal to
              reflect.
            </small>
          )}
        </section>
      </div>
    </section>
  );
}
