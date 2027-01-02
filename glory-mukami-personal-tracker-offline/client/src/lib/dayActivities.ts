/**
 * Daily activities for the dashboard's day list: things done (or not) each
 * day rather than due on a date. Read from what each page saves; nothing is
 * estimated.
 *  - hobbies and skills: ticked when practised that day;
 *  - the workout, water and meals: a little checklist each, done when it is;
 *  - money: a summary of the day, never a task.
 * Days ahead have nothing to log yet, so they get none of these.
 */
import { shiftDay, type ChecklistItem } from "./dayChecklist";

type Obj = Record<string, unknown>;
const list = (value: unknown): Obj[] => (Array.isArray(value) ? (value.filter(v => v && typeof v === "object") as Obj[]) : []);
const text = (value: unknown, fallback = "") => (typeof value === "string" && value.trim() ? value : fallback);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

export const MAIN_MEALS = ["Breakfast", "Lunch", "Dinner"] as const;
export const ALL_MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"] as const;

export type ActivityInput = {
  payloads: Record<string, unknown>;
  /** Water drunk that day, in ml, and the daily goal. */
  waterMl: number;
  waterGoal: number;
  /** Meal names logged that day. */
  meals: string[];
  /** Workout moves ticked that day, and how many the chosen routine has. */
  workout: { label: string; done: number; total: number; used: boolean } | null;
};

export type MoneySummary = { moneyIn: number; moneyOut: number; currency: string; entries: Obj[] };

/** Money in and out over [from, to], from the Finances page. */
export function moneyBetween(payloads: Record<string, unknown>, from: string, to: string): MoneySummary {
  const fin = (payloads.finances ?? {}) as Obj;
  const entries = list(fin.entries).filter(e => {
    const d = text(e.date).slice(0, 10);
    return d >= from && d <= to;
  });
  const sum = (direction: string) => entries.filter(e => e.direction === direction).reduce((t, e) => t + num(e.amount), 0);
  return { moneyIn: sum("in"), moneyOut: sum("out"), currency: text(fin.currency), entries };
}

export function hobbyPracticedOn(payloads: Record<string, unknown>, hobbyId: string, day: string) {
  return list((payloads["hobbies-extras"] as Obj | undefined)?.practice).filter(p => text(p.hobbyId) === hobbyId && text(p.date) === day);
}

export function skillLogsOn(payloads: Record<string, unknown>, skillId: string, day: string) {
  const skill = list((payloads.learning as Obj | undefined)?.skills).find(s => text(s.id) === skillId);
  return list(skill?.logs).filter(l => text(l.date) === day);
}

export function activityItems(input: ActivityInput, day: string, today: string): ChecklistItem[] {
  if (day > today) return [];
  const items: ChecklistItem[] = [];
  const base = { day, status: "today" as const, canMove: false };
  const status = (done: boolean) => (done ? ("done" as const) : ("today" as const));

  for (const hobby of list((input.payloads.hobbies as Obj | undefined)?.hobbies)) {
    const id = text(hobby.id);
    if (!id) continue;
    const done = hobbyPracticedOn(input.payloads, id, day).length > 0;
    items.push({ ...base, key: `hobby:${id}:${day}`, kind: "activity", source: "Hobby", title: text(hobby.title, "Hobby"), detail: text(hobby.rhythm) || undefined, category: "growth", view: "hobbies", done, status: status(done), canComplete: true });
  }
  for (const skill of list((input.payloads.learning as Obj | undefined)?.skills)) {
    const id = text(skill.id);
    if (!id) continue;
    const done = skillLogsOn(input.payloads, id, day).length > 0;
    items.push({ ...base, key: `skill:${id}:${day}`, kind: "activity", source: "Practice", title: `Practise ${text(skill.name, "a skill")}`, category: "growth", view: "learning", done, status: status(done), canComplete: true });
  }
  // The workout's moves reset when a session is saved, so only today has a live checklist.
  if (input.workout?.used && day === today) {
    const done = input.workout.total > 0 && input.workout.done >= input.workout.total;
    items.push({ ...base, key: `workout:${day}`, kind: "routine", source: "Workout", title: `Workout · ${input.workout.label}`, detail: `${input.workout.done} of ${input.workout.total} moves`, category: "health", view: "workouts", done, status: status(done), canComplete: false });
  }
  {
    const done = input.waterMl >= input.waterGoal;
    items.push({ ...base, key: `water:${day}`, kind: "routine", source: "Water", title: "Water", detail: `${input.waterMl} of ${input.waterGoal} ml`, category: "health", view: "water", done, status: status(done), canComplete: false });
  }
  {
    const main = MAIN_MEALS.filter(m => input.meals.includes(m)).length;
    const done = main >= MAIN_MEALS.length;
    items.push({ ...base, key: `meals:${day}`, kind: "routine", source: "Meals", title: "Meals", detail: `${main} of ${MAIN_MEALS.length} logged${input.meals.includes("Snack") ? " · a snack" : ""}`, category: "health", view: "nutrition", done, status: status(done), canComplete: false });
  }
  {
    // Shown while the week has any money logged; the chart covers the last 7 days.
    const week = moneyBetween(input.payloads, shiftDay(day, -6), day);
    const count = week.entries.filter(e => text(e.date).slice(0, 10) === day).length;
    if (week.entries.length)
      items.push({ ...base, key: `money:${day}`, kind: "summary", source: "Money", title: "Money in and out", detail: count ? `${count} ${count === 1 ? "entry" : "entries"} this day` : "Nothing logged this day", category: "money", view: "finances", done: false, status: "today", canComplete: false });
  }
  return items;
}
