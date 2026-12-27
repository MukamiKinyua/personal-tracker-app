import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageSummary } from "./pageSummaries";

const TODAY = "2027-01-06";
const journal = { today: TODAY, inScope: () => [], onDay: () => [], preferences: { waterGoalMl: 2000 } };
let store: Record<string, string> = {};
const save = (scope: string, payload: unknown) => (store[`glory-personal-tracker:${scope}:7`] = JSON.stringify(payload));

beforeEach(() => {
  store = {};
  vi.stubGlobal("window", { localStorage: { getItem: (key: string) => store[key] ?? null } });
});
afterEach(() => vi.unstubAllGlobals());

describe("chapter tile summaries", () => {
  it("read the scope each page really saves to", () => {
    save("digital-life", { entries: [{ id: "1", date: TODAY, minutes: 30 }, { id: "2", date: "2027-01-05", minutes: 10 }] });
    save("calendar-events", { events: [{ id: "e", date: TODAY }] });
    save("social-life", { plans: [{ id: "p", date: "2027-01-04" }] });
    save("workout-studio", { sessionNotes: [{ at: `${TODAY}T07:00:00.000Z`, note: "" }], completedAt: {} });
    expect(pageSummary("digitalLife", journal, "7", false)).toMatchObject({ value: "2", unit: "entries" });
    expect(pageSummary("calendar", journal, "7", false)?.value).toBe("1");
    expect(pageSummary("social", journal, "7", false)?.value).toBe("1");
    expect(pageSummary("workouts", journal, "7", false)?.week?.at(-1)?.value).toBe(1);
  });

  it("a tabbed page falls back to the next tab with something saved", () => {
    save("privacy", { modules: { privateMode: false } });
    save("security", { records: [{ id: "s1", label: "Email password" }, { id: "s2", label: "Phone lock" }] });
    expect(pageSummary("privacy", journal, "7", false)).toMatchObject({ value: "2", unit: "records" });
  });

  it("money says what is left over and where it went, not how many entries there are", () => {
    save("finances", {
      currency: "kes",
      entries: [
        { id: "1", title: "Allowance", direction: "in", amount: 5000, date: "2027-01-02", category: "Income" },
        { id: "2", title: "Shop", direction: "out", amount: 2400, date: "2027-01-04", category: "Groceries" },
        { id: "3", title: "Bus", direction: "out", amount: 300, date: "2027-01-05", category: "Transport" },
        { id: "4", title: "Old", direction: "out", amount: 9999, date: "2026-12-01", category: "Rent" },
      ],
    });
    expect(pageSummary("finances", journal, "7", false)).toMatchObject({
      value: `+KES ${(2300).toLocaleString()}`,
      unit: "left over, last 7 days",
      next: `Nothing logged today · biggest spend Groceries (KES ${(2400).toLocaleString()})`,
      urgent: false,
    });
    expect(pageSummary("finances", journal, "7", true)).toMatchObject({ value: "—", next: "Nothing logged today" });
  });

  it("courses lead with what is overdue, then what is next", () => {
    save("courses", { courses: [{ id: "c", code: "STA 201", title: "Statistics", milestones: [{ id: "m", label: "Quiz 2", due: "2027-01-07", done: false }], work: [{ id: "w", label: "Problem set 3", due: "2027-01-04", done: false }, { id: "x", label: "Set 2", due: "2027-01-01", done: true }] }] });
    expect(pageSummary("courses", journal, "7", false)).toMatchObject({ value: "1", unit: "due in the next 7 days", next: "1 overdue · Problem set 3 (STA 201)", urgent: true });
  });

  it("reflections say whether this week's is written", () => {
    save("reflections", { entries: [{ period: "weekly", date: "2026-12-27", fields: {} }] });
    expect(pageSummary("reflections", journal, "7", false)).toMatchObject({ value: "Due", next: "Last one 10 days ago · a few minutes closes the week", urgent: true });
    save("reflections", { entries: [{ period: "weekly", date: "2027-01-05", fields: {} }] });
    expect(pageSummary("reflections", journal, "7", false)).toMatchObject({ value: "Done", next: "Written yesterday" });
  });

  it("other lists name what is next, and keep titles off in private mode", () => {
    save("social-life", { plans: [{ id: "a", title: "Picnic", date: "2027-01-09" }, { id: "b", title: "Old dinner", date: "2027-01-01" }] });
    expect(pageSummary("social", journal, "7", false)?.next).toMatch(/^Next: Picnic · /);
    expect(pageSummary("social", journal, "7", true)?.next).toMatch(/^Next one /);
    save("documents", { records: [{ id: "d", title: "Passport", updatedAt: "2026-12-20T10:00:00Z" }] });
    expect(pageSummary("documents", journal, "7", false)?.next).toBe("Nothing new for 17 days");
  });

  it("Review counts this week's activity and nothing older", () => {
    save("journal-shell", { insightActivity: [{ recordedOn: TODAY }, { recordedOn: "2027-01-02" }, { recordedOn: "2026-12-20" }] });
    expect(pageSummary("insights", journal, "7", false)).toMatchObject({ value: "2", unit: "things logged this week" });
    save("journal-shell", { insightActivity: [] });
    expect(pageSummary("insights", journal, "7", false)).toBeNull();
  });
});
