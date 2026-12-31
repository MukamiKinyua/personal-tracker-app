import { describe, expect, it } from "vitest";
import { DAILY_SORT_LIMIT, suggestArea, takeDailySlot } from "./photoSorting";

const image = { mediaType: "image/jpeg" as const, data: "AAAA" };

function fake(reply: unknown) {
  const sent: any[] = [];
  const client = {
    beta: { messages: { create: async (body: unknown) => (sent.push(body), reply) } },
  } as any;
  return { client, sent };
}
const answered = (text: string, stop_reason = "end_turn") => ({
  stop_reason,
  content: [{ type: "text", text }],
});

describe("suggestArea", () => {
  it("returns the area the service picked and sends the picture", async () => {
    const { client, sent } = fake(answered('{"area":"travel"}'));
    expect(await suggestArea(client, image)).toBe("travel");
    expect(sent[0].model).toBe("claude-opus-5-6");
    expect(sent[0].output_config.effort).toBe("low");
    expect(sent[0].output_config.format.schema.properties.area.enum).toHaveLength(24);
    expect(sent[0].messages[0].content[0].source).toEqual({
      type: "base64",
      media_type: "image/jpeg",
      data: "AAAA",
    });
  });

  it.each([
    ["a refusal", answered("", "refusal")],
    ["a reply that missed the format", answered('{"area":"travel"}', "schema_enforcement_failed")],
    ["a cut-off reply", answered('{"area":', "max_tokens")],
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
