/**
 * One-line summaries for the dashboard's chapter tiles: a figure and what it
 * counts, read from what each page has saved. Nothing is estimated; a page
 * with nothing saved has no figure.
 */
import type { AnyRecord } from "@/lib/core/recordStore";

export type DayPoint = { day: string; value: number };
export type PageSummary = {
  value: string;
  unit: string;
  /** 0–1 when the figure is "x of a target", drawn as a ring. */
  ratio?: number;
  /** The last 7 days, oldest first, drawn as bars; omitted when all zero. */
  week?: DayPoint[];
  /** What one bar measures, for the hover text. */
  weekUnit?: string;
} | null;

function lastWeek(today: string): string[] {
  const [y, m, d] = today.split("-").map(Number);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(Date.UTC(y, m - 1, d - 6 + index));
    return date.toISOString().slice(0, 10);
  });
}

function weekOf(today: string, valueOn: (day: string) => number): DayPoint[] | undefined {
  const points = lastWeek(today).map(day => ({ day, value: valueOn(day) }));
  return points.some(point => point.value > 0) ? points : undefined;
}

const dateFields = ["date", "day", "addedAt", "createdAt", "updatedAt", "savedAt", "loggedAt", "at"];
function dayOfItem(item: unknown): string | null {
  if (!item || typeof item !== "object") return null;
  for (const field of dateFields) {
    const value = (item as Record<string, unknown>)[field];
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  }
  return null;
}

type Journal = {
  today: string;
  inScope: (scope: string) => AnyRecord[];
  onDay: (scope: string, day: string) => AnyRecord[];
  preferences: { waterGoalMl: number };
};

/** Pages whose saved data lives under a different scope name. */
const scopeFor: Record<string, string> = {
  exportData: "export",
};

/** Friendlier names for the arrays some pages save. */
const unitNames: Record<string, [string, string]> = {
  pins: ["photo", "photos"],
  entries: ["entry", "entries"],
  records: ["record", "records"],
  items: ["item", "items"],
};

function readScope(scope: string, ownerKey: string): Record<string, unknown> | null {
  try {
    const raw = window.localStorage.getItem(`glory-personal-tracker:${scope}:${ownerKey}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function plural(count: number, key: string): string {
  const [one, many] =
    unitNames[key] ??
    [key.replace(/ies$/, "y").replace(/s$/, ""), key.replace(/([A-Z])/g, " $1").toLowerCase()];
  return count === 1 ? one.replace(/([A-Z])/g, " $1").toLowerCase() : many;
}

/** The biggest list a page saved, as "N things". */
function genericSummary(view: string, ownerKey: string, today: string): PageSummary {
  const payload = readScope(scopeFor[view] ?? view, ownerKey);
  if (!payload) return null;
  let best: [string, unknown[]] | null = null;
  for (const [key, value] of Object.entries(payload)) {
    if (Array.isArray(value) && value.length > 0 && (!best || value.length > best[1].length)) {
      best = [key, value];
    }
  }
  if (!best) return null;
  const [key, items] = best;
  const days = items.map(dayOfItem);
  return {
    value: String(items.length),
    unit: plural(items.length, key),
    week: weekOf(today, day => days.filter(itemDay => itemDay === day).length),
    weekUnit: "added",
  };
}

export function pageSummary(
  view: string,
  journal: Journal,
  ownerKey: string,
  masked: boolean
): PageSummary {
  const today = journal.today;
  switch (view) {
    case "water": {
      const mlOn = (day: string) =>
        journal.onDay("water", day).reduce((total, record) => total + (Number(record.body.amountMl) || 0), 0);
      const goal = journal.preferences.waterGoalMl || 2000;
      const ml = mlOn(today);
      return {
        value: `${ml} ml`,
        unit: `of ${goal} ml today`,
        ratio: Math.min(1, ml / goal),
        week: weekOf(today, mlOn),
        weekUnit: "ml",
      };
    }
    case "sleep": {
      const nights = journal.inScope("sleep");
      const last = nights
        .slice()
        .sort((a, b) => b.period.start.localeCompare(a.period.start))[0];
      const hours = last ? Number(last.body.hours) : NaN;
      const hoursOn = (day: string) =>
        journal.onDay("sleep", day).reduce((total, record) => total + (Number(record.body.hours) || 0), 0);
      return Number.isFinite(hours) && hours > 0
        ? {
            value: `${Math.round(hours * 10) / 10} h`,
            unit: "last logged night",
            week: weekOf(today, hoursOn),
            weekUnit: "h",
          }
        : null;
    }
    case "tasks": {
      const tasks = journal.inScope("task").map(record => record.body);
      if (tasks.length === 0) return null;
      const forToday = tasks.filter(task => task.when === "today");
      const open = forToday.filter(task => !task.done).length;
      return {
        value: String(open),
        unit: open === 1 ? "open task today" : "open tasks today",
        ratio: forToday.length ? (forToday.length - open) / forToday.length : undefined,
      };
    }
    case "nutrition": {
      const meals = journal.onDay("meal", today).length;
      const week = weekOf(today, day => journal.onDay("meal", day).length);
      return meals || week
        ? { value: String(meals), unit: meals === 1 ? "meal today" : "meals today", week, weekUnit: "meals" }
        : null;
    }
    case "habits": {
      const scope = readScope("habits", ownerKey);
      const habits = ((scope?.habits as Array<{ id: string; archived?: boolean }>) ?? []).filter(
        habit => !habit.archived
      );
      if (habits.length === 0) return null;
      const records = (scope?.records as Array<{ habitId: string; date: string; state: string }>) ?? [];
      const done = habits.filter(habit =>
        records.some(record => record.habitId === habit.id && record.date === today && record.state === "complete")
      ).length;
      const doneOn = (day: string) =>
        records.filter(record => record.date === day && record.state === "complete").length;
      return {
        value: `${done}/${habits.length}`,
        unit: "done today",
        ratio: done / habits.length,
        week: weekOf(today, doneOn),
        weekUnit: "done",
      };
    }
    case "wellbeing": {
      if (masked) return { value: "—", unit: "hidden in private mode" };
      const entries = ((readScope("wellbeing", ownerKey)?.entries as Array<{ date: string; mood: string; energy?: number }>) ?? [])
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date));
      const energyOn = (day: string) => Number(entries.find(entry => entry.date === day)?.energy) || 0;
      return entries[0]
        ? {
            value: entries[0].mood,
            unit: entries[0].date === today ? "today" : "last check-in",
            week: weekOf(today, energyOn),
            weekUnit: "energy of 5",
          }
        : null;
    }
    case "goals": {
      const goals = ((readScope("goals", ownerKey)?.goals as Array<{ state: string; milestones?: Array<{ done?: boolean }> }>) ?? []).filter(
        goal => goal.state === "active"
      );
      // Ring: milestones ticked across active goals, only when there are any.
      const milestones = goals.flatMap(goal => goal.milestones ?? []);
      return goals.length
        ? {
            value: String(goals.length),
            unit: goals.length === 1 ? "active goal" : "active goals",
            ratio: milestones.length ? milestones.filter(item => item.done).length / milestones.length : undefined,
          }
        : null;
    }
    case "cycle":
      // Health detail stays off the dashboard unless sensitive summaries are on.
      return masked ? { value: "—", unit: "hidden in private mode" } : genericSummary(view, ownerKey, today);
    default:
      return genericSummary(view, ownerKey, today);
  }
}
