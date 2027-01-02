/**
 * Everything the app will notify about, in one list.
 *
 * Three planners already decide what to send: the daily check-ins
 * (`planDailyReminders`), dated items pages publish such as assignments and
 * documents (`planEventNotifications`), and reminders set on pages such as
 * habit cues, birthdays and calendar events (`planExtraReminders`). This
 * combines them with the same filters the delivery code applies, so the list
 * a person sees is the list that is actually scheduled. Nothing here sends.
 */

import type { DayKey } from "@/lib/core/datetime";
import type { Preferences } from "@/lib/core/preferences";
import { planDailyReminders } from "@/lib/reminders";
import { planEventNotifications, type AreaSettings, type PlannedEvent, type UpcomingItem } from "@/lib/eventReminders";
import { inQuietHours, planExtraReminders, type ExtraReminder, type ExtraSources } from "@/lib/extraReminders";

export type NotificationSource = "daily" | "dated" | "page";

export type PlannedItem = {
  id: number;
  title: string;
  body: string;
  at: Date;
  source: NotificationSource;
  /** Daily check-ins repeat; the list shows the next one only. */
  repeatsDaily?: boolean;
  /** Which kind of page reminder this is, when it is one. */
  kind?: ExtraReminder["kind"];
};

export function wallClock(now = new Date()): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** Dated items (assignments, documents, set reminders), with the device's quiet hours applied. */
export function plannedDatedNotifications(
  upcoming: { items: UpcomingItem[]; settings: AreaSettings | null },
  preferences: Preferences,
  now: Date,
  horizonDays?: number
): PlannedEvent[] {
  // No early return for the master switch: reminders a person set for an
  // exact time ignore it on purpose, and the planner handles the rest.
  if (!upcoming.settings) return [];
  return planEventNotifications({
    items: upcoming.items,
    now,
    horizonDays,
    settings: {
      ...upcoming.settings,
      notificationsEnabled: preferences.notifications.enabled,
      quietHoursStart: preferences.notifications.quietHoursStart,
      quietHoursEnd: preferences.notifications.quietHoursEnd,
    },
  });
}

/** Page reminders with quiet hours applied, as delivery does. */
export function plannedPageReminders(
  sources: ExtraSources,
  preferences: Preferences,
  now: Date,
  days?: number
): ExtraReminder[] {
  const { enabled, quietHoursStart, quietHoursEnd } = preferences.notifications;
  if (!enabled) return [];
  return planExtraReminders(sources, now, days).filter(
    reminder => !inQuietHours(wallClock(reminder.at), quietHoursStart, quietHoursEnd)
  );
}

/** Every notification due from `now` up to `days` ahead, soonest first. */
export function planAllNotifications({
  preferences,
  today,
  upcoming,
  sources,
  now = new Date(),
  days = 7,
}: {
  preferences: Preferences;
  today: DayKey;
  upcoming: { items: UpcomingItem[]; settings: AreaSettings | null };
  sources: ExtraSources;
  now?: Date;
  days?: number;
}): PlannedItem[] {
  const items: PlannedItem[] = [];

  if (preferences.notifications.enabled) {
    for (const daily of planDailyReminders(preferences, today)) {
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), daily.hour, daily.minute);
      if (next <= now) next.setDate(next.getDate() + 1);
      items.push({ id: daily.id, title: daily.title, body: daily.body, at: next, source: "daily", repeatsDaily: true });
    }
  }
  for (const event of plannedDatedNotifications(upcoming, preferences, now, days)) {
    items.push({ ...event, source: "dated" });
  }
  for (const reminder of plannedPageReminders(sources, preferences, now, days)) {
    items.push({ id: reminder.id, title: reminder.title, body: reminder.body, at: reminder.at, source: "page", kind: reminder.kind });
  }

  return items.sort((a, b) => a.at.getTime() - b.at.getTime());
}
