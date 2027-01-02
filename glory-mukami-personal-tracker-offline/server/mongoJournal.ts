import type { Collection, Document } from "mongodb";
import { getMongoDb } from "./mongo";

export type MongoJournalPayload = Record<string, unknown>;

type MongoJournalState = {
  ownerId: number;
  scope: string;
  payload: MongoJournalPayload;
  createdAt: Date;
  updatedAt: Date;
  /** Bumped on every save; absent on documents saved before versions existed (read as 0). */
  version?: number;
};

type MongoJournalEvent = {
  ownerId: number;
  scope: string;
  kind: string;
  summary: string;
  metadata: MongoJournalPayload | null;
  occurredAt: Date;
};

const indexPromises = new Map<string, Promise<void>>();

async function collections() {
  const db = await getMongoDb();
  const states = db.collection<MongoJournalState>("journal_states");
  const events = db.collection<MongoJournalEvent>("journal_events");
  const key = db.databaseName;

  if (!indexPromises.has(key)) {
    indexPromises.set(
      key,
      Promise.all([
        states.createIndex(
          { ownerId: 1, scope: 1 },
          { unique: true, name: "owner_scope_unique" }
        ),
        states.createIndex(
          { ownerId: 1, updatedAt: -1 },
          { name: "owner_updated" }
        ),
        events.createIndex(
          { ownerId: 1, occurredAt: -1 },
          { name: "owner_occurred" }
        ),
        events.createIndex(
          { ownerId: 1, scope: 1, occurredAt: -1 },
          { name: "owner_scope_occurred" }
        ),
      ]).then(() => undefined)
    );
  }

  await indexPromises.get(key);
  return { states, events };
}

function stateResult(document: MongoJournalState | null) {
  if (!document) return null;
  return {
    ownerId: document.ownerId,
    scope: document.scope,
    payload: document.payload,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    version: document.version ?? 0,
  };
}

function eventResult(document: MongoJournalEvent) {
  return {
    ownerId: document.ownerId,
    scope: document.scope,
    kind: document.kind,
    summary: document.summary,
    metadata: document.metadata,
    occurredAt: document.occurredAt,
  };
}

export async function getMongoJournalState(ownerId: number, scope: string) {
  const { states } = await collections();
  return stateResult(await states.findOne({ ownerId, scope }));
}

export async function listMongoJournalStates(ownerId: number) {
  const { states } = await collections();
  const documents = await states.find({ ownerId }).toArray();
  return documents.map(document => stateResult(document)!);
}

/**
 * Saves a page's payload.
 *
 * With `baseVersion`, the save only lands if the stored copy is still the one
 * the device last saw; otherwise nothing is written and the current copy comes
 * back with `conflict: true`, so a stale tab or a device returning from offline
 * can never silently replace newer changes from another device. Without it
 * (clients from before versions existed) the save is unconditional, as before.
 */
export async function upsertMongoJournalState(
  ownerId: number,
  scope: string,
  payload: MongoJournalPayload,
  baseVersion?: number
) {
  const { states } = await collections();
  const now = new Date();
  const conflict = async () => ({ ...(await getMongoJournalState(ownerId, scope))!, conflict: true as const });

  if (baseVersion === undefined) {
    await states.updateOne(
      { ownerId, scope },
      { $set: { payload, updatedAt: now }, $inc: { version: 1 }, $setOnInsert: { ownerId, scope, createdAt: now } },
      { upsert: true }
    );
  } else if (baseVersion === 0) {
    // First save, or a document from before versions: insert, or update one
    // that has never been versioned. Anything newer is a conflict.
    const existing = await states.findOne({ ownerId, scope }, { projection: { version: 1 } });
    if (existing && (existing.version ?? 0) !== 0) return conflict();
    try {
      const result = await states.updateOne(
        existing ? { ownerId, scope, $or: [{ version: { $exists: false } }, { version: 0 }] } : { ownerId, scope },
        { $set: { payload, updatedAt: now, version: 1 }, $setOnInsert: { createdAt: now } },
        { upsert: !existing }
      );
      if (result.matchedCount === 0 && result.upsertedCount === 0) return conflict();
    } catch (error) {
      // Another device created it in the same moment.
      if ((error as { code?: number })?.code === 11000) return conflict();
      throw error;
    }
  } else {
    const result = await states.updateOne(
      { ownerId, scope, version: baseVersion },
      { $set: { payload, updatedAt: now }, $inc: { version: 1 } }
    );
    if (result.matchedCount === 0) return conflict();
  }
  return { ...(await getMongoJournalState(ownerId, scope))!, conflict: false as const };
}

/**
 * Removes every page workspace and event for an owner. Account deletion must
 * call this as well as the records purge: the workspaces hold the cycle,
 * finance, wellbeing and reflection pages, which are the most sensitive data
 * the journal keeps.
 */
export async function purgeMongoJournalForOwner(
  ownerId: number
): Promise<{ states: number; events: number }> {
  const { states, events } = await collections();
  const [stateResult, eventResult] = await Promise.all([
    states.deleteMany({ ownerId }),
    events.deleteMany({ ownerId }),
  ]);
  return {
    states: stateResult.deletedCount ?? 0,
    events: eventResult.deletedCount ?? 0,
  };
}

export async function listMongoJournalEvents(
  ownerId: number,
  limit: number,
  scope?: string
) {
  const { events } = await collections();
  const filter: Document = scope ? { ownerId, scope } : { ownerId };
  const documents = await events
    .find(filter)
    .sort({ occurredAt: -1 })
    .limit(limit)
    .toArray();
  return documents.map(eventResult);
}

export async function recordMongoJournalEvent(
  ownerId: number,
  input: {
    scope: string;
    kind: string;
    summary: string;
    metadata?: MongoJournalPayload;
    occurredAt?: Date;
  }
) {
  const { events } = await collections();
  const result = await events.insertOne({
    ownerId,
    scope: input.scope,
    kind: input.kind,
    summary: input.summary,
    metadata: input.metadata ?? null,
    occurredAt: input.occurredAt ?? new Date(),
  });
  return { id: result.insertedId.toHexString() };
}

export function collectionNames() {
  return ["journal_states", "journal_events"] as const;
}
