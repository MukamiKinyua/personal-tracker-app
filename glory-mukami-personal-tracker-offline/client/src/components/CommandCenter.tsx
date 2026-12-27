// The dashboard's day: which day is shown, what is left to do on it across
// every page, and whether the journal is saved. Ticking here changes the
// record on its own page (useChecklistActions); nothing is copied.
import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { useCalendarData } from "@/hooks/useCalendarData";
import { useChecklistActions } from "@/hooks/useChecklistActions";
import { requestNewEvent } from "@/lib/calendarHandoff";
import {
  buildChecklist,
  checklistCounts,
  localDay,
  shiftDay,
  type ChecklistHabit,
  type ChecklistHabitRecord,
  type ChecklistItem,
} from "@/lib/dayChecklist";
import { activityItems } from "@/lib/dayActivities";
import { workoutRoutineById, workoutRoutines } from "@/lib/workoutStudio";
import { CATEGORY_BY_KEY, collectCalendarItems } from "@/lib/unifiedCalendar";
import { ChecklistDetail } from "./ChecklistDetail";
import type { JournalView } from "@/lib/journalState";
import type { CardAttrs } from "./DashboardComingUp";
import "../command-center.css";

type Filter = "day" | "overdue" | "upcoming" | "done" | "all";
type Grouping = "time" | "page" | "type";

const FILTERS: Array<[Filter, string]> = [
  ["day", "To do"],
  ["overdue", "Overdue"],
  ["upcoming", "Next 7 days"],
  ["done", "Done"],
  ["all", "Everything"],
];
const KIND_LABEL: Record<ChecklistItem["kind"], string> = {
  task: "Tasks",
  habit: "Habits",
  deadline: "Deadlines",
  scheduled: "Planned",
  event: "Events",
  activity: "Practice",
  routine: "Routines",
  summary: "At a glance",
};
const HABIT_COLOR = "#9466e6";

export type DashboardPrefs = {
  snoozed: Record<string, string>;
};

const dayLabel = (day: string, today: string) => {
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  if (day === shiftDay(today, -1)) return "Yesterday";
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
};
const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

export function CommandCenter({
  habits,
  habitRecords,
  toggleHabit,
  prefs,
  setPrefs,
  onOpen,
  ...cardAttrs
}: CardAttrs & {
  habits: ChecklistHabit[];
  habitRecords: ChecklistHabitRecord[];
  toggleHabit: (habitId: string, day: string, done: boolean) => void;
  prefs: DashboardPrefs;
  setPrefs: (update: (current: DashboardPrefs) => DashboardPrefs) => void;
  onOpen: (view: JournalView) => void;
}) {
  const journal = useRecordStore();
  const today = journal.today;
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState<Filter>("day");
  const [grouping, setGrouping] = useState<Grouping>("time");
  const [page, setPage] = useState<string>("all");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [showRecords, setShowRecords] = useState(false);
  const [draft, setDraft] = useState("");
  const actions = useChecklistActions({ toggleHabit, today });

  const { payloads, store } = useCalendarData();
  const calendar = useMemo(
    () => collectCalendarItems(payloads, store, { from: shiftDay(day, -45), to: shiftDay(day, 8), today }),
    [payloads, store, day, today]
  );
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const tasks = useMemo(
    () =>
      journal.inScope("task").map(record => {
        const body = record.body as Record<string, unknown>;
        return {
          id: record.id,
          title: String(body.title ?? ""),
          when: String(body.when ?? ""),
          done: Boolean(body.done),
          priority: typeof body.priority === "string" ? body.priority : undefined,
          due: typeof body.due === "string" ? body.due : undefined,
          completedAt: typeof body.completedAt === "string" ? body.completedAt : undefined,
        };
      }),
    [journal]
  );
  // What this screen has just changed wins over the calendar's copy, which refreshes a little later.
  const live = useMemo(() => {
    const out: Record<string, unknown> = { ...payloads };
    for (const [name, value] of Object.entries(actions.live)) if (value && Object.keys(value).length) out[name] = value;
    return out;
  }, [payloads, actions.live]);
  const activities = useMemo(() => {
    const studio = (live["workout-studio"] ?? {}) as Record<string, unknown>;
    const routineId = workoutRoutines.some(r => r.id === studio.routineId) ? (studio.routineId as (typeof workoutRoutines)[number]["id"]) : "core";
    const routine = workoutRoutineById(routineId);
    const completed = (studio.completed ?? {}) as Record<string, unknown>;
    const at = (studio.completedAt ?? {}) as Record<string, unknown>;
    const doneToday = routine.exercises.filter(ex => completed[ex.id] && localDay(new Date(Number(at[ex.id]) || 0)) === today).length;
    const used = Boolean(studio.routineId) || Object.keys(at).length > 0;
    return activityItems(
      {
        payloads: live,
        waterMl: journal.onDay("water", day).reduce((t, r) => t + (Number(r.body.amountMl) || 0), 0),
        waterGoal: journal.preferences.waterGoalMl || 2000,
        meals: journal.onDay("meal", day).map(r => String(r.body.meal ?? "")),
        workout: used ? { label: routine.label, done: doneToday, total: routine.exercises.length, used } : null,
      },
      day,
      today
    );
  }, [live, journal, day, today]);
  const input = { calendar, tasks, habits, habitRecords, today, nowMinutes, snoozed: prefs.snoozed, now };
  const list = useMemo(() => buildChecklist({ ...input, day, activities }), [calendar, tasks, habits, habitRecords, today, day, prefs.snoozed, activities]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = checklistCounts(list);
  const upcoming = useMemo(() => {
    if (filter !== "upcoming") return [];
    const out: ChecklistItem[] = [];
    for (let i = 1; i <= 7; i++) {
      const next = buildChecklist({ ...input, day: shiftDay(day, i) });
      out.push(...next.items.filter(item => !item.done && item.kind !== "habit"));
    }
    return out;
  }, [filter, calendar, tasks, day, prefs.snoozed]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    let items: ChecklistItem[];
    switch (filter) {
      case "overdue":
        items = list.overdue;
        break;
      case "upcoming":
        items = upcoming;
        break;
      case "done":
        items = list.items.filter(item => item.done);
        break;
      case "all":
        items = [...list.overdue, ...list.items];
        break;
      default:
        // A row stays while its drop-down is open, so finishing it from inside does not whisk it away.
        items = [...list.overdue, ...list.items.filter(item => !item.done || `${item.key}|${item.day}` === openMenu)];
    }
    return page === "all" ? items : items.filter(item => item.view === page);
  }, [filter, list, upcoming, page, openMenu]);

  const pages = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of [...list.overdue, ...list.items]) if (!seen.has(item.view)) seen.set(item.view, item.source);
    return Array.from(seen.entries());
  }, [list]);

  const groups = useMemo(() => {
    const out = new Map<string, ChecklistItem[]>();
    const keyFor = (item: ChecklistItem) => {
      if (grouping === "page") return item.source;
      if (grouping === "type") return KIND_LABEL[item.kind];
      if (item.status === "overdue") return "Overdue";
      if (filter === "upcoming") return dayLabel(item.day, today);
      if (!item.start) return "Any time";
      const hour = Number(item.start.slice(0, 2));
      return hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";
    };
    for (const item of shown) out.set(keyFor(item), [...(out.get(keyFor(item)) ?? []), item]);
    return Array.from(out.entries());
  }, [shown, grouping, filter, today]);

  const tick = (item: ChecklistItem) => {
    const ok = actions.complete(item, !item.done);
    if (!ok && item.canComplete) toast("Could not change that here. Open its page to update it.");
  };
  const snooze = (item: ChecklistItem, hours: number) => {
    const until = new Date(Date.now() + hours * 3_600_000).toISOString();
    setPrefs(current => ({ ...current, snoozed: { ...pruneSnoozes(current.snoozed), [item.key]: until } }));
    toast(`Snoozed until ${new Date(until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`, {
      action: { label: "Undo", onClick: () => unsnooze(item) },
    });
    setOpenMenu(null);
  };
  const unsnooze = (item: ChecklistItem) =>
    setPrefs(current => {
      const snoozed = { ...current.snoozed };
      delete snoozed[item.key];
      return { ...current, snoozed };
    });
  const move = (item: ChecklistItem, to: string | "later" | "today") => {
    if (!actions.move(item, to)) toast("Could not move that here. Open its page to change the date.");
    setOpenMenu(null);
  };
  const addTask = () => {
    const title = draft.trim();
    if (!title) return;
    if (day === today) {
      journal.add({
        scope: "task",
        body: { title, when: "today", due: "Today", area: "Life admin", priority: "Medium", nextStep: "", note: "", done: false, subtasks: [] },
        undoLabel: `Added ${title}`,
      });
    } else {
      // Tasks have no dates; for another day, put it on that day's plan instead.
      journal.add({
        scope: "plan",
        body: { title, done: false },
        period: { start: new Date(`${day}T09:00:00`).toISOString() },
        undoLabel: `Planned ${title} for ${shortDay(day)}`,
      });
    }
    setDraft("");
  };

  const sync = journal.sync;
  const syncText = !journal.online
    ? `Offline · ${journal.pendingWrites ? `${journal.pendingWrites} change${journal.pendingWrites === 1 ? "" : "s"} saved here, sending when back online` : "everything is saved on this device"}`
    : journal.pendingWrites
      ? `Saving ${journal.pendingWrites} change${journal.pendingWrites === 1 ? "" : "s"}…`
      : sync.lastError
        ? "Last sync failed · changes are kept here"
        : sync.lastSyncedAt
          ? `Synced ${new Date(sync.lastSyncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
          : "Saved on this device";
  const progress = counts.actionable ? counts.done / counts.actionable : 0;

  return (
    <section className="ld-cell ld-glass ld-span-12 cc" aria-label="Your day across every page" {...cardAttrs}>
      <div className="cc-head">
        <div className="cc-daynav" role="group" aria-label="Which day">
          <button type="button" className="cc-icon" onClick={() => setDay(shiftDay(day, -1))} aria-label="Previous day"><ChevronLeft size={16} /></button>
          <div className="cc-day">
            <span className="ld-label">{day === today ? "today" : day < today ? "looking back" : "looking ahead"}</span>
            <h3>{dayLabel(day, today)}</h3>
            <small>{new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</small>
          </div>
          <button type="button" className="cc-icon" onClick={() => setDay(shiftDay(day, 1))} aria-label="Next day"><ChevronRight size={16} /></button>
          {day !== today ? <button type="button" className="ld-pill" onClick={() => setDay(today)}>Back to today</button> : null}
          <label className="cc-pick">
            <span className="sr-only">Pick a day</span>
            <input type="date" value={day} onChange={event => event.target.value && setDay(event.target.value)} />
          </label>
        </div>
        <dl className="cc-counts">
          <div><dt>Done</dt><dd>{counts.done}<small> of {counts.actionable}</small></dd></div>
          <div><dt>Left</dt><dd>{counts.remaining}</dd></div>
          {day === today ? <div className={counts.overdue ? "is-alert" : ""}><dt>Overdue</dt><dd>{counts.overdue}</dd></div> : null}
          <div><dt>Events</dt><dd>{counts.events}</dd></div>
          <div><dt>Logged</dt><dd>{list.records.length}</dd></div>
        </dl>
        <div className="cc-progress" role="img" aria-label={`${counts.done} of ${counts.actionable} things to do are done`}>
          <i style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <div className={`cc-sync${!journal.online ? " is-offline" : sync.lastError ? " is-error" : ""}`} role="status">
          <i aria-hidden="true" />
          <span>{syncText}</span>
          {journal.online && (journal.pendingWrites || sync.lastError) ? (
            <button type="button" onClick={() => journal.syncNow()}>Sync now</button>
          ) : null}
        </div>
      </div>

      <div className="cc-tools">
        <div className="ld-pill-row" role="radiogroup" aria-label="Show">
          {FILTERS.filter(([key]) => key !== "overdue" || day === today).map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={filter === key} className={`ld-pill${filter === key ? " is-on" : ""}`} onClick={() => setFilter(key)}>
              {label}
              {key === "overdue" && counts.overdue ? ` · ${counts.overdue}` : ""}
            </button>
          ))}
        </div>
        <div className="cc-selects">
          <label>
            Group
            <select value={grouping} onChange={event => setGrouping(event.target.value as Grouping)}>
              <option value="time">By time</option>
              <option value="page">By page</option>
              <option value="type">By type</option>
            </select>
          </label>
          <label>
            Page
            <select value={page} onChange={event => setPage(event.target.value)}>
              <option value="all">All pages</option>
              {pages.map(([view, source]) => <option key={view} value={view}>{source}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="cc-list">
        {groups.length ? (
          groups.map(([label, items]) => (
            <div key={label} className="cc-group">
              <span className="ld-label">{label} <small>{items.length}</small></span>
              <ul>
                {items.map(item => {
                  const color = item.category === "habit" ? HABIT_COLOR : CATEGORY_BY_KEY[item.category]?.color ?? "#fff";
                  const key = `${item.key}|${item.day}`;
                  return (
                    <li key={key} className={`cc-item is-${item.status}${item.done ? " is-done" : ""}${openMenu === key ? " is-open" : ""}`} style={{ ["--c" as string]: color }}>
                      {item.canComplete && !(item.category === "habit" && item.day > today) ? (
                        <button type="button" className="cc-check" onClick={() => tick(item)} aria-pressed={item.done} aria-label={`${item.done ? "Mark not done" : "Mark done"}: ${item.title}`}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
                        </button>
                      ) : (
                        <span className="cc-dot" aria-hidden="true" />
                      )}
                      <div className="cc-main">
                        <b>{item.title}</b>
                        <small>
                          {item.source}
                          {item.start ? ` · ${item.start}${item.end ? `–${item.end}` : ""}` : ""}
                          {item.status === "overdue" ? ` · was due ${shortDay(item.day)}` : ""}
                          {filter === "upcoming" ? ` · ${shortDay(item.day)}` : ""}
                          {item.priority && item.priority !== "Medium" ? ` · ${item.priority} priority` : ""}
                          {item.detail ? ` · ${item.detail}` : ""}
                        </small>
                      </div>
                      {item.status === "now" ? <span className="cc-badge is-now">Now</span> : null}
                      {item.status === "overdue" ? <span className="cc-badge is-overdue">Overdue</span> : null}
                      {item.status === "snoozed" ? (
                        <button type="button" className="cc-badge" onClick={() => unsnooze(item)} title="Show it again now">
                          Snoozed to {new Date(item.snoozedUntil!).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                        </button>
                      ) : null}
                      <div className="cc-more">
                        <button type="button" className="cc-icon cc-toggle" aria-expanded={openMenu === key} aria-controls={`cc-drop-${key}`} aria-label={`${openMenu === key ? "Hide" : "Show"} details for ${item.title}`} onClick={() => setOpenMenu(openMenu === key ? null : key)}><ChevronDown size={16} aria-hidden="true" /></button>
                      </div>
                      {openMenu === key ? (
                        <div className="cc-drop" id={`cc-drop-${key}`}>
                          <ChecklistDetail item={item} payloads={live} today={today} habitRecords={habitRecords} toggleHabit={toggleHabit} actions={actions} />
                          <div className="cc-drop-actions">
                            {!item.done && item.kind !== "event" && item.kind !== "summary" && item.status !== "snoozed" && day === today ? (
                              <>
                                <button type="button" onClick={() => snooze(item, 1)}>Snooze 1 hour</button>
                                <button type="button" onClick={() => snooze(item, 3)}>Snooze 3 hours</button>
                              </>
                            ) : null}
                            {item.canMove && item.kind === "task" ? (
                              <button type="button" onClick={() => move(item, "later")}>Move to Later</button>
                            ) : null}
                            {item.canMove && item.kind !== "task" ? (
                              <>
                                <button type="button" onClick={() => move(item, shiftDay(today, 1))}>Move to tomorrow</button>
                                <label className="cc-menu-date">
                                  Move to
                                  <input type="date" min={today} onChange={event => event.target.value && move(item, event.target.value)} />
                                </label>
                              </>
                            ) : null}
                            <button type="button" onClick={() => onOpen(item.view as JournalView)}>Open {item.source.toLowerCase()} page</button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        ) : (
          <p className="ld-muted cc-empty">
            {filter === "overdue"
              ? "Nothing overdue."
              : filter === "done"
                ? "Nothing ticked off yet."
                : filter === "upcoming"
                  ? "Nothing dated in the next week."
                  : day === today
                    ? "Nothing left to do today across your pages."
                    : `Nothing planned for ${dayLabel(day, today).toLowerCase()}.`}
          </p>
        )}
      </div>

      <form className="cc-add" onSubmit={event => { event.preventDefault(); addTask(); }}>
        <input value={draft} onChange={event => setDraft(event.target.value)} placeholder={day === today ? "Add a task for today" : `Plan something for ${shortDay(day)}`} aria-label={day === today ? "New task for today" : `New plan for ${shortDay(day)}`} />
        <button type="submit" className="ld-act" disabled={!draft.trim()}>Add</button>
        <button type="button" className="ld-act" onClick={() => requestNewEvent({ date: day })}>New event…</button>
      </form>

      {list.records.length ? (
        <div className="cc-records">
          <button type="button" className="cc-records-toggle" aria-expanded={showRecords} onClick={() => setShowRecords(open => !open)}>
            Logged {day === today ? "today" : `on ${shortDay(day)}`} · {list.records.length} <span aria-hidden="true">{showRecords ? "−" : "+"}</span>
          </button>
          {showRecords ? (
            <ul>
              {list.records.map(record => (
                <li key={record.id} style={{ ["--c" as string]: CATEGORY_BY_KEY[record.category]?.color ?? "#fff" }}>
                  <span className="cc-dot" aria-hidden="true" />
                  <span>{record.source}: {record.title}{record.detail ? ` · ${record.detail}` : ""}</span>
                  <button type="button" className="cc-link" onClick={() => onOpen(record.view as JournalView)} aria-label={`Open ${record.source}`}><ArrowRight size={13} /></button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Drops snoozes that have run out, so the saved list stays small. */
function pruneSnoozes(snoozed: Record<string, string>): Record<string, string> {
  const now = Date.now();
  return Object.fromEntries(Object.entries(snoozed).filter(([, until]) => Date.parse(until) > now));
}

export { localDay };
