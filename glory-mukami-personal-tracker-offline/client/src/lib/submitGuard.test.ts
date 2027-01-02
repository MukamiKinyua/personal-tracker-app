import { describe, expect, it } from "vitest";
import { isRepeatSubmit, REPEAT_WINDOW_MS } from "./submitGuard";

describe("isRepeatSubmit", () => {
  const form = {};
  it("lets the first submission through", () => {
    expect(isRepeatSubmit(null, form, "a", 1000)).toBe(false);
  });
  it("stops the same form with the same values straight after", () => {
    expect(isRepeatSubmit({ form, values: "a", at: 1000 }, form, "a", 1000)).toBe(true);
    expect(isRepeatSubmit({ form, values: "a", at: 1000 }, form, "a", 1000 + REPEAT_WINDOW_MS - 1)).toBe(true);
  });
  it("lets it through once the window has passed", () => {
    expect(isRepeatSubmit({ form, values: "a", at: 1000 }, form, "a", 1000 + REPEAT_WINDOW_MS)).toBe(false);
  });
  it("lets different values or a different form through at once", () => {
    expect(isRepeatSubmit({ form, values: "a", at: 1000 }, form, "b", 1001)).toBe(false);
    expect(isRepeatSubmit({ form, values: "a", at: 1000 }, {}, "a", 1001)).toBe(false);
  });
});
