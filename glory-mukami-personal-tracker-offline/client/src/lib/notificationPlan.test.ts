import { describe, expect, it } from "vitest";
import { defaultPreferences } from "@/lib/core/preferences";
import type { AreaSettings, UpcomingItem } from "@/lib/eventReminders";
import { planAllNotifications, plannedDatedNotifications } from "./notificationPlan";

// Monday 4 Jan 2027, 08:00 local.
const NOW = new Date(2027, 0, 4, 8, 0);
const settings: AreaSettings = {
  previewMode: "Show everything",
  assignments: { enabled: true, timing: "1 day before" },
  documents: { enabled: true, timing: "30 days before" },
};
const essay: UpcomingItem = { id: "a1", source: "assignment", title: "Essay", date: "2027-01-06" };
const ownReminder: UpcomingItem = { id: "r1", source: "reminder", title: "Call", date: "", atMs: new Date(2027, 0, 4, 15, 0).getTime() };

function prefs(enabled: boolean) {
  const base = defaultPreferences();
  return { ...base, notifications: { ...base.notifications, enabled, quietHoursStart: "22:00", quietHoursEnd: "07:00" } };
}

describe("planAllNotifications", () => {
  it("merges every source, soonest first", () => {
    const items = planAllNotifications({
      preferences: prefs(true),
      today: "2027-01-04",
      upcoming: { items: [essay, ownReminder], settings },
      sources: { calendarEvents: [{ id: "e1", title: "Dentist", date: "2027-01-04", allDay: false, start: "10:00", end: "10:30", repeat: "none", reminder: 30 }] },
      now: NOW,
    });
    const times = items.map(item => item.at.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(items.some(item => item.source === "page" && item.title === "Dentist")).toBe(true);
    expect(items.filter(item => item.source === "dated").length).toBeGreaterThanOrEqual(2);
  });

  it("keeps a reminder set for an exact time when notifications are off", () => {
    const planned = plannedDatedNotifications({ items: [essay, ownReminder], settings }, prefs(false), NOW);
    expect(planned).toHaveLength(1);
    expect(planned[0].at.getHours()).toBe(15);
  });

  it("drops page reminders that fall in quiet hours", () => {
    const items = planAllNotifications({
      preferences: prefs(true),
      today: "2027-01-04",
      upcoming: { items: [], settings: null },
      sources: { calendarEvents: [{ id: "late", title: "Late show", date: "2027-01-04", allDay: false, start: "23:30", end: "23:59", repeat: "none", reminder: 0 }] },
      now: NOW,
    });
    expect(items.some(item => item.title === "Late show")).toBe(false);
  });
});
