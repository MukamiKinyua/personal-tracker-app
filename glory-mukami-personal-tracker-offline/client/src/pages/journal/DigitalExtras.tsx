// Digital Life addition: the last seven days as bars with the daily goal drawn
// across them, plus the apps or sites that took the most time.
//
// Bars are solid fills that clear the dark card: periwinkle within the goal,
// amber past it (checked for colour-blind separation and contrast on dark).
// Colour is never the only signal — every bar carries its minutes, the goal
// line is labelled, and a legend names both fills.
import { sleepDateInputValue } from "../../lib/sleepTracker";
import type { DigitalEntry } from "../../lib/digitalTracker";

const CHART_H = 120;
const LABEL_SPACE = 18;

export function DigitalWeekChart({ entries, goal }: { entries: DigitalEntry[]; goal: number }) {
  const todayKey = sleepDateInputValue(new Date());
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    const key = sleepDateInputValue(d);
    return {
      key,
      label: d.toLocaleDateString([], { weekday: "short" }),
      long: d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" }),
      minutes: entries.filter(e => e.date === key).reduce((n, e) => n + e.minutes, 0),
    };
  });
  if (!days.some(d => d.minutes)) return null;
  const top = Math.max(goal, ...days.map(d => d.minutes)) * 1.08;
  const plotH = CHART_H - LABEL_SPACE;
  const goalBottom = (goal / top) * plotH;
  const keys = new Set(days.map(d => d.key));
  const byApp = new Map<string, number>();
  for (const e of entries) if (e.app && keys.has(e.date)) byApp.set(e.app, (byApp.get(e.app) ?? 0) + e.minutes);
  const apps = Array.from(byApp.entries()).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const topApp = apps[0]?.[1] ?? 1;
  const over = days.filter(d => d.minutes > goal).length;

  return (
    <section className="px-card digital-week" aria-label="Seven days against your daily goal">
      <h3 className="px-title">Seven days against your {goal} min goal</h3>
      <div className="digital-week-legend" aria-hidden="true">
        <span><i className="is-within" /> Within goal</span>
        <span><i className="is-over" /> Over goal</span>
        <span><i className="is-goal" /> Goal line</span>
      </div>
      <div className="digital-week-plot" style={{ height: CHART_H }} role="img"
        aria-label={days.map(d => `${d.long}: ${d.minutes} minutes`).join("; ")}>
        <div className="digital-week-goal" style={{ bottom: goalBottom }}>
          <span>{goal} min</span>
        </div>
        {days.map(d => {
          const h = d.minutes ? Math.max(4, (d.minutes / top) * plotH) : 0;
          return (
            <div key={d.key} className="digital-week-col" title={`${d.long}: ${d.minutes} min`}>
              <small className="digital-week-value">{d.minutes ? d.minutes : "–"}</small>
              <div
                className={d.minutes > goal ? "digital-week-bar is-over" : "digital-week-bar is-within"}
                style={{ height: h }}
              />
            </div>
          );
        })}
      </div>
      <div className="digital-week-days" aria-hidden="true">
        {days.map(d => (
          <small key={d.key} className={d.key === todayKey ? "is-today" : undefined}>
            {d.key === todayKey ? "Today" : d.label}
          </small>
        ))}
      </div>
      <p className="digital-week-summary">
        {over === 0
          ? "Every day this week stayed within the goal."
          : `${over} of 7 days went past the goal line.`}
      </p>
      {apps.length > 0 && (
        <div className="digital-week-apps">
          <span className="digital-week-apps-title">Most time this week</span>
          <ul>
            {apps.map(([app, min]) => (
              <li key={app}>
                <span className="digital-week-app">{app}</span>
                <b className="digital-week-min">{min} min</b>
                <i aria-hidden="true" style={{ width: `${Math.round((min / topApp) * 100)}%` }} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
