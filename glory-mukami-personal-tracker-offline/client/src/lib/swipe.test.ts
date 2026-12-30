import { describe, expect, it } from "vitest";
import { swipeStep } from "./swipe";

describe("swipeStep", () => {
  it("turns forward on a leftward swipe and back on a rightward one", () => {
    expect(swipeStep(-120, 10)).toBe(1);
    expect(swipeStep(120, -10)).toBe(-1);
  });
  it("ignores short drags and scrolling", () => {
    expect(swipeStep(-40, 0)).toBeNull();
    expect(swipeStep(-90, 80)).toBeNull();
  });
});
