/**
 * The universal calendar: every dated thing in the journal on one timeline.
 *
 * The calendar owns nothing except the events typed straight into it
 * (lib/core/calendarEvents.ts). Everything else is *projected* from the page
 * that owns it, read from what that page saved, so a due date and its
 * calendar entry can never disagree and hiding a category can never delete
 * anything. Editing happens on the owning page; the calendar opens it.
 *
 * Which dates appear, and why, is decided here and nowhere else. Creation and
 * edit stamps (createdAt, updatedAt, changedAt, uploadedAt) never appear:
 * they say when someone typed, not when something happens. The inventory:
 *
 *   Studies   assignments.due (date + time) and startBy · exams.date and
 *             checkpoints · courses termEnd, milestones and coursework due ·
 *             study-sessions logged
 *   Plans     tasks (record store, by day) · day-planner blocks (start/end) ·
 *             time-page blocks (date + time + minutes) · focus sessions ·
 *             responsibilities nextDue and completion history · home-care
 *             history
 *   Money     cash-flow entries (logged) · recurring bills (projected monthly
 *             from the last entry, future only) · purchase return-by dates
 *   People    social and family plans · birthdays (every year) · experiences
 *   Health    sleep (spans midnight) · workouts (exercises ticked, by day) ·
 *             habit check-ins (by day) · moods · period days
 *   Growth    goal deadlines · learning practice (logged) and practice-day
 *             reminders (weekly, future only) · certifications earned and
 *             renewals · internship deadlines and follow-ups · achievements ·
 *             hobby practice
 *   Admin     document reviews · security reviews · the backup reminder
 *
 * Left out on purpose: water and meals (several a day, already on their own
 * pages), screen-time minutes, reflections, vision-board pins, the annual
 * portrait and settings pages; none of them is a date someone plans around.
 * Time-page blocks saved before blocks carried a date are left off rather
 * than guessed onto a day.
 */

import {
  addDays,
  daysApart,
  isClock,
  isDayKey,
  minutesOf,
  occurrencesBetween,
  weekdayOf,
  type UserCalendarEvent,
} from "./core/calendarEvents";

export type CalCategory =
  | "event"
  | "study"
  | "plan"
  | "money"
  | "people"
  | "health"
  | "growth"
  | "admin";

/**
 * Fixed order, fixed colours (validated together for the dark calendar
 * surface: lightness band, chroma, colour-blind and normal-vision separation,
 * 3:1 contrast). A colour always travels with its name, never alone.
 */
export const CAL_CATEGORIES: Array<{ key: CalCategory; label: string; color: string }> = [
  { key: "event", label: "Your events", color: "#338ced" },
  { key: "study", label: "Studies", color: "#e76624" },
  { key: "plan", label: "Plans & tasks", color: "#00a888" },
  { key: "money", label: "Money", color: "#d28e05" },
  { key: "people", label: "People", color: "#e24d8b" },
  { key: "health", label: "Health", color: "#0aac23" },
  { key: "growth", label: "Growth & career", color: "#9887ef" },
  { key: "admin", label: "Home & admin", color: "#eb6263" },
];

export const CATEGORY_BY_KEY = Object.fromEntries(CAL_CATEGORIES.map(c => [c.key, c])) as Record<
  CalCategory,
  (typeof CAL_CATEGORIES)[number]
>;

/** What sort of date it is: something due, something planned, or a record of what happened. */
export type CalKind = "due" | "scheduled" | "logged" | "event";

export type CalItem = {
  id: string;
  category: CalCategory;
  kind: CalKind;
  /** Short name of where it came from, e.g. "Assignment". */
  source: string;
  title: string;
  day: string;
  /** HH:MM start, when it has one. */
  start?: string;
  /** HH:MM end, when it has one. */
  end?: string;
  done?: boolean;
  /** One extra line: amount, place, minutes… */
  detail?: string;
  /** The page that owns it. */
  view: string;
  /** Set for the person's own events, with the occurrence's first day. */
  eventId?: string;
  occurrence?: string;
  /** True when this day continues an occurrence that began earlier. */
  continues?: boolean;
  /** True for a projection of a rule (birthday, bill, practice day). */
  projected?: boolean;
};

/** Saved payloads by scope name, exactly as the pages saved them. */
export type ScopePayloads = Record<string, unknown>;

/** The record-store records the calendar reads, reduced to plain fields. */
export type StoreItems = {
  tasks: Array<{ id: string; day: string; title: string; done: boolean; due?: string }>;
  plans: Array<{ id: string; day: string; title: string; start?: string; end?: string; done: boolean }>;
  sleep: Array<{ id: string; startDay: string; endDay: string; hours: number }>;
};

export const CALENDAR_SCOPES = [
  "assignments",
  "exams",
  "courses",
  "study-sessions",
  "time",
  "productivity",
  "responsibilities",
  "environment",
  "finances",
  "purchases",
  "social-life",
  "family",
  "people-extras",
  "experiences",
  "workout-studio",
  "habits",
  "wellbeing",
  "cycle",
  "goals",
  "learning",
  "learning-extras",
  "certifications",
  "internships",
  "achievements",
  "hobbies",
  "hobbies-extras",
  "documents",
  "security",
  "export-extras",
  "calendar-events",
] as const;

/* ------------------------------------------------------------ parsing */

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {};
}
function list(value: unknown): Obj[] {
  return Array.isArray(value) ? value.filter((v): v is Obj => Boolean(v) && typeof v === "object") : [];
}
function text(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}
function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** "2026-12-28", "2026-12-28T14:30", or an ISO instant → its day and clock. */
export function splitDate(value: unknown): { day: string; time?: string } | null {
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/);
  if (!m || !isDayKey(m[1])) return null;
  // A full ISO instant with a zone is a moment, not a wall-clock time;
  // only take the clock when it was typed as local time.
  const zoned = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value.trim());
  return { day: m[1], time: m[2] && !zoned && isClock(m[2]) ? m[2] : undefined };
}

/** Loose month/year text ("2027-03", "March 2027") → a day, else null. */
export function looseDay(value: unknown): string | null {
  const exact = splitDate(value);
  if (exact) return exact.day;
  if (typeof value !== "string" || !value.trim()) return null;
  const ym = value.match(/(\d{4})-(\d{2})\b/);
  if (ym) {
    const day = `${ym[1]}-${ym[2]}-01`;
    return isDayKey(day) ? day : null;
  }
  const t = Date.parse(value);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function addMinutes(clock: string, minutes: number) {
  const total = Math.min(23 * 60 + 59, minutesOf(clock) + Math.max(0, minutes));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function money(amount: number, currency: string) {
  const formatted = amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return currency ? `${currency} ${formatted}` : formatted;
}

/* ------------------------------------------------------------ collect */

type Range = { from: string; to: string; today: string };

/** Every calendar item touching [from, to]. Pure: same input, same output. */
export function collectCalendarItems(
  payloads: ScopePayloads,
  store: StoreItems,
  range: Range
): CalItem[] {
  const { from, to, today } = range;
  const items: CalItem[] = [];
  const inRange = (day: string) => day >= from && day <= to;
  const push = (item: CalItem) => {
    if (inRange(item.day)) items.push(item);
  };
  /** One-day item from a date field; ignores anything unparseable. */
  const dated = (
    value: unknown,
    base: Omit<CalItem, "day" | "start">,
    withTime = false
  ) => {
    const at = splitDate(value);
    if (!at) return;
    push({ ...base, day: at.day, ...(withTime && at.time ? { start: at.time } : {}) });
  };
  const kindFor = (day: string): CalKind => (day < today ? "logged" : "scheduled");

  /* Your events */
  const events = list(obj(payloads["calendar-events"]).events) as unknown as UserCalendarEvent[];
  for (const event of events) {
    if (typeof event.id !== "string" || !isDayKey(event.date)) continue;
    for (const occ of occurrencesBetween(event, from, to)) {
      items.push({
        id: `event:${event.id}:${occ.start}:${occ.day}`,
        category: "event",
        kind: "event",
        source: "Event",
        title: text(event.title, "Untitled event"),
        day: occ.day,
        start: !event.allDay && occ.day === occ.start ? event.start : undefined,
        end: !event.allDay && occ.day === occ.start ? event.end : undefined,
        detail: text(event.location) || undefined,
        view: "calendar",
        eventId: event.id,
        occurrence: occ.start,
        continues: occ.day !== occ.start,
        projected: event.repeat !== "none",
      });
    }
  }

  /* The phone's own calendars, imported read only (deviceCalendar.ts) */
  for (const record of list(payloads["phone-calendar"])) {
    const value = obj(record.value);
    const first = text(record.day);
    if (!isDayKey(first)) continue;
    const last = isDayKey(value.endDay) && (value.endDay as string) >= first ? (value.endDay as string) : first;
    const allDay = value.allDay === true;
    for (let day = first < from ? from : first; day <= last && day <= to; day = addDays(day, 1)) {
      push({
        id: `phone:${text(record.deviceId)}:${text(record.externalId)}:${day}`,
        category: "event",
        kind: "event",
        source: "Phone calendar",
        title: text(value.title, "Busy"),
        day,
        start: !allDay && day === first && isClock(value.startTime) ? (value.startTime as string) : undefined,
        end: !allDay && day === first && day === last && isClock(value.endTime) ? (value.endTime as string) : undefined,
        detail: [text(value.calendarName), text(value.location)].filter(Boolean).join(" · ") || undefined,
        view: "calendar",
        continues: day !== first,
      });
    }
  }

  /* Studies */
  for (const a of list(obj(payloads.assignments).assignments)) {
    const id = text(a.id, text(a.title));
    const title = text(a.title, "Assignment");
    dated(a.due, { id: `assignment:${id}`, category: "study", kind: "due", source: "Assignment due", title, done: a.completed === true, detail: text(a.subject) || undefined, view: "assignments" }, true);
    if (a.completed !== true)
      dated(a.startBy, { id: `assignment-start:${id}`, category: "study", kind: "scheduled", source: "Start assignment", title, view: "assignments" });
  }
  for (const e of list(obj(payloads.exams).exams)) {
    const id = text(e.id, text(e.title));
    const title = text(e.title, "Exam");
    dated(e.date, { id: `exam:${id}`, category: "study", kind: "due", source: "Exam", title, done: e.completed === true, view: "exams" }, true);
    for (const c of list(e.checkpoints))
      dated(c.date, { id: `exam-check:${id}:${text(c.id, text(c.label))}`, category: "study", kind: "scheduled", source: "Revision checkpoint", title: `${text(c.label, "Checkpoint")} · ${title}`, done: c.done === true, detail: num(c.minutes) ? `${num(c.minutes)} min` : undefined, view: "exams" });
  }
  for (const c of list(obj(payloads.courses).courses)) {
    if (c.archived === true) continue;
    const id = text(c.id, text(c.title));
    const name = text(c.code) || text(c.title, "Course");
    dated(c.termEnd, { id: `course-term:${id}`, category: "study", kind: "due", source: "Term ends", title: text(c.title, name), view: "courses" });
    for (const m of list(c.milestones))
      dated(m.due, { id: `course-ms:${id}:${text(m.id, text(m.label))}`, category: "study", kind: "due", source: "Course milestone", title: `${text(m.label, "Milestone")} · ${name}`, done: m.done === true, view: "courses" });
    for (const w of list(c.work))
      dated(w.due, { id: `course-work:${id}:${text(w.id, text(w.label))}`, category: "study", kind: "due", source: "Coursework due", title: `${text(w.label, "Coursework")} · ${name}`, done: w.done === true, view: "courses" });
  }
  for (const s of list(obj(payloads["study-sessions"]).sessions))
    dated(s.date, { id: `study:${text(s.id)}`, category: "study", kind: "logged", source: "Study session", title: text(s.topic, "Study session"), detail: num(s.minutes) ? `${num(s.minutes)} min` : undefined, done: true, view: "studySessions" });

  /* Plans & tasks */
  for (const t of store.tasks) {
    if (!isDayKey(t.day)) continue;
    push({ id: `task:${t.id}`, category: "plan", kind: "scheduled", source: "Task", title: t.title || "Task", day: t.day, start: isClock(t.due) ? t.due : undefined, done: t.done, view: "tasks" });
  }
  for (const p of store.plans) {
    if (!isDayKey(p.day)) continue;
    push({ id: `plan:${p.id}`, category: "plan", kind: "scheduled", source: "Day plan", title: p.title || "Planned time", day: p.day, start: isClock(p.start) ? p.start : undefined, end: isClock(p.end) ? p.end : undefined, done: p.done, view: "time" });
  }
  for (const b of list(obj(payloads.time).blocks)) {
    if (!isDayKey(b.date)) continue;
    const start = isClock(b.time) ? (b.time as string) : undefined;
    push({ id: `time-block:${text(b.id)}`, category: "plan", kind: "scheduled", source: "Time block", title: text(b.title, "Time block"), day: b.date as string, start, end: start && num(b.minutes) ? addMinutes(start, num(b.minutes)) : undefined, done: b.done === true, detail: text(b.category) || undefined, view: "time" });
  }
  for (const s of list(obj(payloads.productivity).sessions))
    dated(s.date, { id: `focus:${text(s.id)}`, category: "plan", kind: "logged", source: "Focus session", title: text(s.taskLabel, "Focus session"), detail: num(s.minutes) ? `${num(s.minutes)} min` : undefined, done: true, view: "productivity" });
  const resp = obj(payloads.responsibilities);
  for (const r of list(resp.responsibilities))
    dated(r.nextDue, { id: `resp:${text(r.id, text(r.title))}`, category: "admin", kind: "due", source: "Responsibility due", title: text(r.title, "Responsibility"), detail: text(r.cadence) || undefined, view: "responsibilities" });
  list(resp.history).forEach((h, i) =>
    dated(h.date, { id: `resp-done:${i}:${text(h.title)}`, category: "admin", kind: "logged", source: "Responsibility done", title: text(h.title, "Responsibility"), done: true, view: "responsibilities" })
  );
  list(obj(payloads.environment).history).forEach((h, i) =>
    dated(h.date, { id: `care:${i}:${text(h.title)}`, category: "admin", kind: "logged", source: "Home care", title: text(h.title, "Home care"), done: true, view: "environment" })
  );

  /* Money */
  const fin = obj(payloads.finances);
  const currency = text(fin.currency);
  const entries = list(fin.entries);
  for (const e of entries) {
    const amount = num(e.amount);
    const sign = e.direction === "in" ? "+" : "−";
    dated(e.date, { id: `money:${text(e.id)}`, category: "money", kind: "logged", source: e.direction === "in" ? "Money in" : "Money out", title: text(e.title, "Entry"), detail: `${sign}${money(amount, currency)}`, done: true, view: "finances" });
  }
  // Recurring bills: a month after the latest entry of each, future days only.
  const latestBill = new Map<string, Obj>();
  for (const e of entries) {
    if (e.recurring !== true || e.direction !== "out" || !splitDate(e.date)) continue;
    const key = text(e.title).toLowerCase();
    const cur = latestBill.get(key);
    if (!cur || String(cur.date) < String(e.date)) latestBill.set(key, e);
  }
  for (const bill of Array.from(latestBill.values())) {
    const first = splitDate(bill.date)!.day;
    const [y, m, d] = first.split("-").map(Number);
    for (let k = 1; k <= 36; k += 1) {
      const target = new Date(Date.UTC(y, m - 1 + k, 1));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(d, lastDay));
      const day = target.toISOString().slice(0, 10);
      if (day > to) break;
      if (day <= today || day < from) continue;
      push({ id: `bill:${text(bill.title).toLowerCase()}:${day}`, category: "money", kind: "due", source: "Recurring bill", title: text(bill.title, "Bill"), day, detail: `−${money(num(bill.amount), currency)}`, view: "finances", projected: true });
    }
  }
  for (const p of list(obj(payloads.purchases).purchases)) {
    if (/returned|kept/i.test(text(p.stage))) continue;
    dated(p.returnDate, { id: `return:${text(p.id, text(p.title))}`, category: "money", kind: "due", source: "Return by", title: text(p.title, "Purchase"), view: "purchases" });
  }

  /* People */
  for (const p of list(obj(payloads["social-life"]).plans)) {
    const at = splitDate(p.date);
    if (!at) continue;
    push({ id: `social:${text(p.id, text(p.person))}`, category: "people", kind: kindFor(at.day), source: "Social plan", title: [text(p.person), text(p.plan)].filter(Boolean).join(" · ") || "Plan", day: at.day, start: at.time, view: "social" });
  }
  for (const p of list(obj(payloads.family).plans)) {
    const at = splitDate(p.date);
    if (!at) continue;
    push({ id: `family:${text(p.id, text(p.label))}`, category: "people", kind: kindFor(at.day), source: "Family plan", title: [text(p.label), text(p.plan)].filter(Boolean).join(" · ") || "Plan", day: at.day, start: at.time, view: "family" });
  }
  for (const b of list(obj(payloads["people-extras"]).birthdays)) {
    const month = num(b.month);
    const dayOfMonth = num(b.day);
    if (month < 1 || month > 12 || dayOfMonth < 1 || dayOfMonth > 31) continue;
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y += 1) {
      const day = `${y}-${String(month).padStart(2, "0")}-${String(dayOfMonth).padStart(2, "0")}`;
      if (!isDayKey(day)) continue; // 29 February outside a leap year
      push({ id: `birthday:${text(b.id, text(b.name))}:${y}`, category: "people", kind: "scheduled", source: "Birthday", title: `${text(b.name, "Someone")}'s birthday`, day, view: b.side === "family" ? "family" : "social", projected: true });
    }
  }
  for (const e of list(obj(payloads.experiences).experiences)) {
    const at = splitDate(e.date);
    if (!at) continue;
    push({ id: `experience:${text(e.id, text(e.title))}`, category: "people", kind: kindFor(at.day), source: "Experience", title: text(e.title, "Experience"), day: at.day, view: "experiences" });
  }

  /* Health */
  for (const s of store.sleep) {
    if (!isDayKey(s.startDay)) continue;
    const endDay = isDayKey(s.endDay) && s.endDay >= s.startDay ? s.endDay : s.startDay;
    // File sleep under the morning it ended: "slept 7 h" belongs to the day woken on.
    push({ id: `sleep:${s.id}`, category: "health", kind: "logged", source: "Sleep", title: `${s.hours || 0} h sleep`, day: endDay, done: true, view: "sleep" });
  }
  const workouts = new Map<string, number>();
  for (const at of Object.values(obj(obj(payloads["workout-studio"]).completedAt))) {
    const t = num(at);
    if (!t) continue;
    const d = new Date(t);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    workouts.set(day, (workouts.get(day) ?? 0) + 1);
  }
  for (const [day, count] of Array.from(workouts.entries()))
    push({ id: `workout:${day}`, category: "health", kind: "logged", source: "Workout", title: `Workout · ${count} exercise${count === 1 ? "" : "s"}`, day, done: true, view: "workouts" });
  const habitsPayload = obj(payloads.habits);
  const habitNames = new Map(list(habitsPayload.habits).map(h => [text(h.id), text(h.name, "Habit")]));
  const habitDays = new Map<string, string[]>();
  for (const r of list(habitsPayload.records)) {
    if (r.state !== "complete" || !isDayKey(r.date)) continue;
    const names = habitDays.get(r.date as string) ?? [];
    names.push(habitNames.get(text(r.habitId)) ?? "Habit");
    habitDays.set(r.date as string, names);
  }
  for (const [day, names] of Array.from(habitDays.entries()))
    push({ id: `habits:${day}`, category: "health", kind: "logged", source: "Habits", title: names.length === 1 ? names[0] : `${names.length} habits done`, detail: names.length > 1 ? names.join(", ") : undefined, day, done: true, view: "habits" });
  for (const m of list(obj(payloads.wellbeing).entries))
    dated(m.date, { id: `mood:${text(m.id)}`, category: "health", kind: "logged", source: "Mood", title: text(m.mood, "Mood check-in"), detail: num(m.energy) ? `Energy ${num(m.energy)}/5` : undefined, done: true, view: "wellbeing" });
  for (const c of list(obj(payloads.cycle).entries)) {
    const start = splitDate(c.start)?.day;
    if (!start) continue;
    const endRaw = splitDate(c.end)?.day;
    const end = endRaw && endRaw >= start && daysApart(start, endRaw) <= 14 ? endRaw : start;
    for (let k = 0; k <= daysApart(start, end); k += 1)
      push({ id: `cycle:${text(c.id, start)}:${k}`, category: "health", kind: "logged", source: "Period", title: k === 0 ? "Period started" : `Period · day ${k + 1}`, day: addDays(start, k), view: "cycle", continues: k > 0 });
  }

  /* Growth & career */
  for (const g of list(obj(payloads.goals).goals))
    dated(g.deadline, { id: `goal:${text(g.id, text(g.title))}`, category: "growth", kind: "due", source: "Goal deadline", title: text(g.title, "Goal"), done: /complete|achieved|done/i.test(text(g.state)), view: "goals" });
  const skills = list(obj(payloads.learning).skills);
  for (const s of skills) {
    const name = text(s.name, "Skill");
    list(s.logs).forEach((l, i) =>
      dated(l.date, { id: `learn:${text(s.id)}:${i}`, category: "growth", kind: "logged", source: "Practice", title: `Practised ${name}`, detail: num(l.minutes) ? `${num(l.minutes)} min` : undefined, done: true, view: "learning" })
    );
  }
  const practice = obj(obj(payloads["learning-extras"]).reminders);
  for (const s of skills) {
    const rule = obj(practice[text(s.id)]);
    const days = Array.isArray(rule.days) ? (rule.days as unknown[]).map(Number) : [];
    if (!days.length) continue;
    const first = today > from ? today : from;
    for (let day = first; day <= to; day = addDays(day, 1)) {
      if (!days.includes(weekdayOf(day))) continue;
      push({ id: `practice:${text(s.id)}:${day}`, category: "growth", kind: "scheduled", source: "Practice day", title: `Practise ${text(s.name, "skill")}`, day, start: isClock(rule.at) ? (rule.at as string) : undefined, view: "learning", projected: true });
    }
  }
  for (const c of list(obj(payloads.certifications).certifications)) {
    const id = text(c.id, text(c.name));
    dated(c.date, { id: `cert:${id}`, category: "growth", kind: "logged", source: "Certification", title: text(c.name, "Certification"), detail: text(c.status) || undefined, done: true, view: "certifications" });
    const renewal = looseDay(c.renewal);
    if (renewal) push({ id: `cert-renew:${id}`, category: "growth", kind: "due", source: "Renewal", title: text(c.name, "Certification"), day: renewal, view: "certifications" });
  }
  for (const a of list(obj(payloads.internships).applications)) {
    const id = text(a.id, text(a.role));
    const title = [text(a.role), text(a.organization)].filter(Boolean).join(" · ") || "Application";
    const closed = /submitted|applied|offer|rejected|declined|closed|accepted/i.test(text(a.status));
    dated(a.deadline, { id: `intern:${id}`, category: "growth", kind: "due", source: "Application deadline", title, done: closed, view: "internships" });
    dated(a.followUp, { id: `intern-follow:${id}`, category: "growth", kind: "scheduled", source: "Follow up", title, view: "internships" });
  }
  for (const a of list(obj(payloads.achievements).achievements))
    dated(a.date, { id: `achievement:${text(a.id, text(a.title))}`, category: "growth", kind: "logged", source: "Achievement", title: text(a.title, "Achievement"), done: true, view: "achievements" });
  const hobbyNames = new Map(list(obj(payloads.hobbies).hobbies).map(h => [text(h.id), text(h.title, "Hobby")]));
  for (const p of list(obj(payloads["hobbies-extras"]).practice))
    dated(p.date, { id: `hobby:${text(p.id)}`, category: "growth", kind: "logged", source: "Hobby", title: hobbyNames.get(text(p.hobbyId)) ?? "Hobby practice", detail: num(p.minutes) ? `${num(p.minutes)} min` : undefined, done: true, view: "hobbies" });

  /* Home & admin */
  for (const r of list(obj(payloads.documents).records)) {
    const finished = /archived|renewed/i.test(text(r.state));
    dated(r.reviewDate, { id: `doc:${text(r.id, text(r.title))}`, category: "admin", kind: "due", source: "Document review", title: text(r.title, "Document"), done: finished, view: "documents" });
  }
  for (const r of list(obj(payloads.security).records)) {
    const finished = /archived|reviewed/i.test(text(r.state));
    dated(r.reviewDate, { id: `security:${text(r.id, text(r.label))}`, category: "admin", kind: "due", source: "Security review", title: text(r.label, "Security review"), done: finished, view: "security" });
  }
  const backup = obj(payloads["export-extras"]);
  const every = num(backup.everyDays);
  if (every > 0) {
    const last = splitDate(backup.lastAt)?.day;
    let due = last ? addDays(last, every) : today;
    if (due < today) due = today;
    push({ id: `backup:${due}`, category: "admin", kind: "due", source: "Backup", title: "Back up your journal", day: due, view: "exportData", projected: true });
  }

  return items;
}

/* ------------------------------------------------------------ arrange */

/** All-day first, then by start time, then unfinished before finished, then title. */
export function sortItems(items: CalItem[]): CalItem[] {
  return [...items].sort((a, b) => {
    if (!a.start && b.start) return -1;
    if (a.start && !b.start) return 1;
    if (a.start && b.start && a.start !== b.start) return a.start.localeCompare(b.start);
    if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
    return a.title.localeCompare(b.title);
  });
}

export function itemsByDay(items: CalItem[]): Map<string, CalItem[]> {
  const map = new Map<string, CalItem[]>();
  for (const item of items) {
    const day = map.get(item.day) ?? [];
    day.push(item);
    map.set(item.day, day);
  }
  for (const [day, dayItems] of Array.from(map.entries())) map.set(day, sortItems(dayItems));
  return map;
}

/** Weeks of a month, padded to whole weeks starting on `weekStartsOn` (0 = Sunday). */
export function monthDays(month: string, weekStartsOn = 1): string[] {
  const first = `${month.slice(0, 7)}-01`;
  const [y, m] = first.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const lead = (weekdayOf(first) - weekStartsOn + 7) % 7;
  const start = addDays(first, -lead);
  const trail = (weekStartsOn + 6 - weekdayOf(last) + 7) % 7;
  const end = addDays(last, trail);
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function weekDays(day: string, weekStartsOn = 1): string[] {
  const lead = (weekdayOf(day) - weekStartsOn + 7) % 7;
  const start = addDays(day, -lead);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Timed items laid out side by side where they overlap, for the day view. */
export type LaidOut = { item: CalItem; startMin: number; endMin: number; lane: number; lanes: number };

const POINT_MINUTES = 30;

export function layoutTimed(items: CalItem[]): LaidOut[] {
  const timed = items
    .filter(i => isClock(i.start))
    .map(item => {
      const startMin = minutesOf(item.start!);
      let endMin = isClock(item.end) ? minutesOf(item.end!) : startMin + POINT_MINUTES;
      // Past midnight, or no real length: draw to the end of the day / a short block.
      if (endMin <= startMin) endMin = isClock(item.end) ? 24 * 60 : startMin + POINT_MINUTES;
      return { item, startMin, endMin: Math.min(endMin, 24 * 60), lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  // Group into clusters of mutually reachable overlaps, then give each a lane.
  const out: LaidOut[] = [];
  let cluster: LaidOut[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const laneEnds: number[] = [];
    for (const entry of cluster) {
      let lane = laneEnds.findIndex(end => end <= entry.startMin);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(entry.endMin);
      } else laneEnds[lane] = entry.endMin;
      entry.lane = lane;
    }
    for (const entry of cluster) entry.lanes = laneEnds.length;
    out.push(...cluster);
    cluster = [];
    clusterEnd = -1;
  };
  for (const entry of timed) {
    if (cluster.length && entry.startMin >= clusterEnd) flush();
    cluster.push(entry);
    clusterEnd = Math.max(clusterEnd, entry.endMin);
  }
  if (cluster.length) flush();
  return out;
}

/** Ids of timed items that overlap another timed item on the same day. */
export function overlappingIds(items: CalItem[]): Set<string> {
  return new Set(layoutTimed(items).filter(l => l.lanes > 1).map(l => l.item.id));
}

export function matchesQuery(item: CalItem, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.title, item.source, item.detail ?? "", CATEGORY_BY_KEY[item.category].label]
    .join(" ")
    .toLowerCase()
    .includes(q);
}
