import { describe, expect, it } from "vitest";
import { buildChecklist, checklistCounts, shiftDay } from "./dayChecklist";
import { withDay, nextDueFrom } from "@/hooks/useChecklistActions";
import { collectCalendarItems } from "./unifiedCalendar";

const TODAY = "2027-01-06"; // a Wednesday
const payloads = {
  assignments: { assignments: [
    { id: "a1", title: "Essay", due: "2027-01-06T17:00", completed: false },
    { id: "a2", title: "Lab report", due: "2027-01-03", completed: false },
    { id: "a3", title: "Reading", due: "2027-01-06", completed: true },
    { id: "a4", title: "Project", due: "2027-01-09", completed: false },
  ] },
  responsibilities: { responsibilities: [{ id: "r1", title: "Pay rent", cadence: "Monthly", nextDue: "2027-01-06" }], history: [{ title: "Water plants", date: "2027-01-06" }] },
  time: { blocks: [{ id: "b1", title: "Deep work", date: "2027-01-06", time: "09:00", minutes: 90, done: false }] },
  "calendar-events": { events: [{ id: "e1", title: "Dentist", date: "2027-01-06", allDay: false, start: "14:00", end: "15:00", repeat: "none" }] },
  finances: { currency: "KES", entries: [{ id: "m1", title: "Groceries", amount: 1200, direction: "out", date: "2027-01-06" }] },
};
const store = { tasks: [], plans: [], sleep: [] };
const calendar = collectCalendarItems(payloads, store, { from: shiftDay(TODAY, -45), to: shiftDay(TODAY, 8), today: TODAY });
const habits = [
  { id: "h1", name: "Stretch", schedule: "Daily" },
  { id: "h2", name: "Long run", schedule: "Weekends" },
];
const tasks = [
  { id: "t1", title: "Call bank", when: "today", done: false, priority: "High", due: "Today · 10:30 AM" },
  { id: "t2", title: "Someday thing", when: "later", done: false },
  { id: "t3", title: "Done earlier", when: "today", done: true, completedAt: new Date(2027, 0, 6, 8).toISOString() },
];
const base = { calendar, tasks, habits, habitRecords: [], today: TODAY, nowMinutes: 9 * 60 + 30, now: new Date(2027, 0, 6, 9, 30) };

describe("daily checklist", () => {
  it("gathers actionable items from every page for the day, without passive records", () => {
    const list = buildChecklist({ ...base, day: TODAY });
    const keys = list.items.map(item => item.key);
    expect(keys).toEqual(expect.arrayContaining(["assignment:a1", "resp:r1", "time-block:b1", "task:t1", "task:t3", "habit:h1:2027-01-06"]));
    expect(keys).not.toContain("task:t2"); // Later, not today
    expect(keys).not.toContain("habit:h2:2027-01-06"); // weekends only
    expect(list.items.find(item => item.key.startsWith("event:"))?.kind).toBe("event");
    // Money and history are records, never tasks.
    expect(keys.some(key => key.startsWith("money:") || key.startsWith("resp-done:"))).toBe(false);
    expect(list.records.map(r => r.source)).toEqual(expect.arrayContaining(["Money out", "Responsibility done"]));
  });

  it("knows what is happening now, what is coming, and what is overdue", () => {
    const list = buildChecklist({ ...base, day: TODAY });
    expect(list.items.find(item => item.key === "time-block:b1")?.status).toBe("now");
    expect(list.items.find(item => item.key === "task:t1")).toMatchObject({ status: "upcoming", start: "10:30", priority: "High" });
    expect(list.overdue.map(item => item.key)).toEqual(["assignment:a2"]);
    expect(list.items[0].key).toBe("time-block:b1"); // now sorts first
  });

  it("counts events apart from things to do", () => {
    const counts = checklistCounts(buildChecklist({ ...base, day: TODAY }));
    expect(counts.events).toBe(1);
    expect(counts.done).toBe(2); // the completed assignment and the done task
    expect(counts.overdue).toBe(1);
    expect(counts.actionable).toBe(counts.done + counts.remaining);
  });

  it("another day shows that day's items, and what was completed on it", () => {
    const later = buildChecklist({ ...base, day: "2027-01-09" });
    expect(later.items.map(item => item.key)).toEqual(expect.arrayContaining(["assignment:a4", "habit:h2:2027-01-09"]));
    expect(later.items.some(item => item.kind === "task")).toBe(false);
    expect(later.overdue).toHaveLength(0);
    expect(later.items.find(item => item.key === "assignment:a4")?.status).toBe("upcoming");
  });

  it("snoozed items step aside until their time, then come back", () => {
    const snoozed = { "task:t1": new Date(2027, 0, 6, 11).toISOString(), "assignment:a2": new Date(2027, 0, 6, 11).toISOString() };
    const list = buildChecklist({ ...base, day: TODAY, snoozed });
    expect(list.items.find(item => item.key === "task:t1")?.status).toBe("snoozed");
    expect(list.overdue).toHaveLength(0);
    // A snoozed overdue item stays findable on today's list.
    expect(list.items.find(item => item.key === "assignment:a2")).toMatchObject({ status: "snoozed", day: "2027-01-03" });
    const after = buildChecklist({ ...base, day: TODAY, snoozed, now: new Date(2027, 0, 6, 12) });
    expect(after.items.find(item => item.key === "task:t1")?.status).not.toBe("snoozed");
  });

  it("a habit marked rest or skipped is not asked for", () => {
    const list = buildChecklist({ ...base, day: TODAY, habitRecords: [{ habitId: "h1", date: TODAY, state: "rest" }] });
    expect(list.items.some(item => item.key.startsWith("habit:h1"))).toBe(false);
  });

  it("only offers ticking and moving where the page supports it", () => {
    const list = buildChecklist({ ...base, day: TODAY });
    const event = list.items.find(item => item.kind === "event")!;
    expect(event.canComplete).toBe(false);
    expect(list.items.find(item => item.key === "resp:r1")).toMatchObject({ canComplete: true, canMove: true });
    expect(list.items.find(item => item.key === "assignment:a3")).toMatchObject({ done: true, canMove: false });
  });
});

describe("checklist write helpers", () => {
  it("moving a due date keeps its time", () => {
    expect(withDay("2027-01-06T17:00", "2027-01-08")).toBe("2027-01-08T17:00");
    expect(withDay("2027-01-06", "2027-01-08")).toBe("2027-01-08");
  });
  it("responsibilities repeat by the same rule as their page", () => {
    expect(nextDueFrom("Weekly", "2027-01-06")).toBe("2027-01-13");
    expect(nextDueFrom("Monthly", "2027-01-31")).toBe("2027-03-03");
    expect(nextDueFrom("Daily", "2027-01-06")).toBe("2027-01-07");
  });
});
