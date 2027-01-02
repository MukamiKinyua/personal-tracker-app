/**
 * One-line summaries for the dashboard's chapter tiles: a figure, what it
 * counts, and a line on what to do or what it means (what is next, what is
 * overdue, what has gone quiet). Read from what each page has saved. Nothing is
 * estimated; a page with nothing saved has no figure.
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
  /** What to do next, or what the figure means. */
  next?: string;
  /** The next line asks for something now (overdue, not done yet, overspent). */
  urgent?: boolean;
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

type Obj = Record<string, unknown>;
const objects = (value: unknown): Obj[] => (Array.isArray(value) ? (value.filter(v => v && typeof v === "object") as Obj[]) : []);
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const isDay = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value);

function daysBetween(from: string, to: string): number {
  const at = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
  return Math.round((at(to) - at(from)) / 86_400_000);
}
/** A day ahead, in words: "today", "tomorrow", "Tue", or "Tue 12 Jan". */
function ahead(day: string, today: string): string {
  const diff = daysBetween(today, day);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  const date = new Date(`${day}T12:00:00`);
  return diff > 1 && diff < 7
    ? date.toLocaleDateString(undefined, { weekday: "long" })
    : date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
/** A day gone by, in words: "today", "yesterday", "5 days ago". */
function ago(day: string, today: string): string {
  const diff = daysBetween(day, today);
  return diff <= 0 ? "today" : diff === 1 ? "yesterday" : `${diff} days ago`;
}
const isFileName = (value: string) => /\.(png|jpe?g|webp|gif|heic|pdf)$/i.test(value);
/** What an item is called; a social plan reads "Coffee with Njeri". */
const titleOf = (item: Obj) => {
  if (str(item.plan) && str(item.person)) return `${str(item.plan)} with ${str(item.person)}`;
  const found = [item.title, item.label, item.concept, item.name, item.plan, item.role, item.company].map(str).find(value => value && !isFileName(value));
  return found ?? "";
};
const dueFields = ["due", "deadline", "dueDate", "expiresOn", "expires", "renewOn"];
/**
 * When something is due or happening. A plain date counts only for named
 * things ahead (a plan, an event); a log dated today is not "next".
 */
const dueOf = (item: Obj, today: string) => {
  for (const field of dueFields) if (isDay(item[field])) return str(item[field]).slice(0, 10);
  for (const field of ["startDate", "date"]) {
    const day = isDay(item[field]) ? str(item[field]).slice(0, 10) : null;
    if (day && titleOf(item) && (day > today || (day === today && (/T\d{2}:\d{2}/.test(str(item[field])) || /^\d{1,2}:\d{2}/.test(str(item.start) || str(item.time)))))) return day;
  }
  return null;
};
const isOpen = (item: Obj) => item.done === false || item.completed === false || /^(open|to ?do|planned|in progress|applied|pending|upcoming)$/i.test(str(item.status));
const isClosed = (item: Obj) => item.done === true || item.completed === true || /^(done|complete|completed|closed|archived|cancelled)$/i.test(str(item.status));

/**
 * The line under a list's figure: what is overdue, what comes next, what is
 * still open, or how long the page has been quiet. Titles stay off in private mode.
 */
function listNext(items: Obj[], today: string, masked: boolean): Pick<NonNullable<PageSummary>, "next" | "urgent"> {
  const named = (prefix: string, item: Obj) => (masked || !titleOf(item) ? prefix : `${prefix} · ${titleOf(item)}`);
  const dated = items.filter(item => !isClosed(item)).map(item => ({ item, due: dueOf(item, today) })).filter((entry): entry is { item: Obj; due: string } => Boolean(entry.due));
  const overdue = dated.filter(entry => isOpen(entry.item) && entry.due < today).sort((a, b) => a.due.localeCompare(b.due));
  if (overdue.length) return { next: named(`${overdue.length} overdue`, overdue[0].item), urgent: true };
  const coming = dated.filter(entry => entry.due >= today).sort((a, b) => a.due.localeCompare(b.due))[0];
  if (coming) return { next: masked || !titleOf(coming.item) ? `Next one ${ahead(coming.due, today)}` : `Next: ${titleOf(coming.item)} · ${ahead(coming.due, today)}` };
  const open = items.filter(isOpen);
  if (open.length) return { next: named(`${open.length} still open`, open[0]) };
  const latest = items.map(item => ({ item, day: dayOfItem(item) })).filter((entry): entry is { item: Obj; day: string } => Boolean(entry.day)).sort((a, b) => b.day.localeCompare(a.day))[0];
  if (!latest) return {};
  const quiet = daysBetween(latest.day, today);
  if (quiet > 7) return { next: `Nothing new for ${quiet} days` };
  return { next: masked || !titleOf(latest.item) ? `Last added ${ago(latest.day, today)}` : `Latest: ${titleOf(latest.item)} · ${ago(latest.day, today)}` };
}

function moneyText(amount: number, currency: string) {
  return `${currency ? `${currency} ` : ""}${Math.round(amount).toLocaleString()}`;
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
  workouts: "workout-studio",
  digitalLife: "digital-life",
  calendar: "calendar-events",
  social: "social-life",
  personalGrowth: "personal-growth",
  studySessions: "study-sessions",
};

/**
 * Tiles that stand for a page with tabs: when the first tab has saved nothing
 * that can be counted, the next tab that has stands in for it.
 */
const fallbackViews: Record<string, string[]> = {
  privacy: ["security", "integrations"],
  projects: ["portfolio", "internships"],
  reflections: ["personalGrowth"],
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
function genericSummary(view: string, ownerKey: string, today: string, masked = false): PageSummary {
  const own = listSummary(view, ownerKey, today, masked);
  if (own) return own;
  for (const other of fallbackViews[view] ?? []) {
    const summary = listSummary(other, ownerKey, today, masked);
    if (summary) return summary;
  }
  return null;
}

function listSummary(view: string, ownerKey: string, today: string, masked = false): PageSummary {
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
    ...listNext(objects(items), today, masked),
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
      const openToday = forToday.filter(task => !task.done);
      const open = openToday.length;
      const rank = (priority: unknown) => (priority === "High" ? 0 : priority === "Low" ? 2 : 1);
      const first = openToday.slice().sort((a, b) => rank(a.priority) - rank(b.priority))[0];
      const waiting = tasks.filter(task => !task.done && task.when !== "today").length;
      return {
        value: String(open),
        unit: open === 1 ? "open task today" : "open tasks today",
        ratio: forToday.length ? (forToday.length - open) / forToday.length : undefined,
        next: first
          ? masked
            ? `Start with the ${rank(first.priority) === 0 ? "high-priority one" : "first one"}`
            : `Start with: ${String(first.title)}${first.priority === "High" ? " · high priority" : ""}`
          : waiting
            ? `Today is clear · ${waiting} waiting for later`
            : undefined,
        urgent: first?.priority === "High",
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
    case "finances": {
      const scope = readScope("finances", ownerKey);
      const entries = objects(scope?.entries).filter(entry => isDay(entry.date));
      if (!entries.length) return null;
      const days = lastWeek(today);
      const inWeek = entries.filter(entry => str(entry.date).slice(0, 10) >= days[0] && str(entry.date).slice(0, 10) <= today);
      const total = (direction: string, list = inWeek) => list.filter(entry => entry.direction === direction).reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
      const currency = str(scope?.currency).toUpperCase();
      const outOn = (day: string) => total("out", entries.filter(entry => str(entry.date).slice(0, 10) === day));
      const loggedToday = entries.some(entry => str(entry.date).slice(0, 10) === today);
      if (masked)
        return { value: "—", unit: "amounts hidden in private mode", next: loggedToday ? undefined : "Nothing logged today", week: weekOf(today, day => entries.filter(entry => str(entry.date).slice(0, 10) === day).length), weekUnit: "entries" };
      if (!inWeek.length) {
        const last = entries.map(entry => str(entry.date).slice(0, 10)).sort().at(-1)!;
        return { value: "0", unit: "entries in the last 7 days", next: `Last entry ${ago(last, today)} · log this week's spending`, urgent: true };
      }
      const net = total("in") - total("out");
      const byCategory = new Map<string, number>();
      for (const entry of inWeek.filter(entry => entry.direction === "out")) {
        const name = str(entry.category) || str(entry.title) || "Other";
        byCategory.set(name, (byCategory.get(name) ?? 0) + (Number(entry.amount) || 0));
      }
      const biggest = Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1])[0];
      const spend = biggest ? `biggest spend ${biggest[0]} (${moneyText(biggest[1], currency)})` : "";
      return {
        value: `${net < 0 ? "−" : "+"}${moneyText(Math.abs(net), currency)}`,
        unit: net < 0 ? "more out than in, last 7 days" : "left over, last 7 days",
        week: weekOf(today, outOn),
        weekUnit: `${currency} out`.trim(),
        next: loggedToday ? (spend ? spend.charAt(0).toUpperCase() + spend.slice(1) : undefined) : `Nothing logged today${spend ? ` · ${spend}` : ""}`,
        urgent: net < 0,
      };
    }
    case "courses": {
      const courses = objects(readScope("courses", ownerKey)?.courses).filter(course => !course.archived);
      if (!courses.length) return genericSummary(view, ownerKey, today, masked);
      const horizon = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) + 6)).toISOString().slice(0, 10);
      const open = courses.flatMap(course =>
        [...objects(course.milestones), ...objects(course.work)]
          .filter(part => !part.done && isDay(part.due))
          .map(part => ({ label: str(part.label) || "Coursework", due: str(part.due).slice(0, 10), course: str(course.code) || str(course.title) }))
      );
      const overdue = open.filter(part => part.due < today).sort((a, b) => a.due.localeCompare(b.due));
      const soon = open.filter(part => part.due >= today && part.due <= horizon).sort((a, b) => a.due.localeCompare(b.due));
      const nextPart = overdue[0] ?? soon[0] ?? open.filter(part => part.due > horizon).sort((a, b) => a.due.localeCompare(b.due))[0];
      const label = (part: { label: string; course: string }) => (masked ? part.course || "a course" : `${part.label}${part.course ? ` (${part.course})` : ""}`);
      return {
        value: String(soon.length),
        unit: "due in the next 7 days",
        week: genericSummary(view, ownerKey, today)?.week,
        weekUnit: "updated",
        next: overdue.length
          ? `${overdue.length} overdue · ${label(overdue[0])}`
          : nextPart
            ? `Next: ${label(nextPart)} · ${ahead(nextPart.due, today)}`
            : `${courses.length} ${courses.length === 1 ? "course" : "courses"} · nothing dated coming up`,
        urgent: overdue.length > 0,
      };
    }
    case "reflections": {
      const entries = objects(readScope("reflections", ownerKey)?.entries).filter(entry => isDay(entry.date));
      if (!entries.length) return genericSummary(view, ownerKey, today, masked);
      const days = lastWeek(today);
      const latest = entries.map(entry => str(entry.date).slice(0, 10)).sort().at(-1)!;
      const doneThisWeek = entries.some(entry => entry.period !== "monthly" && str(entry.date).slice(0, 10) >= days[0]);
      return {
        value: doneThisWeek ? "Done" : "Due",
        unit: "this week's reflection",
        week: weekOf(today, day => entries.filter(entry => str(entry.date).slice(0, 10) === day).length),
        weekUnit: "written",
        next: doneThisWeek ? `Written ${ago(latest, today)}` : `Last one ${ago(latest, today)} · a few minutes closes the week`,
        urgent: !doneThisWeek,
      };
    }
    case "insights": {
      // Review reads the journal's activity history; count what it has to review.
      const activity = (readScope("journal-shell", ownerKey)?.insightActivity as Array<{ recordedOn?: string; createdAt?: string }>) ?? [];
      const dayOf = (entry: { recordedOn?: string; createdAt?: string }) => entry.recordedOn ?? entry.createdAt?.slice(0, 10) ?? "";
      const week = weekOf(today, day => activity.filter(entry => dayOf(entry) === day).length);
      const count = week ? week.reduce((total, point) => total + point.value, 0) : 0;
      return count ? { value: String(count), unit: count === 1 ? "thing logged this week" : "things logged this week", week, weekUnit: "logged" } : null;
    }
    case "cycle":
      // Health detail stays off the dashboard unless sensitive summaries are on.
      return masked ? { value: "—", unit: "hidden in private mode" } : genericSummary(view, ownerKey, today);
    default:
      return genericSummary(view, ownerKey, today, masked);
  }
}
