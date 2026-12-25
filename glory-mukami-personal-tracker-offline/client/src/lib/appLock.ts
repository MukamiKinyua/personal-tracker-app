/**
 * An optional PIN screen for this device.
 *
 * Honest about what it is: it covers the journal so someone picking up the
 * phone or laptop can't read it at a glance. It does not encrypt anything —
 * the data on the device is as readable to software as before. Kept on this
 * device only and never synced, so a PIN set on one phone doesn't lock another.
 */

const KEY = "glory-personal-tracker-device:app-lock";
export const LOCK_EVENT = "tracker-lock-now";
export const LOCK_CHANGED_EVENT = "tracker-lock-changed";

export type LockSettings = { salt: string; hash: string; afterMinutes: number };

export function readLock(): LockSettings | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as LockSettings) : null;
    return parsed && parsed.hash && parsed.salt ? parsed : null;
  } catch {
    return null;
  }
}

async function digest(pin: string, salt: string) {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  // Many rounds so a copied hash is slow to guess from; four to eight
  // digits is still a small space, which is why the UI never calls it encryption.
  let buf: ArrayBuffer = await crypto.subtle.digest("SHA-256", data);
  for (let i = 0; i < 5000; i += 1) buf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}

export function validPin(pin: string) {
  return /^\d{4,8}$/.test(pin);
}

export async function setPin(pin: string, afterMinutes: number) {
  const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  const settings: LockSettings = { salt, hash: await digest(pin, salt), afterMinutes };
  window.localStorage.setItem(KEY, JSON.stringify(settings));
  window.dispatchEvent(new Event(LOCK_CHANGED_EVENT));
}

export function setLockDelay(afterMinutes: number) {
  const current = readLock();
  if (!current) return;
  window.localStorage.setItem(KEY, JSON.stringify({ ...current, afterMinutes }));
  window.dispatchEvent(new Event(LOCK_CHANGED_EVENT));
}

export function removePin() {
  window.localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(LOCK_CHANGED_EVENT));
}

export async function checkPin(pin: string) {
  const current = readLock();
  return !!current && (await digest(pin, current.salt)) === current.hash;
}

/** Cover the journal straight away (the "hide now" button). */
export function lockNow() {
  window.dispatchEvent(new Event(LOCK_EVENT));
}
