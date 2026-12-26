import { computeStreak, type HabitDayState, type Schedule, type StreakResult } from "./core/streaks";
import type { DayKey } from "./core/datetime";

export type HabitDailyState = "complete" | "partial" | "rest" | "skipped";

export type HabitRecord = {
  id: string;
  habitId: string;
  date: string;
  state: HabitDailyState;
};

export function setHabitDayState(
  records: HabitRecord[],
  habitId: string,
  date: string,
  state: HabitDailyState
): HabitRecord[] {
  const record = { id: `${habitId}-${date}`, habitId, date, state };
  const index = records.findIndex(
    item => item.habitId === habitId && item.date === date
  );
  return index === -1
    ? [record, ...records]
    : records.map((item, itemIndex) => (itemIndex === index ? record : item));
}

export function habitWeekSummary(
  records: HabitRecord[],
  limit = 7
): Record<HabitDailyState, number> {
  const recent = records.slice(0, limit);
  return recent.reduce<Record<HabitDailyState, number>>(
    (summary, record) => ({
      ...summary,
      [record.state]: summary[record.state] + 1,
    }),
    { complete: 0, partial: 0, rest: 0, skipped: 0 }
  );
}

/**
 * The schedule a habit's saved settings describe, in the streak engine's
 * terms. One definition, so the Habits page and the dashboard can never
 * disagree about which days a habit was due.
 */
export function habitScheduleOf(habit: { schedule?: string; days?: number[] }): Schedule {
  switch (habit.schedule) {
    case "Weekdays":
      return { kind: "days", days: [1, 2, 3, 4, 5] };
    case "Weekends":
      return { kind: "days", days: [0, 6] };
    case "Selected days":
    case "3 times a week":
      return habit.days && habit.days.length > 0 ? { kind: "days", days: habit.days } : { kind: "daily" };
    default:
      return { kind: "daily" };
  }
}

/** A habit's current streak from its dated records, by the shared engine:
 * rest and skip days and unscheduled days never break it. */
export function habitStreak(
  records: HabitRecord[],
  habit: { id: string; schedule?: string; days?: number[] },
  today: DayKey
): StreakResult {
  const states: Record<string, HabitDayState> = {};
  for (const record of records) {
    if (record.habitId === habit.id) states[record.date] = record.state as HabitDayState;
  }
  return computeStreak({ states, today, schedule: habitScheduleOf(habit) });
}
