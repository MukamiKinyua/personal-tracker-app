/**
 * Web push storage and sending against a throwaway MongoDB
 * (mongodb-memory-server) and a local stand-in push service on 127.0.0.1.
 * Test-only VAPID keys are generated per run; nothing reaches a real push
 * service or the configured database.
 *
 * Run with: RUN_DB_TESTS=1 npx vitest run server/push.integration.test.ts
 */
import crypto from "crypto";
import { execFileSync } from "child_process";
import fs from "fs";
import type http from "http";
import https from "https";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MongoMemoryServer } from "mongodb-memory-server";

const enabled = process.env.RUN_DB_TESTS === "1";
const suite = enabled ? describe : describe.skip;

let server: MongoMemoryServer;
let mongo: typeof import("./mongo");
let store: typeof import("./mongoPush");
let sender: typeof import("./pushSender");
let fake: https.Server;
let tlsBefore: string | undefined;
let base = "";
/** What the stand-in push service received, and what it should answer next. */
const received: { path: string; headers: http.IncomingHttpHeaders; bytes: number }[] = [];
const answer = new Map<string, number>();

const OWNER = 920001;
const OTHER = 920002;

/** A subscription with real browser-style keys, so payload encryption runs. */
function browserKeys() {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString("base64url"), auth: crypto.randomBytes(16).toString("base64url") };
}

suite("Web push (isolated test database, local push service)", () => {
  beforeAll(async () => {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    server = await MongoMemoryServer.create();
    process.env.MONGODB_URI = server.getUri("qa_push");
    expect(process.env.MONGODB_URI).toMatch(/^mongodb:\/\/127\.0\.0\.1:\d+\/qa_push/);
    const webpush = (await import("web-push")).default;
    const keys = webpush.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = "mailto:qa@example.test";

    // web-push only speaks HTTPS: a throwaway self-signed certificate for
    // 127.0.0.1, trusted by this test process only and restored afterwards.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-push-"));
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1",
      "-keyout", path.join(dir, "key.pem"), "-out", path.join(dir, "cert.pem")], { stdio: "ignore" });
    const tls = { key: fs.readFileSync(path.join(dir, "key.pem")), cert: fs.readFileSync(path.join(dir, "cert.pem")) };
    fs.rmSync(dir, { recursive: true, force: true });
    tlsBefore = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    fake = https.createServer(tls, (req, res) => {
      let bytes = 0;
      req.on("data", chunk => (bytes += chunk.length));
      req.on("end", () => {
        received.push({ path: req.url ?? "", headers: req.headers, bytes });
        res.statusCode = answer.get(req.url ?? "") ?? 201;
        res.end();
      });
    });
    await new Promise<void>(resolve => fake.listen(0, "127.0.0.1", resolve));
    base = `https://127.0.0.1:${(fake.address() as AddressInfo).port}`;

    mongo = await import("./mongo");
    store = await import("./mongoPush");
    sender = await import("./pushSender");
  }, 180_000);

  afterAll(async () => {
    const client = await mongo?.getMongoClient().catch(() => null);
    await client?.close();
    await server?.stop();
    await new Promise(resolve => fake?.close(resolve));
    if (tlsBefore === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = tlsBefore;
  });

  beforeEach(async () => {
    received.length = 0;
    answer.clear();
    await store.purgePushForOwner(OWNER);
    await store.purgePushForOwner(OTHER);
  });

  it("keeps one subscription per browser and moves it to whoever signed in last", async () => {
    const endpoint = `${base}/sub/shared`;
    await store.saveSubscription(OWNER, { endpoint, ...browserKeys(), label: "Phone" });
    await store.saveSubscription(OWNER, { endpoint, ...browserKeys(), label: "Phone" });
    expect(await store.subscriptionsFor(OWNER)).toHaveLength(1);

    await store.saveSubscription(OTHER, { endpoint, ...browserKeys(), label: "Phone" });
    expect(await store.subscriptionsFor(OWNER)).toHaveLength(0);
    expect(await store.hasSubscription(OTHER, endpoint)).toBe(true);
    // Someone else cannot remove it.
    expect(await store.removeSubscription(OWNER, endpoint)).toBe(false);
    expect(await store.removeSubscription(OTHER, endpoint)).toBe(true);
  });

  it("replaces the future plan, never resending what already went", async () => {
    const now = new Date("2027-01-04T08:00:00Z");
    const at = (min: number) => new Date(now.getTime() + min * 60_000);
    await store.replaceSchedule(OWNER, [
      { key: "a", title: "T", body: "A", at: at(-1) },
      { key: "b", title: "T", body: "B", at: at(60) },
      { key: "c", title: "T", body: "C", at: at(120) },
    ], now);
    const first = await store.claimDue(now);
    expect(first.filter(item => item.ownerId === OWNER).map(item => item.key)).toEqual(["a"]);

    // The device re-uploads: "a" again (already sent), "b" changed, "c" dropped.
    const result = await store.replaceSchedule(OWNER, [
      { key: "a", title: "T", body: "A", at: at(-1) },
      { key: "b", title: "T", body: "B later", at: at(90) },
    ], now);
    expect(result).toEqual({ planned: 1, removed: 1 });
    expect((await store.claimDue(now)).filter(item => item.ownerId === OWNER)).toHaveLength(0);
    const later = await store.claimDue(at(95));
    expect(later.filter(item => item.ownerId === OWNER).map(item => item.body)).toEqual(["B later"]);
  });

  it("does not cancel an item that is already due when the device re-plans without it", async () => {
    const now = new Date("2027-01-04T09:00:00Z");
    await store.replaceSchedule(OWNER, [{ key: "due", title: "T", body: "Due", at: new Date(now.getTime() - 5_000) }], new Date(now.getTime() - 60_000));
    // The open page re-plans at the due moment and leaves the past item out.
    expect(await store.replaceSchedule(OWNER, [], now)).toEqual({ planned: 1, removed: 0 });
    expect((await store.claimDue(now)).filter(item => item.ownerId === OWNER).map(item => item.key)).toEqual(["due"]);
  });

  it("claims each item exactly once even when passes overlap", async () => {
    const now = new Date("2027-01-05T08:00:00Z");
    await store.replaceSchedule(OWNER, Array.from({ length: 20 }, (_, i) => ({
      key: `k${i}`, title: "T", body: `B${i}`, at: new Date(now.getTime() - i * 1000),
    })), now);
    const passes = await Promise.all([store.claimDue(now), store.claimDue(now), store.claimDue(now)]);
    const keys = passes.flat().filter(item => item.ownerId === OWNER).map(item => item.key);
    expect(keys).toHaveLength(20);
    expect(new Set(keys).size).toBe(20);
  });

  it("drops a reminder that is too late to be useful", async () => {
    const now = new Date("2027-01-06T08:00:00Z");
    await store.replaceSchedule(OWNER, [{ key: "stale", title: "T", body: "Old", at: new Date(now.getTime() - 3 * 3_600_000) }], now);
    expect((await store.claimDue(now)).filter(item => item.ownerId === OWNER)).toHaveLength(0);
    expect(await store.plannedCount(OWNER)).toBe(0);
  });

  it("encrypts and sends what is due to every browser, once, and forgets a dead one", async () => {
    await store.saveSubscription(OWNER, { endpoint: `${base}/sub/phone`, ...browserKeys(), label: "Phone" });
    await store.saveSubscription(OWNER, { endpoint: `${base}/sub/gone`, ...browserKeys(), label: "Old laptop" });
    answer.set("/sub/gone", 410);
    const now = new Date();
    await store.replaceSchedule(OWNER, [{ key: "daily:water:today", title: "Water", body: "A glass?", at: new Date(now.getTime() - 1000) }], now);

    const result = await sender.sendDuePush(now);
    expect(result).toMatchObject({ claimed: 1, sent: 1, removed: 1, failed: 0 });
    const phone = received.filter(hit => hit.path === "/sub/phone");
    expect(phone).toHaveLength(1);
    expect(phone[0].headers["content-encoding"]).toBe("aes128gcm");
    expect(String(phone[0].headers.authorization)).toMatch(/^vapid t=.+, k=.+/);
    expect(phone[0].headers.urgency).toBe("high");
    expect(phone[0].bytes).toBeGreaterThan(0);
    expect((await store.subscriptionsFor(OWNER)).map(sub => sub.label)).toEqual(["Phone"]);

    // A second pass finds nothing left to send.
    received.length = 0;
    expect((await sender.sendDuePush(now)).claimed).toBe(0);
    expect(received).toHaveLength(0);
  });

  it("removes subscriptions and plan when the account is deleted", async () => {
    await store.saveSubscription(OWNER, { endpoint: `${base}/sub/x`, ...browserKeys(), label: "X" });
    await store.replaceSchedule(OWNER, [{ key: "z", title: "T", body: "Z", at: new Date(Date.now() + 3_600_000) }]);
    await store.purgePushForOwner(OWNER);
    expect(await store.subscriptionsFor(OWNER)).toHaveLength(0);
    expect(await store.plannedCount(OWNER)).toBe(0);
  });
});
