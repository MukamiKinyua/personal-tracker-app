import { describe, expect, it } from "vitest";
import { DAILY_SORT_LIMIT, suggestArea, takeDailySlot } from "./photoSorting";

const image = { mediaType: "image/jpeg" as const, data: "AAAA" };

function fake(reply: unknown) {
  const sent: any[] = [];
  const client = {
    models: { generateContent: async (body: unknown) => (sent.push(body), reply) },
  } as any;
  return { client, sent };
}
const answered = (text: string | undefined, finishReason = "STOP") => ({
  text,
  candidates: [{ finishReason }],
});

describe("suggestArea", () => {
  it("returns the area the service picked and sends the picture", async () => {
    const { client, sent } = fake(answered('{"area":"travel"}'));
    expect(await suggestArea(client, image)).toBe("travel");
    expect(sent[0].model).toBe("gemini-3.5-flash-lite");
    expect(sent[0].config.responseMimeType).toBe("application/json");
    expect(sent[0].config.responseJsonSchema.properties.area.enum).toHaveLength(30);
    expect(sent[0].contents[0]).toEqual({
      inlineData: { mimeType: "image/jpeg", data: "AAAA" },
    });
  });

  it("can pick a part of Beauty", async () => {
    const { client } = fake(answered('{"area":"beauty/hair"}'));
    expect(await suggestArea(client, image)).toBe("beauty/hair");
  });

  it.each([
    ["a blocked picture", { candidates: [] }],
    ["a safety stop", answered(undefined, "SAFETY")],
    ["a cut-off reply", answered('{"area":', "MAX_TOKENS")],
    ["an unknown area", answered('{"area":"cars"}')],
  ])("gives no area for %s", async (_name, reply) => {
    expect(await suggestArea(fake(reply).client, image)).toBeNull();
  });
});

describe("takeDailySlot", () => {
  it("allows the daily limit, then refuses until the next day", () => {
    const day = new Date("2027-01-01T09:00:00Z");
    for (let i = 0; i < DAILY_SORT_LIMIT; i++) expect(takeDailySlot(day)).toBe(true);
    expect(takeDailySlot(day)).toBe(false);
    expect(takeDailySlot(new Date("2027-01-02T00:00:01Z"))).toBe(true);
  });
});
