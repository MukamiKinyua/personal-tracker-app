import { describe, expect, it } from "vitest";
import { arrangeCards, CARD_IDS, DEFAULT_LAYOUT, laneOf, moveCard, normaliseLayout, timelineItems, toggleIn } from "./dashboardLayout";
import type { CalItem } from "./unifiedCalendar";

describe("dashboard layout", () => {
  it("starts with every card in its usual place", () => {
    expect(arrangeCards(DEFAULT_LAYOUT)).toEqual(CARD_IDS);
  });

  it("moves a card among the shown ones and keeps the move", () => {
    const moved = moveCard(DEFAULT_LAYOUT, "water", -1);
    const order = arrangeCards(moved);
    expect(order.indexOf("water")).toBe(CARD_IDS.indexOf("habits"));
    expect(order.indexOf("habits")).toBe(CARD_IDS.indexOf("water"));
    // Already first: nothing changes.
    expect(moveCard(DEFAULT_LAYOUT, "day", -1)).toBe(DEFAULT_LAYOUT);
  });

  it("skips hidden cards when moving, and leaves them out", () => {
    const hidden = toggleIn(DEFAULT_LAYOUT, "hidden", "habits");
    expect(arrangeCards(hidden)).not.toContain("habits");
    const moved = moveCard(hidden, "water", -1);
    const shown = arrangeCards(moved);
    expect(shown.indexOf("water")).toBeLessThan(shown.indexOf("top3"));
    // Showing it again puts it back near where it was.
    expect(arrangeCards(toggleIn(moved, "hidden", "habits"))).toContain("habits");
  });

  it("pinned cards come first and stay above the rest", () => {
    const pinned = toggleIn(DEFAULT_LAYOUT, "pinned", "quick-log");
    expect(arrangeCards(pinned)[0]).toBe("quick-log");
    expect(moveCard(pinned, "day", -1)).toBe(pinned); // cannot jump above a pinned card
  });

  it("reads old or damaged saves safely and fits in new cards", () => {
    const layout = normaliseLayout({ order: ["water", "nope", 4, "rings"], hidden: "x", density: "huge" });
    expect(layout.density).toBe("comfortable");
    expect(layout.hidden).toEqual([]);
    const order = arrangeCards(layout);
    expect(order.indexOf("water")).toBeLessThan(order.indexOf("rings")); // the saved choice holds
    expect(order[0]).toBe("day"); // a card the save never mentioned takes its usual spot
    expect([...order].sort()).toEqual([...CARD_IDS].sort());
  });
});

describe("day line items", () => {
  const item = (over: Partial<CalItem>): CalItem => ({ id: "event:e1", category: "event", kind: "event", source: "Event", title: "Dentist", day: "2027-01-06", view: "calendar", ...over }) as CalItem;
  it("takes today's timed things from every page, not tasks or history", () => {
    const list = timelineItems(
      [
        item({ start: "14:00", end: "15:30" }),
        item({ id: "time-block:b1", category: "plan", kind: "scheduled", title: "Deep work", start: "09:00", end: "10:30" }),
        item({ id: "assignment:a1", category: "study", kind: "due", title: "Essay", start: "17:00" }),
        item({ id: "task:t1", category: "plan", kind: "due", title: "Call", start: "11:00" }),
        item({ id: "money:m1", category: "money", kind: "logged", title: "Lunch", start: "13:00" }),
        item({ id: "event:e2", title: "Tomorrow", day: "2027-01-07", start: "09:00" }),
        item({ id: "event:e3", title: "All day" }),
      ],
      "2027-01-06"
    );
    expect(list.map(entry => entry.title)).toEqual(["Deep work", "Dentist", "Essay"]);
    expect(list[1]).toMatchObject({ start: 14, end: 15.5 });
    expect(list[2].end).toBeUndefined();
  });
  it("draws something past midnight to the end of the day", () => {
    expect(timelineItems([item({ start: "22:00", end: "01:00" })], "2027-01-06")[0].end).toBe(24);
  });
  it("puts overlapping things in separate lanes", () => {
    const list = timelineItems([item({ start: "09:00", end: "11:00" }), item({ id: "event:b", start: "10:00", end: "10:30" }), item({ id: "event:c", start: "11:00", end: "12:00" })], "2027-01-06");
    const lanes = laneOf(list);
    expect([lanes.get("event:e1"), lanes.get("event:b"), lanes.get("event:c")]).toEqual([0, 1, 0]);
  });
});
