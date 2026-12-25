import { describe, expect, it, vi } from "vitest";
import { OPEN_VIEW_EVENT } from "./openView";

// Tests run in Node: a window that is an event target with session storage.
const store = new Map<string, string>();
vi.stubGlobal(
  "window",
  Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  })
);
const { CALENDAR_NEW_EVENT, REQUEST_TTL_MS, clearNewEventRequest, peekNewEventRequest, requestNewEvent } = await import("./calendarHandoff");

describe("calendar hand-off", () => {
  it("parks the request and turns to the calendar", () => {
    const opened = vi.fn();
    const asked = vi.fn();
    window.addEventListener(OPEN_VIEW_EVENT, opened);
    window.addEventListener(CALENDAR_NEW_EVENT, asked);
    requestNewEvent({ title: "Dentist", date: "2027-01-04" }, 1000);
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toBe("calendar");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("survives being read by more than one copy of the page, until cleared", () => {
    requestNewEvent({ title: "Dentist" }, 1000);
    expect(peekNewEventRequest(1500)).toEqual({ title: "Dentist" });
    expect(peekNewEventRequest(1600)).toEqual({ title: "Dentist" });
    clearNewEventRequest();
    expect(peekNewEventRequest(1700)).toBeNull();
  });

  it("ignores a stale request, so a later reload opens no form", () => {
    requestNewEvent({ title: "Old" }, 1000);
    expect(peekNewEventRequest(1000 + REQUEST_TTL_MS + 1)).toBeNull();
    expect(peekNewEventRequest(1000)).toBeNull();
  });
});
