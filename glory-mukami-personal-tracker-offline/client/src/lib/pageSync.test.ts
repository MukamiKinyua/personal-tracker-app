import { describe, expect, it } from "vitest";
import { conflictBackupKey, decideHydration, payloadFingerprint, readSyncMeta, syncMetaKey, writeSyncMeta } from "./pageSync";

const memory = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map };
};

describe("page sync decisions", () => {
  it("takes the server copy when nothing here is unsaved", () => {
    expect(decideHydration({ dirty: false, version: 3 }, 5, true)).toBe("take-server");
    expect(decideHydration({ dirty: false }, 0, true)).toBe("take-server");
  });
  it("keeps offline changes when the server copy has not moved since", () => {
    expect(decideHydration({ dirty: true, version: 4 }, 4, true)).toBe("keep-local");
    expect(decideHydration({ dirty: true, version: 0 }, undefined, true)).toBe("keep-local");
  });
  it("keeps offline changes when the server has no copy at all", () => {
    expect(decideHydration({ dirty: true }, undefined, false)).toBe("keep-local");
  });
  it("calls it a conflict when both sides changed, or the base is unknown", () => {
    expect(decideHydration({ dirty: true, version: 4 }, 6, true)).toBe("conflict");
    expect(decideHydration({ dirty: true }, 2, true)).toBe("conflict");
  });
  it("ignores a cached server copy older than one this device already has", () => {
    expect(decideHydration({ dirty: false, version: 7 }, 6, true)).toBe("stale-server");
    expect(decideHydration({ dirty: true, version: 7 }, 6, true)).toBe("stale-server");
  });
});

describe("sync bookkeeping", () => {
  it("round-trips meta and survives corrupt or missing values", () => {
    const store = memory();
    expect(readSyncMeta(store, "k")).toEqual({ dirty: false });
    writeSyncMeta(store, "k", { version: 3, dirty: true, synced: "x" });
    expect(readSyncMeta(store, "k")).toEqual({ version: 3, dirty: true, synced: "x" });
    store.setItem(syncMetaKey("k"), "{not json");
    expect(readSyncMeta(store, "k")).toEqual({ dirty: false });
    store.setItem(syncMetaKey("k"), JSON.stringify({ version: -1, dirty: "yes" }));
    expect(readSyncMeta(store, "k")).toEqual({ dirty: false, version: undefined, synced: undefined });
  });
  it("fingerprints are stable, and differ for different payloads", () => {
    const a = JSON.stringify({ entries: [{ id: 1, amount: 5 }] });
    expect(payloadFingerprint(a)).toBe(payloadFingerprint(a));
    expect(payloadFingerprint(a)).not.toBe(payloadFingerprint(JSON.stringify({ entries: [{ id: 1, amount: 6 }] })));
    expect(payloadFingerprint("")).toMatch(/^0-/);
  });
  it("keeps backups under the page's own prefix, so export and erase include them", () => {
    expect(conflictBackupKey("glory-personal-tracker:finances:7", 123)).toBe("glory-personal-tracker:finances:7:conflict:123");
  });
});
