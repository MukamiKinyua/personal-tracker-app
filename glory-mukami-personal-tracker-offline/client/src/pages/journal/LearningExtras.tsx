// Learning addition: practice reminders per skill, on chosen weekdays.
// Delivered by the app's reminder system (see lib/extraReminders).
import { useExtraScope } from "../../hooks/useExtraScope";

const DAYS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
type Rule = { days: number[]; at: string };

export function PracticeReminders({ skills }: { skills: Array<{ id: string; name: string }> }) {
  const [store, setStore] = useExtraScope("learning-extras", { reminders: {} as Record<string, Rule> });
  if (!skills.length) return null;
  const update = (id: string, patch: Partial<Rule>) =>
    setStore(s => {
      const prev: Rule = s.reminders[id] ?? { days: [], at: "18:00" };
      const next = { ...prev, ...patch };
      const reminders = { ...s.reminders };
      if (next.days.length) reminders[id] = next;
      else delete reminders[id];
      return { ...s, reminders };
    });

  return (
    <section className="px-card" aria-label="Practice reminders">
      <h3 className="px-title">Practice reminders</h3>
      <p>Pick the days and a time. Follows your notification settings and quiet hours.</p>
      <ul className="px-list">
        {skills.map(skill => {
          const rule = store.reminders[skill.id] ?? { days: [], at: "18:00" };
          return (
            <li key={skill.id} className="px-stack">
              <b>{skill.name}</b>
              <div className="px-row" style={{ flexWrap: "wrap" }}>
                {DAYS.map((d, i) => {
                  const on = rule.days.includes(i);
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`px-chip${on ? " is-on" : ""}`}
                      aria-pressed={on}
                      aria-label={`${DAY_NAMES[i]} for ${skill.name}`}
                      onClick={() => update(skill.id, { days: on ? rule.days.filter(x => x !== i) : [...rule.days, i].sort() })}
                    >
                      {d}
                    </button>
                  );
                })}
                <input type="time" aria-label={`Reminder time for ${skill.name}`} value={rule.at} onChange={e => update(skill.id, { at: e.target.value || "18:00" })} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
