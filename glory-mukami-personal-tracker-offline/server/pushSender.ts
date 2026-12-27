/**
 * Sends the planned web push notifications.
 *
 * Needs a VAPID key pair (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, generated
 * once with `npx web-push generate-vapid-keys`) and a contact (VAPID_SUBJECT,
 * a mailto: or https: address the push services can reach). Without them
 * push is simply reported as unavailable; nothing else changes.
 *
 * Timing: a check runs every minute while the server is awake. Hosts that
 * sleep when idle (Render's free tier) stop that timer, so POST
 * /api/push/tick with the PUSH_TICK_SECRET header lets an outside scheduler
 * (a free cron service) wake the server and send what is due.
 */

import crypto from "crypto";
import type { Express } from "express";
import webpush from "web-push";
import {
  claimDue,
  forgetEndpoint,
  markEndpointSent,
  subscriptionsFor,
  type StoredPushItem,
  type StoredPushSubscription,
} from "./mongoPush";

export type PushMessage = { title: string; body: string; tag?: string; url?: string };

let configuredFor = "";

export function pushPublicKey(): string {
  return process.env.VAPID_PUBLIC_KEY?.trim() ?? "";
}

export function pushConfigured(): boolean {
  const pub = pushPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
  if (!pub || !priv) return false;
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:notifications@example.invalid";
  const signature = `${pub}|${priv}|${subject}`;
  if (configuredFor !== signature) {
    try {
      webpush.setVapidDetails(subject, pub, priv);
      configuredFor = signature;
    } catch (error) {
      console.warn("[push] VAPID keys are not valid:", (error as Error).message);
      return false;
    }
  }
  return true;
}

type SendResult = { sent: number; failed: number; removed: number };

/** Sends one message to every browser this account turned push on in. */
export async function sendToOwner(
  ownerId: number,
  message: PushMessage,
  subscriptions?: StoredPushSubscription[]
): Promise<SendResult> {
  const result: SendResult = { sent: 0, failed: 0, removed: 0 };
  if (!pushConfigured()) return result;
  const targets = subscriptions ?? (await subscriptionsFor(ownerId));
  const payload = JSON.stringify(message);
  await Promise.all(
    targets.map(async target => {
      try {
        await webpush.sendNotification(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          payload,
          { TTL: 60 * 60, urgency: "high", topic: topicFor(message.tag) }
        );
        result.sent++;
        await markEndpointSent(target.endpoint).catch(() => undefined);
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // 404/410: the browser dropped the subscription (app removed from the
        // Home Screen, permission revoked). Forget it so it is not retried.
        if (status === 404 || status === 410) {
          await forgetEndpoint(target.endpoint).catch(() => undefined);
          result.removed++;
        } else {
          result.failed++;
          console.warn("[push] send failed", status ?? (error as Error).message);
        }
      }
    })
  );
  return result;
}

/** A push "topic" replaces an undelivered earlier message with the same one. */
function topicFor(tag: string | undefined): string | undefined {
  if (!tag) return undefined;
  return crypto.createHash("sha256").update(tag).digest("base64url").slice(0, 32);
}

let running = false;

/** One pass: claim what is due and send it. Safe to call concurrently. */
export async function sendDuePush(now = new Date()): Promise<{ claimed: number } & SendResult> {
  const total = { claimed: 0, sent: 0, failed: 0, removed: 0 };
  if (!pushConfigured()) return total;
  const due = await claimDue(now);
  total.claimed = due.length;
  const byOwner = new Map<number, StoredPushItem[]>();
  for (const item of due) byOwner.set(item.ownerId, [...(byOwner.get(item.ownerId) ?? []), item]);
  for (const [ownerId, items] of Array.from(byOwner.entries())) {
    const subscriptions = await subscriptionsFor(ownerId);
    if (!subscriptions.length) continue;
    for (const item of items) {
      const r = await sendToOwner(ownerId, { title: item.title, body: item.body, tag: item.key }, subscriptions);
      total.sent += r.sent;
      total.failed += r.failed;
      total.removed += r.removed;
    }
  }
  return total;
}

/** Starts the once-a-minute check. Does nothing when push is not set up. */
export function startPushScheduler(intervalMs = 60_000): () => void {
  if (!pushConfigured()) {
    console.log("[push] not configured (no VAPID keys); web push is off");
    return () => undefined;
  }
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await sendDuePush();
    } catch (error) {
      console.warn("[push] scheduled pass failed", (error as Error).message);
    } finally {
      running = false;
    }
  };
  const handle = setInterval(() => void tick(), intervalMs);
  handle.unref?.();
  void tick();
  return () => clearInterval(handle);
}

/**
 * POST /api/push/tick, for an outside scheduler. Only exists when
 * PUSH_TICK_SECRET is set, and only answers to that secret.
 */
export function registerPushTick(app: Express): void {
  app.post("/api/push/tick", async (req, res) => {
    const secret = process.env.PUSH_TICK_SECRET?.trim() ?? "";
    if (!secret) return res.status(404).end();
    const given = String(req.headers["x-push-tick-secret"] ?? "");
    const a = Buffer.from(given);
    const b = Buffer.from(secret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "bad-secret" });
    try {
      const result = await sendDuePush();
      return res.json(result);
    } catch (error) {
      console.warn("[push] tick failed", (error as Error).message);
      return res.status(503).json({ error: "push-unavailable" });
    }
  });
}
