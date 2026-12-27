/**
 * The dashboard's daily checklist.
 *
 * Built on top of the universal calendar's own gathering
 * (collectCalendarItems), so every page that puts a date on the calendar also
 * reaches the checklist, and nothing is gathered twice. On top of that it adds
 * the two things the calendar files differently:
 *  - tasks, which live in "Today" or "Later" rather than on a date;
 *  - habits scheduled for the day (the calendar only records habits done).
 *
 * It never copies a record. Every item carries the id of the record it came
 * from, and ticking it changes that record (see useChecklistActions).
 *
 * Three kinds of thing are kept apart:
 *  - actionable: something to do or attend (due, scheduled, a habit, a task);
 *  - events: the person's own calendar events and birthdays, which are
 *    attended, not ticked;
 *  - records: what was logged that day (sleep, meals, money, mood), shown
 *    for review, never as a task.
 */

import { isDueOn } from "@/lib/core/streaks";
import { habitScheduleOf } from "@/lib/habitTracker";
import type { CalCategory, CalItem } from "@/lib/unifiedCalendar";
import { minutesOf } from "@/lib/core/calendarEvents";

/** activity: practised or not that day; routine: a small checklist of its own; summary: shown, never counted. */
export type ChecklistKind = "task" | "habit" | "deadline" | "scheduled" | "event" | "activity" | "routine" | "summary";
export type ChecklistStatus = "done" | "overdue" | "now" | "upcoming" | "today" | "snoozed";

export type ChecklistItem = {
  /** Stable per record (and per day for repeating things). */
  key: string;
  kind: ChecklistKind;
  source: string;
  title: string;
  day: string;
  start?: string;
  end?: string;
  detail?: string;
  category: CalCategory | "habit";
  view: string;
  done: boolean;
  status: ChecklistStatus;
  priority?: "High" | "Medium" | "Low";
  /** The record can be ticked from the dashboard. */
  canComplete: boolean;
  /** The record has a date the dashboard can move. */
  canMove: boolean;
  /** For snoozed items: when it comes back. */
  snoozedUntil?: string;
};

export type ChecklistTask = {
  id: string;
  title: string;
  when: string;
  done: boolean;
  priority?: string;
  due?: string;
  completedAt?: string;
};

export type ChecklistHabit = { id: string; name: string; archived?: boolean; schedule?: string; days?: number[] };
export type ChecklistHabitRecord = { habitId: string; date: string; state: string };

/** Sources the dashboard can tick, by calendar id prefix, and what moving means. */
const COMPLETABLE = new Set(["assignment", "exam", "exam-check", "course-ms", "course-work", "time-block", "plan", "resp"]);
const MOVABLE = new Set(["assignment", "exam-check", "time-block", "resp"]);

export function prefixOf(key: string): string {
  return key.slice(0, key.indexOf(":"));
}

function clockFromDue(due?: string): string | undefined {
  const match = String(due ?? "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return undefined;
  let hour = Number(match[1]) % 24;
  if (match[3]?.toUpperCase() === "PM" && hour < 12) hour += 12;
  if (match[3]?.toUpperCase() === "AM" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function timedStatus(item: { day: string; start?: string; end?: string; done: boolean }, today: string, nowMinutes: number): ChecklistStatus {
  if (item.done) return "done";
  if (item.day < today) return "overdue";
  if (item.day > today) return "upcoming";
  if (item.start) {
    const start = minutesOf(item.start);
    const end = item.end ? minutesOf(item.end) : start + 30;
    if (nowMinutes >= start && nowMinutes < end) return "now";
    if (nowMinutes < start) return "upcoming";
  }
  return "today";
}

export type ChecklistInput = {
  /** Calendar items covering at least [day − lookback, day]. */
  calendar: CalItem[];
  tasks: ChecklistTask[];
  habits: ChecklistHabit[];
  habitRecords: ChecklistHabitRecord[];
  /** The day being looked at. */
  day: string;
  today: string;
  nowMinutes: number;
  snoozed?: Record<string, string>;
  now?: Date;
  /** Daily activities for the day (see dayActivities.ts). */
  activities?: ChecklistItem[];
};

export type DayChecklist = {
  items: ChecklistItem[];
  /** Past, not done, with a done flag the dashboard can set. */
  overdue: ChecklistItem[];
  /** Logged that day: for review, not for ticking. */
  records: CalItem[];
};

export function buildChecklist(input: ChecklistInput): DayChecklist {
  const { calendar, day, today, nowMinutes } = input;
  const now = input.now ?? new Date();
  const snoozed = input.snoozed ?? {};
  const isSnoozed = (key: string) => {
    const until = snoozed[key];
    return until && Date.parse(until) > now.getTime() ? until : undefined;
  };
  const items: ChecklistItem[] = [];

  for (const cal of calendar) {
    if (cal.day !== day || cal.kind === "logged" || cal.continues) continue;
    const prefix = prefixOf(cal.id);
    if (prefix === "task") continue; // tasks come from their own list below
    const done = cal.done === true;
    const kind: ChecklistKind = cal.kind === "event" || prefix === "birthday" ? "event" : cal.kind === "due" ? "deadline" : "scheduled";
    const base = {
      key: cal.id,
      kind,
      source: cal.source,
      title: cal.title,
      day: cal.day,
      start: cal.start,
      end: cal.end,
      detail: cal.detail,
      category: cal.category,
      view: cal.view,
      done,
      canComplete: COMPLETABLE.has(prefix) && !cal.projected,
      canMove: MOVABLE.has(prefix) && !done,
    };
    const until = isSnoozed(cal.id);
    items.push({ ...base, status: until && !done ? "snoozed" : timedStatus(base, today, nowMinutes), snoozedUntil: until });
  }

  // Tasks: "Today" means the day it is now. Looking at another day shows
  // what was completed on it.
  for (const task of input.tasks) {
    if (!task.title) continue;
    const completedOn = task.completedAt ? localDay(new Date(task.completedAt)) : null;
    const belongs = day === today ? task.when === "today" || (task.done && completedOn === today) : task.done && completedOn === day;
    if (!belongs) continue;
    const key = `task:${task.id}`;
    const base = {
      key,
      kind: "task" as const,
      source: "Task",
      title: task.title,
      day,
      start: clockFromDue(task.due),
      category: "plan" as const,
      view: "tasks",
      done: task.done,
      priority: (["High", "Medium", "Low"].includes(String(task.priority)) ? task.priority : undefined) as ChecklistItem["priority"],
      canComplete: true,
      canMove: !task.done && day === today,
    };
    const until = isSnoozed(key);
    items.push({ ...base, status: until && !task.done ? "snoozed" : timedStatus(base, today, nowMinutes), snoozedUntil: until });
  }

  // Habits due that day by their own schedule.
  for (const habit of input.habits) {
    if (habit.archived || !habit.id) continue;
    if (!isDueOn(habitScheduleOf(habit), day)) continue;
    const state = input.habitRecords.find(r => r.habitId === habit.id && r.date === day)?.state;
    if (state === "rest" || state === "skipped") continue;
    const done = state === "complete";
    const key = `habit:${habit.id}:${day}`;
    const until = isSnoozed(key);
    items.push({
      key,
      kind: "habit",
      source: "Habit",
      title: habit.name || "Habit",
      day,
      category: "habit",
      view: "habits",
      done,
      status: done ? "done" : until ? "snoozed" : day < today ? "overdue" : day > today ? "upcoming" : "today",
      snoozedUntil: until,
      canComplete: day <= today,
      canMove: false,
    });
  }

  // Overdue: only shown on today's list, and only things with a done flag.
  const overdue: ChecklistItem[] = [];
  if (day === today) {
    for (const cal of calendar) {
      if (cal.day >= today || cal.done || cal.continues) continue;
      const prefix = prefixOf(cal.id);
      if (!COMPLETABLE.has(prefix) || cal.projected || cal.kind === "logged") continue;
      if (prefix === "plan") continue; // a past plan is history, not a debt
      const key = cal.id;
      const until = isSnoozed(key);
      const entry: ChecklistItem = {
        key,
        kind: cal.kind === "due" ? "deadline" : "scheduled",
        source: cal.source,
        title: cal.title,
        day: cal.day,
        start: cal.start,
        detail: cal.detail,
        category: cal.category,
        view: cal.view,
        done: false,
        status: "overdue",
        canComplete: true,
        canMove: MOVABLE.has(prefix),
      };
      // Snoozed: out of the overdue count, but still on today's list so it can be found and brought back.
      if (until) items.push({ ...entry, status: "snoozed", snoozedUntil: until });
      else overdue.push(entry);
    }
    overdue.sort((a, b) => a.day.localeCompare(b.day));
  }

  for (const activity of input.activities ?? []) {
    if (activity.day !== day) continue;
    const until = activity.kind === "summary" || activity.done ? undefined : isSnoozed(activity.key);
    items.push(until ? { ...activity, status: "snoozed", snoozedUntil: until } : activity);
  }

  const order: Record<ChecklistStatus, number> = { now: 0, overdue: 1, today: 2, upcoming: 3, snoozed: 4, done: 5 };
  const rank: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
  items.sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      (a.start ?? "99:99").localeCompare(b.start ?? "99:99") ||
      (rank[a.priority ?? "Medium"] ?? 1) - (rank[b.priority ?? "Medium"] ?? 1) ||
      a.title.localeCompare(b.title)
  );

  const records = calendar.filter(cal => cal.day === day && cal.kind === "logged");
  return { items, overdue, records };
}

export function localDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export type ChecklistCounts = { actionable: number; done: number; remaining: number; overdue: number; upcoming: number; events: number };

/** Counts for the header. Events are attended, not ticked, so they are counted apart; summaries not at all. */
export function checklistCounts(list: DayChecklist): ChecklistCounts {
  const actionable = list.items.filter(item => item.kind !== "event" && item.kind !== "summary");
  return {
    actionable: actionable.length,
    done: actionable.filter(item => item.done).length,
    remaining: actionable.filter(item => !item.done).length,
    overdue: list.overdue.length,
    upcoming: actionable.filter(item => item.status === "upcoming").length,
    events: list.items.filter(item => item.kind === "event").length,
  };
}

/** Adds days to a YYYY-MM-DD key. */
export function shiftDay(day: string, amount: number): string {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return localDay(date);
}
