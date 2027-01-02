import { describe, expect, it } from "vitest";
import { defaultPreferences } from "@/lib/core/preferences";
import type { AreaSettings, UpcomingItem } from "@/lib/eventReminders";
import { buildPushSchedule, PUSH_MAX_ITEMS, scheduleFingerprint } from "./pushSchedule";

// Monday 4 Jan 2027, 08:00 local.
const NOW = new Date(2027, 0, 4, 8, 0);
const settings: AreaSettings = {
  previewMode: "Show everything",
  assignments: { enabled: true, timing: "1 day before" },
  documents: { enabled: true, timing: "30 days before" },
};
const none = { items: [] as UpcomingItem[], settings: null };

function prefs(water: string | null, enabled = true) {
  const base = defaultPreferences();
  return {
    ...base,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    notifications: { ...base.notifications, enabled, quietHoursStart: "22:00", quietHoursEnd: "07:00" },
    reminders: base.reminders.map(reminder =>
      reminder.kind === "water" && water ? { ...reminder, enabled: true, at: water } : { ...reminder, enabled: false }
    ),
  };
}

describe("buildPushSchedule", () => {
  it("plans a daily reminder once per day across the horizon, with stable keys", () => {
    const items = buildPushSchedule({ preferences: prefs("11:00"), upcoming: none, sources: {}, now: NOW, days: 3 });
    const water = items.filter(item => item.key.startsWith("daily:water:"));
    expect(water.map(item => item.key)).toEqual([
      "daily:water:2027-01-04",
      "daily:water:2027-01-05",
      "daily:water:2027-01-06",
    ]);
    // The horizon ends at exactly three days from now (08:00), so 11:00 on day four is left for later.
    expect(new Date(water[0].at).getHours()).toBe(11);
    // Same inputs, same plan: uploading twice changes nothing.
    const again = buildPushSchedule({ preferences: prefs("11:00"), upcoming: none, sources: {}, now: NOW, days: 3 });
    expect(scheduleFingerprint(again)).toBe(scheduleFingerprint(items));
  });

  it("skips today's check-in once that page is logged, but keeps tomorrow's", () => {
    const items = buildPushSchedule({
      preferences: prefs("11:00"),
      upcoming: none,
      sources: {},
      now: NOW,
      days: 2,
      isLoggedToday: scope => scope === "water",
    });
    expect(items.map(item => item.key)).toEqual(["daily:water:2027-01-05"]);
  });

  it("leaves out a time that has already passed today", () => {
    const items = buildPushSchedule({ preferences: prefs("07:30"), upcoming: none, sources: {}, now: NOW, days: 2 });
    expect(items.map(item => item.key)).toEqual(["daily:water:2027-01-05", "daily:water:2027-01-06"]);
  });

  it("sends no daily check-ins when notifications are off, but keeps a reminder set for a time", () => {
    const own: UpcomingItem = { id: "r1", source: "reminder", title: "Call", date: "", atMs: new Date(2027, 0, 4, 15, 0).getTime() };
    const items = buildPushSchedule({
      preferences: prefs("11:00", false),
      upcoming: { items: [own], settings },
      sources: {},
      now: NOW,
      days: 2,
    });
    expect(items.some(item => item.key.startsWith("daily:"))).toBe(false);
    expect(items).toHaveLength(1);
    expect(items[0].key.startsWith("dated:")).toBe(true);
    expect(new Date(items[0].at).getHours()).toBe(15);
  });

  it("merges every source soonest first with no duplicate keys", () => {
    const essay: UpcomingItem = { id: "a1", source: "assignment", title: "Essay", date: "2027-01-06" };
    const items = buildPushSchedule({
      preferences: prefs("11:00"),
      upcoming: { items: [essay, essay], settings },
      sources: { calendarEvents: [{ id: "e1", title: "Dentist", date: "2027-01-04", allDay: false, start: "10:00", end: "10:30", repeat: "none", reminder: 30 }] },
      now: NOW,
      days: 3,
    });
    const keys = items.map(item => item.key);
    expect(new Set(keys).size).toBe(keys.length);
    const times = items.map(item => item.at);
    expect(times).toEqual([...times].sort());
    expect(items.some(item => item.key.startsWith("page:") && item.title === "Dentist")).toBe(true);
    expect(items.some(item => item.key.startsWith("dated:"))).toBe(true);
    expect(items.every(item => new Date(item.at) > NOW)).toBe(true);
  });

  it("never exceeds what the server accepts", () => {
    const many = Array.from({ length: 600 }, (_, i): UpcomingItem => ({
      id: `r${i}`, source: "reminder", title: `R${i}`, date: "", atMs: NOW.getTime() + (i + 1) * 60_000,
    }));
    const items = buildPushSchedule({ preferences: prefs(null), upcoming: { items: many, settings }, sources: {}, now: NOW, days: 14 });
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(PUSH_MAX_ITEMS);
    expect(items[0].body).toBe("R0");
  });
});
