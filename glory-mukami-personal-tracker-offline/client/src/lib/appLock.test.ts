import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkPin, readLock, removePin, setLockDelay, setPin, validPin, LOCK_CHANGED_EVENT } from "./appLock";

// A small in-memory window: localStorage plus events, which is all the lock uses.
function fakeWindow() {
  const store = new Map<string, string>();
  const target = new EventTarget();
  return Object.assign(target, {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    },
    store,
  });
}

let win: ReturnType<typeof fakeWindow>;
beforeEach(() => {
  win = fakeWindow();
  vi.stubGlobal("window", win);
});
afterEach(() => vi.unstubAllGlobals());

describe("validPin", () => {
  it("accepts 4 to 8 digits only", () => {
    expect(validPin("1234")).toBe(true);
    expect(validPin("12345678")).toBe(true);
    expect(validPin("123")).toBe(false);
    expect(validPin("123456789")).toBe(false);
    expect(validPin("12a4")).toBe(false);
    expect(validPin(" 1234")).toBe(false);
    expect(validPin("")).toBe(false);
  });
});

describe("PIN storage", () => {
  it("never stores the PIN itself, and checks right and wrong PINs", async () => {
    await setPin("4821", 5);
    const saved = [...win.store.values()].join("");
    expect(saved).not.toContain("4821");
    const lock = readLock();
    expect(lock?.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(lock?.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await checkPin("4821")).toBe(true);
    expect(await checkPin("4822")).toBe(false);
    expect(await checkPin("")).toBe(false);
    // Four deliberately slow key derivations: ~4.5 s alone, more under a
    // full parallel run, so the default 5 s limit made this flaky.
  }, 20_000);

  it("uses a fresh salt each time, so the same PIN hashes differently", async () => {
    await setPin("1111", 1);
    const first = readLock();
    await setPin("1111", 1);
    const second = readLock();
    expect(first?.salt).not.toBe(second?.salt);
    expect(first?.hash).not.toBe(second?.hash);
  });

  it("changes the delay without touching the PIN", async () => {
    await setPin("2468", 1);
    const before = readLock();
    setLockDelay(15);
    expect(readLock()).toEqual({ ...before, afterMinutes: 15 });
    expect(await checkPin("2468")).toBe(true);
  });

  it("does nothing when changing the delay with no lock set", () => {
    setLockDelay(15);
    expect(readLock()).toBeNull();
  });

  it("removing the PIN unlocks, and no PIN ever matches with no lock", async () => {
    await setPin("2468", 1);
    removePin();
    expect(readLock()).toBeNull();
    expect(await checkPin("2468")).toBe(false);
  });

  it("tells the app when the lock changes", async () => {
    const heard = vi.fn();
    win.addEventListener(LOCK_CHANGED_EVENT, heard);
    await setPin("1357", 1);
    setLockDelay(2);
    removePin();
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("treats damaged or partial saved settings as no lock", () => {
    win.localStorage.setItem("glory-personal-tracker-device:app-lock", "{not json");
    expect(readLock()).toBeNull();
    win.localStorage.setItem("glory-personal-tracker-device:app-lock", JSON.stringify({ salt: "ab" }));
    expect(readLock()).toBeNull();
  });
});
