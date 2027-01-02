import { eventReminders, normaliseEvents, type UserCalendarEvent } from "./core/calendarEvents";

/**
 * Reminders set on individual pages: habit cue times, learning practice
 * days, and birthdays. Planned from what those pages saved, so they reach
 * the same delivery as the app's own reminders — the OS schedule on the
 * phone, a once-a-minute check in the browser.
 */

export type ExtraSources = {
  habits?: { reminders?: Record<string, string> };
  habitList?: Array<{ id: string; name: string; cue?: string; archived?: boolean }>;
  habitRecords?: Array<{ habitId: string; date: string }>;
  learning?: { reminders?: Record<string, { days: number[]; at: string }> };
  skills?: Array<{ id: string; name: string }>;
  birthdays?: Array<{ id: string; name: string; month: number; day: number }>;
  backup?: { lastAt?: string; everyDays?: number };
  /** Events added on the Calendar page. */
  calendarEvents?: UserCalendarEvent[];
};

export type ExtraReminder = { id: number; title: string; body: string; at: Date; kind: "habit" | "practice" | "birthday" | "backup" | "calendar"; refId: string };

export const EXTRAS_CHANGED_EVENT = "tracker-extras-changed";

/** Stable ids in their own range so they never collide with the app's. */
function idFor(key: string) {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) | 0;
  return 600000 + (Math.abs(h) % 300000);
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function at(day: Date, hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0);
  return d;
}

/** Every extra reminder from `now` up to `days` ahead, soonest first. */
export function planExtraReminders(src: ExtraSources, now = new Date(), days = 14): ExtraReminder[] {
  const out: ExtraReminder[] = [];
  const habits = (src.habitList ?? []).filter(h => !h.archived);
  const skills = src.skills ?? [];
  const today = dayKey(now);

  for (let offset = 0; offset < days; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const key = dayKey(day);

    for (const habit of habits) {
      const time = src.habits?.reminders?.[habit.id];
      const when = time ? at(day, time) : null;
      if (!when || when <= now) continue;
      // Today's already logged: no nudge. Later days can't be known yet.
      if (key === today && src.habitRecords?.some(r => r.habitId === habit.id && r.date === today)) continue;
      out.push({ id: idFor(`habit:${habit.id}:${key}`), title: habit.name, body: habit.cue ? `Cue: ${habit.cue}` : "Time for this habit.", at: when, kind: "habit", refId: habit.id });
    }

    for (const skill of skills) {
      const rule = src.learning?.reminders?.[skill.id];
      if (!rule || !rule.days.includes(day.getDay())) continue;
      const when = at(day, rule.at);
      if (!when || when <= now) continue;
      out.push({ id: idFor(`practice:${skill.id}:${key}`), title: `Practise ${skill.name}`, body: "A short session counts.", at: when, kind: "practice", refId: skill.id });
    }

    for (const b of src.birthdays ?? []) {
      if (day.getMonth() + 1 !== b.month || day.getDate() !== b.day) continue;
      const when = at(day, "09:00");
      if (!when || when <= now) continue;
      out.push({ id: idFor(`birthday:${b.id}:${key}`), title: `${b.name}'s birthday`, body: "Today — a message would land well.", at: when, kind: "birthday", refId: b.id });
    }
  }
  // One backup nudge at 10:00 on the day it falls due (or the next 10:00 if
  // it's already overdue), until a new export resets it.
  const every = src.backup?.everyDays ?? 0;
  if (every > 0) {
    const due = src.backup?.lastAt ? new Date(src.backup.lastAt) : new Date(now);
    if (src.backup?.lastAt) due.setDate(due.getDate() + every);
    let when = new Date(due.getFullYear(), due.getMonth(), due.getDate(), 10, 0);
    if (when <= now) {
      when = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0);
      if (when <= now) when.setDate(when.getDate() + 1);
    }
    if (when.getTime() - now.getTime() <= days * 86400000) {
      out.push({ id: idFor(`backup:${dayKey(when)}`), title: "Time for a backup", body: "Save a copy of your journal from Export.", at: when, kind: "backup", refId: "export" });
    }
  }
  // Calendar events: each occurrence's reminder, at its own lead time.
  for (const event of src.calendarEvents ?? []) {
    for (const r of eventReminders(event, now, days)) {
      const clock = event.allDay || !event.start ? "All day" : event.start;
      out.push({
        id: idFor(`calendar:${event.id}:${r.occurrence}`),
        title: event.title,
        body: event.reminder === 0 ? `Starting now${event.location ? ` · ${event.location}` : ""}` : `${clock}${event.location ? ` · ${event.location}` : ""}`,
        at: r.at,
        kind: "calendar",
        refId: event.id,
      });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Reads the saved page data each source lives in. */
export function readExtraSources(ownerKey: string): ExtraSources {
  const read = <T,>(scope: string): T | undefined => {
    try {
      const raw = window.localStorage.getItem(`glory-personal-tracker:${scope}:${ownerKey}`);
      return raw ? (JSON.parse(raw) as T) : undefined;
    } catch {
      return undefined;
    }
  };
  const habits = read<{ habits?: ExtraSources["habitList"]; records?: ExtraSources["habitRecords"] }>("habits");
  return {
    habits: read("habits-extras"),
    habitList: habits?.habits,
    habitRecords: habits?.records,
    learning: read("learning-extras"),
    skills: read<{ skills?: ExtraSources["skills"] }>("learning")?.skills,
    birthdays: read<{ birthdays?: ExtraSources["birthdays"] }>("people-extras")?.birthdays,
    backup: read("export-extras"),
    calendarEvents: normaliseEvents(read<{ events?: unknown }>("calendar-events")?.events),
  };
}

/** True when `hhmm` falls inside a quiet window that may run overnight. */
export function inQuietHours(hhmm: string, start: string, end: string) {
  if (!start || !end || start === end) return false;
  return start < end ? hhmm >= start && hhmm < end : hhmm >= start || hhmm < end;
}
