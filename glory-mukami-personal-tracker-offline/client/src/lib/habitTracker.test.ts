import { describe, expect, it } from "vitest";
import {
  habitWeekSummary,
  setHabitDayState,
  type HabitRecord,
} from "./habitTracker";

describe("habit tracker helpers", () => {
  it("replaces one habit state for the same local day", () => {
    const existing: HabitRecord[] = [
      {
        id: "read-2026-08-25",
        habitId: "read",
        date: "2026-08-25",
        state: "partial",
      },
    ];
    expect(
      setHabitDayState(existing, "read", "2026-08-25", "complete")
    ).toEqual([
      {
        id: "read-2026-08-25",
        habitId: "read",
        date: "2026-08-25",
        state: "complete",
      },
    ]);
  });

  it("counts factual state totals without treating rest as failure", () => {
    const records: HabitRecord[] = [
      { id: "1", habitId: "read", date: "2026-08-25", state: "complete" },
      { id: "2", habitId: "stretch", date: "2026-08-25", state: "partial" },
      { id: "3", habitId: "reset", date: "2026-08-25", state: "rest" },
    ];
    expect(habitWeekSummary(records)).toEqual({
      complete: 1,
      partial: 1,
      rest: 1,
      skipped: 0,
    });
  });
});

describe("QA 26 Dec: one streak rule for the dashboard and the Habits page", () => {
  const rec = (habitId: string, date: string, state: "complete" | "partial" | "rest" | "skipped" = "complete") => ({ id: `${habitId}-${date}`, habitId, date, state });
  // Monday 4 Jan 2027.
  const MONDAY = "2027-01-04";

  it("a weekday habit is not broken by the weekend it was never due on", async () => {
    const { habitStreak } = await import("./habitTracker");
    const records = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", MONDAY].map(d => rec("h", d));
    expect(habitStreak(records, { id: "h", schedule: "Weekdays" }, MONDAY).current).toBe(6);
    // The old dashboard counter stopped at the empty Sunday and showed 1.
  });

  it("a planned rest day carries the streak instead of breaking it", async () => {
    const { habitStreak } = await import("./habitTracker");
    const records = [rec("h", "2027-01-01"), rec("h", "2027-01-02", "rest"), rec("h", "2027-01-03"), rec("h", MONDAY)];
    expect(habitStreak(records, { id: "h", schedule: "Every day" }, MONDAY).current).toBe(3);
  });

  it("is unchanged by other habits' records, duplicates and record order", async () => {
    const { habitStreak } = await import("./habitTracker");
    const base = [rec("h", "2027-01-02"), rec("h", "2027-01-03"), rec("h", MONDAY)];
    const expected = habitStreak(base, { id: "h" }, MONDAY).current;
    expect(expected).toBe(3);
    expect(habitStreak([...base, rec("other", "2027-01-01"), rec("other", "2026-12-31")], { id: "h" }, MONDAY).current).toBe(expected);
    expect(habitStreak([...base, ...base], { id: "h" }, MONDAY).current).toBe(expected);
    expect(habitStreak([...base].reverse(), { id: "h" }, MONDAY).current).toBe(expected);
  });

  it("today not yet logged does not break a streak", async () => {
    const { habitStreak } = await import("./habitTracker");
    const records = [rec("h", "2027-01-02"), rec("h", "2027-01-03")];
    expect(habitStreak(records, { id: "h" }, MONDAY).current).toBe(2);
  });

  it("maps every saved schedule label", async () => {
    const { habitScheduleOf } = await import("./habitTracker");
    expect(habitScheduleOf({ schedule: "Weekends" })).toEqual({ kind: "days", days: [0, 6] });
    expect(habitScheduleOf({ schedule: "Selected days", days: [2] })).toEqual({ kind: "days", days: [2] });
    expect(habitScheduleOf({ schedule: "Selected days", days: [] })).toEqual({ kind: "daily" });
    expect(habitScheduleOf({})).toEqual({ kind: "daily" });
  });
});
