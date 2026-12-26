// Additions to Finances: monthly category budgets, savings pots (optionally
// linked to a goal), recurring bills with their next date, and a 48-hour
// wait list for Purchases. The cash-flow entries themselves are only read.
import { useEffect, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useExtraScope } from "../../hooks/useExtraScope";
import { formatMoney, sumMoney, type CashFlowEntry } from "../../lib/financeTracker";
import { sleepDateInputValue } from "../../lib/sleepTracker";

export function useSavedScope<T>(scope: string): T | null {
  const auth = useAuth();
  try {
    const raw = window.localStorage.getItem(`glory-personal-tracker:${scope}:${auth.user?.id ?? "guest"}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

type Pot = { id: string; name: string; target: number; saved: number; goalId?: string };
const initial = { budgets: {} as Record<string, number>, pots: [] as Pot[] };

/* ----------------------------------------------------------- budgets */

type Extras = typeof initial;
type SetExtras = (u: (x: Extras) => Extras) => void;

/** Budgets and pots share one saved scope, so they are mounted together. */
export function FinanceExtras({ entries, categories, currency }: { entries: CashFlowEntry[]; categories: string[]; currency: string }) {
  const [extras, setExtras] = useExtraScope("finance-extras", initial);
  return (
    <>
      <CategoryBudgets entries={entries} categories={categories} currency={currency} extras={extras} setExtras={setExtras} />
      <SavingsPots currency={currency} extras={extras} setExtras={setExtras} />
      <RecurringBills entries={entries} currency={currency} />
    </>
  );
}

function CategoryBudgets({ entries, categories, currency, extras, setExtras }: { entries: CashFlowEntry[]; categories: string[]; currency: string; extras: Extras; setExtras: SetExtras }) {
  const month = sleepDateInputValue(new Date()).slice(0, 7);
  const spent = (c: string) => sumMoney(entries.filter(e => e.direction === "out" && e.category === c && e.date.startsWith(month)).map(e => e.amount));
  const list = categories.filter(c => c !== "Income");
  return (
    <section className="px-card" aria-label="Monthly budgets">
      <h3 className="px-title">This month's budgets</h3>
      <p>Set an amount for any category; leave it blank for no budget.</p>
      <ul className="px-list">
        {list.map(c => {
          const budget = extras.budgets[c];
          const used = spent(c);
          const share = budget ? Math.min(100, (used / budget) * 100) : 0;
          return (
            <li key={c} className="px-stack">
              <div className="px-row">
                <span>{c}</span>
                <span>
                  {formatMoney(used, currency)}
                  {budget ? ` of ${formatMoney(budget, currency)}` : ""}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  style={{ width: "6rem" }}
                  aria-label={`Budget for ${c}`}
                  placeholder="Budget"
                  value={budget ?? ""}
                  onChange={e => {
                    const v = e.target.value;
                    setExtras(x => {
                      const budgets = { ...x.budgets };
                      if (v === "" || Number(v) <= 0) delete budgets[c];
                      else budgets[c] = Number(v);
                      return { ...x, budgets };
                    });
                  }}
                />
              </div>
              {budget ? (
                <div className="px-meter" aria-hidden>
                  <span style={{ width: `${share}%`, opacity: used > budget ? 1 : 0.6 }} />
                </div>
              ) : null}
              {budget && used > budget ? <small>{formatMoney(used - budget, currency)} over this month</small> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* -------------------------------------------------------------- pots */

function SavingsPots({ currency, extras, setExtras }: { currency: string; extras: Extras; setExtras: SetExtras }) {
  const goals = (useSavedScope<{ goals?: Array<{ id: string; title?: string; name?: string }> }>("goals")?.goals ?? []).map(g => ({ id: g.id, title: g.title ?? g.name ?? "Goal" }));
  const [draft, setDraft] = useState({ name: "", target: "", goalId: "" });
  const [adding, setAdding] = useState<Record<string, string>>({});

  function addPot(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.name.trim() || !(Number(draft.target) > 0)) return;
    setExtras(x => ({ ...x, pots: [...x.pots, { id: `${Date.now()}-pot`, name: draft.name.trim(), target: Number(draft.target), saved: 0, goalId: draft.goalId || undefined }] }));
    setDraft({ name: "", target: "", goalId: "" });
  }
  function deposit(id: string, sign: 1 | -1) {
    const amount = Number(adding[id]);
    if (!(amount > 0)) return;
    setExtras(x => ({ ...x, pots: x.pots.map(p => (p.id === id ? { ...p, saved: Math.max(0, p.saved + sign * amount) } : p)) }));
    setAdding(a => ({ ...a, [id]: "" }));
  }

  return (
    <section className="px-card" aria-label="Savings pots">
      <h3 className="px-title">Savings pots</h3>
      {extras.pots.length > 0 && (
        <ul className="px-list">
          {extras.pots.map(p => {
            const goal = goals.find(g => g.id === p.goalId);
            return (
              <li key={p.id} className="px-stack">
                <div className="px-row">
                  <b>{p.name}</b>
                  <span>{formatMoney(p.saved, currency)} of {formatMoney(p.target, currency)}</span>
                </div>
                <div className="px-meter" aria-hidden><span style={{ width: `${Math.min(100, (p.saved / p.target) * 100)}%` }} /></div>
                {goal && <small>For the goal: {goal.title}</small>}
                <div className="px-row">
                  <input type="number" min="0" step="any" style={{ width: "6rem" }} aria-label={`Amount for ${p.name}`} value={adding[p.id] ?? ""} onChange={e => setAdding(a => ({ ...a, [p.id]: e.target.value }))} />
                  <button type="button" className="px-btn" onClick={() => deposit(p.id, 1)}>Add</button>
                  <button type="button" className="px-btn is-quiet" onClick={() => deposit(p.id, -1)}>Take out</button>
                  <button type="button" className="px-btn is-quiet" aria-label={`Delete pot ${p.name}`} onClick={() => setExtras(x => ({ ...x, pots: x.pots.filter(q => q.id !== p.id) }))}>Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <form className="px-row" style={{ flexWrap: "wrap" }} onSubmit={addPot}>
        <input aria-label="Pot name" placeholder="e.g. Laptop" value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} />
        <input type="number" min="0" step="any" aria-label="Target amount" placeholder="Target" style={{ width: "7rem" }} value={draft.target} onChange={e => setDraft(d => ({ ...d, target: e.target.value }))} />
        {goals.length > 0 && (
          <select aria-label="Link to a goal" value={draft.goalId} onChange={e => setDraft(d => ({ ...d, goalId: e.target.value }))}>
            <option value="">No goal</option>
            {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        )}
        <button type="submit" className="px-btn is-primary">Add pot</button>
      </form>
    </section>
  );
}

/* ------------------------------------------------------------- bills */

/** Each recurring outgoing entry, with its next date one month after the last time it was logged. */
export function upcomingBills(entries: CashFlowEntry[]) {
  const latest = new Map<string, CashFlowEntry>();
  for (const e of entries) {
    if (!e.recurring || e.direction !== "out") continue;
    const k = e.title.trim().toLowerCase();
    const cur = latest.get(k);
    if (!cur || cur.date < e.date) latest.set(k, e);
  }
  const today = sleepDateInputValue(new Date());
  return Array.from(latest.values())
    .map(e => {
      const d = new Date(`${e.date.slice(0, 10)}T12:00:00`);
      while (sleepDateInputValue(d) < today) d.setMonth(d.getMonth() + 1);
      const next = sleepDateInputValue(d);
      return { title: e.title, amount: e.amount, next, days: Math.round((d.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86400000) };
    })
    .sort((a, b) => a.next.localeCompare(b.next));
}

function RecurringBills({ entries, currency }: { entries: CashFlowEntry[]; currency: string }) {
  const bills = upcomingBills(entries);
  if (!bills.length) return null;
  return (
    <section className="px-card" aria-label="Recurring bills">
      <h3 className="px-title">Recurring bills</h3>
      <p>From entries marked recurring, a month after each was last logged.</p>
      <ul className="px-list">
        {bills.map(b => (
          <li key={b.title} className="px-row">
            <span>{b.title}</span>
            <span>{formatMoney(b.amount, currency)}</span>
            <small>{b.days === 0 ? "Today" : b.days === 1 ? "Tomorrow" : `In ${b.days} days`}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------ 48-hour wait */

type Wish = { id: string; title: string; price: string; addedAt: number; decision?: "bought" | "skipped" };
const WAIT_MS = 48 * 3600 * 1000;

export function WaitList() {
  const [store, setStore] = useExtraScope("purchases-extras", { wishes: [] as Wish[] });
  const [draft, setDraft] = useState({ title: "", price: "" });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(t);
  }, []);
  const open = store.wishes.filter(w => !w.decision);
  const decided = store.wishes.filter(w => w.decision);
  const decide = (id: string, decision: Wish["decision"]) => setStore(s => ({ ...s, wishes: s.wishes.map(w => (w.id === id ? { ...w, decision } : w)) }));

  return (
    <section className="px-card" aria-label="48-hour wait">
      <h3 className="px-title">The 48-hour wait</h3>
      <p>Put something here instead of buying it now. After two days, decide whether you still want it.</p>
      <form
        className="px-row"
        style={{ flexWrap: "wrap" }}
        onSubmit={e => {
          e.preventDefault();
          if (!draft.title.trim()) return;
          setStore(s => ({ ...s, wishes: [{ id: `${Date.now()}-wish`, title: draft.title.trim(), price: draft.price.trim(), addedAt: Date.now() }, ...s.wishes] }));
          setDraft({ title: "", price: "" });
        }}
      >
        <input aria-label="Item" placeholder="What do you want to buy?" value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} />
        <input aria-label="Price" placeholder="Price (optional)" style={{ width: "8rem" }} value={draft.price} onChange={e => setDraft(d => ({ ...d, price: e.target.value }))} />
        <button type="submit" className="px-btn is-primary">Start the wait</button>
      </form>
      {open.length > 0 && (
        <ul className="px-list">
          {open.map(w => {
            const left = w.addedAt + WAIT_MS - Math.max(now, w.addedAt);
            return (
              <li key={w.id} className="px-row">
                <span>{w.title}{w.price ? ` · ${w.price}` : ""}</span>
                {left > 0 ? (
                  <small>{Math.ceil(left / 3600000)} h to go</small>
                ) : (
                  <span className="px-row">
                    <button type="button" className="px-btn" onClick={() => decide(w.id, "bought")}>Still want it</button>
                    <button type="button" className="px-btn is-quiet" onClick={() => decide(w.id, "skipped")}>Let it go</button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {decided.length > 0 && (
        <small>
          {decided.filter(w => w.decision === "skipped").length} let go · {decided.filter(w => w.decision === "bought").length} still wanted after waiting
        </small>
      )}
    </section>
  );
}
