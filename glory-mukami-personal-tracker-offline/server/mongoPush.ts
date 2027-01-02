/**
 * Web push storage: which browsers asked to be notified, and what is due.
 *
 * The device plans the notifications (see client/src/lib/pushSchedule.ts);
 * the server only keeps time. Each planned moment is claimed exactly once
 * with an atomic update, so two timers firing together, or two server
 * instances, cannot send the same notification twice.
 */

import type { Collection } from "mongodb";
import { getMongoDb } from "./mongo";

export type StoredPushSubscription = {
  ownerId: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  createdAt: Date;
  updatedAt: Date;
  lastSentAt?: Date;
};

export type StoredPushItem = {
  ownerId: number;
  key: string;
  title: string;
  body: string;
  at: Date;
  /** Set when claimed for sending (or skipped as too late). */
  sentAt: Date | null;
  skipped?: boolean;
};

export type PushItemInput = { key: string; title: string; body: string; at: Date };

/** A notification more than this late is dropped rather than sent. */
export const PUSH_GRACE_MS = 30 * 60_000;

const indexPromises = new Map<string, Promise<void>>();

async function collections(): Promise<{
  subscriptions: Collection<StoredPushSubscription>;
  schedule: Collection<StoredPushItem>;
}> {
  const db = await getMongoDb();
  const subscriptions = db.collection<StoredPushSubscription>("push_subscriptions");
  const schedule = db.collection<StoredPushItem>("push_schedule");
  const key = db.databaseName;
  if (!indexPromises.has(key)) {
    indexPromises.set(
      key,
      Promise.all([
        subscriptions.createIndex({ endpoint: 1 }, { unique: true, name: "endpoint_unique" }),
        subscriptions.createIndex({ ownerId: 1 }, { name: "owner" }),
        schedule.createIndex({ ownerId: 1, key: 1 }, { unique: true, name: "owner_key_unique" }),
        schedule.createIndex({ sentAt: 1, at: 1 }, { name: "due" }),
      ]).then(() => undefined)
    );
  }
  await indexPromises.get(key);
  return { subscriptions, schedule };
}

/**
 * Remembers a browser's subscription for this account. A browser has one
 * subscription, so if it was another account's (someone signed out and
 * another signed in on the same phone) it moves to this one.
 */
export async function saveSubscription(
  ownerId: number,
  input: { endpoint: string; p256dh: string; auth: string; label: string },
  now = new Date()
): Promise<void> {
  const { subscriptions } = await collections();
  await subscriptions.updateOne(
    { endpoint: input.endpoint },
    {
      $set: { ownerId, p256dh: input.p256dh, auth: input.auth, label: input.label, updatedAt: now },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );
}

export async function removeSubscription(ownerId: number, endpoint: string): Promise<boolean> {
  const { subscriptions } = await collections();
  const result = await subscriptions.deleteOne({ ownerId, endpoint });
  return result.deletedCount > 0;
}

/** Used when the push service says the subscription no longer exists. */
export async function forgetEndpoint(endpoint: string): Promise<void> {
  const { subscriptions } = await collections();
  await subscriptions.deleteOne({ endpoint });
}

export async function markEndpointSent(endpoint: string, now = new Date()): Promise<void> {
  const { subscriptions } = await collections();
  await subscriptions.updateOne({ endpoint }, { $set: { lastSentAt: now } });
}

export async function subscriptionsFor(ownerId: number): Promise<StoredPushSubscription[]> {
  const { subscriptions } = await collections();
  return subscriptions.find({ ownerId }).toArray();
}

export async function hasSubscription(ownerId: number, endpoint: string): Promise<boolean> {
  const { subscriptions } = await collections();
  return (await subscriptions.countDocuments({ ownerId, endpoint }, { limit: 1 })) > 0;
}

/**
 * Replaces this account's future plan with the one the device just made.
 *
 * Items already sent stay as they are (so re-uploading cannot resend), new
 * ones are added, and planned ones the device no longer wants (a reminder
 * turned off, a habit already logged) are dropped.
 */
export async function replaceSchedule(
  ownerId: number,
  items: PushItemInput[],
  now = new Date()
): Promise<{ planned: number; removed: number }> {
  const { schedule } = await collections();
  const keys = items.map(item => item.key);
  // Only future items can be cancelled. The device leaves out anything whose
  // time has passed, and an open page re-plans the moment a reminder falls
  // due; without this, that re-plan would delete it seconds before sending.
  const removed = await schedule.deleteMany({ ownerId, sentAt: null, at: { $gt: now }, key: { $nin: keys } });
  if (items.length) {
    await schedule.bulkWrite(
      items.map(item => ({
        updateOne: {
          filter: { ownerId, key: item.key },
          update: {
            $set: { title: item.title, body: item.body, at: item.at },
            $setOnInsert: { ownerId, key: item.key, sentAt: null },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    );
  }
  // Housekeeping: sent items older than two days are no longer needed.
  await schedule.deleteMany({ ownerId, sentAt: { $ne: null }, at: { $lt: new Date(now.getTime() - 2 * 86_400_000) } });
  return { planned: await schedule.countDocuments({ ownerId, sentAt: null }), removed: removed.deletedCount };
}

/**
 * Claims everything due now. Each item is claimed with its own conditional
 * update, so only one caller ever gets it. Items more than the grace period
 * late are marked skipped instead: a "drink water" from three hours ago is
 * noise, not a reminder.
 */
export async function claimDue(now = new Date(), graceMs = PUSH_GRACE_MS): Promise<StoredPushItem[]> {
  const { schedule } = await collections();
  await schedule.updateMany(
    { sentAt: null, at: { $lt: new Date(now.getTime() - graceMs) } },
    { $set: { sentAt: now, skipped: true } }
  );
  const due = await schedule
    .find({ sentAt: null, at: { $lte: now } })
    .sort({ at: 1 })
    .limit(500)
    .toArray();
  const claimed: StoredPushItem[] = [];
  for (const item of due) {
    const won = await schedule.findOneAndUpdate(
      { ownerId: item.ownerId, key: item.key, sentAt: null },
      { $set: { sentAt: now } },
      { returnDocument: "after" }
    );
    if (won) claimed.push(won);
  }
  return claimed;
}

export async function plannedCount(ownerId: number): Promise<number> {
  const { schedule } = await collections();
  return schedule.countDocuments({ ownerId, sentAt: null });
}

/** Account deletion: subscriptions and the whole schedule go. */
export async function purgePushForOwner(ownerId: number): Promise<void> {
  const { subscriptions, schedule } = await collections();
  await Promise.all([subscriptions.deleteMany({ ownerId }), schedule.deleteMany({ ownerId })]);
}
