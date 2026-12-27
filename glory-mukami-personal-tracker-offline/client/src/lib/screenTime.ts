/**
 * Screen time from Android's usage records: turning what the native plugin
 * reads into import records, and summarising imported records for the
 * Digital Life page.
 *
 * Two kinds of record per device per day: one "total" (screen-on time spent
 * in apps, plus unlocks) and one per app. Ids are stable per day and app, so
 * re-reading a day as it grows updates the same rows.
 */

import { dayKeyOf, shiftDayKey as addDays } from "@/lib/core/datetime";
import type { ImportedRecord, ImportItem } from "./deviceImports";

export type UsageApp = { package: string; label: string; ms: number; launches: number; lastUsed?: number };
export type UsageDay = {
  day: string;
  start: number;
  end: number;
  /** False for today, which is still growing. */
  complete: boolean;
  totalMs: number;
  unlocks: number;
  /** "events" (measured) or "daily-totals" (the system's own daily figure). */
  method: "events" | "daily-totals";
  apps: UsageApp[];
};
export type UsageRead = { days: UsageDay[]; timeZone: string; readAt: number };

export function usageToImportItems(read: UsageRead): { items: ImportItem[]; days: string[] } {
  const items: ImportItem[] = [];
  for (const day of read.days) {
    const start = new Date(day.start).toISOString();
    const end = new Date(day.end).toISOString();
    items.push({
      externalId: `${day.day}:total`,
      category: "screen-time",
      start,
      end,
      day: day.day,
      timeZone: read.timeZone,
      value: { kind: "total", ms: day.totalMs, unlocks: day.unlocks, method: day.method, complete: day.complete },
    });
    for (const app of day.apps) {
      items.push({
        externalId: `${day.day}:app:${app.package}`,
        category: "screen-time",
        start,
        end,
        day: day.day,
        timeZone: read.timeZone,
        value: {
          kind: "app",
          package: app.package,
          label: app.label.slice(0, 120),
          ms: app.ms,
          launches: app.launches,
          lastUsed: app.lastUsed ?? null,
          method: day.method,
        },
      });
    }
  }
  return { items, days: read.days.map(day => day.day) };
}

export type ScreenTimeRange = "day" | "week" | "month";

export type ScreenTimeSummary = {
  devices: { deviceId: string; deviceName: string }[];
  todayMs: number | null;
  todayUnlocks: number | null;
  weekMs: number;
  lastWeekMs: number;
  monthMs: number;
  /** Average over days that have a record, so a fresh install is not "low". */
  weekAverageMs: number | null;
  daysWithData: number;
  /** Last 7 days, oldest first; null where nothing was recorded. */
  week: { day: string; ms: number | null }[];
  topApps: { label: string; package: string; ms: number; share: number }[];
  estimated: boolean;
};

const n = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * Sums screen time across the chosen devices. Days are each device's own
 * local day, as recorded when read.
 */
export function summariseScreenTime(
  records: ImportedRecord[],
  options: { today: string; range: ScreenTimeRange; deviceId?: string | null }
): ScreenTimeSummary {
  const mine = records.filter(record => record.category === "screen-time" && (!options.deviceId || record.deviceId === options.deviceId));
  const devices = new Map<string, string>();
  for (const record of records.filter(r => r.category === "screen-time")) devices.set(record.deviceId, record.deviceName);

  const totals = new Map<string, number>();
  const unlocks = new Map<string, number>();
  let estimated = false;
  for (const record of mine) {
    if (record.value.kind !== "total") continue;
    totals.set(record.day, (totals.get(record.day) ?? 0) + n(record.value.ms));
    unlocks.set(record.day, (unlocks.get(record.day) ?? 0) + n(record.value.unlocks));
  }

  const weekStart = addDays(options.today, -6);
  const lastWeekStart = addDays(options.today, -13);
  const monthStart = `${options.today.slice(0, 7)}-01`;
  let weekMs = 0;
  let lastWeekMs = 0;
  let monthMs = 0;
  let weekDays = 0;
  for (const [day, ms] of Array.from(totals.entries())) {
    if (day >= weekStart && day <= options.today) {
      weekMs += ms;
      weekDays++;
    } else if (day >= lastWeekStart && day < weekStart) lastWeekMs += ms;
    if (day >= monthStart && day <= options.today) monthMs += ms;
  }

  const rangeStart = options.range === "day" ? options.today : options.range === "week" ? weekStart : monthStart;
  const apps = new Map<string, { label: string; ms: number }>();
  for (const record of mine) {
    if (record.value.kind !== "app" || record.day < rangeStart || record.day > options.today) continue;
    if (record.value.method === "daily-totals") estimated = true;
    const pkg = String(record.value.package);
    const prior = apps.get(pkg);
    apps.set(pkg, { label: String(record.value.label || pkg), ms: (prior?.ms ?? 0) + n(record.value.ms) });
  }
  const appTotal = Array.from(apps.values()).reduce((sum, app) => sum + app.ms, 0);
  const topApps = Array.from(apps.entries())
    .map(([pkg, app]) => ({ package: pkg, label: app.label, ms: app.ms, share: appTotal ? app.ms / appTotal : 0 }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 8);

  const week = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(options.today, i - 6);
    return { day, ms: totals.has(day) ? totals.get(day)! : null };
  });

  return {
    devices: Array.from(devices.entries()).map(([deviceId, deviceName]) => ({ deviceId, deviceName })),
    todayMs: totals.has(options.today) ? totals.get(options.today)! : null,
    todayUnlocks: unlocks.has(options.today) ? unlocks.get(options.today)! : null,
    weekMs,
    lastWeekMs,
    monthMs,
    weekAverageMs: weekDays ? Math.round(weekMs / weekDays) : null,
    daysWithData: totals.size,
    week,
    topApps,
    estimated,
  };
}

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function todayKeyFor(zone?: string): string {
  try {
    return dayKeyOf(new Date(), zone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return dayKeyOf(new Date(), "UTC");
  }
}
