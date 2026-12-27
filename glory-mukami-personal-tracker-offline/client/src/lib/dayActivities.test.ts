import { describe, expect, it } from "vitest";
import { activityItems, moneyBetween, type ActivityInput } from "./dayActivities";

const payloads = {
  hobbies: { hobbies: [{ id: "h1", title: "Pottery", rhythm: "Weekly" }] },
  "hobbies-extras": { practice: [{ id: "p1", hobbyId: "h1", date: "2026-12-26", minutes: 30 }] },
  learning: { skills: [{ id: "s1", name: "French", logs: [{ date: "2026-12-27", minutes: 20 }] }] },
  finances: {
    currency: "KES",
    entries: [
      { id: "e1", title: "Pay", direction: "in", amount: 5000, date: "2026-12-27" },
      { id: "e2", title: "Lunch", direction: "out", amount: 400, date: "2026-12-27" },
      { id: "e3", title: "Bus", direction: "out", amount: 100, date: "2026-12-21" },
      { id: "e4", title: "Old", direction: "out", amount: 999, date: "2026-12-01" },
    ],
  },
};
const input = (over: Partial<ActivityInput> = {}): ActivityInput => ({
  payloads,
  waterMl: 500,
  waterGoal: 2000,
  meals: ["Breakfast", "Snack"],
  workout: null,
  ...over,
});
const byKey = (items: ReturnType<typeof activityItems>) => Object.fromEntries(items.map(i => [i.key.split(":")[0], i]));

describe("moneyBetween", () => {
  it("adds money in and out inside the range only", () => {
    expect(moneyBetween(payloads, "2026-12-21", "2026-12-27")).toMatchObject({ moneyIn: 5000, moneyOut: 500, currency: "KES" });
    expect(moneyBetween(payloads, "2026-12-27", "2026-12-27").entries).toHaveLength(2);
  });
});

describe("activityItems", () => {
  it("ticks a hobby or skill only on the day it was practised", () => {
    const today = byKey(activityItems(input(), "2026-12-27", "2026-12-27"));
    expect(today.hobby.done).toBe(false);
    expect(today.skill.done).toBe(true);
    const yesterday = byKey(activityItems(input(), "2026-12-26", "2026-12-27"));
    expect(yesterday.hobby.done).toBe(true);
    expect(yesterday.skill.done).toBe(false);
  });

  it("counts main meals and water against the goal", () => {
    const items = byKey(activityItems(input({ waterMl: 2000 }), "2026-12-27", "2026-12-27"));
    expect(items.meals).toMatchObject({ done: false, detail: "1 of 3 logged · a snack" });
    expect(items.water.done).toBe(true);
  });

  it("shows money as a summary while the week has entries, never as something to do", () => {
    const items = byKey(activityItems(input(), "2026-12-27", "2026-12-27"));
    expect(items.money).toMatchObject({ kind: "summary", canComplete: false, detail: "2 entries this day" });
    expect(byKey(activityItems(input(), "2026-12-25", "2026-12-27")).money.detail).toBe("Nothing logged this day");
    expect(byKey(activityItems(input(), "2026-12-15", "2026-12-27")).money).toBeUndefined();
  });

  it("lists the workout only today, and only once it is in use", () => {
    const workout = { label: "Core", done: 2, total: 2, used: true };
    expect(byKey(activityItems(input({ workout }), "2026-12-27", "2026-12-27")).workout.done).toBe(true);
    expect(byKey(activityItems(input({ workout }), "2026-12-26", "2026-12-27")).workout).toBeUndefined();
    expect(byKey(activityItems(input(), "2026-12-27", "2026-12-27")).workout).toBeUndefined();
  });

  it("has nothing for days ahead", () => {
    expect(activityItems(input(), "2026-12-28", "2026-12-27")).toEqual([]);
  });
});
