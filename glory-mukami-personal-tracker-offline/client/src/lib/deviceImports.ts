/**
 * The device side of imported records (screen time, the phone's calendar,
 * Health Connect).
 *
 * Offline first, like the rest of the journal:
 *  - what this device reads is cached here at once, so it shows with no
 *    connection;
 *  - each upload waits in a queue that survives restarts and is retried when
 *    the connection returns; a newer read of the same days replaces an older
 *    queued one instead of sending both;
 *  - records other devices imported arrive from the server and are cached
 *    too, so a browser shows the phone's screen time offline.
 *
 * Whether a source is connected (and paused) is a per-device choice: granting
 * screen time on the phone says nothing about the tablet.
 */

export type ImportSource = "android-usage" | "android-calendar" | "health-connect";
export type ImportCategory =
  | "screen-time"
  | "calendar-event"
  | "steps"
  | "distance"
  | "active-energy"
  | "exercise"
  | "sleep"
  | "heart-rate"
  | "resting-heart-rate"
  | "blood-pressure";

export type ImportValue = Record<string, string | number | boolean | null>;

export type ImportItem = {
  externalId: string;
  category: ImportCategory;
  /** ISO instants. */
  start: string;
  end: string | null;
  day: string;
  timeZone: string;
  value: ImportValue;
};

export type ImportedRecord = ImportItem & {
  source: ImportSource;
  deviceId: string;
  deviceName: string;
};

export type ImportBatch = {
  id: string;
  source: ImportSource;
  deviceId: string;
  deviceName: string;
  items: ImportItem[];
  /** "This is everything for these days": the server drops rows the batch no longer has. */
  replaceDays?: { category: ImportCategory; days: string[] };
  queuedAt: number;
  attempts: number;
};

export type SourceSetting = {
  connected: boolean;
  paused: boolean;
  connectedAt?: string;
  lastReadAt?: string;
  lastUploadedAt?: string;
  /** The last read's problem (access off, a read cut short). Only a read sets or clears it. */
  lastError?: string;
  /** The last upload's problem. Only the uploader sets or clears it, so it never hides a read warning. */
  uploadError?: string;
  /** Health Connect: which categories the person chose to bring in. */
  categories?: ImportCategory[];
  /** Device calendar: which calendars are connected. */
  calendars?: string[];
};

export const IMPORTS_CHANGED_EVENT = "tracker:imports-changed";
const PREFIX = "glory-personal-tracker";
const UPLOAD_CHUNK = 500;
/** The server accepts up to 62 "complete" days per upload; stay under it. */
const REPLACE_DAYS_CHUNK = 60;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const defaultStore = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

const cacheKey = (owner: string, category: ImportCategory) => `${PREFIX}:imports:${owner}:${category}`;
const queueKey = (owner: string) => `${PREFIX}:imports-queue:${owner}`;
const settingKey = (owner: string, source: ImportSource) => `${PREFIX}:import-source:${owner}:${source}`;

function readJson<T>(store: Store | null, key: string, fallback: T): T {
  if (!store) return fallback;
  try {
    const raw = store.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(store: Store | null, key: string, value: unknown) {
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full: the server copy and the next read still have it.
  }
}

function announce(detail: unknown) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(IMPORTS_CHANGED_EVENT, { detail }));
}

export const recordKey = (record: Pick<ImportedRecord, "source" | "deviceId" | "externalId">) =>
  `${record.source}|${record.deviceId}|${record.externalId}`;

/**
 * Merges incoming records into a list, one per (source, device, external id).
 * With `replace`, that device's rows for those days that are not in
 * `incoming` are dropped, mirroring what the server does.
 */
export function mergeRecords(
  existing: ImportedRecord[],
  incoming: ImportedRecord[],
  replace?: { source: ImportSource; deviceId: string; category: ImportCategory; days: string[] }
): ImportedRecord[] {
  const days = new Set(replace?.days ?? []);
  const kept = replace
    ? existing.filter(
        record =>
          !(
            record.source === replace.source &&
            record.deviceId === replace.deviceId &&
            record.category === replace.category &&
            days.has(record.day)
          )
      )
    : existing;
  const byKey = new Map(kept.map(record => [recordKey(record), record]));
  for (const record of incoming) byKey.set(recordKey(record), record);
  return Array.from(byKey.values()).sort((a, b) => (a.day === b.day ? a.start.localeCompare(b.start) : a.day.localeCompare(b.day)));
}

export function readCache(owner: string, category: ImportCategory, store = defaultStore()): ImportedRecord[] {
  return readJson<ImportedRecord[]>(store, cacheKey(owner, category), []);
}

export function writeCache(owner: string, category: ImportCategory, records: ImportedRecord[], store = defaultStore()) {
  writeJson(store, cacheKey(owner, category), records);
  announce({ category });
}

/** Records this device just read: cached now, uploaded when possible. */
export function recordLocalImport(
  owner: string,
  batch: Omit<ImportBatch, "id" | "queuedAt" | "attempts">,
  options: { queue: boolean; store?: Store | null; now?: number } = { queue: true }
) {
  const store = options.store === undefined ? defaultStore() : options.store;
  const byCategory = new Map<ImportCategory, ImportedRecord[]>();
  for (const item of batch.items) {
    const list = byCategory.get(item.category) ?? [];
    list.push({ ...item, source: batch.source, deviceId: batch.deviceId, deviceName: batch.deviceName });
    byCategory.set(item.category, list);
  }
  if (batch.replaceDays && !byCategory.has(batch.replaceDays.category)) byCategory.set(batch.replaceDays.category, []);
  for (const [category, incoming] of Array.from(byCategory.entries())) {
    const replace =
      batch.replaceDays && batch.replaceDays.category === category
        ? { source: batch.source, deviceId: batch.deviceId, category, days: batch.replaceDays.days }
        : undefined;
    writeJson(store, cacheKey(owner, category), mergeRecords(readCache(owner, category, store), incoming, replace));
  }
  if (options.queue) enqueue(owner, batch, store, options.now);
  announce({ source: batch.source });
}

/**
 * Splits a big read so each upload stays under the server's limits (items,
 * and days named complete). Splits
 * fall between whole days, and each chunk names only its own days as
 * complete, so one chunk can never delete rows another chunk carries.
 */
export function chunkBatch(batch: Omit<ImportBatch, "id" | "queuedAt" | "attempts">): Omit<ImportBatch, "id" | "queuedAt" | "attempts">[] {
  if (batch.items.length <= UPLOAD_CHUNK && (batch.replaceDays?.days.length ?? 0) <= REPLACE_DAYS_CHUNK) return [batch];
  const byDay = new Map<string, ImportItem[]>();
  for (const item of batch.items) byDay.set(item.day, [...(byDay.get(item.day) ?? []), item]);
  const replaced = new Set(batch.replaceDays?.days ?? []);
  const chunks: Omit<ImportBatch, "id" | "queuedAt" | "attempts">[] = [];
  let items: ImportItem[] = [];
  let days: string[] = [];
  const close = () => {
    if (!items.length && !days.length) return;
    chunks.push({
      ...batch,
      items,
      replaceDays: batch.replaceDays ? { category: batch.replaceDays.category, days: days.filter(day => replaced.has(day)) } : undefined,
    });
    items = [];
    days = [];
  };
  for (const day of Array.from(byDay.keys()).sort()) {
    const dayItems = byDay.get(day)!;
    if ((items.length && items.length + dayItems.length > UPLOAD_CHUNK) || days.length >= REPLACE_DAYS_CHUNK) close();
    // A single day bigger than a chunk is sent in parts without replacing.
    for (let i = 0; i < dayItems.length; i += UPLOAD_CHUNK) {
      items.push(...dayItems.slice(i, i + UPLOAD_CHUNK));
      if (dayItems.length <= UPLOAD_CHUNK) days.push(day);
      if (items.length >= UPLOAD_CHUNK) close();
    }
  }
  close();
  // Days named complete but with no rows at all still need clearing.
  const covered = new Set(batch.items.map(item => item.day));
  const empty = Array.from(replaced).filter(day => !covered.has(day));
  if (batch.replaceDays)
    for (let i = 0; i < empty.length; i += REPLACE_DAYS_CHUNK)
      chunks.push({ ...batch, items: [], replaceDays: { category: batch.replaceDays.category, days: empty.slice(i, i + REPLACE_DAYS_CHUNK) } });
  return chunks;
}

const sameDays = (a?: string[], b?: string[]) => !!a && !!b && a.length === b.length && a.every((day, i) => day === b[i]);

export function enqueue(owner: string, batch: Omit<ImportBatch, "id" | "queuedAt" | "attempts">, store = defaultStore(), now = Date.now()) {
  const queue = pendingBatches(owner, store).filter(
    pending =>
      // A newer full read of the same days supersedes the older one.
      !(
        pending.source === batch.source &&
        pending.deviceId === batch.deviceId &&
        pending.replaceDays &&
        batch.replaceDays &&
        pending.replaceDays.category === batch.replaceDays.category &&
        sameDays(pending.replaceDays.days, batch.replaceDays.days)
      )
  );
  queue.push({ ...batch, id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, queuedAt: now, attempts: 0 });
  writeJson(store, queueKey(owner), queue);
}

export function pendingBatches(owner: string, store = defaultStore()): ImportBatch[] {
  return readJson<ImportBatch[]>(store, queueKey(owner), []);
}

/**
 * Sends what is queued, oldest first. Stops at the first failure (usually no
 * connection) so order is kept; that batch is retried next time.
 */
export async function flushQueue(
  owner: string,
  send: (batch: ImportBatch) => Promise<unknown>,
  store = defaultStore()
): Promise<{ sent: number; failed: boolean; error?: string }> {
  let sent = 0;
  for (const batch of pendingBatches(owner, store)) {
    try {
      for (const chunk of chunkBatch(batch)) await send({ ...batch, ...chunk });
      sent++;
      writeJson(store, queueKey(owner), pendingBatches(owner, store).filter(pending => pending.id !== batch.id));
    } catch (error) {
      writeJson(
        store,
        queueKey(owner),
        pendingBatches(owner, store).map(pending => (pending.id === batch.id ? { ...pending, attempts: pending.attempts + 1 } : pending))
      );
      return { sent, failed: true, error: error instanceof Error ? error.message : String(error) };
    }
  }
  return { sent, failed: false };
}

/**
 * The server's records for a range become the cache for that range. Records
 * outside it are kept, and anything still waiting to upload is laid over the
 * top so it does not vanish before it lands.
 */
export function applyServerRecords(
  owner: string,
  category: ImportCategory,
  range: { from: string; to: string },
  server: ImportedRecord[],
  store = defaultStore()
): ImportedRecord[] {
  const outside = readCache(owner, category, store).filter(record => record.day < range.from || record.day > range.to);
  let merged = mergeRecords(outside, server);
  for (const batch of pendingBatches(owner, store)) {
    const incoming = batch.items
      .filter(item => item.category === category)
      .map(item => ({ ...item, source: batch.source, deviceId: batch.deviceId, deviceName: batch.deviceName }));
    const replace =
      batch.replaceDays?.category === category
        ? { source: batch.source, deviceId: batch.deviceId, category, days: batch.replaceDays.days }
        : undefined;
    merged = mergeRecords(merged, incoming, replace);
  }
  writeCache(owner, category, merged, store);
  return merged;
}

/** Drops one device's records for a source from the cache (after disconnecting). */
export function forgetLocal(owner: string, source: ImportSource, deviceId: string, categories: ImportCategory[], store = defaultStore()) {
  for (const category of categories) {
    writeJson(
      store,
      cacheKey(owner, category),
      readCache(owner, category, store).filter(record => !(record.source === source && record.deviceId === deviceId))
    );
  }
  writeJson(
    store,
    queueKey(owner),
    pendingBatches(owner, store).filter(batch => !(batch.source === source && batch.deviceId === deviceId))
  );
  announce({ source });
}

export function readSourceSetting(owner: string, source: ImportSource, store = defaultStore()): SourceSetting {
  return readJson<SourceSetting>(store, settingKey(owner, source), { connected: false, paused: false });
}

export function writeSourceSetting(owner: string, source: ImportSource, setting: SourceSetting, store = defaultStore()) {
  writeJson(store, settingKey(owner, source), setting);
  announce({ source });
}
