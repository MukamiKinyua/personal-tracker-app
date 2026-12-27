/**
 * Imported device records against a throwaway MongoDB (mongodb-memory-server)
 * with synthetic users. Nothing reaches the configured database.
 *
 * Run with: RUN_DB_TESTS=1 npx vitest run server/imports.integration.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MongoMemoryServer } from "mongodb-memory-server";

const enabled = process.env.RUN_DB_TESTS === "1";
const suite = enabled ? describe : describe.skip;

let server: MongoMemoryServer;
let mongo: typeof import("./mongo");
let store: typeof import("./mongoImports");
const OWNER = 930001;
const OTHER = 930002;

const usage = (day: string, pkg: string, ms: number) => ({
  externalId: `${day}:${pkg}`,
  category: "screen-time" as const,
  start: new Date(`${day}T00:00:00+03:00`),
  end: new Date(`${day}T23:59:59+03:00`),
  day,
  timeZone: "Africa/Nairobi",
  value: { package: pkg, label: pkg, ms },
});

suite("Imported device records (isolated test database)", () => {
  beforeAll(async () => {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    server = await MongoMemoryServer.create();
    process.env.MONGODB_URI = server.getUri("qa_imports");
    expect(process.env.MONGODB_URI).toMatch(/^mongodb:\/\/127\.0\.0\.1:\d+\/qa_imports/);
    mongo = await import("./mongo");
    store = await import("./mongoImports");
  }, 180_000);

  afterAll(async () => {
    const client = await mongo?.getMongoClient().catch(() => null);
    await client?.close();
    await server?.stop();
  });

  beforeEach(async () => {
    await store.purgeImportsForOwner(OWNER);
    await store.purgeImportsForOwner(OTHER);
  });

  const phone = { ownerId: OWNER, source: "android-usage" as const, deviceId: "phone-1", deviceName: "Pixel" };

  it("imports once: the same upload again changes nothing", async () => {
    const items = [usage("2027-01-04", "com.a", 60_000), usage("2027-01-04", "com.b", 30_000)];
    expect(await store.upsertImports({ ...phone, items })).toEqual({ inserted: 2, updated: 0, unchanged: 0, removed: 0 });
    expect(await store.upsertImports({ ...phone, items })).toEqual({ inserted: 0, updated: 0, unchanged: 2, removed: 0 });
    const listed = await store.listImports(OWNER, { category: "screen-time", from: "2027-01-01", to: "2027-01-31" });
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({ source: "android-usage", deviceId: "phone-1", deviceName: "Pixel", timeZone: "Africa/Nairobi" });
  });

  it("updates a day in place as it grows, and drops what the device no longer reports for that day", async () => {
    await store.upsertImports({ ...phone, items: [usage("2027-01-04", "com.a", 60_000), usage("2027-01-04", "com.gone", 5_000)] });
    const result = await store.upsertImports({
      ...phone,
      items: [usage("2027-01-04", "com.a", 90_000)],
      replaceDays: { category: "screen-time", days: ["2027-01-04"] },
    });
    expect(result).toEqual({ inserted: 0, updated: 1, unchanged: 0, removed: 1 });
    const listed = await store.listImports(OWNER, { category: "screen-time", from: "2027-01-04", to: "2027-01-04" });
    expect(listed.map(row => [row.externalId, row.value.ms])).toEqual([["2027-01-04:com.a", 90_000]]);
  });

  it("keeps two devices apart: a tablet importing never overwrites the phone", async () => {
    await store.upsertImports({ ...phone, items: [usage("2027-01-04", "com.a", 60_000)] });
    await store.upsertImports({
      ...phone,
      deviceId: "tablet-1",
      deviceName: "Tablet",
      items: [usage("2027-01-04", "com.a", 10_000)],
      replaceDays: { category: "screen-time", days: ["2027-01-04"] },
    });
    const listed = await store.listImports(OWNER, { category: "screen-time", from: "2027-01-04", to: "2027-01-04" });
    expect(listed.map(row => [row.deviceId, row.value.ms]).sort()).toEqual([["phone-1", 60_000], ["tablet-1", 10_000]]);
    const summary = await store.importSummary(OWNER);
    expect(summary.map(row => row.deviceName).sort()).toEqual(["Pixel", "Tablet"]);
    expect(summary[0]).toMatchObject({ source: "android-usage", categories: ["screen-time"], records: 1, firstDay: "2027-01-04" });
  });

  it("never shows one account's records to another", async () => {
    await store.upsertImports({ ...phone, items: [usage("2027-01-04", "com.a", 60_000)] });
    expect(await store.listImports(OTHER, { category: "screen-time", from: "2027-01-01", to: "2027-01-31" })).toHaveLength(0);
    expect(await store.importSummary(OTHER)).toHaveLength(0);
    expect(await store.deleteImports(OTHER, { source: "android-usage" })).toBe(0);
  });

  it("disconnecting a device deletes only that device's records", async () => {
    await store.upsertImports({ ...phone, items: [usage("2027-01-04", "com.a", 1)] });
    await store.upsertImports({ ...phone, deviceId: "tablet-1", deviceName: "Tablet", items: [usage("2027-01-04", "com.a", 2)] });
    expect(await store.deleteImports(OWNER, { source: "android-usage", deviceId: "phone-1" })).toBe(1);
    expect((await store.importSummary(OWNER)).map(row => row.deviceId)).toEqual(["tablet-1"]);
  });
});
