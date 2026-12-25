/**
 * The pages opened most recently on this device, newest first, for search's
 * "Recent" list. A display preference, not journal data: it stays on the
 * device (under the app prefix, so "erase this device" clears it).
 */
const KEY = "glory-personal-tracker:recent-views";
const SKIP = new Set(["cover", "overview", "contents", "dashboard"]);
export const RECENT_LIMIT = 6;

export function readRecentViews(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string").slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

/** Moves `view` to the front; the cover and dashboards are not "pages visited". */
export function nextRecentViews(current: string[], view: string): string[] {
  if (SKIP.has(view)) return current;
  return [view, ...current.filter(v => v !== view)].slice(0, RECENT_LIMIT);
}

export function rememberView(view: string) {
  try {
    const next = nextRecentViews(readRecentViews(), view);
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: search simply shows no recent pages.
  }
}
