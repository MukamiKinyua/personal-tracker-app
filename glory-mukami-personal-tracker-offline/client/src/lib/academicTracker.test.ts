import { describe, expect, it } from "vitest";
import {
  nextAcademicItem,
  standingDetail,
  weeklyRevisionMinutes,
  weightedStanding,
} from "./academicTracker";

describe("academic planning helpers", () => {
  it("says how much of the course's weight a standing actually rests on", () => {
    expect(
      standingDetail([
        { id: "a", name: "Quiz", weight: 20, score: 80 },
        { id: "b", name: "Essay", weight: 30, score: 60 },
        { id: "c", name: "Exam", weight: 50, score: null },
      ])
    ).toEqual({
      standing: 68,
      gradedWeight: 50,
      totalWeight: 100,
      gradedCount: 2,
      totalCount: 3,
    });
    expect(standingDetail([]).standing).toBeNull();
  });

  it("calculates a factual weighted standing only from graded components", () => {
    expect(
      weightedStanding([
        { id: "a", name: "Quiz", weight: 20, score: 80 },
        { id: "b", name: "Essay", weight: 30, score: 60 },
        { id: "c", name: "Exam", weight: 50, score: null },
      ])
    ).toBe(68);
  });

  it("finds the next unfinished academic item", () => {
    expect(
      nextAcademicItem([
        { id: "late", label: "Later", due: "2026-09-04", done: false },
        { id: "early", label: "Earlier", due: "2026-08-27", done: false },
      ])?.id
    ).toBe("early");
  });

  it("totals revision time for the factual rolling seven-day view", () => {
    expect(
      weeklyRevisionMinutes(
        [
          {
            id: "1",
            date: "2026-08-25",
            minutes: 30,
            method: "Practice",
            note: "",
          },
          {
            id: "2",
            date: "2026-08-19",
            minutes: 45,
            method: "Recall",
            note: "",
          },
          {
            id: "3",
            date: "2026-08-18",
            minutes: 60,
            method: "Review",
            note: "",
          },
        ],
        "2026-08-25"
      )
    ).toBe(75);
  });
});

describe("QA 26 Dec: weighted standing", () => {
  it("matches a hand calculation and ignores missing or non-numeric scores", async () => {
    const { weightedStanding, standingDetail } = await import("./academicTracker");
    const a = (id: string, weight: number, score: number | null) => ({ id, name: id, weight, score });
    // (80*30 + 60*20) / 50 = 72
    expect(weightedStanding([a("q", 30, 80), a("m", 20, 60), a("f", 50, null)])).toBe(72);
    expect(weightedStanding([a("q", 30, 80), a("x", 20, Number.NaN)])).toBe(80);
    expect(standingDetail([a("q", 30, 80), a("x", 20, Number.NaN)]).gradedWeight).toBe(30);
    expect(weightedStanding([a("q", 0, 80)])).toBeNull();
    // Order does not matter.
    expect(weightedStanding([a("m", 20, 60), a("q", 30, 80)])).toBe(72);
  });
});
