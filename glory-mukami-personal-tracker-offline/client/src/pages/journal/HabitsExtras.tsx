// Additions to the Habits page: time of day, a weekly grace day and cue-time
// reminders. Kept in their own scope so the original habits payload is untouched.
import { useExtraScope } from "../../hooks/useExtraScope";

type Slot = "Morning" | "Afternoon" | "Evening" | "Any time";
const SLOTS: Slot[] = ["Morning", "Afternoon", "Evening", "Any time"];

type HabitLite = { id: string; name: string; cue: string; archived: boolean };
type RecordLite = { habitId: string; date: string; state: string };

function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function weekId(d: Date) {
  const m = new Date(d);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return dayKey(m);
}

/** Days in a row kept, where one missed day per Monday-week is forgiven. */
function graceStreak(habitId: string, records: RecordLite[], graceOn: boolean, isDue: (day: string) => boolean) {
  const byDate = new Map(records.filter(r => r.habitId === habitId).map(r => [r.date, r.state]));
  const used = new Set<string>();
  const cursor = new Date();
  let count = 0;
  // Today is still open, so an empty today never breaks anything.
  if (!byDate.get(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  for (let i = 0; i < 730; i++) {
    const state = byDate.get(dayKey(cursor));
    if (!state && !isDue(dayKey(cursor))) {
      /* not a scheduled day */
    } else if (state === "complete" || state === "partial") count++;
    else if (state === "rest" || state === "skipped" || state === "not-applicable") {
      /* deliberate choices neither add nor break */
    } else if (graceOn && !used.has(weekId(cursor))) used.add(weekId(cursor));
    else break;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
}

export function HabitsExtras({
  habits,
  records,
  today,
  isDue,
}: {
  habits: HabitLite[];
  records: RecordLite[];
  today: string;
  isDue: (habitId: string, day: string) => boolean;
}) {
  const [extras, setExtras] = useExtraScope("habits-extras", {
    slots: {} as Record<string, Slot>,
    reminders: {} as Record<string, string>,
    grace: false,
  });
  const active = habits.filter(h => !h.archived);

  if (!active.length) return null;

  const setSlot = (id: string, slot: Slot) => setExtras(c => ({ ...c, slots: { ...c.slots, [id]: slot } }));
  const setReminder = (id: string, at: string) =>
    setExtras(c => {
      const reminders = { ...c.reminders };
      if (at) reminders[id] = at;
      else delete reminders[id];
      return { ...c, reminders };
    });

  return (
    <>
      <section className="px-card" aria-label="Habits by time of day">
        <h3 className="px-title">By time of day</h3>
        {SLOTS.map(slot => {
          const list = active.filter(h => (extras.slots[h.id] ?? "Any time") === slot);
          if (!list.length) return null;
          return (
            <div key={slot} className="px-stack">
              <span className="px-tag">{slot}</span>
              <ul className="px-list">
                {list.map(h => {
                  const done = records.find(r => r.habitId === h.id && r.date === today)?.state;
                  return (
                    <li key={h.id} className="px-row">
                      <span>{h.name}{done ? ` · ${done}` : ""}</span>
                      <select aria-label={`Time of day for ${h.name}`} value={extras.slots[h.id] ?? "Any time"} onChange={e => setSlot(h.id, e.target.value as Slot)}>
                        {SLOTS.map(s => <option key={s}>{s}</option>)}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>

      <section className="px-card" aria-label="Habit reminders">
        <h3 className="px-title">Reminders at the cue time</h3>
        <p>Sent at the time you choose, unless the habit is already logged. Follows your notification settings and quiet hours; on the phone it arrives even with the app closed.</p>
        <ul className="px-list">
          {active.map(h => (
            <li key={h.id} className="px-row">
              <span>{h.name}</span>
              <input type="time" aria-label={`Reminder time for ${h.name}`} value={extras.reminders[h.id] ?? ""} onChange={e => setReminder(h.id, e.target.value)} />
            </li>
          ))}
        </ul>
      </section>

      <section className="px-card" aria-label="Grace day">
        <h3 className="px-title">Weekly grace day</h3>
        <label className="px-row">
          <span>Forgive one missed day each week</span>
          <input type="checkbox" checked={extras.grace} onChange={e => setExtras(c => ({ ...c, grace: e.target.checked }))} />
        </label>
        {extras.grace && (
          <ul className="px-list">
            {active.map(h => (
              <li key={h.id} className="px-row">
                <span>{h.name}</span>
                <span className="px-big">{graceStreak(h.id, records, true, day => isDue(h.id, day))} days</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
