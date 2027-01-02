/**
 * Health Connect (android/.../HealthConnectPlugin.kt): steps and distance,
 * sleep, exercise sessions and heart rate, read only. Only the Android app
 * has it; a website cannot read Health Connect, and an iPhone would need
 * HealthKit in a native app.
 *
 * Each category is its own permission, asked on Health Connect's own screen
 * when the person picks it. What is read becomes imported records
 * (deviceImports.ts):
 *  - steps:      one row per day, `steps:YYYY-MM-DD` (steps and distance);
 *  - heart-rate: one row per day, `hr:YYYY-MM-DD` (resting, low, high, average);
 *  - sleep:      one row per night, keyed by Health Connect's id, on the day you woke;
 *  - exercise:   one row per session, keyed by its id, on the day it started.
 * Day totals come from Health Connect's own aggregation, which removes the
 * overlap when a phone and a watch both counted the same walk.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { ImportCategory, ImportItem } from "./deviceImports";
import { daysBetween } from "./deviceCalendar";

export type HealthCategory = "steps" | "sleep" | "exercise" | "heart-rate";
export const HEALTH_CATEGORIES: HealthCategory[] = ["steps", "sleep", "exercise", "heart-rate"];
export const HEALTH_CATEGORY_LABELS: Record<HealthCategory, string> = {
  steps: "Steps and distance",
  sleep: "Sleep",
  exercise: "Exercise sessions",
  "heart-rate": "Heart rate",
};
/** Days each read covers, today included. Health Connect gives apps about 30 days of history. */
export const HEALTH_DAYS = 30;

export type HealthStatus = {
  available: boolean;
  /** Before Android 14 Health Connect is an app; this means it is missing or too old. */
  needsUpdate?: boolean;
  /** Android API level, so the card can say why it is unavailable. */
  sdk?: number;
  granted: HealthCategory[];
};

export type HealthDay = {
  day: string;
  steps?: number | null;
  distanceM?: number | null;
  minBpm?: number | null;
  maxBpm?: number | null;
  avgBpm?: number | null;
  restingBpm?: number | null;
  origins?: string[];
};
export type HealthSleep = {
  id: string;
  start: number;
  end: number;
  title: string;
  origin: string;
  /** Milliseconds per stage; empty when the app only recorded the session. */
  stages: Partial<Record<"deep" | "light" | "rem" | "awake" | "asleep", number>>;
};
export type HealthExercise = { id: string; start: number; end: number; type: number; title: string; origin: string; kcal?: number | null };
export type HealthRead = {
  timeZone: string;
  firstDay: string;
  lastDay: string;
  granted: HealthCategory[];
  days: HealthDay[];
  sleep: HealthSleep[];
  exercise: HealthExercise[];
};

type HealthConnectPlugin = {
  status(): Promise<HealthStatus>;
  requestAccess(options: { categories: HealthCategory[] }): Promise<HealthStatus>;
  openSettings(): Promise<void>;
  openInstall(): Promise<void>;
  query(options: { days: number }): Promise<HealthRead>;
};

const HealthConnect = registerPlugin<HealthConnectPlugin>("HealthConnect");

export function healthConnectSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function healthStatus(): Promise<HealthStatus> {
  if (!healthConnectSupported()) return { available: false, granted: [] };
  try {
    return await HealthConnect.status();
  } catch {
    return { available: false, granted: [] };
  }
}

export const requestHealthAccess = (categories: HealthCategory[]) => HealthConnect.requestAccess({ categories });
export const openHealthSettings = () => HealthConnect.openSettings();
export const openHealthInstall = () => HealthConnect.openInstall();
export const readHealth = (days = HEALTH_DAYS) => HealthConnect.query({ days });

/** Exercise types as Health Connect numbers them (ExerciseSessionRecord.EXERCISE_TYPE_*). */
const EXERCISE_NAMES: Record<number, string> = {
  0: "Workout", 2: "Badminton", 4: "Baseball", 5: "Basketball", 8: "Cycling", 9: "Stationary bike",
  10: "Boot camp", 11: "Boxing", 13: "Calisthenics", 14: "Cricket", 16: "Dancing", 25: "Elliptical",
  26: "Exercise class", 27: "Fencing", 28: "American football", 29: "Australian football", 31: "Frisbee",
  32: "Golf", 33: "Guided breathing", 34: "Gymnastics", 35: "Handball", 36: "HIIT", 37: "Hiking",
  38: "Ice hockey", 39: "Ice skating", 44: "Martial arts", 46: "Paddling", 47: "Paragliding", 48: "Pilates",
  50: "Racquetball", 51: "Rock climbing", 52: "Roller hockey", 53: "Rowing", 54: "Rowing machine", 55: "Rugby",
  56: "Running", 57: "Treadmill", 58: "Sailing", 59: "Scuba diving", 60: "Skating", 61: "Skiing",
  62: "Snowboarding", 63: "Snowshoeing", 64: "Football", 65: "Softball", 66: "Squash", 68: "Stair climbing",
  69: "Stair machine", 70: "Strength training", 71: "Stretching", 72: "Surfing", 73: "Open water swim",
  74: "Pool swim", 75: "Table tennis", 76: "Tennis", 78: "Volleyball", 79: "Walking", 80: "Water polo",
  81: "Weightlifting", 82: "Wheelchair", 83: "Yoga",
};
export const exerciseName = (type: number) => EXERCISE_NAMES[type] ?? "Workout";

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const minutes = (ms: number | undefined) => Math.round((ms ?? 0) / 60_000);
const num = (value: number | null | undefined) => (typeof value === "number" && Number.isFinite(value) ? value : null);
/** Local midnight of a YYYY-MM-DD day, as an ISO instant. */
const dayStart = (day: string, offsetDays = 0) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + offsetDays).toISOString();
};
/** App ids are long ("com.sec.android.app.shealth"); the card shows them, so keep them under the field limit. */
const originList = (origins: string[] | undefined) => (origins?.length ? origins.join(", ").slice(0, 300) : null);

export type HealthBatch = { category: ImportCategory; items: ImportItem[]; days: string[] };

/**
 * One batch per chosen and granted category. Each names every day the read
 * covered as complete, so a session deleted in Health Connect disappears
 * here too; a category not granted is left alone, not wiped.
 */
export function healthToImportBatches(read: HealthRead, chosen: HealthCategory[]): HealthBatch[] {
  const days = daysBetween(read.firstDay, read.lastDay);
  const take = (category: HealthCategory) => chosen.includes(category) && read.granted.includes(category);
  const batches: HealthBatch[] = [];

  if (take("steps")) {
    const items: ImportItem[] = read.days
      .filter(day => num(day.steps) !== null || num(day.distanceM) !== null)
      .map(day => ({
        externalId: `steps:${day.day}`,
        category: "steps",
        start: dayStart(day.day),
        end: dayStart(day.day, 1),
        day: day.day,
        timeZone: read.timeZone,
        value: { steps: num(day.steps), distanceM: num(day.distanceM) === null ? null : Math.round(day.distanceM!), origins: originList(day.origins) },
      }));
    batches.push({ category: "steps", items, days });
  }

  if (take("heart-rate")) {
    const items: ImportItem[] = read.days
      .filter(day => num(day.avgBpm) !== null || num(day.restingBpm) !== null)
      .map(day => ({
        externalId: `hr:${day.day}`,
        category: "heart-rate",
        start: dayStart(day.day),
        end: dayStart(day.day, 1),
        day: day.day,
        timeZone: read.timeZone,
        value: {
          restingBpm: num(day.restingBpm),
          minBpm: num(day.minBpm),
          maxBpm: num(day.maxBpm),
          avgBpm: num(day.avgBpm),
          origins: originList(day.origins),
        },
      }));
    batches.push({ category: "heart-rate", items, days });
  }

  if (take("sleep")) {
    const items: ImportItem[] = read.sleep
      .filter(night => night.end > night.start)
      .map(night => {
        const stages = night.stages ?? {};
        const staged = Object.values(stages).some(ms => (ms ?? 0) > 0);
        const asleepMs = staged
          ? (stages.deep ?? 0) + (stages.light ?? 0) + (stages.rem ?? 0) + (stages.asleep ?? 0)
          : night.end - night.start;
        return {
          externalId: night.id,
          category: "sleep" as const,
          start: new Date(night.start).toISOString(),
          end: new Date(night.end).toISOString(),
          day: localDay(night.end),
          timeZone: read.timeZone,
          value: {
            asleepMin: minutes(asleepMs),
            inBedMin: minutes(night.end - night.start),
            deepMin: staged ? minutes(stages.deep) : null,
            lightMin: staged ? minutes(stages.light) : null,
            remMin: staged ? minutes(stages.rem) : null,
            awakeMin: staged ? minutes(stages.awake) : null,
            bedtime: clock(night.start),
            wakeTime: clock(night.end),
            title: night.title ? night.title.slice(0, 300) : null,
            origin: night.origin || null,
          },
        };
      })
      .filter(item => days.includes(item.day));
    batches.push({ category: "sleep", items, days });
  }

  if (take("exercise")) {
    const items: ImportItem[] = read.exercise
      .filter(session => session.end > session.start)
      .map(session => ({
        externalId: session.id,
        category: "exercise" as const,
        start: new Date(session.start).toISOString(),
        end: new Date(session.end).toISOString(),
        day: localDay(session.start),
        timeZone: read.timeZone,
        value: {
          type: session.type,
          name: exerciseName(session.type),
          title: session.title ? session.title.slice(0, 300) : null,
          minutes: minutes(session.end - session.start),
          startTime: clock(session.start),
          endTime: clock(session.end),
          kcal: num(session.kcal) === null ? null : Math.round(session.kcal!),
          origin: session.origin || null,
        },
      }))
      .filter(item => days.includes(item.day));
    batches.push({ category: "exercise", items, days });
  }

  return batches;
}

/** "1 h 25 min", "45 min". */
export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "6.2 km", "850 m". */
export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

const APP_NAMES: Record<string, string> = {
  "com.google.android.apps.fitness": "Google Fit",
  "com.google.android.apps.healthdata": "Health Connect",
  "com.sec.android.app.shealth": "Samsung Health",
  "com.fitbit.FitbitMobile": "Fitbit",
  "com.garmin.android.apps.connectmobile": "Garmin Connect",
  "com.ouraring.oura": "Oura",
  "com.withings.wiscale2": "Withings",
  "com.xiaomi.wearable": "Mi Fitness",
  "com.mi.health": "Mi Fitness",
  "com.huawei.health": "Huawei Health",
  "com.strava": "Strava",
  "com.nike.plusgps": "Nike Run Club",
  "com.polar.beat": "Polar",
  "fi.polar.polarflow": "Polar Flow",
  "com.suunto.android": "Suunto",
  "com.google.android.apps.wearables.maestro.companion": "Pixel Watch",
};
/** A readable name for the app that recorded something; unknown apps show their id's last part. */
export function appName(origin: string | null | undefined): string {
  if (!origin) return "another app";
  const first = origin.split(",")[0].trim();
  if (APP_NAMES[first]) return APP_NAMES[first];
  const last = first.split(".").pop() || first;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

type DayRecord = { day: string; deviceId: string; value: Record<string, string | number | boolean | null> };
type SessionRecord = DayRecord & { start: string; end: string | null };

/**
 * One row per day. Two phones can each import the same day (both reading
 * Health Connect); counting both would double the steps, so the fuller one wins.
 */
export function onePerDay<T extends DayRecord>(records: T[], weight: (record: T) => number): Map<string, T> {
  const out = new Map<string, T>();
  for (const record of records) {
    const prior = out.get(record.day);
    if (!prior || weight(record) > weight(prior)) out.set(record.day, record);
  }
  return out;
}

/** Sessions with duplicates from a second device dropped (same start within ten minutes), newest first. */
export function distinctSessions<T extends SessionRecord>(records: T[]): T[] {
  const sorted = records.slice().sort((a, b) => b.start.localeCompare(a.start));
  const kept: T[] = [];
  for (const record of sorted) {
    const at = Date.parse(record.start);
    if (kept.some(other => other.deviceId !== record.deviceId && Math.abs(Date.parse(other.start) - at) < 10 * 60_000)) continue;
    kept.push(record);
  }
  return kept;
}

const value = (record: DayRecord | undefined, key: string) => {
  const v = record?.value[key];
  return typeof v === "number" ? v : null;
};

export type StepsSummary = { today: number | null; todayDistanceM: number | null; weekAverage: number | null; weekDays: number; best: { day: string; steps: number } | null };

/** Today, the average of the last seven days that have a count, and the best of them. */
export function summariseSteps(records: DayRecord[], today: string, lastSeven: string[]): StepsSummary {
  const byDay = onePerDay(records, record => value(record, "steps") ?? 0);
  const week = lastSeven.map(day => ({ day, steps: value(byDay.get(day), "steps") })).filter((d): d is { day: string; steps: number } => d.steps !== null);
  const best = week.reduce<{ day: string; steps: number } | null>((top, d) => (!top || d.steps > top.steps ? d : top), null);
  return {
    today: value(byDay.get(today), "steps"),
    todayDistanceM: value(byDay.get(today), "distanceM"),
    weekAverage: week.length ? Math.round(week.reduce((sum, d) => sum + d.steps, 0) / week.length) : null,
    weekDays: week.length,
    best,
  };
}
