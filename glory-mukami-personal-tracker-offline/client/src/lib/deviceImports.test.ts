import { describe, expect, it } from "vitest";
import {
  applyServerRecords,
  chunkBatch,
  flushQueue,
  forgetLocal,
  pendingBatches,
  readCache,
  recordLocalImport,
  type ImportItem,
} from "./deviceImports";
import { summariseScreenTime, usageToImportItems, type UsageRead } from "./screenTime";

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const read = (day: string, apps: [string, number][], method: "events" | "daily-totals" = "events"): UsageRead => ({
  timeZone: "Africa/Nairobi",
  readAt: 0,
  days: [
    {
      day,
      start: Date.parse(`${day}T00:00:00+03:00`),
      end: Date.parse(`${day}T23:59:59+03:00`),
      complete: true,
      totalMs: apps.reduce((sum, [, ms]) => sum + ms, 0),
      unlocks: 12,
      method,
      apps: apps.map(([pkg, ms]) => ({ package: pkg, label: pkg.toUpperCase(), ms, launches: 1 })),
    },
  ],
});

const phone = { source: "android-usage" as const, deviceId: "phone", deviceName: "Phone" };

describe("device imports engine", () => {
  it("caches a read at once and queues it; a newer read of the same days replaces the queued one", () => {
    const store = memory();
    const first = usageToImportItems(read("2027-01-04", [["a", 60_000], ["b", 30_000]]));
    recordLocalImport("u1", { ...phone, items: first.items, replaceDays: { category: "screen-time", days: first.days } }, { queue: true, store });
    expect(readCache("u1", "screen-time", store)).toHaveLength(3);

    const second = usageToImportItems(read("2027-01-04", [["a", 90_000]]));
    recordLocalImport("u1", { ...phone, items: second.items, replaceDays: { category: "screen-time", days: second.days } }, { queue: true, store });
    const cached = readCache("u1", "screen-time", store);
    expect(cached.map(r => r.externalId).sort()).toEqual(["2027-01-04:app:a", "2027-01-04:total"]);
    expect(pendingBatches("u1", store)).toHaveLength(1);
  });

  it("keeps the queue when offline and sends it in order once back", async () => {
    const store = memory();
    for (const day of ["2027-01-04", "2027-01-05"]) {
      const { items, days } = usageToImportItems(read(day, [["a", 1000]]));
      recordLocalImport("u1", { ...phone, items, replaceDays: { category: "screen-time", days } }, { queue: true, store });
    }
    const offline = await flushQueue("u1", async () => { throw new Error("Failed to fetch"); }, store);
    expect(offline).toMatchObject({ sent: 0, failed: true });
    expect(pendingBatches("u1", store).map(b => b.attempts)).toEqual([1, 0]);

    const sent: string[] = [];
    const online = await flushQueue("u1", async batch => void sent.push(batch.items[0].day), store);
    expect(online).toEqual({ sent: 2, failed: false });
    expect(sent).toEqual(["2027-01-04", "2027-01-05"]);
    expect(pendingBatches("u1", store)).toHaveLength(0);
  });

  it("server records replace the cache for their range, without losing what is still queued", () => {
    const store = memory();
    const { items, days } = usageToImportItems(read("2027-01-05", [["mine", 1000]]));
    recordLocalImport("u1", { ...phone, items, replaceDays: { category: "screen-time", days } }, { queue: true, store });
    const tablet = { ...usageToImportItems(read("2027-01-05", [["t", 5000]])).items[0], source: "android-usage" as const, deviceId: "tablet", deviceName: "Tablet" };
    const merged = applyServerRecords("u1", "screen-time", { from: "2027-01-01", to: "2027-01-31" }, [tablet], store);
    expect(merged.map(r => r.deviceId).sort()).toEqual(["phone", "phone", "tablet"]);
  });

  it("disconnecting forgets only this device's records and its queue", () => {
    const store = memory();
    const { items } = usageToImportItems(read("2027-01-05", [["a", 1000]]));
    recordLocalImport("u1", { ...phone, items }, { queue: true, store });
    recordLocalImport("u1", { ...phone, deviceId: "tablet", items }, { queue: true, store });
    forgetLocal("u1", "android-usage", "phone", ["screen-time"], store);
    expect(new Set(readCache("u1", "screen-time", store).map(r => r.deviceId))).toEqual(new Set(["tablet"]));
    expect(pendingBatches("u1", store).map(b => b.deviceId)).toEqual(["tablet"]);
  });

  it("splits big uploads between whole days, each naming only its own days as complete", () => {
    const items: ImportItem[] = [];
    const days = Array.from({ length: 30 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);
    for (const day of days) for (let i = 0; i < 40; i++) items.push({ externalId: `${day}:${i}`, category: "calendar-event", start: `${day}T10:00:00Z`, end: null, day, timeZone: "UTC", value: {} });
    const chunks = chunkBatch({ source: "android-calendar", deviceId: "p", deviceName: "P", items, replaceDays: { category: "calendar-event", days: [...days, "2027-02-01"] } });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every(chunk => chunk.items.length <= 500)).toBe(true);
    expect(chunks.flatMap(chunk => chunk.items)).toHaveLength(items.length);
    for (const chunk of chunks) {
      const own = new Set(chunk.items.map(item => item.day));
      expect(chunk.replaceDays!.days.every(day => own.has(day) || (chunk.items.length === 0 && day === "2027-02-01"))).toBe(true);
    }
    expect(chunks.flatMap(chunk => chunk.replaceDays!.days).sort()).toEqual([...days, "2027-02-01"].sort());
  });
});

describe("screen time summary", () => {
  const toRecords = (r: UsageRead, deviceId = "phone", deviceName = "Phone") =>
    usageToImportItems(r).items.map(item => ({ ...item, source: "android-usage" as const, deviceId, deviceName }));

  it("totals today, this week and last week, and ranks apps", () => {
    const records = [
      ...toRecords(read("2027-01-10", [["social", 3_600_000], ["maps", 600_000]])),
      ...toRecords(read("2027-01-08", [["social", 1_800_000]])),
      ...toRecords(read("2027-01-01", [["games", 7_200_000]])),
    ];
    const summary = summariseScreenTime(records, { today: "2027-01-10", range: "week" });
    expect(summary.todayMs).toBe(4_200_000);
    expect(summary.todayUnlocks).toBe(12);
    expect(summary.weekMs).toBe(6_000_000);
    expect(summary.lastWeekMs).toBe(7_200_000);
    expect(summary.weekAverageMs).toBe(3_000_000);
    expect(summary.topApps.map(app => app.label)).toEqual(["SOCIAL", "MAPS"]);
    // 4 to 10 January: data on the 8th and the 10th only.
    expect(summary.week.map(day => day.ms)).toEqual([null, null, null, null, 1_800_000, null, 4_200_000]);
    expect(summary.estimated).toBe(false);
  });

  it("says nothing was recorded rather than zero, and flags system estimates", () => {
    const summary = summariseScreenTime(toRecords(read("2027-01-09", [["a", 60_000]], "daily-totals")), { today: "2027-01-10", range: "week" });
    expect(summary.todayMs).toBeNull();
    expect(summary.estimated).toBe(true);
  });

  it("adds devices together, or shows one", () => {
    const records = [...toRecords(read("2027-01-10", [["a", 60_000]])), ...toRecords(read("2027-01-10", [["a", 30_000]]), "tablet", "Tablet")];
    expect(summariseScreenTime(records, { today: "2027-01-10", range: "day" }).todayMs).toBe(90_000);
    expect(summariseScreenTime(records, { today: "2027-01-10", range: "day", deviceId: "tablet" }).todayMs).toBe(30_000);
    expect(summariseScreenTime(records, { today: "2027-01-10", range: "day" }).devices).toHaveLength(2);
  });
});
