// Additions to Social Life and Family: birthdays with gift ideas, and a
// gentle "it's been a while" list from the dates already on each plan.
// One shared scope, so a birthday added on either page shows on both.
import { useState } from "react";
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";

export type Birthday = { id: string; name: string; month: number; day: number; gifts: string; side: "social" | "family" };

/** Days until the next occurrence of a month/day (month is 1-based). */
export function daysUntilBirthday(b: { month: number; day: number }, from = new Date()) {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let next = new Date(start.getFullYear(), b.month - 1, b.day);
  if (next < start) next = new Date(start.getFullYear() + 1, b.month - 1, b.day);
  return Math.round((next.getTime() - start.getTime()) / 86400000);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function PeopleExtras({ side, plans }: { side: "social" | "family"; plans: Array<{ who: string; date: string }> }) {
  const [store, setStore] = useExtraScope("people-extras", {
    birthdays: [] as Birthday[],
    aims: {} as Record<string, number>,
  });
  const [draft, setDraft] = useState({ name: "", date: "", gifts: "" });
  const today = sleepDateInputValue(new Date());
  const birthdays = store.birthdays
    .filter(b => b.side === side)
    .map(b => ({ ...b, days: daysUntilBirthday(b) }))
    .sort((a, b) => a.days - b.days);

  // Last time each person had a plan on or before today.
  const last = new Map<string, string>();
  for (const p of plans) {
    const who = p.who.trim();
    if (!who || !p.date || p.date.slice(0, 10) > today) continue;
    const d = p.date.slice(0, 10);
    if (!last.has(who) || last.get(who)! < d) last.set(who, d);
  }
  const people = Array.from(last.entries())
    .map(([who, date]) => {
      const weeks = Math.floor((new Date(`${today}T12:00:00`).getTime() - new Date(`${date}T12:00:00`).getTime()) / (7 * 86400000));
      const aim = store.aims[`${side}:${who}`] ?? 0;
      return { who, date, weeks, aim, overdue: aim > 0 && weeks >= aim };
    })
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.weeks - a.weeks);

  function addBirthday(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.name.trim() || !draft.date) return;
    const [, m, d] = draft.date.split("-").map(Number);
    setStore(s => ({ ...s, birthdays: [...s.birthdays, { id: `${Date.now()}-bday`, name: draft.name.trim(), month: m, day: d, gifts: draft.gifts.trim(), side }] }));
    setDraft({ name: "", date: "", gifts: "" });
  }

  return (
    <>
      <section className="px-card" aria-label="Birthdays">
        <h3 className="px-title">Birthdays</h3>
        {birthdays.length > 0 && (
          <ul className="px-list">
            {birthdays.map(b => (
              <li key={b.id} className="px-stack">
                <div className="px-row">
                  <b>{b.name}</b>
                  <span>{b.day} {MONTHS[b.month - 1]}</span>
                  <small>{b.days === 0 ? "Today" : b.days === 1 ? "Tomorrow" : `In ${b.days} days`}</small>
                </div>
                <div className="px-row">
                  <input
                    aria-label={`Gift ideas for ${b.name}`}
                    placeholder="Gift ideas"
                    value={b.gifts}
                    onChange={e => setStore(s => ({ ...s, birthdays: s.birthdays.map(x => (x.id === b.id ? { ...x, gifts: e.target.value } : x)) }))}
                  />
                  <button type="button" className="px-btn is-quiet" aria-label={`Remove ${b.name}'s birthday`} onClick={() => setStore(s => ({ ...s, birthdays: s.birthdays.filter(x => x.id !== b.id) }))}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <form className="px-row" style={{ flexWrap: "wrap" }} onSubmit={addBirthday}>
          <input aria-label="Name" placeholder="Name" value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} />
          <input type="date" aria-label="Birthday" value={draft.date} onChange={e => setDraft(d => ({ ...d, date: e.target.value }))} />
          <input aria-label="Gift ideas" placeholder="Gift ideas (optional)" value={draft.gifts} onChange={e => setDraft(d => ({ ...d, gifts: e.target.value }))} />
          <button type="submit" className="px-btn is-primary">Add birthday</button>
        </form>
        <small>Birthdays in the next week also show on the dashboard.</small>
      </section>

      {people.length > 0 && (
        <section className="px-card" aria-label="Keeping in touch">
          <h3 className="px-title">Keeping in touch</h3>
          <p>From the dates on your plans. Choose how often you'd like to catch up; people past that come first.</p>
          <ul className="px-list">
            {people.map(p => (
              <li key={p.who} className="px-row">
                <span>
                  {p.who}
                  {p.overdue ? " · it's been a while" : ""}
                </span>
                <small>{p.weeks === 0 ? "This week" : `${p.weeks} week${p.weeks === 1 ? "" : "s"} ago`}</small>
                <select
                  aria-label={`How often to catch up with ${p.who}`}
                  value={p.aim}
                  onChange={e => setStore(s => ({ ...s, aims: { ...s.aims, [`${side}:${p.who}`]: Number(e.target.value) } }))}
                >
                  <option value={0}>No aim</option>
                  <option value={1}>Weekly</option>
                  <option value={2}>Every 2 weeks</option>
                  <option value={4}>Monthly</option>
                  <option value={12}>Every 3 months</option>
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
