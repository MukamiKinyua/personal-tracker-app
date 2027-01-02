// Additions to Review: a short guided weekly review (numbers, wins, what to
// carry, next week's top three) and a printable monthly summary. Everything
// is counted from what the other pages already saved.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { sumMoney } from "../../lib/financeTracker";
import { useSavedScope } from "./FinanceExtras";

type Range = { start: string; end: string };

function mondayOf(d: Date) {
  const m = new Date(d);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}
function addDays(key: string, n: number) {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return sleepDateInputValue(d);
}
const inRange = (day: string | undefined, r: Range) => !!day && day >= r.start && day <= r.end;

function useNumbers() {
  const journal = useRecordStore();
  const habits = useSavedScope<{ records?: Array<{ date: string; state: string }> }>("habits")?.records ?? [];
  const moods = useSavedScope<{ entries?: Array<{ date: string; mood: string }> }>("wellbeing")?.entries ?? [];
  const focus = useSavedScope<{ sessions?: Array<{ date: string; minutes: number }> }>("productivity")?.sessions ?? [];
  const reflections = useSavedScope<{ entries?: Array<{ date: string }> }>("reflections")?.entries ?? [];
  const finance = useSavedScope<{ entries?: Array<{ date: string; amount: number; direction: string }>; currency?: string }>("finances");

  return (r: Range) => {
    // Averages count only days that have happened.
    const today = sleepDateInputValue(new Date());
    const lastDay = r.end < today ? r.end : today;
    const days = Math.max(1, Math.round((new Date(`${lastDay}T12:00:00`).getTime() - new Date(`${r.start}T12:00:00`).getTime()) / 86400000) + 1);
    const tasksDone = journal.inScope("task").filter(t => {
      const at = (t.body as { completedAt?: string; done?: boolean }).completedAt;
      return (t.body as { done?: boolean }).done && at && inRange(at.slice(0, 10), r);
    }).length;
    const water = journal.inScope("water").filter(w => inRange(journal.dayOf(w), r)).reduce((n, w) => n + (Number(w.body.amountMl) || 0), 0);
    const sleeps = journal.inScope("sleep").filter(s => inRange(journal.dayOf(s), r)).map(s => Number(s.body.hours) || 0).filter(Boolean);
    const meals = journal.inScope("meal").filter(m => inRange(journal.dayOf(m), r)).length;
    const habitDone = habits.filter(h => inRange(h.date, r) && (h.state === "complete" || h.state === "partial")).length;
    const moodCounts = new Map<string, number>();
    for (const m of moods) if (inRange(m.date, r)) moodCounts.set(m.mood, (moodCounts.get(m.mood) ?? 0) + 1);
    const focusMin = focus.filter(f => inRange(f.date, r)).reduce((n, f) => n + (Number(f.minutes) || 0), 0);
    const money = (finance?.entries ?? []).filter(e => inRange(e.date?.slice(0, 10), r));
    return {
      days,
      lines: [
        ["Tasks finished", String(tasksDone)],
        ["Water, daily average", `${Math.round(water / days)} ml`],
        ["Sleep, average", sleeps.length ? `${(sleeps.reduce((a, b) => a + b, 0) / sleeps.length).toFixed(1)} h over ${sleeps.length} nights` : "Not logged"],
        ["Meals noted", String(meals)],
        ["Habit check-ins", String(habitDone)],
        ["Focus time", `${Math.floor(focusMin / 60)} h ${focusMin % 60} min`],
        ["Check-ins", moodCounts.size ? Array.from(moodCounts.entries()).map(([m, n]) => `${m} ${n}`).join(", ") : "None"],
        ["Reflections written", String(reflections.filter(x => inRange(x.date, r)).length)],
        ...(money.length
          ? [["Money in / out", `${sumMoney(money.filter(e => e.direction === "in").map(e => e.amount)).toFixed(2)} / ${sumMoney(money.filter(e => e.direction === "out").map(e => e.amount)).toFixed(2)} ${finance?.currency ?? ""}`.trim()]]
          : []),
      ] as Array<[string, string]>,
    };
  };
}

type Review = { wins: string; carry: string; top: [string, string, string]; done: boolean };
const EMPTY: Review = { wins: "", carry: "", top: ["", "", ""], done: false };

export function WeeklyReview() {
  const journal = useRecordStore();
  const numbers = useNumbers();
  const [store, setStore] = useExtraScope("review-extras", { weeks: {} as Record<string, Review> });
  const [step, setStep] = useState(0);
  // Reviewing the week just gone on Sat–Mon, otherwise the current one.
  const now = new Date();
  const base = now.getDay() === 1 ? new Date(now.getTime() - 7 * 86400000) : now;
  const start = sleepDateInputValue(mondayOf(base));
  const range = { start, end: addDays(start, 6) };
  const review = store.weeks[start] ?? EMPTY;
  const stats = numbers(range);
  const set = (patch: Partial<Review>) => setStore(s => ({ ...s, weeks: { ...s.weeks, [start]: { ...EMPTY, ...s.weeks[start], ...patch } } }));
  const label = `${new Date(`${range.start}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })} – ${new Date(`${range.end}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })}`;

  function sendTop() {
    const items = review.top.map(t => t.trim()).filter(Boolean);
    for (const title of items) {
      journal.add({ scope: "task", body: { title, when: "later", due: "Later", area: "Next week", priority: "High", nextStep: "", note: "From your weekly review", done: false, subtasks: [] }, undoLabel: `Added ${title}` });
    }
    set({ done: true });
    toast(`${items.length} task${items.length === 1 ? "" : "s"} added to Later`);
  }

  const steps = [
    <div key="n" className="px-stack">
      <small>Just the facts, from what you logged.</small>
      <ul className="px-list">{stats.lines.map(([k, v]) => <li key={k} className="px-row"><span>{k}</span><b>{v}</b></li>)}</ul>
    </div>,
    <label key="w" className="px-stack">
      <span>What went well, even a little?</span>
      <textarea rows={4} value={review.wins} onChange={e => set({ wins: e.target.value })} />
    </label>,
    <label key="c" className="px-stack">
      <span>What do you want to carry into next week — or put down?</span>
      <textarea rows={4} value={review.carry} onChange={e => set({ carry: e.target.value })} />
    </label>,
    <div key="t" className="px-stack">
      <span>Three things for next week</span>
      {review.top.map((t, i) => (
        <input key={i} aria-label={`Next week, thing ${i + 1}`} value={t} onChange={e => { const top = [...review.top] as Review["top"]; top[i] = e.target.value; set({ top }); }} />
      ))}
      <button type="button" className="px-btn is-primary" disabled={!review.top.some(t => t.trim()) || review.done} onClick={sendTop}>
        {review.done ? "Added to Later" : "Add them to Tasks (Later)"}
      </button>
    </div>,
  ];

  return (
    <section className="px-card" aria-label="Weekly review">
      <h3 className="px-title">Weekly review · {label}</h3>
      <div className="px-row" role="tablist" aria-label="Review steps">
        {["Numbers", "Wins", "Carry", "Next week"].map((s, i) => (
          <button key={s} type="button" role="tab" aria-selected={step === i} className={`px-chip${step === i ? " is-on" : ""}`} onClick={() => setStep(i)}>
            {i + 1}. {s}
          </button>
        ))}
      </div>
      {steps[step]}
      <div className="px-row">
        <button type="button" className="px-btn is-quiet" disabled={step === 0} onClick={() => setStep(s => s - 1)}>Back</button>
        <button type="button" className="px-btn" disabled={step === steps.length - 1} onClick={() => setStep(s => s + 1)}>Next</button>
      </div>
    </section>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function MonthlySummary() {
  const numbers = useNumbers();
  // Read-only: the weekly review owns this scope.
  const store = { weeks: useSavedScope<{ weeks?: Record<string, Review> }>("review-extras")?.weeks ?? {} };
  const [month, setMonth] = useState(sleepDateInputValue(new Date()).slice(0, 7));
  const start = `${month}-01`;
  const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const range = { start, end: `${month}-${String(last).padStart(2, "0")}` };
  const stats = numbers(range);
  const wins = Object.entries(store.weeks).filter(([w, r]) => w.startsWith(month) && r.wins.trim()).map(([, r]) => r.wins.trim());
  const title = new Date(`${start}T12:00:00`).toLocaleDateString([], { month: "long", year: "numeric" });
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    return sleepDateInputValue(d).slice(0, 7);
  });

  function print() {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(
      `<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:15px/1.55 Georgia,serif;max-width:640px;margin:40px auto;padding:0 20px;color:#222}td{padding:6px 0;border-bottom:1px solid #eee}td+td{text-align:right;font-weight:600}table{width:100%;border-collapse:collapse}h2{font-size:16px;margin-top:28px}</style><h1>${escapeHtml(title)}</h1><table>${stats.lines.map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("")}</table>${wins.length ? `<h2>What went well</h2>${wins.map(x => `<p>${escapeHtml(x).replace(/\n/g, "<br>")}</p>`).join("")}` : ""}`
    );
    w.document.close();
    w.focus();
    w.print();
  }

  // Opened from the dashboard's "month wrap" card: bring it into view.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // The page-turn animation renders a copy of the page first; only the
    // live page (not inside the turning leaf) takes the request.
    if (sessionStorage.getItem("open-month-wrap") !== "1") return;
    if (ref.current?.closest(".page-flip")) return;
    let tries = 0;
    const t = window.setInterval(() => {
      tries += 1;
      const el = ref.current;
      if (el && !document.querySelector(".page-flip")) {
        sessionStorage.removeItem("open-month-wrap");
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        window.clearInterval(t);
      } else if (tries > 40) {
        sessionStorage.removeItem("open-month-wrap");
        window.clearInterval(t);
      }
    }, 150);
    return () => window.clearInterval(t);
  }, []);

  return (
    <section ref={ref} id="month-wrap" className="px-card" aria-label="Monthly summary">
      <div className="px-row">
        <h3 className="px-title">Monthly summary</h3>
        <select aria-label="Month" value={month} onChange={e => setMonth(e.target.value)}>
          {months.map(m => <option key={m} value={m}>{new Date(`${m}-01T12:00:00`).toLocaleDateString([], { month: "long", year: "numeric" })}</option>)}
        </select>
      </div>
      <ul className="px-list">{stats.lines.map(([k, v]) => <li key={k} className="px-row"><span>{k}</span><b>{v}</b></li>)}</ul>
      {wins.length > 0 && <small>{wins.length} weekly review{wins.length === 1 ? "" : "s"} with wins this month</small>}
      <button type="button" className="px-btn" onClick={print}>Print / save as PDF</button>
    </section>
  );
}
