import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isRecordStoreKey, migrateFromLocalStorage, type JournalStore, type StorageKind } from "./storage";

function fakeLocalStorage() {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

function fakeStore(kind: StorageKind = "indexeddb", seed: Record<string, unknown> = {}): JournalStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>(Object.entries(seed));
  return {
    kind,
    data,
    get: async <T,>(k: string) => data.get(k) as T | undefined,
    set: async (k, v) => void data.set(k, v),
    delete: async k => void data.delete(k),
    keys: async () => Array.from(data.keys()),
    clear: async () => data.clear(),
  };
}

const P = "glory-personal-tracker:";
let ls: ReturnType<typeof fakeLocalStorage>;

beforeEach(() => {
  ls = fakeLocalStorage();
  (globalThis as { window?: unknown }).window = { localStorage: ls };
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("migrateFromLocalStorage", () => {
  it("moves only the record store's keys and leaves page workspaces in place", async () => {
    ls.setItem(`${P}records:guest`, JSON.stringify({ a: 1 }));
    ls.setItem(`${P}habits:guest`, JSON.stringify({ habits: [1] }));
    const store = fakeStore();
    await migrateFromLocalStorage(store);
    expect(store.data.get("records:guest")).toEqual({ a: 1 });
    expect(ls.getItem(`${P}records:guest`)).toBeNull();
    expect(ls.getItem(`${P}habits:guest`)).toBe(JSON.stringify({ habits: [1] }));
    expect(store.data.has("habits:guest")).toBe(false);
  });

  it("puts back page workspaces an earlier version moved into the store", async () => {
    const store = fakeStore("indexeddb", { "courses:guest": { courses: [1] }, "records:guest": { r: 1 }, timers: {} });
    await migrateFromLocalStorage(store);
    expect(ls.getItem(`${P}courses:guest`)).toBe(JSON.stringify({ courses: [1] }));
    expect(store.data.has("courses:guest")).toBe(false);
    expect(store.data.get("records:guest")).toEqual({ r: 1 });
    expect(store.data.has("timers")).toBe(true);
  });

  it("never overwrites a newer localStorage copy when restoring", async () => {
    ls.setItem(`${P}courses:guest`, JSON.stringify({ courses: ["new"] }));
    const store = fakeStore("indexeddb", { "courses:guest": { courses: ["old"] } });
    await migrateFromLocalStorage(store);
    expect(ls.getItem(`${P}courses:guest`)).toBe(JSON.stringify({ courses: ["new"] }));
  });

  it("does nothing when the store is the localStorage fallback itself", async () => {
    ls.setItem(`${P}records:guest`, JSON.stringify({ a: 1 }));
    await migrateFromLocalStorage(fakeStore("localstorage"));
    expect(ls.getItem(`${P}records:guest`)).toBe(JSON.stringify({ a: 1 }));
  });

  it("recognises the store's own keys", () => {
    expect(["records:x", "preferences:x", "sync:x", "device", "timers"].every(isRecordStoreKey)).toBe(true);
    expect(["habits:x", "courses:guest", "journal-shell:guest"].some(isRecordStoreKey)).toBe(false);
  });
});
