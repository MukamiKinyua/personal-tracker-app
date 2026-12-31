import { describe, expect, it } from "vitest";
import { choosePhotos, SORT_LIMIT } from "./photoSorting";

const file = (name: string, type: string) => new File(["x"], name, { type });

describe("choosePhotos", () => {
  it("keeps photos only and counts what it left out", () => {
    const many = Array.from({ length: SORT_LIMIT + 2 }, (_, i) => file(`${i}.jpg`, "image/jpeg"));
    const chosen = choosePhotos([file("a.mp4", "video/mp4"), ...many]);
    expect(chosen.photos).toHaveLength(30);
    expect(chosen.notPhotos).toBe(1);
    expect(chosen.over).toBe(2);
  });
});
