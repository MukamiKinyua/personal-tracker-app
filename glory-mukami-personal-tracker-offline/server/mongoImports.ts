/**
 * Records imported from a device or platform API (screen time from Android,
 * events from the phone's calendar, Health Connect measurements).
 *
 * Kept apart from what the person types in, with where each record came
 * from: the source API, the device that read it, and that API's own id for
 * it. The (owner, source, device, external id) quadruple is unique, so
 * importing the same day twice, or after a reinstall, updates in place
 * instead of adding a copy. Each device writes only its own rows, so two
 * phones importing at once can never overwrite each other.
 */

import type { AnyBulkWriteOperation, Collection } from "mongodb";
import { getMongoDb } from "./mongo";

export const IMPORT_SOURCES = ["android-usage", "android-calendar", "health-connect"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

export const IMPORT_CATEGORIES = [
  "screen-time",
  "calendar-event",
  "steps",
  "distance",
  "active-energy",
  "exercise",
  "sleep",
  "heart-rate",
  "resting-heart-rate",
  "blood-pressure",
] as const;
export type ImportCategory = (typeof IMPORT_CATEGORIES)[number];

export type ImportValue = Record<string, string | number | boolean | null>;

export type ImportItemInput = {
  externalId: string;
  category: ImportCategory;
  start: Date;
  end: Date | null;
  /** Local calendar day on the device that read it, YYYY-MM-DD. */
  day: string;
  timeZone: string;
  value: ImportValue;
};

export type StoredImport = ImportItemInput & {
  ownerId: number;
  source: ImportSource;
  deviceId: string;
  deviceName: string;
  importedAt: Date;
  /** Set on every upload that changed something. */
  changedAt: Date;
};

export type ImportView = Omit<StoredImport, "ownerId" | "start" | "end" | "importedAt" | "changedAt"> & {
  start: string;
  end: string | null;
  importedAt: string;
  changedAt: string;
};

const indexPromises = new Map<string, Promise<void>>();

async function importsCollection(): Promise<Collection<StoredImport>> {
  const db = await getMongoDb();
  const imports = db.collection<StoredImport>("imported_records");
  const key = db.databaseName;
  if (!indexPromises.has(key)) {
    indexPromises.set(
      key,
      Promise.all([
        imports.createIndex(
          { ownerId: 1, source: 1, deviceId: 1, externalId: 1 },
          { unique: true, name: "owner_source_device_external_unique" }
        ),
        imports.createIndex({ ownerId: 1, category: 1, day: 1 }, { name: "owner_category_day" }),
      ]).then(() => undefined)
    );
  }
  await indexPromises.get(key);
  return imports;
}

function toView(record: StoredImport): ImportView {
  return {
    source: record.source,
    deviceId: record.deviceId,
    deviceName: record.deviceName,
    externalId: record.externalId,
    category: record.category,
    start: record.start.toISOString(),
    end: record.end ? record.end.toISOString() : null,
    day: record.day,
    timeZone: record.timeZone,
    value: record.value,
    importedAt: record.importedAt.toISOString(),
    changedAt: record.changedAt.toISOString(),
  };
}

/**
 * Adds or updates one device's records. An identical record is left alone,
 * so re-importing reports it as unchanged. `replaceDays` lets a source say
 * "this is everything for these days": rows for those days that the upload
 * no longer contains (an app uninstalled, a calendar event deleted) go.
 */
export async function upsertImports(input: {
  ownerId: number;
  source: ImportSource;
  deviceId: string;
  deviceName: string;
  items: ImportItemInput[];
  replaceDays?: { category: ImportCategory; days: string[] };
  now?: Date;
}): Promise<{ inserted: number; updated: number; unchanged: number; removed: number }> {
  const imports = await importsCollection();
  const now = input.now ?? new Date();
  const base = { ownerId: input.ownerId, source: input.source, deviceId: input.deviceId };
  let inserted = 0;
  let updated = 0;

  if (input.items.length) {
    // Only rows whose content differs are touched, so `changedAt` means what
    // it says and "unchanged" can be reported honestly.
    const existing = await imports
      .find({ ...base, externalId: { $in: input.items.map(item => item.externalId) } })
      .toArray();
    const byId = new Map(existing.map(record => [record.externalId, record]));
    const operations: AnyBulkWriteOperation<StoredImport>[] = [];
    for (const item of input.items) {
      const prior = byId.get(item.externalId);
      const fields = {
        category: item.category,
        start: item.start,
        end: item.end,
        day: item.day,
        timeZone: item.timeZone,
        value: item.value,
        deviceName: input.deviceName,
      };
      if (prior && sameContent(prior, fields)) continue;
      if (prior) updated++;
      else inserted++;
      operations.push({
        updateOne: {
          filter: { ...base, externalId: item.externalId },
          update: { $set: { ...fields, changedAt: now }, $setOnInsert: { ...base, externalId: item.externalId, importedAt: now } },
          upsert: true,
        },
      });
    }
    if (operations.length) await imports.bulkWrite(operations, { ordered: false });
  }

  let removed = 0;
  if (input.replaceDays && input.replaceDays.days.length) {
    const keep = input.items.map(item => item.externalId);
    const result = await imports.deleteMany({
      ...base,
      category: input.replaceDays.category,
      day: { $in: input.replaceDays.days },
      externalId: { $nin: keep },
    });
    removed = result.deletedCount;
  }

  return { inserted, updated, unchanged: input.items.length - inserted - updated, removed };
}

function sameContent(prior: StoredImport, next: Omit<ImportItemInput, "externalId"> & { deviceName: string }): boolean {
  return (
    prior.category === next.category &&
    prior.start.getTime() === next.start.getTime() &&
    (prior.end?.getTime() ?? null) === (next.end?.getTime() ?? null) &&
    prior.day === next.day &&
    prior.timeZone === next.timeZone &&
    prior.deviceName === next.deviceName &&
    stableJson(prior.value) === stableJson(next.value)
  );
}

function stableJson(value: ImportValue): string {
  return JSON.stringify(Object.keys(value).sort().map(key => [key, value[key]]));
}

export async function listImports(
  ownerId: number,
  query: { category: ImportCategory; from: string; to: string; limit?: number }
): Promise<ImportView[]> {
  const imports = await importsCollection();
  const records = await imports
    .find({ ownerId, category: query.category, day: { $gte: query.from, $lte: query.to } })
    .sort({ day: 1, start: 1 })
    .limit(query.limit ?? 5000)
    .toArray();
  return records.map(toView);
}

export type ImportSourceSummary = {
  source: ImportSource;
  deviceId: string;
  deviceName: string;
  categories: ImportCategory[];
  records: number;
  firstDay: string;
  lastDay: string;
  lastChangedAt: string;
};

/** What has been imported, per source and device, for the integrations page. */
export async function importSummary(ownerId: number): Promise<ImportSourceSummary[]> {
  const imports = await importsCollection();
  const rows = await imports
    .aggregate<{
      _id: { source: ImportSource; deviceId: string };
      deviceName: string;
      categories: ImportCategory[];
      records: number;
      firstDay: string;
      lastDay: string;
      lastChangedAt: Date;
    }>([
      { $match: { ownerId } },
      {
        $group: {
          _id: { source: "$source", deviceId: "$deviceId" },
          deviceName: { $last: "$deviceName" },
          categories: { $addToSet: "$category" },
          records: { $sum: 1 },
          firstDay: { $min: "$day" },
          lastDay: { $max: "$day" },
          lastChangedAt: { $max: "$changedAt" },
        },
      },
      { $sort: { lastChangedAt: -1 } },
    ])
    .toArray();
  return rows.map(row => ({
    source: row._id.source,
    deviceId: row._id.deviceId,
    deviceName: row.deviceName,
    categories: [...row.categories].sort(),
    records: row.records,
    firstDay: row.firstDay,
    lastDay: row.lastDay,
    lastChangedAt: row.lastChangedAt.toISOString(),
  }));
}

/** Deletes imported records: one source on one device, one source everywhere, or by category. */
export async function deleteImports(
  ownerId: number,
  scope: { source: ImportSource; deviceId?: string; category?: ImportCategory }
): Promise<number> {
  const imports = await importsCollection();
  const filter: Record<string, unknown> = { ownerId, source: scope.source };
  if (scope.deviceId) filter.deviceId = scope.deviceId;
  if (scope.category) filter.category = scope.category;
  const result = await imports.deleteMany(filter);
  return result.deletedCount;
}

export async function purgeImportsForOwner(ownerId: number): Promise<void> {
  const imports = await importsCollection();
  await imports.deleteMany({ ownerId });
}
