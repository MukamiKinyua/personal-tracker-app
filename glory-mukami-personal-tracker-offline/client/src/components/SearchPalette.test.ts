import { describe, expect, it } from "vitest";
import { matchPages } from "./SearchPalette";

const pages = [
  { view: "sleep", label: "Sleep", note: "rest & recovery", group: "Body" },
  { view: "calendar", label: "Calendar", note: "every date in one place", group: "Life" },
  { view: "time", label: "Time", note: "shape your day · Plan Your Day", group: "Life" },
  { view: "assignments", label: "Assignments", note: "deadlines & next steps · Studies", group: "Life" },
];

describe("matchPages", () => {
  it("finds a page by its name, name matches first", () => {
    expect(matchPages("cal", pages).map(p => p.view)).toEqual(["calendar"]);
    expect(matchPages("SLEEP", pages).map(p => p.view)).toEqual(["sleep"]);
  });
  it("finds a page by its description or merged-page name", () => {
    expect(matchPages("deadlines", pages).map(p => p.view)).toEqual(["assignments"]);
    expect(matchPages("plan your day", pages).map(p => p.view)).toEqual(["time"]);
  });
  it("needs every word and returns nothing for an empty query", () => {
    expect(matchPages("sleep deadlines", pages)).toEqual([]);
    expect(matchPages("   ", pages)).toEqual([]);
  });
  it("covers the real page list, including the calendar", () => {
    expect(matchPages("calendar").map(p => p.view)).toContain("calendar");
    expect(matchPages("internship").map(p => p.view)).toContain("internships");
  });
});
