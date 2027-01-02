import { describe, expect, it } from "vitest";
import { chunk, runLimited } from "./visionSort";

describe("visionSort helpers", () => {
  it("splits 100 photos into batches of six", () => {
    const batches = chunk(Array.from({ length: 100 }, (_, i) => i), 6);
    expect(batches).toHaveLength(17);
    expect(batches.at(-1)).toEqual([96, 97, 98, 99]);
    expect(batches.flat()).toHaveLength(100);
  });

  it("keeps at most three requests in flight and reports each outcome", async () => {
    let live = 0;
    let peak = 0;
    const tasks = Array.from({ length: 17 }, (_, i) => async () => {
      live += 1;
      peak = Math.max(peak, live);
      await new Promise(r => setTimeout(r, 2));
      live -= 1;
      if (i === 5) throw new Error("boom");
      return i;
    });
    const results = await runLimited(tasks, 3);
    expect(peak).toBe(3);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(16);
    expect(results[5].status).toBe("rejected");
  });
});
