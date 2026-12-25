import { describe, expect, it } from "vitest";
import {
  collectCalendarItems,
  layoutTimed,
  matchesQuery,
  monthDays,
  splitDate,
  weekDays,
  type CalItem,
  type StoreItems,
} from "./unifiedCalendar";

const noStore: StoreItems = { tasks: [], plans: [], sleep: [] };
const range = { from: "2027-01-01", to: "2027-01-31", today: "2027-01-10" };
const ids = (items: CalItem[]) => items.map(i => i.id).sort();

describe("splitDate", () => {
  it("keeps typed local clock times but not zoned instants", () => {
    expect(splitDate("2027-01-04T14:30")).toEqual({ day: "2027-01-04", time: "14:30" });
    expect(splitDate("2027-01-04")).toEqual({ day: "2027-01-04", time: undefined });
    expect(splitDate("2027-01-04T14:30:00.000Z")).toEqual({ day: "2027-01-04", time: undefined });
    expect(splitDate("next week")).toBeNull();
    expect(splitDate("2027-02-30")).toBeNull();
  });
});

describe("collectCalendarItems", () => {
  it("projects dated fields from each page and ignores creation stamps", () => {
    const items = collectCalendarItems(
      {
        assignments: { assignments: [{ id: "a1", title: "Essay", due: "2027-01-12T09:00", startBy: "2027-01-05", completed: false, createdAt: "2027-01-02" }] },
        exams: { exams: [{ id: "x1", title: "Databases", date: "2027-01-20", completed: false, checkpoints: [{ id: "c1", label: "Past paper", date: "2027-01-15", done: true, minutes: 60 }] }] },
        documents: { records: [{ id: "d1", title: "Passport", reviewDate: "2027-01-25", state: "Active" }] },
        "social-life": { plans: [{ id: "s1", person: "Amina", plan: "Coffee", date: "2027-01-08", createdAt: "2026-12-01" }] },
        achievements: { achievements: [{ id: "w1", title: "Ran 10k", date: "2027-01-03", createdAt: "2027-01-03T08:00:00Z" }] },
      },
      noStore,
      range
    );
    expect(ids(items)).toEqual([
      "achievement:w1",
      "assignment-start:a1",
      "assignment:a1",
      "doc:d1",
      "exam-check:x1:c1",
      "exam:x1",
      "social:s1",
    ]);
    const essay = items.find(i => i.id === "assignment:a1")!;
    expect(essay).toMatchObject({ day: "2027-01-12", start: "09:00", kind: "due", category: "study", view: "assignments" });
    // A plan dated before today is a record of what happened.
    expect(items.find(i => i.id === "social:s1")!.kind).toBe("logged");
  });

  it("leaves out anything outside the range or without a real date", () => {
    const items = collectCalendarItems(
      { goals: { goals: [{ id: "g1", title: "Later", deadline: "2027-03-01" }, { id: "g2", title: "Soon", deadline: "" }, { id: "g3", title: "Typo", deadline: "someday" }] } },
      noStore,
      range
    );
    expect(items).toEqual([]);
  });

  it("repeats birthdays every year and skips 29 February outside leap years", () => {
    const people = { "people-extras": { birthdays: [{ id: "b1", name: "Wanjiru", month: 2, day: 29, side: "family" }, { id: "b2", name: "Otieno", month: 1, day: 15, side: "social" }] } };
    const jan = collectCalendarItems(people, noStore, range);
    expect(jan.map(i => i.title)).toEqual(["Otieno's birthday"]);
    expect(jan[0].view).toBe("social");
    const feb2028 = collectCalendarItems(people, noStore, { from: "2028-02-01", to: "2028-02-29", today: "2028-02-01" });
    expect(feb2028.map(i => [i.title, i.view])).toEqual([["Wanjiru's birthday", "family"]]);
  });

  it("projects recurring bills a month on, future days only, clamping to short months", () => {
    const items = collectCalendarItems(
      { finances: { currency: "KES", entries: [{ id: "r1", title: "Rent", amount: 28000, direction: "out", date: "2026-12-31", recurring: true }] } },
      noStore,
      { from: "2027-01-01", to: "2027-03-31", today: "2027-01-10" }
    );
    const bills = items.filter(i => i.source === "Recurring bill").map(i => i.day);
    expect(bills).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(items.find(i => i.source === "Recurring bill")!.detail).toContain("KES");
  });

  it("files sleep under the morning it ended and groups habits and workouts by day", () => {
    const items = collectCalendarItems(
      {
        habits: { habits: [{ id: "h1", name: "Read" }, { id: "h2", name: "Stretch" }], records: [{ habitId: "h1", date: "2027-01-05", state: "complete" }, { habitId: "h2", date: "2027-01-05", state: "complete" }, { habitId: "h1", date: "2027-01-06", state: "skipped" }] },
        "workout-studio": { completedAt: { a: new Date(2027, 0, 7, 7).getTime(), b: new Date(2027, 0, 7, 7, 20).getTime() } },
      },
      { ...noStore, sleep: [{ id: "z1", startDay: "2027-01-04", endDay: "2027-01-05", hours: 7.5 }] },
      range
    );
    expect(items.find(i => i.source === "Sleep")!.day).toBe("2027-01-05");
    const habits = items.filter(i => i.source === "Habits");
    expect(habits).toHaveLength(1);
    expect(habits[0]).toMatchObject({ day: "2027-01-05", title: "2 habits done", detail: "Read, Stretch" });
    expect(items.find(i => i.source === "Workout")!.title).toBe("Workout · 2 exercises");
  });

  it("expands the person's own repeating events with their occurrence", () => {
    const items = collectCalendarItems(
      { "calendar-events": { events: [{ id: "e1", title: "Choir", date: "2027-01-06", allDay: false, start: "17:00", end: "18:30", repeat: "weekly", reminder: null }] } },
      noStore,
      range
    );
    expect(items.map(i => i.day)).toEqual(["2027-01-06", "2027-01-13", "2027-01-20", "2027-01-27"]);
    expect(items[1]).toMatchObject({ eventId: "e1", occurrence: "2027-01-13", start: "17:00", end: "18:30", projected: true, view: "calendar" });
  });

  it("marks finished items done and leaves archived courses out", () => {
    const items = collectCalendarItems(
      {
        internships: { applications: [{ id: "i1", role: "Analyst", organization: "Acme", deadline: "2027-01-12", status: "Submitted" }] },
        courses: { courses: [{ id: "c1", title: "Old", archived: true, termEnd: "2027-01-20" }] },
      },
      noStore,
      range
    );
    expect(items).toHaveLength(1);
    expect(items[0].done).toBe(true);
  });
});

describe("grids", () => {
  it("pads a month to whole weeks from the chosen first weekday", () => {
    const days = monthDays("2027-02-10", 1);
    expect(days[0]).toBe("2027-02-01"); // a Monday
    expect(days).toHaveLength(28);
    const sunday = monthDays("2027-02-10", 0);
    expect(sunday[0]).toBe("2027-01-31");
    expect(sunday.length % 7).toBe(0);
  });

  it("finds the week around a day", () => {
    expect(weekDays("2027-01-07", 1)).toEqual(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"]);
  });
});

describe("layoutTimed", () => {
  const item = (id: string, start?: string, end?: string): CalItem => ({ id, category: "event", kind: "event", source: "Event", title: id, day: "2027-01-04", start, end, view: "calendar" });

  it("puts overlapping items side by side and lone items full width", () => {
    const laid = layoutTimed([item("a", "09:00", "10:00"), item("b", "09:30", "11:00"), item("c", "12:00", "13:00"), item("allday")]);
    const by = Object.fromEntries(laid.map(l => [l.item.id, l]));
    expect(by.a.lanes).toBe(2);
    expect(by.b.lanes).toBe(2);
    expect(by.a.lane).not.toBe(by.b.lane);
    expect(by.c).toMatchObject({ lane: 0, lanes: 1 });
    expect(by.allday).toBeUndefined();
  });

  it("gives a point-in-time item a short block and reuses freed lanes", () => {
    const laid = layoutTimed([item("a", "09:00", "11:00"), item("b", "09:15"), item("c", "10:00", "10:30")]);
    const by = Object.fromEntries(laid.map(l => [l.item.id, l]));
    expect(by.b.endMin - by.b.startMin).toBe(30);
    expect(by.c.lane).toBe(1); // b's lane is free again by 10:00
    expect(by.a.lanes).toBe(2);
  });
});

describe("matchesQuery", () => {
  it("searches title, source, detail and category name", () => {
    const i: CalItem = { id: "x", category: "money", kind: "logged", source: "Money out", title: "Rent", detail: "−KES 28,000", day: "2027-01-01", view: "finances" };
    expect(matchesQuery(i, "rent")).toBe(true);
    expect(matchesQuery(i, "money")).toBe(true);
    expect(matchesQuery(i, "kes")).toBe(true);
    expect(matchesQuery(i, "exam")).toBe(false);
  });
});
