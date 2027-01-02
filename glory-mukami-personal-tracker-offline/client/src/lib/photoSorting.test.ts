import { describe, expect, it } from "vitest";
import { BUSY_RETRIES, chunk, choosePhotos, SORT_BATCH, isBusy, runLimited, sortWithRetry, SORT_LIMIT } from "./photoSorting";

const file = (name: string, type: string) => new File(["x"], name, { type });

describe("choosePhotos", () => {
  it("keeps photos only and counts what it left out", () => {
    const many = Array.from({ length: SORT_LIMIT + 2 }, (_, i) => file(`${i}.jpg`, "image/jpeg"));
    const chosen = choosePhotos([file("a.mp4", "video/mp4"), ...many]);
    expect(chosen.photos).toHaveLength(100);
    expect(chosen.notPhotos).toBe(1);
    expect(chosen.over).toBe(2);
  });
});

const busy = (message = "Google's free limit is reached for now. Try again later.") =>
  Object.assign(new Error(message), { data: { code: "TOO_MANY_REQUESTS" } });

describe("sorting 100 photos", () => {
  it("tells Google's per-minute limit from the server's daily one", () => {
    expect(isBusy(busy())).toBe(true);
    expect(isBusy(busy("Today's photo sorting limit is used up. Try again tomorrow."))).toBe(false);
    expect(isBusy(new Error("network"))).toBe(false);
  });

  it("waits and tries again while busy, then gives up", async () => {
    const waits: number[] = [];
    let calls = 0;
    const ok = await sortWithRetry(async () => {
      calls += 1;
      if (calls < 3) throw busy();
      return "travel";
    }, { wait: async ms => void waits.push(ms) });
    expect(ok).toBe("travel");
    expect(waits).toEqual([20_000, 40_000]);

    let tries = 0;
    await expect(sortWithRetry(async () => { tries += 1; throw busy(); }, { wait: async () => {} })).rejects.toThrow(/free limit/);
    expect(tries).toBe(BUSY_RETRIES + 1);
    tries = 0;
    await expect(sortWithRetry(async () => { tries += 1; throw busy("Today's limit"); }, { wait: async () => {} })).rejects.toThrow();
    expect(tries).toBe(1);
  });

  it("runs 100 with two in flight and stops starting new ones when told", async () => {
    let live = 0, peak = 0, ran = 0;
    const tasks = Array.from({ length: 100 }, () => async () => {
      live += 1; peak = Math.max(peak, live); ran += 1;
      await new Promise(r => setTimeout(r, 1));
      live -= 1;
    });
    await runLimited(tasks, 2);
    expect(ran).toBe(100);
    expect(peak).toBe(2);

    let started = 0;
    await runLimited(Array.from({ length: 100 }, () => async () => { started += 1; }), 2, () => started >= 10);
    expect(started).toBeLessThanOrEqual(11);
  });
});

describe("batches", () => {
  it("sends 100 photos as ten requests of ten", () => {
    const batches = chunk(Array.from({ length: 100 }, (_, i) => i), SORT_BATCH);
    expect(batches).toHaveLength(10);
    expect(batches.every(b => b.length === 10)).toBe(true);
  });
});

describe("cancelling", () => {
  it("sends nothing more once cancelled during a wait", async () => {
    let calls = 0;
    let cancelled = false;
    await expect(
      sortWithRetry(async () => { calls += 1; throw busy(); }, { wait: async () => { cancelled = true; }, stopped: () => cancelled })
    ).rejects.toThrow(/cancelled/);
    expect(calls).toBe(1);
  });
});
