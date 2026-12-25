/**
 * The Calendar: every dated thing in the journal on one timeline, plus the
 * events a person adds here. See lib/unifiedCalendar.ts for what appears and
 * why; this file is only the views.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { useCalendarData } from "@/hooks/useCalendarData";
import { useExtraScope } from "@/hooks/useExtraScope";
import {
  REMINDER_CHOICES,
  REPEAT_LABELS,
  addDays,
  isClock,
  isDayKey,
  minutesOf,
  normaliseEvents,
  type EventRepeat,
  type UserCalendarEvent,
} from "@/lib/core/calendarEvents";
import {
  CAL_CATEGORIES,
  CATEGORY_BY_KEY,
  collectCalendarItems,
  itemsByDay,
  layoutTimed,
  matchesQuery,
  monthDays,
  overlappingIds,
  weekDays,
  type CalCategory,
  type CalItem,
} from "@/lib/unifiedCalendar";
import "../../calendar.css";
import { JournalActions } from "./shared";
import { CALENDAR_NEW_EVENT, clearNewEventRequest, peekNewEventRequest } from "@/lib/calendarHandoff";
import { useIsJournalGhost } from "@/hooks/journalGhost";

type CalView = "month" | "week" | "day" | "agenda" | "timeline";

const VIEW_LABELS: Record<CalView, string> = { month: "Month", week: "Week", day: "Day", agenda: "Agenda", timeline: "Timeline" };

const TIMELINE_SPANS = [7, 30, 90, 365];

const PAGE_NAMES: Record<string, string> = {
  assignments: "Assignments", exams: "Exams", courses: "Courses", studySessions: "Study Sessions",
  tasks: "Tasks", time: "Time", productivity: "Focus", responsibilities: "Responsibilities",
  environment: "Environment", finances: "Finances", purchases: "Purchases", social: "Social Life",
  family: "Family", experiences: "Experiences", sleep: "Sleep", workouts: "Workouts", habits: "Habits",
  wellbeing: "Wellbeing", cycle: "Cycle", goals: "Goals", learning: "Learning",
  certifications: "Certifications", internships: "Internships", achievements: "Achievements",
  hobbies: "Hobbies", documents: "Documents", security: "Security", exportData: "Export",
};

type Draft = {
  title: string;
  date: string;
  allDay: boolean;
  start: string;
  end: string;
  endDate: string;
  repeat: EventRepeat;
  repeatUntil: string;
  reminder: string;
  location: string;
  note: string;
};

const blankDraft = (date: string, start = "09:00"): Draft => {
  const endMin = Math.min(23 * 60 + 59, minutesOf(start) + 60);
  return {
    title: "",
    date,
    allDay: false,
    start,
    end: `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`,
    endDate: "",
    repeat: "none",
    repeatUntil: "",
    reminder: "30",
    location: "",
    note: "",
  };
};

function fmt(day: string, locale: string | undefined, options: Intl.DateTimeFormatOptions) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12).toLocaleDateString(locale || undefined, options);
}

function timeRange(item: CalItem) {
  if (!item.start) return item.continues ? "Continues" : item.kind === "logged" ? "Logged" : "All day";
  return item.end ? `${item.start}–${item.end}` : item.start;
}

/** All-day events have no start time, so their reminders count from 09:00 on the day. */
function reminderLabel(value: number | null, label: string, allDay: boolean) {
  if (!allDay || value === null) return label;
  if (value === 0) return "At 09:00 on the day";
  if (value === 1440) return "09:00 the day before";
  return `${label} 09:00`;
}

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-event`;
}

const initialStore = {
  events: [] as UserCalendarEvent[],
  view: "month" as CalView,
  hidden: {} as Partial<Record<CalCategory, boolean>>,
  showLogged: true,
};

export function CalendarPage({
  onContents,
  onCover,
  onNavigate,
}: {
  onContents: () => void;
  onCover: () => void;
  onNavigate: (view: string) => void;
}) {
  const data = useCalendarData();
  const journal = useRecordStore();
  const notificationsOn = journal.preferences.notifications?.enabled !== false;
  const [saved, setSaved] = useExtraScope("calendar-events", initialStore);
  const events = useMemo(() => normaliseEvents(saved.events), [saved.events]);
  const view: CalView = (["month", "week", "day", "agenda", "timeline"] as const).includes(saved.view) ? saved.view : "month";
  const hidden = saved.hidden ?? {};
  const showLogged = saved.showLogged !== false;

  const today = data.today;
  const [cursor, setCursor] = useState(today);
  const [selected, setSelected] = useState(today);
  const [query, setQuery] = useState("");
  const [agendaDays, setAgendaDays] = useState(30);
  const [timelineDays, setTimelineDays] = useState(30);
  const [sourceFilter, setSourceFilter] = useState("");
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // The range the current view needs, plus a little either side for padding days.
  const range = useMemo(() => {
    if (view === "month") {
      const days = monthDays(cursor, data.weekStartsOn);
      return { from: days[0], to: days[days.length - 1] };
    }
    if (view === "week") {
      const days = weekDays(cursor, data.weekStartsOn);
      return { from: days[0], to: days[6] };
    }
    if (view === "day") return { from: cursor, to: cursor };
    if (view === "timeline") return { from: addDays(today, -(timelineDays - 1)), to: today };
    return { from: cursor, to: addDays(cursor, agendaDays - 1) };
  }, [view, cursor, data.weekStartsOn, agendaDays, timelineDays, today]);

  const payloads = useMemo(() => ({ ...data.payloads, "calendar-events": { events } }), [data.payloads, events]);

  const allItems = useMemo(
    () => collectCalendarItems(payloads, data.store, { ...range, today }),
    [payloads, data.store, range, today]
  );
  const counts = useMemo(() => {
    const c = Object.fromEntries(CAL_CATEGORIES.map(k => [k.key, 0])) as Record<CalCategory, number>;
    for (const item of allItems) if (showLogged || item.kind !== "logged") c[item.category] += 1;
    return c;
  }, [allItems, showLogged]);
  // The timeline is what happened: logged records and finished items only.
  const happened = (item: CalItem) => item.kind === "logged" || Boolean(item.done);
  const timelineSources = useMemo(
    () => (view === "timeline" ? Array.from(new Set(allItems.filter(happened).map(i => i.source))).sort() : []),
    [allItems, view]
  );
  const visible = useMemo(
    () =>
      allItems.filter(item => {
        if (hidden[item.category] === true || !matchesQuery(item, query)) return false;
        if (view === "timeline") return happened(item) && (!sourceFilter || item.source === sourceFilter);
        return showLogged || item.kind !== "logged";
      }),
    [allItems, hidden, showLogged, query, view, sourceFilter]
  );
  const byDay = useMemo(() => itemsByDay(visible), [visible]);

  const setView = (next: CalView) => setSaved(s => ({ ...s, view: next }));

  function step(direction: -1 | 1) {
    if (view === "month") {
      const [y, m] = cursor.split("-").map(Number);
      const target = new Date(Date.UTC(y, m - 1 + direction, 1)).toISOString().slice(0, 10);
      setCursor(target);
      setSelected(target.slice(0, 7) === today.slice(0, 7) ? today : target);
    } else if (view === "week") {
      setCursor(addDays(cursor, 7 * direction));
      setSelected(addDays(selected, 7 * direction));
    } else if (view === "day") {
      setCursor(addDays(cursor, direction));
      setSelected(addDays(cursor, direction));
    } else setCursor(addDays(cursor, agendaDays * direction));
  }

  function goToday() {
    setCursor(today);
    setSelected(today);
  }

  function openDay(day: string) {
    setCursor(day);
    setSelected(day);
    setView("day");
  }

  const title = useMemo(() => {
    if (view === "month") return fmt(cursor, data.locale, { month: "long", year: "numeric" });
    if (view === "day") return fmt(cursor, data.locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if (view === "timeline") return timelineDays === 7 ? "The last week" : timelineDays === 365 ? "The last year" : `The last ${timelineDays} days`;
    const from = range.from;
    const to = range.to;
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return `${fmt(from, data.locale, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })} – ${fmt(to, data.locale, { day: "numeric", month: "short", year: "numeric" })}`;
  }, [view, cursor, range, data.locale, timelineDays]);

  /* ---------------------------------------------------------- events */

  function beginCreate(date = selected, start?: string) {
    setError("");
    setEditing({ id: null, draft: blankDraft(date, start && isClock(start) ? start : "09:00") });
  }

  function beginEdit(id: string) {
    const event = events.find(e => e.id === id);
    if (!event) return;
    setError("");
    setEditing({
      id,
      draft: {
        title: event.title,
        date: event.date,
        allDay: event.allDay,
        start: event.start ?? "09:00",
        end: event.end ?? "10:00",
        endDate: event.endDate ?? "",
        repeat: event.repeat,
        repeatUntil: event.repeatUntil ?? "",
        reminder: event.reminder === null ? "none" : String(event.reminder),
        location: event.location ?? "",
        note: event.note ?? "",
      },
    });
  }

  // A request from search or quick-add opens the form here, on the selected day.
  // The page turn paints extra "ghost" copies of this page; only the live one
  // may take the request, or a ghost would swallow it.
  const isGhost = useIsJournalGhost();
  const appliedRequest = useRef<string | null>(null);
  useEffect(() => {
    if (isGhost) return;
    const take = () => {
      const request = peekNewEventRequest();
      if (!request) return;
      // Once per request in this copy of the page, so picking another day
      // while the form is open never resets what has been typed.
      const key = JSON.stringify(request);
      if (appliedRequest.current === key) return;
      appliedRequest.current = key;
      const day = request.date && isDayKey(request.date) ? request.date : selected;
      setError("");
      setEditing({ id: null, draft: { ...blankDraft(day, request.start && isClock(request.start) ? request.start : "09:00"), title: request.title ?? "" } });
    };
    take();
    window.addEventListener(CALENDAR_NEW_EVENT, take);
    return () => window.removeEventListener(CALENDAR_NEW_EVENT, take);
  }, [selected, isGhost]);

  // Saving or cancelling the form finishes any request it was opened for.
  const hadForm = useRef(false);
  useEffect(() => {
    if (isGhost) return;
    if (editing) hadForm.current = true;
    else if (hadForm.current) {
      hadForm.current = false;
      clearNewEventRequest();
    }
  }, [editing, isGhost]);

  useEffect(() => {
    if (!editing) return;
    const t = window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      formRef.current?.querySelector<HTMLInputElement>("input[name='title']")?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(t);
  }, [editing?.id, editing === null]); // eslint-disable-line react-hooks/exhaustive-deps

  function saveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const d = editing.draft;
    const name = d.title.trim();
    if (!name) return setError("Give the event a name.");
    if (!isDayKey(d.date)) return setError("Choose a date.");
    if (!d.allDay && (!isClock(d.start) || !isClock(d.end))) return setError("Choose a start and end time, or make it all day.");
    if (d.allDay && d.endDate && (!isDayKey(d.endDate) || d.endDate < d.date)) return setError("The last day can't be before the first.");
    if (d.repeat !== "none" && d.repeatUntil && (!isDayKey(d.repeatUntil) || d.repeatUntil < d.date))
      return setError("“Repeat until” can't be before the first day.");
    const now = new Date().toISOString();
    const existing = editing.id ? events.find(ev => ev.id === editing.id) : undefined;
    const event: UserCalendarEvent = {
      id: editing.id ?? newId(),
      title: name,
      date: d.date,
      allDay: d.allDay,
      start: d.allDay ? undefined : d.start,
      end: d.allDay ? undefined : d.end,
      endDate: d.allDay && d.endDate && d.endDate > d.date ? d.endDate : undefined,
      repeat: d.repeat,
      repeatUntil: d.repeat !== "none" && d.repeatUntil ? d.repeatUntil : undefined,
      skipped: existing?.skipped ?? [],
      reminder: d.reminder === "none" ? null : Number(d.reminder),
      location: d.location.trim(),
      note: d.note.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    setSaved(s => ({
      ...s,
      events: editing.id ? normaliseEvents(s.events).map(ev => (ev.id === editing.id ? event : ev)) : [...normaliseEvents(s.events), event],
    }));
    toast(`${editing.id ? "Updated" : "Added"} “${name}” · ${fmt(d.date, data.locale, { weekday: "short", day: "numeric", month: "short" })}`);
    setEditing(null);
    setSelected(d.date);
    if (view !== "agenda") setCursor(d.date);
  }

  const removeEvent = useCallback(
    (id: string, occurrence?: string) => {
      const before = normaliseEvents(saved.events);
      const event = before.find(e => e.id === id);
      if (!event) return;
      const onlyThis = Boolean(occurrence) && event.repeat !== "none";
      const after = onlyThis
        ? before.map(e => (e.id === id ? { ...e, skipped: [...(e.skipped ?? []), occurrence!] } : e))
        : before.filter(e => e.id !== id);
      setSaved(s => ({ ...s, events: after }));
      if (editing?.id === id) setEditing(null);
      toast(onlyThis ? `Removed “${event.title}” on ${fmt(occurrence!, data.locale, { day: "numeric", month: "short" })}` : `Removed “${event.title}”`, {
        action: { label: "Undo", onClick: () => setSaved(s => ({ ...s, events: before })) },
      });
    },
    [saved.events, setSaved, editing, data.locale]
  );

  /* ---------------------------------------------------------- keyboard */

  function onGridKey(e: React.KeyboardEvent) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in moves) {
      e.preventDefault();
      const next = addDays(selected, moves[e.key]);
      setSelected(next);
      if (next.slice(0, 7) !== cursor.slice(0, 7)) setCursor(next);
      window.setTimeout(() => gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus(), 0);
    } else if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      openDay(selected);
    }
  }

  /* ---------------------------------------------------------- render bits */

  const renderItem = (item: CalItem, overlaps?: Set<string>) => {
    const cat = CATEGORY_BY_KEY[item.category];
    const overdue = item.kind === "due" && !item.done && item.day < today;
    // Logged items say so in the time column; badges are for what still matters.
    const status = item.kind === "logged" ? null : item.done ? "Done" : overdue ? "Overdue" : item.kind === "due" ? "Due" : null;
    return (
      <li
        key={item.id}
        className={[
          "cal-item",
          `is-${item.kind}`,
          item.done ? "is-done" : "",
          overdue ? "is-overdue" : "",
        ].filter(Boolean).join(" ")}
        style={{ "--cal-color": cat.color } as React.CSSProperties}
      >
        <span className="cal-item-time">{timeRange(item)}</span>
        <div className="cal-item-copy">
          <b>{item.title}</b>
          <small>
            <span className="cal-item-cat">{cat.label}</span> · {item.source}
            {item.detail ? ` · ${item.detail}` : ""}
            {item.projected ? " · repeats" : ""}
          </small>
          <span className="cal-item-badges">
            {status ? <em className={`cal-badge is-${status.toLowerCase()}`}>{status}</em> : null}
            {overlaps?.has(item.id) ? <em className="cal-badge is-overlap">Overlaps</em> : null}
          </span>
        </div>
        <div className="cal-item-actions">
          {item.eventId ? (
            <>
              <button type="button" onClick={() => beginEdit(item.eventId!)} aria-label={`Edit ${item.title}`}>Edit</button>
              <button
                type="button"
                className="cal-remove"
                onClick={() => removeEvent(item.eventId!, item.projected ? item.occurrence : undefined)}
                aria-label={item.projected ? `Remove ${item.title} on this day only` : `Remove ${item.title}`}
              >
                {item.projected ? "Remove this day" : "Remove"}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => onNavigate(item.view)} aria-label={`Open ${item.title} in ${PAGE_NAMES[item.view] ?? item.view}`}>
              Open {PAGE_NAMES[item.view] ?? "page"}
            </button>
          )}
        </div>
      </li>
    );
  };

  const dayList = (day: string, emptyText = "Nothing on this day.") => {
    const items = byDay.get(day) ?? [];
    const overlaps = overlappingIds(items);
    return items.length ? <ul className="cal-list">{items.map(i => renderItem(i, overlaps))}</ul> : <p className="cal-empty">{emptyText}</p>;
  };

  const weekdayNames = useMemo(
    () => weekDays(today, data.weekStartsOn).map(d => fmt(d, data.locale, { weekday: "short" })),
    [today, data.weekStartsOn, data.locale]
  );

  /* ---------------------------------------------------------- views */

  const monthView = () => {
    const days = monthDays(cursor, data.weekStartsOn);
    const month = cursor.slice(0, 7);
    return (
      <>
        <div className="cal-month" role="grid" aria-label={title} ref={gridRef} onKeyDown={onGridKey}>
          <div className="cal-month-row cal-month-head" role="row">
            {weekdayNames.map(name => (
              <span key={name} role="columnheader">{name}</span>
            ))}
          </div>
          {Array.from({ length: days.length / 7 }, (_, w) => (
            <div className="cal-month-row" role="row" key={w}>
              {days.slice(w * 7, w * 7 + 7).map(day => {
                const items = byDay.get(day) ?? [];
                const cats = CAL_CATEGORIES.filter(c => items.some(i => i.category === c.key));
                const isSel = day === selected;
                return (
                  <button
                    key={day}
                    type="button"
                    role="gridcell"
                    data-day={day}
                    tabIndex={isSel ? 0 : -1}
                    aria-selected={isSel}
                    aria-current={day === today ? "date" : undefined}
                    aria-label={`${fmt(day, data.locale, { weekday: "long", day: "numeric", month: "long" })}${day === today ? ", today" : ""}: ${items.length ? `${items.length} item${items.length === 1 ? "" : "s"}${cats.length ? ` (${cats.map(c => c.label).join(", ")})` : ""}` : "nothing"}`}
                    className={[
                      "cal-cell",
                      day.slice(0, 7) !== month ? "is-outside" : "",
                      day === today ? "is-today" : "",
                      isSel ? "is-selected" : "",
                    ].filter(Boolean).join(" ")}
                    onClick={() => setSelected(day)}
                    onDoubleClick={() => openDay(day)}
                  >
                    <span className="cal-cell-num">{Number(day.slice(8))}</span>
                    {items.length ? (
                      <span className="cal-cell-dots" aria-hidden="true">
                        {cats.slice(0, 4).map(c => (
                          <i key={c.key} style={{ background: c.color }} />
                        ))}
                        <small>{items.length}</small>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <section className="cal-day-panel" aria-label="Selected day">
          <div className="cal-day-panel-head">
            <div>
              <b>{fmt(selected, data.locale, { weekday: "long", day: "numeric", month: "long" })}</b>
              <small>{selected === today ? "Today" : `${(byDay.get(selected) ?? []).length} item${(byDay.get(selected) ?? []).length === 1 ? "" : "s"}`}</small>
            </div>
            <div className="cal-day-panel-actions">
              <button type="button" onClick={() => openDay(selected)}>Open day</button>
              <button type="button" className="cal-primary" onClick={() => beginCreate(selected)}>Add event</button>
            </div>
          </div>
          {dayList(selected)}
        </section>
      </>
    );
  };

  const weekView = () => (
    <div className="cal-week">
      {weekDays(cursor, data.weekStartsOn).map(day => (
        <section key={day} className={["cal-week-day", day === today ? "is-today" : ""].filter(Boolean).join(" ")} aria-label={fmt(day, data.locale, { weekday: "long", day: "numeric", month: "long" })}>
          <div className="cal-week-head">
            <button type="button" className="cal-week-date" onClick={() => openDay(day)} aria-label={`Open ${fmt(day, data.locale, { weekday: "long", day: "numeric", month: "long" })}`}>
              <span>{fmt(day, data.locale, { weekday: "short" })}</span>
              <b>{Number(day.slice(8))}</b>
            </button>
            {day === today ? <em className="cal-today-chip">Today</em> : null}
            <button type="button" className="cal-add-small" onClick={() => beginCreate(day)} aria-label={`Add event on ${fmt(day, data.locale, { weekday: "long", day: "numeric", month: "long" })}`}>Add</button>
          </div>
          {dayList(day, "Free")}
        </section>
      ))}
    </div>
  );

  const dayView = () => {
    const items = byDay.get(cursor) ?? [];
    const allDay = items.filter(i => !i.start);
    const laid = layoutTimed(items);
    const firstHour = Math.min(7, ...laid.map(l => Math.floor(l.startMin / 60)));
    const lastHour = Math.max(22, ...laid.map(l => Math.ceil(l.endMin / 60)));
    const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
    const HOUR = 52;
    const nowMin = (() => {
      const d = new Date();
      return d.getHours() * 60 + d.getMinutes();
    })();
    const overlaps = overlappingIds(items);
    return (
      <div className="cal-day">
        <section className="cal-allday" aria-label="All day">
          <div className="cal-section-head">
            <span>All day</span>
            <small>{allDay.length ? `${allDay.length} item${allDay.length === 1 ? "" : "s"}` : "Nothing"}</small>
          </div>
          {allDay.length ? <ul className="cal-list">{allDay.map(i => renderItem(i))}</ul> : null}
        </section>
        <section className="cal-timeline" aria-label="Timed">
          <div className="cal-section-head">
            <span>Through the day</span>
            <small>{laid.length ? `${laid.length} timed${overlaps.size ? ` · ${overlaps.size} overlapping` : ""}` : "Nothing timed — choose an hour to add one"}</small>
          </div>
          <div className="cal-hours" style={{ height: hours.length * HOUR }}>
            {hours.map((h, i) => (
              <button
                key={h}
                type="button"
                className="cal-hour"
                style={{ top: i * HOUR, height: HOUR }}
                onClick={() => beginCreate(cursor, `${String(h).padStart(2, "0")}:00`)}
                aria-label={`Add event at ${String(h).padStart(2, "0")}:00`}
              >
                <span>{String(h).padStart(2, "0")}:00</span>
              </button>
            ))}
            {cursor === today && nowMin >= firstHour * 60 && nowMin <= lastHour * 60 ? (
              <div className="cal-now" style={{ top: ((nowMin - firstHour * 60) / 60) * HOUR }} aria-hidden="true">
                <span>Now</span>
              </div>
            ) : null}
            <div className="cal-blocks">
              {laid.map(l => {
                const cat = CATEGORY_BY_KEY[l.item.category];
                const top = ((l.startMin - firstHour * 60) / 60) * HOUR;
                const height = Math.max(26, ((l.endMin - l.startMin) / 60) * HOUR - 3);
                return (
                  <button
                    key={l.item.id}
                    type="button"
                    className={["cal-block", l.item.done ? "is-done" : ""].filter(Boolean).join(" ")}
                    style={{
                      top,
                      height,
                      "--cal-left": `calc(${(l.lane / l.lanes) * 100}% + 2px)`,
                      "--cal-width": `calc(${100 / l.lanes}% - 4px)`,
                      "--cal-color": cat.color,
                    } as React.CSSProperties}
                    onClick={() => (l.item.eventId ? beginEdit(l.item.eventId) : onNavigate(l.item.view))}
                    aria-label={`${l.item.title}, ${timeRange(l.item)}, ${cat.label}. ${l.item.eventId ? "Edit" : `Open ${PAGE_NAMES[l.item.view] ?? "page"}`}`}
                  >
                    <b>{l.item.title}</b>
                    <small>{timeRange(l.item)} · {cat.label}</small>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
        {laid.length ? (
          <section className="cal-day-list" aria-label="In order">
            <div className="cal-section-head"><span>In order</span></div>
            <ul className="cal-list">{laid.map(l => renderItem(l.item, overlaps))}</ul>
          </section>
        ) : null}
      </div>
    );
  };

  const timelineView = () => {
    const days = Array.from(byDay.keys()).sort().reverse();
    const yesterday = addDays(today, -1);
    const label = (day: string) =>
      day === today ? "Today" : day === yesterday ? "Yesterday" : fmt(day, data.locale, { weekday: "long", day: "numeric", month: "long", ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
    return (
      <div className="cal-agenda cal-timeline-view">
        <div className="cal-timeline-tools">
          <div className="cal-views cal-spans" role="group" aria-label="How far back">
            {TIMELINE_SPANS.map(n => (
              <button key={n} type="button" aria-pressed={timelineDays === n} className={timelineDays === n ? "is-active" : ""} onClick={() => setTimelineDays(n)}>
                {n === 7 ? "Week" : n === 30 ? "Month" : n === 90 ? "3 months" : "Year"}
              </button>
            ))}
          </div>
          <label className="cal-field">
            From page
            <select value={sourceFilter} onChange={e => setSourceFilter(e.target.value)}>
              <option value="">Everything</option>
              {timelineSources.map(src => (
                <option key={src} value={src}>{src}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="cal-hint">
          {visible.length} thing{visible.length === 1 ? "" : "s"} recorded or finished, newest first. The calendar shows a
          single day; this shows how it adds up.
        </p>
        {days.length === 0 ? (
          <p className="cal-empty">Nothing recorded in this period{query || sourceFilter ? " matches these filters" : ""}.</p>
        ) : (
          days.map(day => (
            <section key={day} className="cal-agenda-day">
              <div className="cal-agenda-head">
                <button type="button" className="cal-link-day" onClick={() => openDay(day)}>{label(day)}</button>
                <small className="cal-day-count">{(byDay.get(day) ?? []).length}</small>
              </div>
              {dayList(day)}
            </section>
          ))
        )}
        {timelineDays < 365 ? (
          <div className="cal-agenda-more">
            <button type="button" onClick={() => setTimelineDays(n => TIMELINE_SPANS.find(x => x > n) ?? 365)}>Look further back</button>
          </div>
        ) : null}
      </div>
    );
  };

  const agendaView = () => {
    const days = Array.from(byDay.keys()).sort();
    return (
      <div className="cal-agenda">
        {days.length === 0 ? (
          <p className="cal-empty">Nothing in these {agendaDays} days{query ? " matches your search" : ""}.</p>
        ) : (
          days.map(day => (
            <section key={day} className={["cal-agenda-day", day === today ? "is-today" : ""].filter(Boolean).join(" ")}>
              <div className="cal-agenda-head">
                <button type="button" className="cal-link-day" onClick={() => openDay(day)}>
                  {fmt(day, data.locale, { weekday: "long", day: "numeric", month: "long" })}
                </button>
                {day === today ? <em className="cal-today-chip">Today</em> : null}
              </div>
              {dayList(day)}
            </section>
          ))
        )}
        <div className="cal-agenda-more">
          <button type="button" onClick={() => setAgendaDays(n => n + 30)}>Show 30 more days</button>
        </div>
      </div>
    );
  };

  /* ---------------------------------------------------------- page */

  const draft = editing?.draft;
  const setDraft = (patch: Partial<Draft>) => setEditing(cur => (cur ? { ...cur, draft: { ...cur.draft, ...patch } } : cur));
  const editingEvent = editing?.id ? events.find(e => e.id === editing.id) : undefined;
  const upcomingCount = useMemo(() => {
    const soon = collectCalendarItems(payloads, data.store, { from: today, to: addDays(today, 6), today });
    return soon.filter(i => i.kind !== "logged" && !i.done).length;
  }, [payloads, data.store, today]);

  return (
    <section className="journal-spread calendar-spread glass-scope" aria-labelledby="calendar-title">
      <div className="spread-page calendar-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · calendar</p>
        <h2 id="calendar-title">
          Every date,
          <br />
          <em>one timeline.</em>
        </h2>
        <p className="page-intro">
          Deadlines, plans, birthdays, renewals and what you've already done, gathered from every
          page — plus anything you add here.
        </p>
        <p className="calendar-glance">
          <b>{upcomingCount}</b> open item{upcomingCount === 1 ? "" : "s"} in the next 7 days
        </p>
      </div>

      <div className="spread-page calendar-workbench">
        <section className="cal-toolbar" aria-label="Calendar controls">
          <div className="cal-views" role="group" aria-label="View">
            {(Object.keys(VIEW_LABELS) as CalView[]).map(v => (
              <button key={v} type="button" aria-pressed={view === v} className={view === v ? "is-active" : ""} onClick={() => setView(v)}>
                {VIEW_LABELS[v]}
              </button>
            ))}
          </div>
          <div className="cal-nav" hidden={view === "timeline"}>
            <button type="button" onClick={() => step(-1)} aria-label={`Previous ${view === "agenda" ? `${agendaDays} days` : view}`}>‹</button>
            <button type="button" className="cal-today-btn" onClick={goToday} disabled={cursor === today && selected === today}>Today</button>
            <button type="button" onClick={() => step(1)} aria-label={`Next ${view === "agenda" ? `${agendaDays} days` : view}`}>›</button>
            <h3 className="cal-title" aria-live="polite">{title}</h3>
          </div>
          <div className="cal-tools">
            <label className="cal-jump" hidden={view === "timeline"}>
              <span>Go to</span>
              <input
                type="month"
                value={cursor.slice(0, 7)}
                onChange={e => {
                  if (!/^\d{4}-\d{2}$/.test(e.target.value)) return;
                  const day = `${e.target.value}-01`;
                  const target = day.slice(0, 7) === today.slice(0, 7) ? today : day;
                  setCursor(target);
                  setSelected(target);
                }}
                aria-label="Go to month and year"
              />
            </label>
            <label className="cal-search">
              <span>Search</span>
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find an item" />
            </label>
            <button type="button" className="cal-primary cal-new" onClick={() => beginCreate(view === "day" ? cursor : selected)}>New event</button>
          </div>
          <div className="cal-filters" role="group" aria-label="Show categories">
            {CAL_CATEGORIES.map(c => {
              const shown = hidden[c.key] !== true;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={shown}
                  className={shown ? "is-on" : ""}
                  style={{ "--cal-color": c.color } as React.CSSProperties}
                  onClick={() => setSaved(s => ({ ...s, hidden: { ...(s.hidden ?? {}), [c.key]: shown } }))}
                >
                  <i aria-hidden="true" />
                  {c.label}
                  <small>{counts[c.key]}</small>
                </button>
              );
            })}
            <label className="cal-toggle" hidden={view === "timeline"}>
              <input type="checkbox" checked={showLogged} onChange={e => setSaved(s => ({ ...s, showLogged: e.target.checked }))} />
              Show what's already logged
            </label>
          </div>
        </section>

        {editing && draft ? (
          <form className="cal-form" onSubmit={saveEvent} ref={formRef} aria-label={editing.id ? "Edit event" : "New event"}>
            <div className="cal-section-head">
              <span>{editing.id ? "Edit event" : "New event"}</span>
              <button type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
            <label className="cal-field is-wide">
              Name
              <input name="title" value={draft.title} onChange={e => setDraft({ title: e.target.value })} placeholder="e.g. Dentist, Study group, Trip to Mombasa" maxLength={120} />
            </label>
            <label className="cal-field">
              {draft.allDay ? "First day" : "Date"}
              <input type="date" value={draft.date} onChange={e => setDraft({ date: e.target.value })} />
            </label>
            {draft.allDay ? (
              <label className="cal-field">
                Last day <small>optional</small>
                <input type="date" value={draft.endDate} min={draft.date} onChange={e => setDraft({ endDate: e.target.value })} />
              </label>
            ) : (
              <>
                <label className="cal-field">
                  Starts
                  <input type="time" value={draft.start} onChange={e => setDraft({ start: e.target.value })} />
                </label>
                <label className="cal-field">
                  Ends
                  <input type="time" value={draft.end} onChange={e => setDraft({ end: e.target.value })} />
                </label>
              </>
            )}
            <label className="cal-check is-wide">
              <input type="checkbox" checked={draft.allDay} onChange={e => setDraft({ allDay: e.target.checked })} />
              All day
            </label>
            {!draft.allDay && isClock(draft.start) && isClock(draft.end) && minutesOf(draft.end) <= minutesOf(draft.start) ? (
              <p className="cal-hint is-wide">Ends at or before it starts, so it runs past midnight into the next day.</p>
            ) : null}
            <label className="cal-field">
              Repeats
              <select value={draft.repeat} onChange={e => setDraft({ repeat: e.target.value as EventRepeat })}>
                {(Object.keys(REPEAT_LABELS) as EventRepeat[]).map(r => (
                  <option key={r} value={r}>{REPEAT_LABELS[r]}</option>
                ))}
              </select>
            </label>
            {draft.repeat !== "none" ? (
              <label className="cal-field">
                Until <small>optional</small>
                <input type="date" value={draft.repeatUntil} min={draft.date} onChange={e => setDraft({ repeatUntil: e.target.value })} />
              </label>
            ) : null}
            <label className="cal-field">
              Reminder
              <select value={draft.reminder} onChange={e => setDraft({ reminder: e.target.value })}>
                {REMINDER_CHOICES.map(r => (
                  <option key={String(r.value)} value={r.value === null ? "none" : String(r.value)}>
                    {reminderLabel(r.value, r.label, draft.allDay)}
                  </option>
                ))}
              </select>
            </label>
            {draft.reminder !== "none" && !notificationsOn ? (
              <p className="cal-hint is-wide">Notifications are off in Settings, so this reminder won't show until you turn them on.</p>
            ) : null}
            <label className="cal-field is-wide">
              Place <small>optional</small>
              <input value={draft.location} onChange={e => setDraft({ location: e.target.value })} placeholder="Where" maxLength={120} />
            </label>
            <label className="cal-field is-wide">
              Note <small>optional</small>
              <textarea value={draft.note} onChange={e => setDraft({ note: e.target.value })} rows={2} maxLength={1000} />
            </label>
            {error ? <p className="cal-error is-wide" role="alert">{error}</p> : null}
            <div className="cal-form-actions is-wide">
              <button type="submit" className="cal-primary">{editing.id ? "Save changes" : "Add event"}</button>
              {editingEvent ? (
                <button type="button" className="cal-remove" onClick={() => removeEvent(editingEvent.id)}>
                  {editingEvent.repeat !== "none" ? "Remove every occurrence" : "Remove event"}
                </button>
              ) : null}
            </div>
            {editingEvent && editingEvent.repeat !== "none" ? (
              <p className="cal-hint is-wide">Changes apply to every occurrence. To drop a single day, use “Remove this day” on it.</p>
            ) : null}
          </form>
        ) : null}

        <section className={`cal-body is-${view}`} aria-label={`${VIEW_LABELS[view]} view`}>
          {view === "month" ? monthView() : view === "week" ? weekView() : view === "day" ? dayView() : view === "timeline" ? timelineView() : agendaView()}
        </section>

        <p className="cal-footnote">
          Items from other pages are edited on their page — use Open. Your own events repeat, remind and
          sync with your account like any page.{data.syncing ? " Checking your account for changes…" : ""}
        </p>
      </div>
    </section>
  );
}
