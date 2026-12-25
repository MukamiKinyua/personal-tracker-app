// Additions to Goals: link a goal to a habit, a savings pot or a course and
// see that progress beside it, plus one small step chosen each week.
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { useSavedScope } from "./FinanceExtras";

type Link = { habitId?: string; potId?: string; courseId?: string };
type Step = { text: string; done: boolean };

function weekKey(d = new Date()) {
  const m = new Date(d);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return sleepDateInputValue(m);
}

export function GoalsExtras({ goals }: { goals: Array<{ id: string; title: string; state: string }> }) {
  const [store, setStore] = useExtraScope("goals-extras", { links: {} as Record<string, Link>, steps: {} as Record<string, Step> });
  const habitsSaved = useSavedScope<{ habits?: Array<{ id: string; name: string; archived?: boolean }>; records?: Array<{ habitId: string; date: string; state: string }> }>("habits");
  const pots = useSavedScope<{ pots?: Array<{ id: string; name: string; target: number; saved: number }> }>("finance-extras")?.pots ?? [];
  const courses = useSavedScope<{ courses?: Array<{ id: string; title: string; code: string; archived: boolean; assessments: Array<{ weight: number; score: number | null }> }> }>("courses")?.courses ?? [];
  const habits = (habitsSaved?.habits ?? []).filter(h => !h.archived);
  const records = habitsSaved?.records ?? [];
  const active = goals.filter(g => g.state === "active");
  if (!active.length) return null;
  const week = weekKey();
  const weekAgo = sleepDateInputValue(new Date(Date.now() - 6 * 86400000));

  const setLink = (goalId: string, patch: Link) => setStore(s => ({ ...s, links: { ...s.links, [goalId]: { ...s.links[goalId], ...patch } } }));
  const setStep = (goalId: string, patch: Partial<Step>) =>
    setStore(s => {
      const k = `${goalId}:${week}`;
      const prev: Step = s.steps[k] ?? { text: "", done: false };
      return { ...s, steps: { ...s.steps, [k]: { ...prev, ...patch } } };
    });

  return (
    <section className="px-card" aria-label="Goal links and this week's step">
      <h3 className="px-title">Each goal, this week</h3>
      <ul className="px-list">
        {active.map(g => {
          const link = store.links[g.id] ?? {};
          const step = store.steps[`${g.id}:${week}`] ?? { text: "", done: false };
          const habit = habits.find(h => h.id === link.habitId);
          const pot = pots.find(p => p.id === link.potId);
          const course = courses.find(c => c.id === link.courseId);
          const habitDays = habit ? records.filter(r => r.habitId === habit.id && r.date >= weekAgo && (r.state === "complete" || r.state === "partial")).length : 0;
          const scored = course?.assessments.filter(a => a.score !== null) ?? [];
          const w = scored.reduce((n, a) => n + a.weight, 0);
          const grade = w ? scored.reduce((n, a) => n + a.weight * (a.score ?? 0), 0) / w : null;
          return (
            <li key={g.id} className="px-stack">
              <b>{g.title}</b>
              <div className="px-row" style={{ flexWrap: "wrap" }}>
                <input
                  aria-label={`One step this week for ${g.title}`}
                  placeholder="One small step this week"
                  value={step.text}
                  onChange={e => setStep(g.id, { text: e.target.value })}
                />
                <label className="px-row">
                  <input type="checkbox" checked={step.done} disabled={!step.text.trim()} onChange={e => setStep(g.id, { done: e.target.checked })} />
                  <span>Done</span>
                </label>
              </div>
              <div className="px-row" style={{ flexWrap: "wrap" }}>
                {habits.length > 0 && (
                  <select aria-label={`Habit for ${g.title}`} value={link.habitId ?? ""} onChange={e => setLink(g.id, { habitId: e.target.value || undefined })}>
                    <option value="">No habit</option>
                    {habits.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
                  </select>
                )}
                {pots.length > 0 && (
                  <select aria-label={`Savings pot for ${g.title}`} value={link.potId ?? ""} onChange={e => setLink(g.id, { potId: e.target.value || undefined })}>
                    <option value="">No pot</option>
                    {pots.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
                {courses.length > 0 && (
                  <select aria-label={`Course for ${g.title}`} value={link.courseId ?? ""} onChange={e => setLink(g.id, { courseId: e.target.value || undefined })}>
                    <option value="">No course</option>
                    {courses.filter(c => !c.archived).map(c => <option key={c.id} value={c.id}>{c.code || c.title}</option>)}
                  </select>
                )}
              </div>
              {(habit || pot || course) && (
                <small>
                  {[
                    habit && `${habit.name}: ${habitDays} of the last 7 days`,
                    pot && `${pot.name}: ${Math.round((pot.saved / pot.target) * 100)}% saved`,
                    course && `${course.code || course.title}: ${grade === null ? "no scores yet" : `${grade.toFixed(0)}% so far`}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
            </li>
          );
        })}
      </ul>
      {habits.length + pots.length + courses.length === 0 && <small>Add a habit, a savings pot or a course to link it to a goal.</small>}
    </section>
  );
}
