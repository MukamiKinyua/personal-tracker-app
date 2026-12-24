import { describe, expect, it } from "vitest";
import { calendarItemsFrom } from "./calendarItems";

const items = [
  { id: "1", source: "assignment" as const, title: "Thesis draft", date: "2026-12-30" },
  { id: "2", source: "reminder" as const, title: "Call bank", date: "", atMs: 1_800_000_000_000 },
  { id: "3", source: "document" as const, title: "Passport", date: "" },
];

describe("calendarItemsFrom", () => {
  it("sends real titles only when previews show everything", () => {
    const out = calendarItemsFrom({ items, previewMode: "Show everything", privateMode: false, timeZone: "UTC" });
    expect(out.map(i => i.title)).toEqual(["Due: Thesis draft", "Call bank"]);
    expect(out[0].key).toBe("assignment:1");
    expect(out[1].atMs).toBe(1_800_000_000_000);
  });

  it("hides titles in private mode or with hidden previews", () => {
    for (const opts of [{ previewMode: "Show everything" as const, privateMode: true }, { previewMode: "Hide details" as any, privateMode: false }]) {
      const out = calendarItemsFrom({ items, timeZone: "UTC", ...opts });
      expect(out.map(i => i.title)).toEqual(["Assignment due", "Reminder"]);
    }
  });
});
