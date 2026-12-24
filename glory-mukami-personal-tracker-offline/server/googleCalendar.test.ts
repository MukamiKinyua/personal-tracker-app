import { describe, expect, it } from "vitest";
import { eventFor, eventHash, planSync, signState, verifyState } from "./googleCalendar";

const tz = "Africa/Nairobi";

describe("eventFor", () => {
  it("makes a one-day all-day event for a date", () => {
    const body = eventFor({ key: "assignment:1", title: "Essay", date: "2026-12-31", timeZone: tz })!;
    expect(body.start).toEqual({ date: "2026-12-31" });
    expect(body.end).toEqual({ date: "2027-01-01" });
    expect(body.extendedProperties.private.ptKey).toBe("assignment:1");
  });

  it("runs a local date-time for an hour", () => {
    const body = eventFor({ key: "k", title: "x", date: "2026-12-24T23:30", timeZone: tz })!;
    expect(body.start).toEqual({ dateTime: "2026-12-24T23:30:00", timeZone: tz });
    expect(body.end).toEqual({ dateTime: "2026-12-25T00:30:00", timeZone: tz });
  });

  it("runs an exact reminder for 30 minutes", () => {
    const at = Date.UTC(2026, 11, 24, 9, 0);
    const body = eventFor({ key: "k", title: "x", date: "", atMs: at, timeZone: tz })!;
    expect(body.start.dateTime).toBe(new Date(at).toISOString());
    expect(body.end.dateTime).toBe(new Date(at + 30 * 60_000).toISOString());
  });

  it("skips unreadable dates", () => {
    expect(eventFor({ key: "k", title: "x", date: "soon", timeZone: tz })).toBeNull();
  });
});

describe("planSync", () => {
  const item = { key: "a", title: "A", date: "2026-12-30", timeZone: tz };
  it("creates, updates, keeps and removes", () => {
    const sameHash = eventHash(eventFor(item)!);
    const items = [item, { ...item, key: "b" }, { ...item, key: "c", title: "C2" }];
    const plan = planSync(items, [
      { key: "a", eventId: "ea", hash: sameHash },
      { key: "c", eventId: "ec", hash: "old" },
      { key: "gone", eventId: "eg", hash: "x" },
    ]);
    expect(plan.create.map(p => p.key)).toEqual(["b"]);
    expect(plan.update.map(p => p.eventId)).toEqual(["ec"]);
    expect(plan.remove.map(p => p.eventId)).toEqual(["eg"]);
  });
});

describe("consent state", () => {
  it("round-trips the owner and rejects tampering", async () => {
    process.env.JWT_SECRET = "test-secret";
    const state = await signState(42);
    await expect(verifyState(state)).resolves.toBe(42);
    await expect(verifyState(`${state}x`)).rejects.toBeTruthy();
  });
});
