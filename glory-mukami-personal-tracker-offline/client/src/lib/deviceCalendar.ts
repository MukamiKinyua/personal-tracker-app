/**
 * The phone's own calendars (android/.../DeviceCalendarPlugin.java), read
 * only. Only the Android app has them; everywhere else these say "not
 * available" rather than pretending. A website cannot read a phone's
 * calendar, and on an iPhone that needs a native app (EventKit).
 *
 * What is read becomes imported records (deviceImports.ts): one per
 * occurrence, so a weekly class is one row per week, each with its own id.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { ImportItem } from "./deviceImports";

/** state "denied": Android will not ask again; only the app's settings page can allow it. */
export type CalendarStatus = { available: boolean; granted: boolean; state?: "granted" | "denied" | "prompt" | "prompt-with-rationale" };
export type PhoneCalendar = {
  id: string;
  name: string;
  account: string;
  accountType: string;
  color: string;
  visible: boolean;
  primary: boolean;
};
export type PhoneEvent = {
  eventId: string;
  /** Milliseconds. For an all-day event, midnight UTC of its first day. */
  begin: number;
  end: number;
  title: string;
  location: string;
  allDay: boolean;
  calendarId: string;
  calendarName: string;
  color: string;
  eventTimeZone: string;
};
export type CalendarRead = { events: PhoneEvent[]; from: number; to: number; timeZone: string; truncated: boolean };

type DeviceCalendarPlugin = {
  status(): Promise<CalendarStatus>;
  requestAccess(): Promise<CalendarStatus>;
  openSettings(): Promise<void>;
  calendars(): Promise<{ calendars: PhoneCalendar[] }>;
  query(options: { from: number; to: number; calendarIds: string[] }): Promise<CalendarRead>;
};

const DeviceCalendar = registerPlugin<DeviceCalendarPlugin>("DeviceCalendar");

/** Days read on each side of today: recent past for the record, the season ahead for planning. */
export const CALENDAR_DAYS_BACK = 30;
export const CALENDAR_DAYS_AHEAD = 120;

export function phoneCalendarSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function calendarStatus(): Promise<CalendarStatus> {
  if (!phoneCalendarSupported()) return { available: false, granted: false };
  try {
    return await DeviceCalendar.status();
  } catch {
    // An older install without the plugin.
    return { available: false, granted: false };
  }
}

export async function requestCalendarAccess(): Promise<CalendarStatus> {
  return DeviceCalendar.requestAccess();
}

export async function openAppSettings(): Promise<void> {
  await DeviceCalendar.openSettings();
}

export async function listPhoneCalendars(): Promise<PhoneCalendar[]> {
  return (await DeviceCalendar.calendars()).calendars;
}

/** The stretch each read covers, from local midnight to local midnight. */
export function calendarWindow(now = new Date()) {
  return {
    from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - CALENDAR_DAYS_BACK).getTime(),
    to: new Date(now.getFullYear(), now.getMonth(), now.getDate() + CALENDAR_DAYS_AHEAD + 1).getTime(),
  };
}

/** No calendars chosen reads nothing (the plugin would take an empty list as "all"). */
export async function readPhoneCalendar(calendarIds: string[], now = new Date()): Promise<CalendarRead> {
  const window = calendarWindow(now);
  if (!calendarIds.length) return { events: [], ...window, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, truncated: false };
  return DeviceCalendar.query({ ...window, calendarIds });
}

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Every day from `from` to `to`, both included (YYYY-MM-DD). */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const at = new Date(`${from}T12:00:00Z`);
  for (let day = from; day <= to; day = at.toISOString().slice(0, 10)) {
    out.push(day);
    at.setUTCDate(at.getUTCDate() + 1);
  }
  return out;
}

/**
 * Phone events as import items, plus every day the read covered, so the
 * server can drop an event that was deleted or moved off those days.
 *
 * Days are the phone's local days. An all-day event is stored by Android at
 * midnight UTC, so its days are read in UTC; its end is exclusive.
 */
export function calendarToImportItems(read: CalendarRead): { items: ImportItem[]; days: string[] } {
  const items: ImportItem[] = read.events.map(event => {
    const day = event.allDay ? utcDay(event.begin) : localDay(event.begin);
    const lastMs = Math.max(event.begin, event.end - 1);
    const endDay = event.allDay ? utcDay(lastMs) : localDay(lastMs);
    return {
      externalId: `${event.eventId}:${event.begin}`,
      category: "calendar-event",
      start: new Date(event.begin).toISOString(),
      end: new Date(event.end).toISOString(),
      day,
      timeZone: read.timeZone,
      value: {
        title: event.title || "Busy",
        location: event.location || null,
        allDay: event.allDay,
        startTime: event.allDay ? null : clock(event.begin),
        endTime: event.allDay ? null : clock(event.end),
        endDay,
        calendarId: event.calendarId,
        calendarName: event.calendarName || null,
        color: event.color || null,
      },
    };
  });
  // When the list was cut short, claim only the days it reached, so events past the cut are not deleted.
  const lastDay = read.truncated && items.length ? items[items.length - 1].day : localDay(read.to - 1);
  return { items, days: daysBetween(localDay(read.from), lastDay) };
}
