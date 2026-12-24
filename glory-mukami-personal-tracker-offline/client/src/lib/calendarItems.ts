/**
 * The journal's dated items, as the Google Calendar sync sends them.
 *
 * Built from the same published list the notifications and home-screen
 * widgets use (lib/upcoming.ts), so the calendar never knows about anything
 * those don't. Titles follow the Reminder Preview choice: only "Show
 * everything" (and private mode off) puts the real title in Google; any
 * other choice sends just what kind of item it is.
 */

import type { PreviewMode, UpcomingItem } from "./eventReminders";

export type CalendarSyncItem = {
  key: string;
  title: string;
  date: string;
  atMs?: number;
  timeZone: string;
};

const NOUN: Record<UpcomingItem["source"], string> = {
  assignment: "Assignment due",
  document: "Document renewal",
  reminder: "Reminder",
};

export function calendarItemsFrom({
  items,
  previewMode,
  privateMode,
  timeZone,
}: {
  items: UpcomingItem[];
  previewMode: PreviewMode | null | undefined;
  privateMode: boolean;
  timeZone: string;
}): CalendarSyncItem[] {
  const showTitles = !privateMode && (previewMode ?? "Show everything") === "Show everything";
  return items
    .filter(item => Boolean(item.date) || typeof item.atMs === "number")
    .map(item => {
      const title = item.title.trim();
      const label = showTitles && title ? title : NOUN[item.source];
      return {
        key: `${item.source}:${item.id}`,
        title: item.source === "assignment" && showTitles && title ? `Due: ${title}` : label,
        date: item.date,
        ...(typeof item.atMs === "number" ? { atMs: item.atMs } : {}),
        timeZone,
      };
    });
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
