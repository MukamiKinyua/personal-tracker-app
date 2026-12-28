import { describe, expect, it } from "vitest";
import { calendarToImportItems, daysBetween, type CalendarRead, type PhoneEvent } from "./deviceCalendar";
import { chunkBatch } from "./deviceImports";
import { collectCalendarItems } from "./unifiedCalendar";

// Local times, so the test holds in any time zone it runs in.
const at = (day: string, time: string) => new Date(`${day}T${time}:00`).getTime();
const event = (over: Partial<PhoneEvent>): PhoneEvent => ({
  eventId: "7",
  begin: at("2027-01-06", "09:00"),
  end: at("2027-01-06", "10:30"),
  title: "Lecture",
  location: "Hall B",
  allDay: false,
  calendarId: "1",
  calendarName: "University",
  color: "#338CED",
  eventTimeZone: "Africa/Nairobi",
  ...over,
});
const read = (events: PhoneEvent[], over: Partial<CalendarRead> = {}): CalendarRead => ({
  events,
  from: at("2027-01-01", "00:00"),
  to: at("2027-01-11", "00:00"),
  timeZone: "Africa/Nairobi",
  truncated: false,
  ...over,
});

describe("phone calendar import", () => {
  it("makes one record per occurrence, keyed by event and start", () => {
    const weekly = [event({}), event({ begin: at("2027-01-13", "09:00"), end: at("2027-01-13", "10:30") })];
    const { items, days } = calendarToImportItems(read(weekly, { to: at("2027-01-21", "00:00") }));
    expect(items.map(i => i.externalId)).toEqual([`7:${weekly[0].begin}`, `7:${weekly[1].begin}`]);
    expect(items[0]).toMatchObject({ category: "calendar-event", day: "2027-01-06", value: { title: "Lecture", startTime: "09:00", endTime: "10:30", endDay: "2027-01-06", calendarName: "University" } });
    expect(days[0]).toBe("2027-01-01");
    expect(days.at(-1)).toBe("2027-01-20");
  });

  it("reads all-day events in UTC, with an exclusive end", () => {
    const trip = event({ allDay: true, begin: Date.UTC(2027, 0, 8), end: Date.UTC(2027, 0, 11), title: "Trip" });
    expect(calendarToImportItems(read([trip])).items[0]).toMatchObject({ day: "2027-01-08", value: { allDay: true, startTime: null, endDay: "2027-01-10" } });
  });

  it("claims only the days it reached when the list was cut short", () => {
    const { days } = calendarToImportItems(read([event({})], { truncated: true }));
    expect(days).toEqual(daysBetween("2027-01-01", "2027-01-06"));
  });

  it("shows on the calendar as phone events across every day they cover", () => {
    const trip = event({ allDay: true, begin: Date.UTC(2027, 0, 8), end: Date.UTC(2027, 0, 11), title: "Trip", location: "" });
    const records = calendarToImportItems(read([event({}), trip])).items.map(item => ({ ...item, source: "android-calendar", deviceId: "p1", deviceName: "Pixel" }));
    const items = collectCalendarItems({ "phone-calendar": records }, { tasks: [], plans: [], sleep: [] }, { from: "2027-01-01", to: "2027-01-31", today: "2027-01-06" });
    expect(items.find(i => i.day === "2027-01-06")).toMatchObject({ source: "Phone calendar", kind: "event", title: "Lecture", start: "09:00", end: "10:30", detail: "University · Hall B" });
    expect(items.filter(i => i.title === "Trip").map(i => [i.day, i.continues])).toEqual([["2027-01-08", false], ["2027-01-09", true], ["2027-01-10", true]]);
  });

  it("splits a long read so no upload names more than 60 days", () => {
    const days = daysBetween("2027-01-01", "2027-05-31");
    const items = calendarToImportItems(read([event({})])).items;
    const chunks = chunkBatch({ source: "android-calendar", deviceId: "p", deviceName: "P", items, replaceDays: { category: "calendar-event", days } });
    expect(chunks.every(chunk => (chunk.replaceDays?.days.length ?? 0) <= 60)).toBe(true);
    expect(chunks.flatMap(chunk => chunk.replaceDays?.days ?? []).sort()).toEqual(days);
    expect(chunks.flatMap(chunk => chunk.items)).toHaveLength(1);
  });
});
