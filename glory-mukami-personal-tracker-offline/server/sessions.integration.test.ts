/**
 * QA 26 Dec: device revoke, sessions and file storage against a throwaway
 * MongoDB (mongodb-memory-server). Synthetic users and a test-only signing
 * key; nothing can reach the configured database.
 *
 * Run with: RUN_DB_TESTS=1 npx vitest run server/sessions.integration.test.ts
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MongoMemoryServer } from "mongodb-memory-server";

const enabled = process.env.RUN_DB_TESTS === "1";
const suite = enabled ? describe : describe.skip;

let server: MongoMemoryServer;
let mongo: typeof import("./mongo");
let users: typeof import("./mongoUsers");
let devices: typeof import("./mongoDevices");
let files: typeof import("./mongoFiles");
let auth: typeof import("./googleAuth");
let context: typeof import("./_core/context");
let journal: typeof import("./mongoJournal");
const OWNER = 910001;
const OTHER = 910002;

const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } }) as never;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

suite("Sessions, devices and files (isolated test database)", () => {
  beforeAll(async () => {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    server = await MongoMemoryServer.create();
    process.env.MONGODB_URI = server.getUri("qa_sessions");
    process.env.JWT_SECRET = "qa-test-only-signing-key-not-a-secret";
    expect(process.env.MONGODB_URI).toMatch(/^mongodb:\/\/127\.0\.0\.1:\d+\/qa_sessions/);
    mongo = await import("./mongo");
    users = await import("./mongoUsers");
    devices = await import("./mongoDevices");
    files = await import("./mongoFiles");
    auth = await import("./googleAuth");
    context = await import("./_core/context");
    journal = await import("./mongoJournal");
  }, 180_000);

  afterAll(async () => {
    const client = await mongo?.getMongoClient().catch(() => null);
    await client?.close();
    await server?.stop();
  });

  it("ends every older session when asked, and accepts one issued after", async () => {
    const user = await users.findOrCreateUser({ provider: "google", subject: "qa-sessions-1", email: "qa@example.test" });
    const old = await auth.createSessionToken(user);
    expect((await context.authenticateUser(bearer(old)))?.id).toBe(user.id);

    // Token issue times are whole seconds; step past the current one.
    await new Promise(resolve => setTimeout(resolve, 1100));
    await users.endSessionsBefore(user.id);
    expect(await context.authenticateUser(bearer(old))).toBeNull();

    const fresh = await auth.createSessionToken(user);
    expect((await context.authenticateUser(bearer(fresh)))?.id).toBe(user.id);
  });

  it("does not sign out a different account", async () => {
    const a = await users.findOrCreateUser({ provider: "google", subject: "qa-sessions-a" });
    const b = await users.findOrCreateUser({ provider: "google", subject: "qa-sessions-b" });
    const tokenB = await auth.createSessionToken(b);
    await new Promise(resolve => setTimeout(resolve, 1100));
    await users.endSessionsBefore(a.id);
    expect((await context.authenticateUser(bearer(tokenB)))?.id).toBe(b.id);
  });

  it("a revoked device stays revoked and only its owner can revoke it", async () => {
    await devices.touchDevice({ ownerId: 1, deviceId: "phone", label: "Phone", kind: "android" });
    expect(await devices.revokeDevice(2, "phone")).toBe(false);
    expect(await devices.isDeviceActive(1, "phone")).toBe(true);
    expect(await devices.revokeDevice(1, "phone")).toBe(true);
    expect(await devices.isDeviceActive(1, "phone")).toBe(false);
    const again = await devices.touchDevice({ ownerId: 1, deviceId: "phone", label: "Phone", kind: "android" });
    expect(again.revoked).toBe(true);
    expect((await devices.listDevices(2)).length).toBe(0);
  });

  it("stores a file once, even when the same upload arrives twice at the same moment", async () => {
    const [first, second] = await Promise.allSettled([
      files.saveFile(7, { id: "photo-1", name: "a.png", mimeType: "image/png", data: PNG }),
      files.saveFile(7, { id: "photo-1", name: "a.png", mimeType: "image/png", data: PNG }),
    ]);
    expect(first.status).toBe("fulfilled");
    expect(second.status).toBe("fulfilled");
    expect((await files.listFiles(7)).length).toBe(1);
    expect(await files.usedBytes(7)).toBe(PNG.length);
    // No orphaned chunks from a losing upload.
    const db = await mongo.getMongoDb();
    expect(await db.collection("user_files.chunks").countDocuments()).toBe(1);
  });

  it("keeps files per owner: another account cannot find, open or delete them", async () => {
    await files.saveFile(8, { id: "doc-1", name: "b.png", mimeType: "image/png", data: PNG });
    expect(await files.findFile(9, "doc-1")).toBeNull();
    expect(await files.openFileStream(9, "doc-1")).toBeNull();
    expect(await files.deleteFile(9, "doc-1")).toBe(false);
    expect(await files.findFile(8, "doc-1")).not.toBeNull();
    expect(await files.purgeFilesForOwner(8)).toBe(1);
    expect(await files.listFiles(8)).toEqual([]);
  });
  it("QA 26 Dec: versioned page saves never overwrite a newer copy", async () => {
    const scope = "qa-versioned";
    const first = await journal.upsertMongoJournalState(OWNER, scope, { n: 1 }, 0);
    expect(first).toMatchObject({ conflict: false, version: 1, payload: { n: 1 } });
    const second = await journal.upsertMongoJournalState(OWNER, scope, { n: 2 }, 1);
    expect(second).toMatchObject({ conflict: false, version: 2 });
    // A device still on version 1 (stale tab, or back from offline) is refused.
    const stale = await journal.upsertMongoJournalState(OWNER, scope, { n: 99 }, 1);
    expect(stale).toMatchObject({ conflict: true, version: 2, payload: { n: 2 } });
    // A second "first save" is refused too.
    expect(await journal.upsertMongoJournalState(OWNER, scope, { n: 98 }, 0)).toMatchObject({ conflict: true });
    expect((await journal.getMongoJournalState(OWNER, scope))?.payload).toEqual({ n: 2 });
    // Another owner's same scope is separate.
    expect(await journal.upsertMongoJournalState(OTHER, scope, { n: 5 }, 0)).toMatchObject({ conflict: false, version: 1 });
  });

  it("QA 26 Dec: two devices saving on the same version at once: exactly one lands", async () => {
    const scope = "qa-race";
    await journal.upsertMongoJournalState(OWNER, scope, { n: 0 }, 0);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => journal.upsertMongoJournalState(OWNER, scope, { n: i + 1 }, 1))
    );
    expect(results.filter(r => !r.conflict)).toHaveLength(1);
    const winner = results.find(r => !r.conflict)!;
    expect((await journal.getMongoJournalState(OWNER, scope))).toMatchObject({ version: 2, payload: winner.payload });
  });

  it("QA 26 Dec: copies saved before versions existed upgrade cleanly; old clients still save", async () => {
    const scope = "qa-legacy";
    const db = await mongo.getMongoDb();
    await db.collection("journal_states").insertOne({ ownerId: OWNER, scope, payload: { old: true }, createdAt: new Date(), updatedAt: new Date() });
    expect(await journal.getMongoJournalState(OWNER, scope)).toMatchObject({ version: 0 });
    expect(await journal.upsertMongoJournalState(OWNER, scope, { old: false }, 0)).toMatchObject({ conflict: false, version: 1 });
    // No baseVersion: an older client, unconditional as before, still versioned.
    expect(await journal.upsertMongoJournalState(OWNER, scope, { legacyClient: true })).toMatchObject({ conflict: false, version: 2 });
  });
});
