// What opens under a day-list item: its details and, where the page has one,
// a small checklist that writes straight to that page (subtasks, revision
// checkpoints, workout moves, glasses of water, meals, days practised).
import { useState } from "react";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import type { useChecklistActions } from "@/hooks/useChecklistActions";
import { ALL_MEALS, hobbyPracticedOn, moneyBetween, skillLogsOn } from "@/lib/dayActivities";
import { prefixOf, shiftDay, type ChecklistHabitRecord, type ChecklistItem } from "@/lib/dayChecklist";
import { workoutRoutineById, workoutRoutines } from "@/lib/workoutStudio";

type Obj = Record<string, unknown>;
type Actions = ReturnType<typeof useChecklistActions>;
const list = (value: unknown): Obj[] => (Array.isArray(value) ? (value.filter(v => v && typeof v === "object") as Obj[]) : []);
const text = (value: unknown, fallback = "") => (typeof value === "string" && value.trim() ? value : fallback);
const num = (value: unknown) => Number(value) || 0;
const idOf = (entry: Obj, field = "title") => text(entry.id, text(entry[field]));
const narrow = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
const longDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
const sameLocalDay = (stamp: number, day: string) => {
  const d = new Date(stamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` === day;
};

export function formatMoney(amount: number, currency: string) {
  try {
    if (currency) return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    // Not a currency code: fall through to a plain number.
  }
  return `${currency ? `${currency} ` : ""}${Math.round(amount).toLocaleString()}`;
}

/** A row of tick boxes, one per item; the box's own label says what it is. */
function Checks({ items, onToggle }: { items: Array<{ key: string; label: string; done: boolean; note?: string; disabled?: boolean }>; onToggle: (key: string, done: boolean) => void }) {
  return (
    <ul className="cc-checks">
      {items.map(entry => (
        <li key={entry.key}>
          <button type="button" className="cc-tick" aria-pressed={entry.done} disabled={entry.disabled} onClick={() => onToggle(entry.key, !entry.done)}>
            <span className="cc-tick-box" aria-hidden="true">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"><path d="M5 12l5 5 9-10" /></svg>
            </span>
            <span className="cc-tick-label">{entry.label}</span>
            {entry.note ? <small>{entry.note}</small> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Seven days ending on `day`, each a tick (future days cannot be ticked). */
function WeekTicks({ day, today, isDone, onToggle, label }: { day: string; today: string; isDone: (d: string) => boolean; onToggle: (d: string, done: boolean) => void; label: string }) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(day, i - 6));
  return (
    <div className="cc-week" role="group" aria-label={label}>
      {days.map(d => {
        const done = isDone(d);
        return (
          <button key={d} type="button" className="cc-week-day" aria-pressed={done} disabled={d > today} onClick={() => onToggle(d, !done)} aria-label={`${longDay(d)}: ${done ? "done" : "not done"}`}>
            <span aria-hidden="true">{narrow(d)}</span>
            <i aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

function Facts({ rows }: { rows: Array<[string, string | undefined]> }) {
  const shown = rows.filter((row): row is [string, string] => Boolean(row[1]));
  if (!shown.length) return null;
  return (
    <dl className="cc-facts">
      {shown.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const IN_COLOR = "#1fa3c2";
const OUT_COLOR = "#e0559f";

/** Money in against money out, as a ring, with the figures beside it. */
function MoneyRing({ payloads, day }: { payloads: Obj; day: string }) {
  const [range, setRange] = useState<"day" | "week">("week");
  const money = moneyBetween(payloads, range === "day" ? day : shiftDay(day, -6), day);
  const today = moneyBetween(payloads, day, day);
  const total = money.moneyIn + money.moneyOut;
  const r = 46;
  const c = 2 * Math.PI * r;
  const gap = total && money.moneyIn && money.moneyOut ? 3 : 0; // a sliver of surface between the two
  const inLen = total ? (money.moneyIn / total) * c : 0;
  const outLen = total ? (money.moneyOut / total) * c : 0;
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  const net = money.moneyIn - money.moneyOut;
  return (
    <div className="cc-money">
      <div className="ld-pill-row" role="radiogroup" aria-label="Money over" style={{ ["--accent" as string]: "var(--ld-tasks)" }}>
        {(["week", "day"] as const).map(option => (
          <button key={option} type="button" role="radio" aria-checked={range === option} className={`ld-pill${range === option ? " is-on" : ""}`} onClick={() => setRange(option)}>
            {option === "week" ? "Last 7 days" : "This day"}
          </button>
        ))}
      </div>
      <div className="cc-money-body">
        <svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label={`Money in ${formatMoney(money.moneyIn, money.currency)}, money out ${formatMoney(money.moneyOut, money.currency)}`}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="14" />
          {inLen > 0 ? (
            <circle cx="60" cy="60" r={r} fill="none" stroke={IN_COLOR} strokeWidth="14" strokeDasharray={`${Math.max(0, inLen - gap)} ${c}`} transform="rotate(-90 60 60)">
              <title>{`Money in · ${formatMoney(money.moneyIn, money.currency)} (${pct(money.moneyIn)}%)`}</title>
            </circle>
          ) : null}
          {outLen > 0 ? (
            <circle cx="60" cy="60" r={r} fill="none" stroke={OUT_COLOR} strokeWidth="14" strokeDasharray={`${Math.max(0, outLen - gap)} ${c}`} transform={`rotate(${-90 + (inLen / c) * 360} 60 60)`}>
              <title>{`Money out · ${formatMoney(money.moneyOut, money.currency)} (${pct(money.moneyOut)}%)`}</title>
            </circle>
          ) : null}
          <text x="60" y="56" textAnchor="middle" className="cc-money-net-label">{net >= 0 ? "left over" : "over by"}</text>
          <text x="60" y="73" textAnchor="middle" className="cc-money-net">{formatMoney(Math.abs(net), money.currency)}</text>
        </svg>
        <ul className="cc-money-legend">
          <li><i style={{ background: IN_COLOR }} aria-hidden="true" /><span>Money in</span><b>{formatMoney(money.moneyIn, money.currency)}</b><small>{pct(money.moneyIn)}%</small></li>
          <li><i style={{ background: OUT_COLOR }} aria-hidden="true" /><span>Money out</span><b>{formatMoney(money.moneyOut, money.currency)}</b><small>{pct(money.moneyOut)}%</small></li>
        </ul>
      </div>
      {today.entries.length ? (
        <ul className="cc-money-list" aria-label={`Entries on ${longDay(day)}`}>
          {today.entries.map(entry => (
            <li key={idOf(entry)}>
              <span>{text(entry.title, "Entry")}</span>
              <b>{entry.direction === "in" ? "+" : "−"}{formatMoney(num(entry.amount), today.currency)}</b>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ChecklistDetail({
  item,
  payloads,
  today,
  habitRecords,
  toggleHabit,
  actions,
}: {
  item: ChecklistItem;
  payloads: Obj;
  today: string;
  habitRecords: ChecklistHabitRecord[];
  toggleHabit: (habitId: string, day: string, done: boolean) => void;
  actions: Actions;
}) {
  const journal = useRecordStore();
  const prefix = prefixOf(item.key);
  const rest = item.key.slice(prefix.length + 1);
  const beforeLastColon = rest.slice(0, rest.lastIndexOf(":"));
  const scope = (name: string) => (payloads[name] ?? {}) as Obj;

  switch (prefix) {
    case "task": {
      const record = journal.inScope("task").find(r => r.id === rest);
      const body = (record?.body ?? {}) as Obj;
      const subtasks = list(body.subtasks);
      return (
        <>
          {subtasks.length ? (
            <Checks items={subtasks.map((st, i) => ({ key: String(i), label: text(st.title, "Step"), done: Boolean(st.done) }))} onToggle={key => actions.toggleSubtask(rest, Number(key))} />
          ) : (
            <p className="cc-note">No steps on this task yet. Add some on the Tasks page.</p>
          )}
          <Facts rows={[["Next step", text(body.nextStep) || undefined], ["Area", text(body.area) || undefined], ["Priority", text(body.priority) || undefined], ["Note", text(body.note) || undefined]]} />
        </>
      );
    }
    case "habit": {
      const habitId = beforeLastColon;
      const doneOn = (d: string) => habitRecords.some(r => r.habitId === habitId && r.date === d && r.state === "complete");
      let streak = 0;
      for (let d = item.day; doneOn(d); d = shiftDay(d, -1)) streak += 1;
      return (
        <>
          <WeekTicks day={item.day} today={today} isDone={doneOn} onToggle={(d, done) => toggleHabit(habitId, d, done)} label={`${item.title}, last 7 days`} />
          <p className="cc-note">{streak ? `${streak}-day streak` : "Tick today to start a streak."}</p>
        </>
      );
    }
    case "hobby":
    case "skill": {
      const id = beforeLastColon;
      const isHobby = prefix === "hobby";
      const logsOn = (d: string) => (isHobby ? hobbyPracticedOn(payloads, id, d) : skillLogsOn(payloads, id, d));
      const days = Array.from({ length: 7 }, (_, i) => shiftDay(item.day, i - 6));
      const minutes = days.reduce((t, d) => t + logsOn(d).reduce((m, l) => m + num(l.minutes), 0), 0);
      const hobby = isHobby ? list(scope("hobbies").hobbies).find(h => text(h.id) === id) : undefined;
      return (
        <>
          <WeekTicks day={item.day} today={today} isDone={d => logsOn(d).length > 0} onToggle={(d, done) => actions.complete({ ...item, key: `${prefix}:${id}:${d}`, day: d }, done)} label={`${item.title}, last 7 days`} />
          <p className="cc-note">{minutes ? `${minutes} min over the last 7 days` : "Nothing logged in the last 7 days."}</p>
          {hobby ? <Facts rows={[["Project", text(hobby.project) || undefined], ["Rhythm", text(hobby.rhythm) || undefined], ["Supplies", text(hobby.supplies) || undefined]]} /> : null}
        </>
      );
    }
    case "workout": {
      const studio = Object.keys(actions.workoutPayload).length ? actions.workoutPayload : scope("workout-studio");
      const routineId = workoutRoutines.some(r => r.id === studio.routineId) ? (studio.routineId as (typeof workoutRoutines)[number]["id"]) : "core";
      const routine = workoutRoutineById(routineId);
      const completed = (studio.completed ?? {}) as Obj;
      const at = (studio.completedAt ?? {}) as Obj;
      return (
        <>
          <Checks
            items={routine.exercises.map(ex => ({ key: ex.id, label: ex.name, note: ex.target, done: Boolean(completed[ex.id]) && sameLocalDay(num(at[ex.id]), today) }))}
            onToggle={(key, done) => actions.toggleWorkoutMove(key, done)}
          />
          <p className="cc-note">Save the session on Workout Studio when you finish.</p>
        </>
      );
    }
    case "water": {
      const goal = journal.preferences.waterGoalMl || 2000;
      const ml = journal.onDay("water", item.day).reduce((t, r) => t + num((r.body as Obj).amountMl), 0);
      const glasses = Math.max(1, Math.round(goal / 250));
      const filled = Math.floor(ml / 250);
      return (
        <>
          <div className="cc-glasses" role="group" aria-label={`Water: ${ml} of ${goal} ml`}>
            {Array.from({ length: Math.max(glasses, filled) }, (_, i) => (
              <button key={i} type="button" className="cc-glass" aria-pressed={i < filled} aria-label={i < filled ? `Glass ${i + 1}: drunk. Remove the last glass` : `Glass ${i + 1}: add a glass`} onClick={() => (i < filled ? actions.removeWater(item.day) : actions.addWater(item.day))}>
                <i aria-hidden="true" />
              </button>
            ))}
          </div>
          <p className="cc-note">{ml} of {goal} ml · each glass is 250 ml</p>
        </>
      );
    }
    case "meals": {
      const logged = journal.onDay("meal", item.day).map(r => text((r.body as Obj).meal));
      return <Checks items={ALL_MEALS.map(meal => ({ key: meal, label: meal, done: logged.includes(meal) }))} onToggle={key => actions.toggleMeal(item.day, key)} />;
    }
    case "money":
      return <MoneyRing payloads={payloads} day={item.day} />;
    case "assignment": {
      const a = list(scope("assignments").assignments).find(e => idOf(e) === rest) ?? {};
      const progress = num(a.progress);
      return (
        <>
          {progress ? (
            <div className="cc-progress-row">
              <span className="ld-limit"><i style={{ width: `${Math.min(100, progress)}%`, background: "var(--c)" }} /></span>
              <b>{progress}%</b>
            </div>
          ) : null}
          <Facts rows={[["Next action", text(a.nextAction) || undefined], ["Subject", text(a.subject) || undefined], ["Start by", text(a.startBy) || undefined], ["Due", text(a.due).replace("T", " · ") || undefined]]} />
        </>
      );
    }
    case "exam":
    case "exam-check": {
      const examId = prefix === "exam" ? rest : rest.slice(0, rest.indexOf(":"));
      const exam = list(scope("exams").exams).find(e => idOf(e) === examId) ?? {};
      const checkpoints = list(exam.checkpoints);
      return (
        <>
          <p className="cc-note">{text(exam.title, "Exam")}{exam.date ? ` · ${text(exam.date).replace("T", " · ")}` : ""}</p>
          {checkpoints.length ? (
            <Checks
              items={checkpoints.map(c => ({ key: idOf(c, "label"), label: text(c.label, "Checkpoint"), note: [text(c.date), c.minutes ? `${num(c.minutes)} min` : ""].filter(Boolean).join(" · "), done: Boolean(c.done) }))}
              onToggle={(key, done) => actions.toggleCheckpoint(examId, key, done)}
            />
          ) : null}
        </>
      );
    }
    case "course-ms":
    case "course-work": {
      const courseId = rest.slice(0, rest.indexOf(":"));
      const course = list(scope("courses").courses).find(c => idOf(c) === courseId) ?? {};
      const parts = [...list(course.milestones).map(p => ({ p, kind: "course-ms" })), ...list(course.work).map(p => ({ p, kind: "course-work" }))];
      return (
        <>
          <p className="cc-note">{[text(course.code), text(course.title)].filter(Boolean).join(" · ")}</p>
          <Checks
            items={parts.map(({ p, kind }) => ({ key: `${kind}:${courseId}:${idOf(p, "label")}`, label: text(p.label, "Item"), note: text(p.due), done: Boolean(p.done) }))}
            onToggle={(key, done) => actions.complete({ ...item, key, title: parts.find(({ p, kind }) => `${kind}:${courseId}:${idOf(p, "label")}` === key)?.p.label as string ?? item.title }, done)}
          />
        </>
      );
    }
    case "resp": {
      const resp = scope("responsibilities");
      const entry = list(resp.responsibilities).find(e => idOf(e) === rest) ?? {};
      const history = list(resp.history).filter(h => text(h.title) === text(entry.title)).slice(0, 4);
      return <Facts rows={[["Repeats", text(entry.cadence) || undefined], ["Last done", text(entry.lastDone) || undefined], ["Next due", text(entry.nextDue) || undefined], ["Recently", history.map(h => text(h.date)).join(", ") || undefined]]} />;
    }
    case "time-block": {
      const block = list(scope("time").blocks).find(b => idOf(b) === rest) ?? {};
      return <Facts rows={[["When", item.start ? `${item.start}${item.end ? `–${item.end}` : ""}` : undefined], ["Length", block.minutes ? `${num(block.minutes)} min` : undefined], ["Kind", text(block.category) || undefined]]} />;
    }
    case "event": {
      const id = rest.split(":")[0];
      const event = list(scope("calendar-events").events).find(e => idOf(e) === id) ?? {};
      return <Facts rows={[["When", item.start ? `${item.start}${item.end ? `–${item.end}` : ""}` : "All day"], ["Where", text(event.location) || undefined], ["Repeats", event.repeat && event.repeat !== "none" ? text(event.repeat) : undefined], ["Note", text(event.note) || undefined]]} />;
    }
    default:
      return <Facts rows={[["When", item.start ? `${item.start}${item.end ? `–${item.end}` : ""}` : undefined], ["Details", item.detail]]} />;
  }
}
