/**
 * Keeping a page's local copy and the account's copy honest with each other.
 *
 * Each page saves its whole payload. The server numbers every save (version);
 * the device remembers which version its local copy is based on and whether
 * it holds changes the server has not accepted yet ("dirty"). From those two
 * facts the device can always tell the three cases apart:
 *
 *  - nothing unsaved here: take the server's copy;
 *  - unsaved changes here, server unchanged since: keep ours and upload it;
 *  - unsaved changes here, server changed too: a real conflict. The server's
 *    copy is shown and ours is kept as a backup, never silently dropped.
 */

export type PageSyncMeta = {
  /** The server version the local copy was based on, when known. */
  version?: number;
  /** Local changes the server has not accepted yet. */
  dirty: boolean;
  /** Fingerprint of the payload the server last accepted from or gave this device. */
  synced?: string;
};

export type HydrateDecision = "take-server" | "keep-local" | "conflict" | "stale-server";

export function syncMetaKey(localStorageKey: string) {
  return `${localStorageKey}:sync`;
}

export function conflictBackupKey(localStorageKey: string, at: number) {
  return `${localStorageKey}:conflict:${at}`;
}

export function readSyncMeta(storage: Pick<Storage, "getItem">, localStorageKey: string): PageSyncMeta {
  try {
    const raw = storage.getItem(syncMetaKey(localStorageKey));
    if (!raw) return { dirty: false };
    const parsed = JSON.parse(raw) as Partial<PageSyncMeta>;
    return {
      version: Number.isInteger(parsed.version) && (parsed.version as number) >= 0 ? parsed.version : undefined,
      dirty: parsed.dirty === true,
      synced: typeof parsed.synced === "string" ? parsed.synced : undefined,
    };
  } catch {
    return { dirty: false };
  }
}

export function writeSyncMeta(storage: Pick<Storage, "setItem">, localStorageKey: string, meta: PageSyncMeta) {
  try {
    storage.setItem(syncMetaKey(localStorageKey), JSON.stringify(meta));
  } catch {
    // Storage unavailable: behaves as before versions existed.
  }
}

/**
 * What to do when the server's copy arrives. A device with no record of its
 * base version (saved before this existed) but with unsaved changes is
 * treated as a conflict rather than guessed either way.
 */
export function decideHydration(meta: PageSyncMeta, serverVersion: number | undefined, serverHasCopy: boolean): HydrateDecision {
  // A cached copy older than one this device already saved or received.
  if (serverHasCopy && meta.version !== undefined && serverVersion !== undefined && serverVersion < meta.version) {
    return "stale-server";
  }
  if (!meta.dirty) return "take-server";
  if (!serverHasCopy) return "keep-local";
  if (meta.version !== undefined && meta.version === (serverVersion ?? 0)) return "keep-local";
  return "conflict";
}

/** A short fingerprint of a payload's JSON (FNV-1a), to tell "changed since
 * the server accepted it" without keeping a second copy. */
export function payloadFingerprint(json: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < json.length; i += 1) {
    hash ^= json.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${json.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}
