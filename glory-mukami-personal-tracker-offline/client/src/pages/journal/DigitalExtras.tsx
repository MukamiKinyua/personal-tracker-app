// Digital Life addition: the last seven days as bars with the daily goal drawn
// across them, plus the apps or sites that took the most time.
import { sleepDateInputValue } from "../../lib/sleepTracker";
import type { DigitalEntry } from "../../lib/digitalTracker";

const CHART_H = 96;

export function DigitalWeekChart({ entries, goal }: { entries: DigitalEntry[]; goal: number }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = sleepDateInputValue(d);
    return {
      key,
      label: d.toLocaleDateString([], { weekday: "narrow" }),
      minutes: entries.filter(e => e.date === key).reduce((n, e) => n + e.minutes, 0),
    };
  });
  if (!days.some(d => d.minutes)) return null;
  const top = Math.max(goal, ...days.map(d => d.minutes)) * 1.1;
  const goalY = CHART_H - (goal / top) * CHART_H;
  const keys = new Set(days.map(d => d.key));
  const byApp = new Map<string, number>();
  for (const e of entries) if (e.app && keys.has(e.date)) byApp.set(e.app, (byApp.get(e.app) ?? 0) + e.minutes);
  const apps = Array.from(byApp.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);

  return (
    <section className="px-card" aria-label="Seven days against your daily goal">
      <h3 className="px-title">Seven days against your {goal} min goal</h3>
      <div style={{ position: "relative", height: CHART_H, display: "flex", alignItems: "flex-end", gap: 6 }}>
        <div aria-hidden style={{ position: "absolute", left: 0, right: 0, top: goalY, borderTop: "1px dashed currentColor", opacity: 0.6 }} />
        {days.map(d => (
          <div
            key={d.key}
            title={`${d.minutes} min`}
            style={{
              flex: 1,
              height: Math.max(2, (d.minutes / top) * CHART_H),
              borderRadius: "4px 4px 0 0",
              background: "currentColor",
              opacity: d.minutes > goal ? 0.95 : 0.5,
            }}
          />
        ))}
      </div>
      <div className="px-row" aria-hidden>
        {days.map(d => <small key={d.key} style={{ flex: 1, textAlign: "center" }}>{d.label}</small>)}
      </div>
      <p>{days.filter(d => d.minutes > goal).length} of 7 days went past the goal line.</p>
      {apps.length > 0 && (
        <ul className="px-list">
          {apps.map(([app, min]) => (
            <li key={app} className="px-row"><span>{app}</span><span>{min} min</span></li>
          ))}
        </ul>
      )}
    </section>
  );
}
