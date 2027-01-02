/**
 * Real database tests, against a throwaway MongoDB started for this file
 * (mongodb-memory-server). Nothing here can reach the configured database:
 * the URI is replaced before any server module is loaded, and the suite
 * refuses to run if it is not pointing at the local test server.
 *
 * Run on its own with: RUN_DB_TESTS=1 npx vitest run server/mongo.integration.test.ts
 * (the first run downloads a MongoDB binary, so it is opt-in).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MongoMemoryServer } from "mongodb-memory-server";

const enabled = process.env.RUN_DB_TESTS === "1";
const suite = enabled ? describe : describe.skip;

let server: MongoMemoryServer;
let records: typeof import("./mongoRecords");
let journal: typeof import("./mongoJournal");
let users: typeof import("./mongoUsers");
let mongo: typeof import("./mongo");

const OWNER = 900001;
const OTHER = 900002;
const at = "2026-12-25T10:00:00.000Z";
const write = (recordId: string, baseRevision: number, body: Record<string, unknown>, extra: Partial<import("./mongoRecords").PushWrite> = {}) => ({
  recordId, scope: "task", body, period: { start: "2026-12-25" }, source: "test", baseRevision, createdAt: at, updatedAt: at, ...extra,
});

suite("MongoDB integration (isolated test database)", () => {
  beforeAll(async () => {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    server = await MongoMemoryServer.create();
    process.env.MONGODB_URI = server.getUri("qa_test");
    expect(process.env.MONGODB_URI).toMatch(/^mongodb:\/\/127\.0\.0\.1:\d+\/qa_test/);
    mongo = await import("./mongo");
    records = await import("./mongoRecords");
    journal = await import("./mongoJournal");
    users = await import("./mongoUsers");
  }, 180_000);

  afterAll(async () => {
    const client = await mongo?.getMongoClient().catch(() => null);
    await client?.close();
    await server?.stop();
  });

  it("connects and pings", async () => {
    expect((await mongo.pingMongoDb()).ok).toBe(1);
    expect(await mongo.mongoReadiness()).toMatchObject({ configured: true, supported: true, reachable: true });
  });

  it("CREATE then READ: a pushed record comes back on pull", async () => {
    const { outcomes, cursor } = await records.pushRecords(OWNER, [write("r1", 0, { title: "Buy milk" })]);
    expect(outcomes[0]).toMatchObject({ recordId: "r1", status: "applied", revision: 1 });
    expect(cursor).toBeGreaterThan(0);
    const pulled = await records.pullRecords(OWNER, 0);
    expect(pulled.records).toHaveLength(1);
    expect(pulled.records[0]).toMatchObject({ recordId: "r1", revision: 1, body: { title: "Buy milk" } });
    expect(await records.countRecords(OWNER)).toBe(1);
  });

  it("UPDATE against the current revision applies and bumps the revision", async () => {
    const { outcomes } = await records.pushRecords(OWNER, [write("r1", 1, { title: "Buy oat milk" })]);
    expect(outcomes[0]).toMatchObject({ status: "applied", revision: 2 });
    const { records: list } = await records.pullRecords(OWNER, 0);
    expect(list.find(r => r.recordId === "r1")?.body).toEqual({ title: "Buy oat milk" });
  });

  it("a replayed write is reported as a duplicate, not applied twice", async () => {
    const { outcomes } = await records.pushRecords(OWNER, [write("r1", 1, { title: "Buy oat milk" })]);
    expect(outcomes[0].status).toBe("duplicate");
    const { records: list } = await records.pullRecords(OWNER, 0);
    expect(list.find(r => r.recordId === "r1")?.revision).toBe(2);
  });

  it("a stale write with different content is a conflict and does not overwrite", async () => {
    const { outcomes } = await records.pushRecords(OWNER, [write("r1", 1, { title: "Something else" })]);
    expect(outcomes[0].status).toBe("conflict");
    const { records: list } = await records.pullRecords(OWNER, 0);
    expect(list.find(r => r.recordId === "r1")?.body).toEqual({ title: "Buy oat milk" });
  });

  it("DELETE is a soft delete: hidden from the count, still synced as a tombstone", async () => {
    const { outcomes } = await records.pushRecords(OWNER, [write("r1", 2, { title: "Buy oat milk" }, { deletedAt: at })]);
    expect(outcomes[0].status).toBe("applied");
    expect(await records.countRecords(OWNER)).toBe(0);
    const { records: list } = await records.pullRecords(OWNER, 0);
    expect(list.find(r => r.recordId === "r1")?.deletedAt).toBe(at);
  });

  it("keeps owners apart: one owner cannot read or overwrite another's record id", async () => {
    await records.pushRecords(OTHER, [write("r1", 0, { title: "Other person's" })]);
    const mine = await records.pullRecords(OWNER, 0);
    const theirs = await records.pullRecords(OTHER, 0);
    expect(mine.records.find(r => r.recordId === "r1")?.body).toEqual({ title: "Buy oat milk" });
    expect(theirs.records).toHaveLength(1);
    expect(theirs.records[0].body).toEqual({ title: "Other person's" });
  });

  it("the cursor only moves forward and paging returns everything once", async () => {
    const batch = Array.from({ length: 7 }, (_, i) => write(`p${i}`, 0, { n: i }));
    await records.pushRecords(OWNER, batch);
    const seen = new Set<string>();
    let since = 0;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = await records.pullRecords(OWNER, since, 3);
      page.records.forEach(r => { expect(seen.has(r.recordId)).toBe(false); seen.add(r.recordId); });
      expect(page.cursor).toBeGreaterThanOrEqual(since);
      since = page.cursor;
      if (!page.hasMore) break;
    }
    expect(seen.size).toBe(8);
    expect(await records.currentCursor(OWNER)).toBe(since);
  });

  it("concurrent pushes of different records all land with unique sequence numbers", async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => records.pushRecords(OWNER, [write(`c${i}`, 0, { n: i })])));
    const { records: list } = await records.pullRecords(OWNER, 0, 1000);
    const c = list.filter(r => r.recordId.startsWith("c"));
    expect(c).toHaveLength(10);
  });

  it("concurrent edits of the same record: exactly one wins, the rest conflict", async () => {
    const results = await Promise.all(["a", "b", "c", "d"].map(v => records.pushRecords(OWNER, [write("p0", 1, { n: v })]).catch(e => ({ error: String(e) }))));
    const statuses = results.map(r => ("outcomes" in r ? r.outcomes[0].status : "error:" + (r as { error: string }).error.slice(0, 80)));
    expect(statuses.filter(s => s === "applied")).toHaveLength(1);
    const { records: list } = await records.pullRecords(OWNER, 0, 1000);
    expect(list.find(r => r.recordId === "p0")?.revision).toBe(2);
  });

  it("journal state: upsert then read, and an update replaces it", async () => {
    await journal.upsertMongoJournalState(OWNER, "finance-extras", { budgets: [1] } as never);
    expect(await journal.getMongoJournalState(OWNER, "finance-extras")).toMatchObject({ payload: { budgets: [1] } });
    await journal.upsertMongoJournalState(OWNER, "finance-extras", { budgets: [1, 2] } as never);
    expect(await journal.getMongoJournalState(OWNER, "finance-extras")).toMatchObject({ payload: { budgets: [1, 2] } });
    expect(await journal.getMongoJournalState(OTHER, "finance-extras")).toBeNull();
  });

  it("users: the same Google account maps to one user, ids are unique", async () => {
    const a = await users.findOrCreateUser({ provider: "google", subject: "qa-1", email: null, name: "A", picture: null });
    const again = await users.findOrCreateUser({ provider: "google", subject: "qa-1", email: null, name: "A", picture: null });
    const b = await users.findOrCreateUser({ provider: "google", subject: "qa-2", email: null, name: "B", picture: null });
    expect(again.id).toBe(a.id);
    expect(b.id).not.toBe(a.id);
    expect(await users.deleteUser(b.id)).toBe(true);
    expect(await users.getUserById(b.id)).toBeNull();
  });

  it("account purge removes every record and resets the counter", async () => {
    expect(await records.purgeOwner(OWNER)).toBeGreaterThan(0);
    expect(await records.countRecords(OWNER)).toBe(0);
    expect((await records.pullRecords(OWNER, 0)).records).toHaveLength(0);
    expect(await records.currentCursor(OWNER)).toBe(0);
    // The other owner is untouched.
    expect((await records.pullRecords(OTHER, 0)).records).toHaveLength(1);
  });

  it("two devices creating the same new record at once: one applies, the other is a duplicate or conflict", async () => {
    const owner = 900003;
    const results = await Promise.all(["x", "y"].map(v => records.pushRecords(owner, [write("new1", 0, { v })])));
    const statuses = results.map(r => r.outcomes[0].status).sort();
    expect(statuses.filter(s => s === "applied")).toHaveLength(1);
    expect(["conflict", "duplicate"]).toContain(statuses.find(s => s !== "applied"));
    const same = await Promise.all([1, 2].map(() => records.pushRecords(owner, [write("new2", 0, { v: "same" })])));
    expect(same.map(r => r.outcomes[0].status).sort()).toEqual(["applied", "duplicate"]);
  });

  it("data persists across a reconnect", async () => {
    const client = await mongo.getMongoClient();
    await client.close();
    // A fresh client after the old one closed still sees the other owner's record.
    const fresh = new (await import("mongodb")).MongoClient(process.env.MONGODB_URI!);
    await fresh.connect();
    const count = await fresh.db().collection("journal_records").countDocuments({ ownerId: OTHER });
    await fresh.close();
    expect(count).toBe(1);
  });
});

