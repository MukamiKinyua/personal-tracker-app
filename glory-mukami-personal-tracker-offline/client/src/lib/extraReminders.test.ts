import { describe, expect, it } from "vitest";
import { inQuietHours, planExtraReminders } from "./extraReminders";

// Friday 25 December 2026, 08:00 local.
const now = new Date(2026, 11, 25, 8, 0);

describe("planExtraReminders", () => {
  it("plans a habit reminder each day at its time", () => {
    const plan = planExtraReminders(
      { habits: { reminders: { h: "07:30" } }, habitList: [{ id: "h", name: "Read", cue: "after breakfast" }] },
      now,
      3
    );
    // 07:30 today has passed, so tomorrow and the day after.
    expect(plan.map(r => r.at.getDate())).toEqual([26, 27]);
    expect(plan[0].body).toBe("Cue: after breakfast");
  });

  it("skips today's habit reminder once the habit is logged", () => {
    const src = { habits: { reminders: { h: "21:00" } }, habitList: [{ id: "h", name: "Read" }] };
    expect(planExtraReminders(src, now, 1)).toHaveLength(1);
    expect(planExtraReminders({ ...src, habitRecords: [{ habitId: "h", date: "2026-12-25" }] }, now, 1)).toHaveLength(0);
  });

  it("ignores archived habits", () => {
    const plan = planExtraReminders(
      { habits: { reminders: { h: "21:00" } }, habitList: [{ id: "h", name: "Read", archived: true }] },
      now,
      2
    );
    expect(plan).toHaveLength(0);
  });

  it("plans practice only on the chosen weekdays", () => {
    const plan = planExtraReminders(
      { learning: { reminders: { s: { days: [1, 3], at: "18:00" } } }, skills: [{ id: "s", name: "Spanish" }] },
      now,
      7
    );
    expect(plan.map(r => r.at.getDay())).toEqual([1, 3]);
    expect(plan[0].title).toBe("Practise Spanish");
  });

  it("plans a birthday at nine on the day", () => {
    const plan = planExtraReminders({ birthdays: [{ id: "b", name: "Amina", month: 12, day: 29 }] }, now, 7);
    expect(plan).toHaveLength(1);
    expect(plan[0].at).toEqual(new Date(2026, 11, 29, 9, 0));
  });

  it("gives each reminder a stable id in its own range", () => {
    const src = { birthdays: [{ id: "b", name: "Amina", month: 12, day: 29 }] };
    const [a] = planExtraReminders(src, now, 7);
    const [b] = planExtraReminders(src, now, 7);
    expect(a.id).toBe(b.id);
    expect(a.id).toBeGreaterThanOrEqual(600000);
    expect(a.id).toBeLessThan(900000);
  });
});

describe("backup reminders", () => {
  it("nudges at ten on the day the rhythm falls due", () => {
    const plan = planExtraReminders({ backup: { lastAt: "2026-12-20T12:00:00", everyDays: 7 } }, now, 14);
    expect(plan.map(r => r.at)).toEqual([new Date(2026, 11, 27, 10, 0)]);
  });
  it("nudges at the next ten o'clock when already overdue or never backed up", () => {
    expect(planExtraReminders({ backup: { lastAt: "2026-11-01T12:00:00", everyDays: 7 } }, now, 14)[0].at).toEqual(new Date(2026, 11, 25, 10, 0));
    expect(planExtraReminders({ backup: { everyDays: 30 } }, new Date(2026, 11, 25, 11, 0), 14)[0].at).toEqual(new Date(2026, 11, 26, 10, 0));
  });
  it("sends nothing without a rhythm", () => {
    expect(planExtraReminders({ backup: { lastAt: "2026-11-01T12:00:00", everyDays: 0 } }, now, 14)).toHaveLength(0);
  });
});

describe("inQuietHours", () => {
  it("handles windows that run overnight", () => {
    expect(inQuietHours("23:00", "22:00", "07:00")).toBe(true);
    expect(inQuietHours("06:59", "22:00", "07:00")).toBe(true);
    expect(inQuietHours("07:00", "22:00", "07:00")).toBe(false);
    expect(inQuietHours("13:00", "12:00", "14:00")).toBe(true);
    expect(inQuietHours("13:00", "", "")).toBe(false);
  });
});

describe("calendar events", () => {
  it("plans a reminder for an event added on the Calendar page", async () => {
    const { planExtraReminders } = await import("./extraReminders");
    const now = new Date(2027, 0, 4, 8, 0);
    const out = planExtraReminders(
      {
        calendarEvents: [
          { id: "e1", title: "Dentist", date: "2027-01-04", allDay: false, start: "10:00", end: "10:30", location: "Town", repeat: "none", reminder: 30 },
          { id: "e2", title: "Quiet", date: "2027-01-04", allDay: false, start: "11:00", end: "12:00", repeat: "none", reminder: null },
        ],
      },
      now,
      2
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "calendar", title: "Dentist", body: "10:00 · Town", refId: "e1" });
    expect([out[0].at.getHours(), out[0].at.getMinutes()]).toEqual([9, 30]);
  });
});
