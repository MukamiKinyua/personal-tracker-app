import { describe, expect, it } from "vitest";
import { DEFAULT_TEXT_SIZE, TEXT_SIZE_KEY, readTextSize, textSizePercent } from "./textSize";

const storageWith = (value: string | null) => ({ getItem: (key: string) => (key === TEXT_SIZE_KEY ? value : null) });

describe("text size", () => {
  it("defaults to the smaller size when nothing is saved", () => {
    expect(DEFAULT_TEXT_SIZE).toBe("small");
    expect(readTextSize(storageWith(null))).toBe("small");
    expect(readTextSize(undefined)).toBe("small");
  });

  it("keeps a saved choice and ignores anything unrecognised", () => {
    expect(readTextSize(storageWith("large"))).toBe("large");
    expect(readTextSize(storageWith("standard"))).toBe("standard");
    expect(readTextSize(storageWith("huge"))).toBe("small");
  });

  it("falls back safely when storage throws", () => {
    expect(readTextSize({ getItem: () => { throw new Error("blocked"); } })).toBe("small");
  });

  it("maps each size to a percentage of the person's own setting", () => {
    expect(textSizePercent("small")).toBe(90);
    expect(textSizePercent("standard")).toBe(100);
    expect(textSizePercent("large")).toBe(112.5);
  });
});
