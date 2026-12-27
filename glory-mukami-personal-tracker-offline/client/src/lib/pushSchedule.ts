/**
 * What the server should push, and when, for the next couple of weeks.
 *
 * A web app saved to an iPhone's Home Screen cannot schedule notifications
 * itself: Safari only shows ones the server pushes. So the device plans them
 * exactly as it does for the in-page and Android delivery (same planners,
 * same quiet hours, same "already logged today" rule) and hands the server a
 * list of exact moments. The server only keeps time; it never decides.
 *
 * Every occurrence has a stable key, so uploading the same plan twice, or
 * from two devices, changes nothing.
 */

import { dayKeyOf, type DayKey } from "@/lib/core/datetime";
import type { Preferences } from "@/lib/core/preferences";
import { plannedDatedNotifications, plannedPageReminders } from "@/lib/notificationPlan";
import { LOGGED_SCOPE, planDailyReminders } from "@/lib/reminders";
import type { AreaSettings, UpcomingItem } from "@/lib/eventReminders";
import type { ExtraSources } from "@/lib/extraReminders";
import type { ReminderKind } from "@/lib/core/notifications";

export type PushItem = {
  key: string;
  title: string;
  body: string;
  /** ISO instant. */
  at: string;
};

/** Two weeks: long enough to cover a quiet fortnight without opening the app. */
export const PUSH_HORIZON_DAYS = 14;
/** The server refuses more than this per upload; the soonest are kept. */
export const PUSH_MAX_ITEMS = 400;

export function buildPushSchedule({
  preferences,
  upcoming,
  sources,
  now = new Date(),
  days = PUSH_HORIZON_DAYS,
  isLoggedToday = () => false,
}: {
  preferences: Preferences;
  upcoming: { items: UpcomingItem[]; settings: AreaSettings | null };
  sources: ExtraSources;
  now?: Date;
  days?: number;
  /** Has this page been logged today? Today's check-in is skipped if so. */
  isLoggedToday?: (scope: string) => boolean;
}): PushItem[] {
  const items: PushItem[] = [];
  const end = now.getTime() + days * 86_400_000;
  const zone = preferences.timezone;

  // Daily check-ins: one occurrence per day, each day planned on its own so
  // a reminder that only applies on some days is only sent on those.
  if (preferences.notifications.enabled) {
    for (let d = 0; d <= days; d++) {
      const midday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, 12);
      const day: DayKey = safeDayKey(midday, zone);
      for (const daily of planDailyReminders(preferences, day)) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, daily.hour, daily.minute);
        if (at <= now || at.getTime() > end) continue;
        if (d === 0 && daily.kind) {
          const scope = LOGGED_SCOPE[daily.kind as ReminderKind];
          if (scope && isLoggedToday(scope)) continue;
        }
        items.push({ key: `daily:${daily.kind ?? daily.id}:${day}`, title: daily.title, body: daily.body, at: at.toISOString() });
      }
    }
  }

  // Dated notices (assignments, documents, reminders set for a time). All of
  // them, including the Notifications page's own reminders: when the app is
  // closed, nothing else will deliver those.
  for (const event of plannedDatedNotifications(upcoming, preferences, now, days)) {
    if (event.at <= now) continue;
    items.push({ key: `dated:${event.id}:${event.at.getTime()}`, title: event.title, body: event.body, at: event.at.toISOString() });
  }

  for (const reminder of plannedPageReminders(sources, preferences, now, days)) {
    if (reminder.at <= now) continue;
    items.push({ key: `page:${reminder.id}:${reminder.at.getTime()}`, title: reminder.title, body: reminder.body, at: reminder.at.toISOString() });
  }

  const seen = new Set<string>();
  return items
    .filter(item => (seen.has(item.key) ? false : (seen.add(item.key), true)))
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, PUSH_MAX_ITEMS);
}

function safeDayKey(instant: Date, zone: string | undefined): DayKey {
  try {
    return dayKeyOf(instant, zone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${instant.getFullYear()}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`;
  }
}

/** A cheap fingerprint, so an unchanged plan is not uploaded again. */
export function scheduleFingerprint(items: PushItem[]): string {
  let hash = 2166136261;
  const text = items.map(item => `${item.key}|${item.at}|${item.title}|${item.body}`).join("\n");
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${items.length}-${(hash >>> 0).toString(36)}`;
}
