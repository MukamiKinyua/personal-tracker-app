import { describe, expect, it } from "vitest";
import { VISION_AREAS, VISION_PARTS, areaForConcept } from "./visionAreas";

describe("vision areas", () => {
  it("has 24 areas in six parts, numbered 1 to 24 in order", () => {
    expect(VISION_PARTS).toHaveLength(6);
    expect(VISION_AREAS).toHaveLength(24);
    expect(VISION_AREAS.map(a => a.number)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
  });

  it("has unique ids and every area lists items", () => {
    expect(new Set(VISION_AREAS.map(a => a.id)).size).toBe(24);
    for (const area of VISION_AREAS) expect(area.items.length).toBeGreaterThan(0);
  });

  it("keeps an area id as it is", () => {
    expect(areaForConcept("travel")).toBe("travel");
  });

  it("moves pictures from old page sections to the nearest area", () => {
    expect(areaForConcept("wellbeing")).toBe("emotions");
    expect(areaForConcept("habits")).toBe("routines");
  });

  it("falls back to Identity and values for anything unknown", () => {
    expect(areaForConcept("goals")).toBe("identity");
    expect(areaForConcept("")).toBe("identity");
    expect(areaForConcept("__proto__")).toBe("identity");
    expect(areaForConcept("constructor")).toBe("identity");
    expect(areaForConcept("toString")).toBe("identity");
  });
});
