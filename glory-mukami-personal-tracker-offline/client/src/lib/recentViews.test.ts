import { describe, expect, it } from "vitest";
import { nextRecentViews, RECENT_LIMIT } from "./recentViews";

describe("nextRecentViews", () => {
  it("moves a page to the front without duplicating it", () => {
    expect(nextRecentViews(["sleep", "tasks", "goals"], "tasks")).toEqual(["tasks", "sleep", "goals"]);
  });
  it("ignores the cover and dashboards", () => {
    expect(nextRecentViews(["sleep"], "cover")).toEqual(["sleep"]);
    expect(nextRecentViews(["sleep"], "overview")).toEqual(["sleep"]);
  });
  it("keeps only the most recent few", () => {
    let list: string[] = [];
    for (const v of ["a", "b", "c", "d", "e", "f", "g", "h"]) list = nextRecentViews(list, v);
    expect(list).toHaveLength(RECENT_LIMIT);
    expect(list[0]).toBe("h");
  });
});
