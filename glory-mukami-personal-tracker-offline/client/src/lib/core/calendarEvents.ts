/**
 * Events a person adds straight to the calendar.
 *
 * Everything else on the calendar is projected from the page that owns it, so
 * these are the only records the calendar keeps. They live in their own saved
 * scope ("calendar-events"), saved on this device and to the account like
 * every page, and they ride the same reminder delivery as birthdays and habit
 * cues (lib/extraReminders.ts).
 *
 * Days are local calendar days written as YYYY-MM-DD; times are local wall
 * clock HH:MM. A repeat is stored as a rule and expanded on demand, never
 * written out as copies, so editing the series edits every occurrence.
 */

export type EventRepeat = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

export type UserCalendarEvent = {
  id: string;
  title: string;
  /** First (or only) day, YYYY-MM-DD. */
  date: string;
  allDay: boolean;
  /** HH:MM, when not all day. */
  start?: string;
  /** HH:MM, when not all day. An end before the start runs past midnight. */
  end?: string;
  /** Last day of a multi-day all-day event. */
  endDate?: string;
  location?: string;
  note?: string;
  repeat: EventRepeat;
  /** Last day a repeat may fall on, inclusive. */
  repeatUntil?: string;
  /** Occurrence days removed from a repeating series. */
  skipped?: string[];
  /** Minutes before the start to remind; null for no reminder. */
  reminder: number | null;
  createdAt?: string;
  updatedAt?: string;
};

export const REPEAT_LABELS: Record<EventRepeat, string> = {
  none: "Does not repeat",
  daily: "Every day",
  weekdays: "Every weekday (Mon–Fri)",
  weekly: "Every week",
  monthly: "Every month",
  yearly: "Every year",
};

export const REMINDER_CHOICES: Array<{ value: number | null; label: string }> = [
  { value: null, label: "No reminder" },
  { value: 0, label: "At the start" },
  { value: 10, label: "10 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

/** All-day events remind relative to this local time on the day. */
export const ALL_DAY_REMINDER_TIME = "09:00";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isDayKey(value: unknown): value is string {
  if (typeof value !== "string" || !DAY_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isClock(value: unknown): value is string {
  return typeof value === "string" && TIME_RE.test(value);
}

function toUtc(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUtc(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(day: string, amount: number) {
  const date = toUtc(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return fromUtc(date);
}

export function daysApart(from: string, to: string) {
  return Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86400000);
}

/** 0 = Sunday … 6 = Saturday, like Date#getDay. */
export function weekdayOf(day: string) {
  return toUtc(day).getUTCDay();
}

export function minutesOf(clock: string) {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
}

/** Whole days an occurrence covers after its first day (0 for one day). */
export function spanDays(event: UserCalendarEvent) {
  if (event.allDay) {
    if (event.endDate && isDayKey(event.endDate) && event.endDate > event.date)
      return daysApart(event.date, event.endDate);
    return 0;
  }
  // A timed event ending "before" it starts runs past midnight.
  if (isClock(event.start) && isClock(event.end) && minutesOf(event.end) < minutesOf(event.start))
    return 1;
  return 0;
}

/** Does the rule produce an occurrence starting on `day` (ignoring skips)? */
function fallsOn(event: UserCalendarEvent, day: string) {
  if (day < event.date) return false;
  if (event.repeatUntil && isDayKey(event.repeatUntil) && day > event.repeatUntil) return false;
  const [, m0, d0] = event.date.split("-").map(Number);
  const [, m, d] = day.split("-").map(Number);
  switch (event.repeat) {
    case "none":
      return day === event.date;
    case "daily":
      return true;
    case "weekdays": {
      const w = weekdayOf(day);
      return w >= 1 && w <= 5;
    }
    case "weekly":
      return daysApart(event.date, day) % 7 === 0;
    // A monthly event on the 31st skips months without one, and a yearly one
    // on 29 February waits for a leap year, rather than drifting to another
    // day the person never chose.
    case "monthly":
      return d === d0;
    case "yearly":
      return d === d0 && m === m0;
    default:
      return false;
  }
}

/**
 * Days in [from, to] on which an occurrence starts or continues. Each entry
 * says which occurrence it belongs to, so a three-day trip shows on all three
 * days but can still be skipped as one.
 */
export function occurrencesBetween(
  event: UserCalendarEvent,
  from: string,
  to: string
): Array<{ start: string; day: string }> {
  if (!isDayKey(event.date) || !isDayKey(from) || !isDayKey(to) || from > to) return [];
  const span = spanDays(event);
  const skipped = new Set(event.skipped ?? []);
  const out: Array<{ start: string; day: string }> = [];
  // Begin early enough to catch an occurrence that started before `from`.
  let cursor = addDays(from, -span);
  if (cursor < event.date) cursor = event.date;
  // A bounded walk: never more than the range plus the span, whatever the rule.
  const limit = daysApart(cursor, to) + 1;
  for (let i = 0; i < limit; i += 1) {
    const start = addDays(cursor, i);
    if (start > to) break;
    if (!fallsOn(event, start) || skipped.has(start)) continue;
    for (let k = 0; k <= span; k += 1) {
      const day = addDays(start, k);
      if (day >= from && day <= to) out.push({ start, day });
    }
  }
  return out;
}

/** Local Date for a day and wall-clock time. */
export function localInstant(day: string, clock: string) {
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = clock.split(":").map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

export function localDayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Reminder instants in (now, now + horizonDays], soonest first. */
export function eventReminders(
  event: UserCalendarEvent,
  now: Date,
  horizonDays: number
): Array<{ at: Date; occurrence: string }> {
  if (event.reminder === null || event.reminder === undefined || event.reminder < 0) return [];
  const lead = event.reminder;
  const end = new Date(now.getTime() + horizonDays * 86400000);
  // Occurrences can start up to `lead` minutes after the window ends.
  const from = localDayKey(now);
  const to = localDayKey(new Date(end.getTime() + lead * 60000));
  const clock = !event.allDay && isClock(event.start) ? event.start : ALL_DAY_REMINDER_TIME;
  const starts = new Set(occurrencesBetween(event, from, to).filter(o => o.day === o.start).map(o => o.start));
  const out: Array<{ at: Date; occurrence: string }> = [];
  for (const start of Array.from(starts).sort()) {
    const at = new Date(localInstant(start, clock).getTime() - lead * 60000);
    if (at > now && at <= end) out.push({ at, occurrence: start });
  }
  return out;
}

/** Keeps only well-formed events from saved data, repairing what it safely can. */
export function normaliseEvents(raw: unknown): UserCalendarEvent[] {
  if (!Array.isArray(raw)) return [];
  const repeats: EventRepeat[] = ["none", "daily", "weekdays", "weekly", "monthly", "yearly"];
  const out: UserCalendarEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const e = item as Record<string, unknown>;
    if (typeof e.id !== "string" || !isDayKey(e.date)) continue;
    const title = typeof e.title === "string" && e.title.trim() ? e.title.trim() : "Untitled event";
    const allDay = e.allDay === true || !isClock(e.start);
    out.push({
      id: e.id,
      title,
      date: e.date,
      allDay,
      start: allDay ? undefined : (e.start as string),
      end: allDay ? undefined : isClock(e.end) ? e.end : undefined,
      endDate: allDay && isDayKey(e.endDate) && e.endDate > e.date ? e.endDate : undefined,
      location: typeof e.location === "string" ? e.location : "",
      note: typeof e.note === "string" ? e.note : "",
      repeat: repeats.includes(e.repeat as EventRepeat) ? (e.repeat as EventRepeat) : "none",
      repeatUntil: isDayKey(e.repeatUntil) ? e.repeatUntil : undefined,
      skipped: Array.isArray(e.skipped) ? e.skipped.filter(isDayKey) : [],
      reminder: typeof e.reminder === "number" && e.reminder >= 0 ? e.reminder : null,
      createdAt: typeof e.createdAt === "string" ? e.createdAt : undefined,
      updatedAt: typeof e.updatedAt === "string" ? e.updatedAt : undefined,
    });
  }
  return out;
}
