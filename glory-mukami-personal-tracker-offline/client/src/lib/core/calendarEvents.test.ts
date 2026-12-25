import { describe, expect, it } from "vitest";
import {
  eventReminders,
  isDayKey,
  normaliseEvents,
  occurrencesBetween,
  spanDays,
  type UserCalendarEvent,
} from "./calendarEvents";

const base = (patch: Partial<UserCalendarEvent>): UserCalendarEvent => ({
  id: "e1",
  title: "Study group",
  date: "2027-01-04",
  allDay: false,
  start: "18:00",
  end: "19:00",
  repeat: "none",
  reminder: null,
  ...patch,
});

const starts = (e: UserCalendarEvent, from: string, to: string) =>
  occurrencesBetween(e, from, to).map(o => o.day);

describe("isDayKey", () => {
  it("rejects impossible dates", () => {
    expect(isDayKey("2027-02-29")).toBe(false);
    expect(isDayKey("2028-02-29")).toBe(true);
    expect(isDayKey("2027-13-01")).toBe(false);
    expect(isDayKey("27-01-01")).toBe(false);
  });
});

describe("occurrencesBetween", () => {
  it("places a one-off event on its day only", () => {
    expect(starts(base({}), "2027-01-01", "2027-01-31")).toEqual(["2027-01-04"]);
    expect(starts(base({}), "2027-02-01", "2027-02-28")).toEqual([]);
  });

  it("repeats weekly from the first day, never before it", () => {
    expect(starts(base({ repeat: "weekly" }), "2026-12-20", "2027-01-25")).toEqual([
      "2027-01-04",
      "2027-01-11",
      "2027-01-18",
      "2027-01-25",
    ]);
  });

  it("repeats on weekdays only", () => {
    // 2027-01-08 is a Friday; the weekend is skipped.
    expect(starts(base({ repeat: "weekdays" }), "2027-01-07", "2027-01-12")).toEqual([
      "2027-01-07",
      "2027-01-08",
      "2027-01-11",
      "2027-01-12",
    ]);
  });

  it("skips months without the day rather than drifting", () => {
    const e = base({ date: "2027-01-31", repeat: "monthly" });
    expect(starts(e, "2027-01-01", "2027-05-31")).toEqual(["2027-01-31", "2027-03-31", "2027-05-31"]);
  });

  it("puts 29 February birthdays-style yearly events only in leap years", () => {
    const e = base({ date: "2028-02-29", repeat: "yearly", allDay: true, start: undefined, end: undefined });
    expect(starts(e, "2028-01-01", "2032-12-31")).toEqual(["2028-02-29", "2032-02-29"]);
  });

  it("stops at repeatUntil and honours skipped days", () => {
    const e = base({ repeat: "daily", repeatUntil: "2027-01-08", skipped: ["2027-01-06"] });
    expect(starts(e, "2027-01-01", "2027-01-31")).toEqual(["2027-01-04", "2027-01-05", "2027-01-07", "2027-01-08"]);
  });

  it("shows a multi-day all-day event on every day it covers, even from mid-trip", () => {
    const trip = base({ allDay: true, start: undefined, end: undefined, date: "2027-01-04", endDate: "2027-01-06" });
    expect(spanDays(trip)).toBe(2);
    expect(occurrencesBetween(trip, "2027-01-05", "2027-01-10")).toEqual([
      { start: "2027-01-04", day: "2027-01-05" },
      { start: "2027-01-04", day: "2027-01-06" },
    ]);
  });

  it("carries an overnight timed event into the next day", () => {
    const shift = base({ start: "22:00", end: "02:00" });
    expect(starts(shift, "2027-01-01", "2027-01-31")).toEqual(["2027-01-04", "2027-01-05"]);
  });
});

describe("eventReminders", () => {
  it("reminds the chosen minutes before each upcoming occurrence", () => {
    const e = base({ repeat: "daily", reminder: 30 });
    const now = new Date(2027, 0, 4, 17, 0);
    const at = eventReminders(e, now, 2).map(r => [r.occurrence, r.at.getHours(), r.at.getMinutes()]);
    expect(at).toEqual([
      ["2027-01-04", 17, 30],
      ["2027-01-05", 17, 30],
    ]);
  });

  it("never returns a reminder that has already passed", () => {
    const e = base({ reminder: 30 });
    expect(eventReminders(e, new Date(2027, 0, 4, 17, 45), 1)).toEqual([]);
  });

  it("finds a day-before reminder for an event just past the horizon", () => {
    const e = base({ date: "2027-01-06", reminder: 1440 });
    const now = new Date(2027, 0, 5, 9, 0);
    const out = eventReminders(e, now, 1);
    expect(out).toHaveLength(1);
    expect(out[0].at.getDate()).toBe(5);
    expect(out[0].at.getHours()).toBe(18);
  });

  it("uses 09:00 for all-day events and nothing when reminders are off", () => {
    const allDay = base({ allDay: true, start: undefined, end: undefined, reminder: 0 });
    expect(eventReminders(allDay, new Date(2027, 0, 4, 8, 0), 1)[0].at.getHours()).toBe(9);
    expect(eventReminders(base({ reminder: null }), new Date(2027, 0, 4, 8, 0), 1)).toEqual([]);
  });
});

describe("normaliseEvents", () => {
  it("drops broken records and repairs what it safely can", () => {
    const out = normaliseEvents([
      null,
      { id: "a", date: "not a day" },
      { id: "b", date: "2027-01-04", title: "  ", start: "25:00", repeat: "hourly", reminder: -5 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "b", title: "Untitled event", allDay: true, repeat: "none", reminder: null });
  });
});
