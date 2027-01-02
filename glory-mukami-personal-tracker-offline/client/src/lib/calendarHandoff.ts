/**
 * "Add this to the calendar" from anywhere (search, quick-add): the request is
 * parked for the Calendar page, which opens its own event form with it. The
 * page then saves the event exactly as if it had been typed there, so it syncs
 * to the account like any page instead of being written behind its back.
 *
 * The page turn mounts the Calendar more than once (ghost copies, then the
 * settled page), so reading a request does not remove it: the form clears it
 * when it is saved or cancelled, and a request older than a minute is stale,
 * so a reload later never reopens an old form.
 */
import { openView } from "./openView";

const KEY = "glory-personal-tracker:calendar-new-event";
export const CALENDAR_NEW_EVENT = "tracker-calendar-new-event";
export const REQUEST_TTL_MS = 60_000;

export type NewEventRequest = { title?: string; date?: string; start?: string };

export function requestNewEvent(request: NewEventRequest = {}, now = Date.now()) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...request, at: now }));
  } catch {
    // Without session storage the Calendar still opens; the form starts blank.
  }
  openView("calendar");
  window.dispatchEvent(new Event(CALENDAR_NEW_EVENT));
}

/** The waiting request, if one is fresh; it stays until clearNewEventRequest(). */
export function peekNewEventRequest(now = Date.now()): NewEventRequest | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NewEventRequest & { at?: number };
    if (!parsed || typeof parsed !== "object" || typeof parsed.at !== "number" || now - parsed.at > REQUEST_TTL_MS) {
      window.sessionStorage.removeItem(KEY);
      return null;
    }
    const { at: _at, ...request } = parsed;
    return request;
  } catch {
    return null;
  }
}

export function clearNewEventRequest() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
