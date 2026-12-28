import { describe, expect, it } from "vitest";
import { appName, distinctSessions, exerciseName, formatMinutes, healthToImportBatches, summariseSteps, type HealthRead } from "./healthConnect";
import { chunkBatch } from "./deviceImports";

const at = (local: string) => new Date(local).getTime();

function read(overrides: Partial<HealthRead> = {}): HealthRead {
  return {
    timeZone: "Africa/Nairobi",
    firstDay: "2026-12-01",
    lastDay: "2026-12-30",
    granted: ["steps", "sleep", "exercise", "heart-rate"],
    days: [
      { day: "2026-12-29", steps: 8123, distanceM: 6234.7, origins: ["com.sec.android.app.shealth"] },
      { day: "2026-12-30", steps: 412, distanceM: null, minBpm: 52, maxBpm: 141, avgBpm: 74, restingBpm: 58, origins: [] },
      { day: "2026-12-28", steps: null, distanceM: null },
    ],
    sleep: [
      // Went to bed on the 29th, woke on the 30th: belongs to the 30th.
      { id: "s1", start: at("2026-12-29T23:10:00"), end: at("2026-12-30T06:40:00"), title: "", origin: "com.fitbit.FitbitMobile", stages: { deep: 60 * 60_000, light: 4 * 60 * 60_000, rem: 90 * 60_000, awake: 30 * 60_000 } },
      // Only the session, no stages.
      { id: "s2", start: at("2026-12-28T22:00:00"), end: at("2026-12-29T05:30:00"), title: "", origin: "com.google.android.apps.fitness", stages: {} },
      // Woke before the range: left out.
      { id: "s3", start: at("2026-11-29T23:00:00"), end: at("2026-11-30T07:00:00"), title: "", origin: "x", stages: {} },
    ],
    exercise: [
      { id: "e1", start: at("2026-12-29T18:00:00"), end: at("2026-12-29T18:42:30"), type: 56, title: "", origin: "com.strava", kcal: 389.6 },
      { id: "e2", start: at("2026-12-30T07:00:00"), end: at("2026-12-30T07:30:00"), type: 999, title: "Morning class", origin: "", kcal: null },
    ],
    ...overrides,
  };
}

describe("Health Connect import mapping", () => {
  it("makes one steps row per day with a count, keyed by day, and claims every day read", () => {
    const steps = healthToImportBatches(read(), ["steps"])[0];
    expect(steps.category).toBe("steps");
    expect(steps.items.map(item => item.externalId)).toEqual(["steps:2026-12-29", "steps:2026-12-30"]);
    expect(steps.items[0].value).toMatchObject({ steps: 8123, distanceM: 6235, origins: "com.sec.android.app.shealth" });
    expect(steps.items[1].value).toMatchObject({ steps: 412, distanceM: null });
    expect(steps.days).toHaveLength(30);
    expect(steps.days[0]).toBe("2026-12-01");
    expect(steps.days[29]).toBe("2026-12-30");
  });

  it("puts a night on the day you woke, with stage minutes, and keeps sessions without stages", () => {
    const sleep = healthToImportBatches(read(), ["sleep"])[0];
    expect(sleep.items.map(item => item.externalId)).toEqual(["s1", "s2"]);
    const [staged, plain] = sleep.items;
    expect(staged.day).toBe("2026-12-30");
    expect(staged.value).toMatchObject({ asleepMin: 390, inBedMin: 450, deepMin: 60, remMin: 90, awakeMin: 30, bedtime: "23:10", wakeTime: "06:40" });
    expect(plain.day).toBe("2026-12-29");
    expect(plain.value).toMatchObject({ asleepMin: 450, deepMin: null, remMin: null });
  });

  it("names workouts, rounds duration and calories, and falls back for unknown types", () => {
    const exercise = healthToImportBatches(read(), ["exercise"])[0];
    expect(exercise.items[0].value).toMatchObject({ type: 56, name: "Running", minutes: 43, kcal: 390, startTime: "18:00", origin: "com.strava" });
    expect(exercise.items[1].value).toMatchObject({ name: "Workout", title: "Morning class", kcal: null, origin: null });
    expect(exerciseName(70)).toBe("Strength training");
  });

  it("keeps heart rate per day only where there is a reading", () => {
    const heart = healthToImportBatches(read(), ["heart-rate"])[0];
    expect(heart.items).toHaveLength(1);
    expect(heart.items[0]).toMatchObject({ externalId: "hr:2026-12-30", value: { restingBpm: 58, minBpm: 52, maxBpm: 141, avgBpm: 74 } });
  });

  it("leaves a category alone when it was not chosen or not granted, so its rows are not wiped", () => {
    const batches = healthToImportBatches(read({ granted: ["steps", "sleep"] }), ["steps", "exercise", "heart-rate"]);
    expect(batches.map(batch => batch.category)).toEqual(["steps"]);
  });

  it("an empty read still claims its days, so sessions deleted in Health Connect go here too", () => {
    const batches = healthToImportBatches(read({ days: [], sleep: [], exercise: [] }), ["sleep"]);
    expect(batches[0].items).toEqual([]);
    expect(batches[0].days).toHaveLength(30);
  });

  it("each category's batch fits one upload", () => {
    for (const batch of healthToImportBatches(read(), ["steps", "sleep", "exercise", "heart-rate"])) {
      const chunks = chunkBatch({ source: "health-connect", deviceId: "d", deviceName: "Phone", items: batch.items, replaceDays: { category: batch.category, days: batch.days } });
      expect(chunks).toHaveLength(1);
    }
  });
});

describe("Health Connect summaries", () => {
  const record = (day: string, deviceId: string, steps: number) => ({ day, deviceId, value: { steps, distanceM: steps * 0.7 } });

  it("takes the fuller of two devices for a day instead of adding them", () => {
    const summary = summariseSteps(
      [record("2026-12-30", "a", 5000), record("2026-12-30", "b", 7000), record("2026-12-29", "a", 3000)],
      "2026-12-30",
      ["2026-12-30", "2026-12-29", "2026-12-28"]
    );
    expect(summary.today).toBe(7000);
    expect(summary.weekAverage).toBe(5000);
    expect(summary.weekDays).toBe(2);
    expect(summary.best).toEqual({ day: "2026-12-30", steps: 7000 });
  });

  it("drops the same session imported by a second device", () => {
    const session = (id: string, deviceId: string, start: string) => ({ externalId: id, deviceId, day: start.slice(0, 10), start, end: null, value: {} });
    const kept = distinctSessions([
      session("1", "a", "2026-12-30T07:00:00.000Z"),
      session("2", "b", "2026-12-30T07:04:00.000Z"),
      session("3", "a", "2026-12-30T07:05:00.000Z"),
      session("4", "a", "2026-12-29T07:00:00.000Z"),
    ]);
    expect(kept.map(item => item.externalId)).toEqual(["3", "1", "4"]);
  });

  it("formats durations and app names", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatMinutes(385)).toBe("6 h 25 min");
    expect(appName("com.sec.android.app.shealth")).toBe("Samsung Health");
    expect(appName("org.example.sleeptracker")).toBe("Sleeptracker");
    expect(appName("")).toBe("another app");
  });
});
