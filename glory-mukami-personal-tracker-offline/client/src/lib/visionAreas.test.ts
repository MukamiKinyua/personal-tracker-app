import { describe, expect, it } from "vitest";
import { PLACE_IDS, splitPlace } from "./visionAreas";

describe("Beauty parts", () => {
  it("offers each part as a place beside the 24 areas", () => {
    expect(PLACE_IDS).toHaveLength(30);
    expect(PLACE_IDS).toContain("beauty");
    expect(PLACE_IDS).toContain("beauty/hair");
  });
  it("splits a place into its area and part", () => {
    expect(splitPlace("beauty/hair")).toEqual({ area: "beauty", part: "hair" });
    expect(splitPlace("travel")).toEqual({ area: "travel" });
  });
});
