/**
 * Web push on this device: whether it can work here, and turning it on/off.
 *
 * iPhone and iPad only allow it for a site added to the Home Screen and
 * opened from there (iOS 16.4+), and only after a tap, so `support()` says
 * which of those is missing rather than just "no".
 */

import { isNative } from "@/lib/native";

/** Set while this device has push on, so in-page reminders step aside. */
export const PUSH_DEVICE_KEY = "glory-personal-tracker:push-endpoint";
export const PUSH_CHANGED_EVENT = "tracker:push-changed";

export type PushSupport =
  | { ok: true }
  | { ok: false; reason: "native" | "ios-not-installed" | "ios-too-old" | "unsupported" | "insecure" };

export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch gives it away.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

export function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || window.matchMedia?.("(display-mode: standalone)").matches === true;
}

export function support(): PushSupport {
  if (isNative()) return { ok: false, reason: "native" };
  if (typeof window === "undefined" || !window.isSecureContext) return { ok: false, reason: "insecure" };
  const hasApis = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (isIos()) {
    if (!isInstalledApp()) return { ok: false, reason: "ios-not-installed" };
    if (!hasApis) return { ok: false, reason: "ios-too-old" };
    return { ok: true };
  }
  return hasApis ? { ok: true } : { ok: false, reason: "unsupported" };
}

export function readPushEndpoint(): string | null {
  try {
    return localStorage.getItem(PUSH_DEVICE_KEY);
  } catch {
    return null;
  }
}

/** True when this device receives reminders by push (so the page must not show them too). */
export function pushActiveHere(): boolean {
  return Boolean(readPushEndpoint());
}

function remember(endpoint: string | null) {
  try {
    if (endpoint) localStorage.setItem(PUSH_DEVICE_KEY, endpoint);
    else localStorage.removeItem(PUSH_DEVICE_KEY);
  } catch {
    // Private mode: push still works, the page may just show a duplicate.
  }
  window.dispatchEvent(new CustomEvent(PUSH_CHANGED_EVENT));
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  return (await navigator.serviceWorker.getRegistration()) ?? undefined;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export function base64UrlToBytes(value: string): Uint8Array {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export type SubscriptionJson = { endpoint: string; keys: { p256dh: string; auth: string } };

/**
 * Asks permission and subscribes. Must be called from a tap (iOS refuses
 * otherwise). Returns the subscription to send to the server.
 */
export async function subscribe(publicKey: string): Promise<SubscriptionJson> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "denied" : "dismissed");
  const reg = (await registration()) ?? (await navigator.serviceWorker.ready);
  const key = base64UrlToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another server key cannot be reused.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key as BufferSource });
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("incomplete");
  remember(json.endpoint);
  return { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
}

export async function unsubscribe(): Promise<string | null> {
  const sub = await currentSubscription();
  const endpoint = sub?.endpoint ?? readPushEndpoint();
  await sub?.unsubscribe().catch(() => undefined);
  remember(null);
  return endpoint;
}

/** Keeps the local flag honest if the browser dropped the subscription. */
export async function refreshPushFlag(): Promise<string | null> {
  if (!support().ok) {
    if (readPushEndpoint()) remember(null);
    return null;
  }
  const sub = await currentSubscription().catch(() => null);
  const endpoint = sub && Notification.permission === "granted" ? sub.endpoint : null;
  if (endpoint !== readPushEndpoint()) remember(endpoint);
  return endpoint;
}

function sameKey(existing: ArrayBuffer | null, wanted: Uint8Array): boolean {
  if (!existing) return false;
  const a = new Uint8Array(existing);
  return a.length === wanted.length && a.every((byte, i) => byte === wanted[i]);
}

/** A short name for this device in the server's list. */
export function deviceLabel(): string {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent;
  const device = /iPad/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Computer";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "browser";
  return `${device} · ${browser}${isInstalledApp() ? " (Home Screen)" : ""}`;
}
