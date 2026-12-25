// Additions to Tasks: repeating tasks that add themselves to Today on the
// days they are due, and an end-of-day move of unfinished tasks to Later.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";

type Freq = "Every day" | "Weekdays" | "Weekly";
type Repeat = {
  id: string;
  title: string;
  area: string;
  priority: "High" | "Medium" | "Low";
  freq: Freq;
  /** Weekday for weekly repeats, 0 = Sunday. */
  weekday: number;
  lastAdded?: string;
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dueOn(r: Repeat, d: Date) {
  const wd = d.getDay();
  if (r.freq === "Every day") return true;
  if (r.freq === "Weekdays") return wd >= 1 && wd <= 5;
  return wd === r.weekday;
}

/** Adds today's repeating tasks once per day. Safe to mount in more than one place. */
export function useRepeatingTasks() {
  const journal = useRecordStore();
  const [extras, setExtras] = useExtraScope("tasks-extras", { repeats: [] as Repeat[] });
  const today = sleepDateInputValue(new Date());
  useEffect(() => {
    const due = extras.repeats.filter(r => r.lastAdded !== today && dueOn(r, new Date()));
    if (!due.length) return;
    // Mark first so a second mount in the same render pass doesn't add twice.
    setExtras(c => ({ ...c, repeats: c.repeats.map(r => (due.some(d => d.id === r.id) ? { ...r, lastAdded: today } : r)) }));
    for (const r of due) {
      const exists = journal
        .inScope("task")
        .some(t => (t.body as { repeatId?: string; repeatDay?: string }).repeatId === r.id && (t.body as { repeatDay?: string }).repeatDay === today);
      if (exists) continue;
      journal.add({
        scope: "task",
        body: {
          title: r.title,
          when: "today",
          due: "Today",
          area: r.area,
          priority: r.priority,
          nextStep: "",
          note: `Repeats: ${r.freq === "Weekly" ? `every ${WEEKDAYS[r.weekday]}` : r.freq.toLowerCase()}`,
          done: false,
          subtasks: [],
          repeatId: r.id,
          repeatDay: today,
        },
        undoLabel: `Added ${r.title}`,
      });
    }
  }, [extras.repeats, today]); // eslint-disable-line react-hooks/exhaustive-deps
  return [extras, setExtras] as const;
}

export function TasksExtras() {
  const journal = useRecordStore();
  const [extras, setExtras] = useRepeatingTasks();
  const [draft, setDraft] = useState({ title: "", freq: "Every day" as Freq, weekday: 1, priority: "Medium" as Repeat["priority"] });

  const unfinishedToday = journal
    .inScope("task")
    .filter(t => {
      const b = t.body as { when?: string; done?: boolean };
      return b.when === "today" && !b.done;
    });

  function addRepeat(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) return;
    const r: Repeat = { id: `${Date.now()}-repeat`, title: draft.title.trim(), area: "Life admin", priority: draft.priority, freq: draft.freq, weekday: draft.weekday };
    setExtras(c => ({ ...c, repeats: [...c.repeats, r] }));
    setDraft(d => ({ ...d, title: "" }));
    toast(dueOn(r, new Date()) ? `${r.title} repeats, and is on Today now` : `${r.title} will appear on the days it repeats`);
  }

  function moveUnfinished() {
    for (const t of unfinishedToday) {
      const b = t.body as Record<string, unknown>;
      journal.edit(t.id, { ...b, when: "later", due: b.due === "Today" ? "Later" : b.due }, `Moved ${String(b.title)} to later`);
    }
    toast(`${unfinishedToday.length} unfinished task${unfinishedToday.length === 1 ? "" : "s"} moved to Later — each can be undone`);
  }

  return (
    <>
      <section className="px-card" aria-label="Repeating tasks">
        <h3 className="px-title">Repeating tasks</h3>
        <p>Added to Today on the days they repeat, once a day.</p>
        <form className="px-row" style={{ flexWrap: "wrap" }} onSubmit={addRepeat}>
          <input aria-label="Repeating task" placeholder="e.g. Take out the bins" value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} />
          <select aria-label="How often" value={draft.freq} onChange={e => setDraft(d => ({ ...d, freq: e.target.value as Freq }))}>
            <option>Every day</option>
            <option>Weekdays</option>
            <option>Weekly</option>
          </select>
          {draft.freq === "Weekly" && (
            <select aria-label="Weekday" value={draft.weekday} onChange={e => setDraft(d => ({ ...d, weekday: Number(e.target.value) }))}>
              {WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}
            </select>
          )}
          <select aria-label="Priority" value={draft.priority} onChange={e => setDraft(d => ({ ...d, priority: e.target.value as Repeat["priority"] }))}>
            <option>High</option>
            <option>Medium</option>
            <option>Low</option>
          </select>
          <button type="submit" className="px-btn is-primary">Add repeat</button>
        </form>
        {extras.repeats.length > 0 && (
          <ul className="px-list">
            {extras.repeats.map(r => (
              <li key={r.id} className="px-row">
                <span>{r.title} · {r.freq === "Weekly" ? `every ${WEEKDAYS[r.weekday]}` : r.freq.toLowerCase()}</span>
                <button type="button" className="px-btn is-quiet" aria-label={`Stop repeating ${r.title}`} onClick={() => setExtras(c => ({ ...c, repeats: c.repeats.filter(x => x.id !== r.id) }))}>
                  Stop
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="px-card" aria-label="End of day">
        <h3 className="px-title">End of day</h3>
        <div className="px-row">
          <span>{unfinishedToday.length ? `${unfinishedToday.length} unfinished on Today` : "Nothing left on Today"}</span>
          <button type="button" className="px-btn" disabled={!unfinishedToday.length} onClick={moveUnfinished}>
            Move unfinished to Later
          </button>
        </div>
      </section>
    </>
  );
}
