import { describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { createLimiter } from "./_core/rateLimit";
import { readSuggestions, sortInputSchema, suggestAreas, takeSortBudget, visionSortConfigured, type SortClient, type SortInput } from "./visionSort";

const photo = (id: string) => ({ id, mediaType: "image/jpeg" as const, data: "QUJDREVGR0hJSktMTU5PUA==" });
const input: SortInput = { photos: [photo("a"), photo("b"), photo("c")] };
const reply = (text: string, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "text", text }] }) as unknown as Anthropic.Beta.BetaMessage;

describe("visionSort", () => {
  it("is off without a key, or when switched off", () => {
    expect(visionSortConfigured({})).toBe(false);
    expect(visionSortConfigured({ ANTHROPIC_API_KEY: "x" })).toBe(true);
    expect(visionSortConfigured({ ANTHROPIC_API_KEY: "x", VISION_SORT: "off" })).toBe(false);
  });

  it("limits a request to six small base64 photos", () => {
    expect(sortInputSchema.safeParse({ photos: Array.from({ length: 7 }, (_, i) => photo(String(i))) }).success).toBe(false);
    expect(sortInputSchema.safeParse({ photos: [{ ...photo("a"), data: "not base64!!!!!!!" }] }).success).toBe(false);
    expect(sortInputSchema.safeParse({ photos: [{ ...photo("a"), mediaType: "image/gif" }] }).success).toBe(false);
    expect(sortInputSchema.safeParse({ photos: [{ ...photo("a"), data: "A".repeat(400_001) }] }).success).toBe(false);
    expect(sortInputSchema.safeParse(input).success).toBe(true);
  });

  it("maps each answer back to its photo by number", () => {
    const text = JSON.stringify({ photos: [
      { index: 2, area: "travel", confidence: "high" },
      { index: 1, area: "health", confidence: "low" },
      { index: 3, area: "unsure", confidence: "low" },
    ] });
    expect(readSuggestions(reply(text), input)).toEqual([
      { id: "a", area: "health", sure: false },
      { id: "b", area: "travel", sure: true },
      { id: "c", area: null, sure: false },
    ]);
  });

  it("treats unknown areas, missing entries, bad JSON and early stops as unsorted", () => {
    const unsorted = input.photos.map(p => ({ id: p.id, area: null, sure: false }));
    expect(readSuggestions(reply(JSON.stringify({ photos: [{ index: 1, area: "constructor", confidence: "high" }] })), input)).toEqual(unsorted);
    expect(readSuggestions(reply("{not json"), input)).toEqual(unsorted);
    expect(readSuggestions(reply(JSON.stringify({ photos: [{ index: 1, area: "money", confidence: "high" }] }), "max_tokens"), input)).toEqual(unsorted);
    expect(readSuggestions(reply("", "refusal"), input)).toEqual(unsorted);
  });

  it("sends each photo labelled by number, with the area list and a strict schema", async () => {
    const create = vi.fn(async () => reply(JSON.stringify({ photos: [{ index: 1, area: "money", confidence: "high" }] })));
    const client = { beta: { messages: { create } } } as unknown as SortClient;
    const out = await suggestAreas({ photos: [photo("only")] }, client);
    expect(out).toEqual([{ id: "only", area: "money", sure: true }]);
    const body = create.mock.calls[0][0] as unknown as Record<string, any>;
    expect(body.model).toBe("claude-opus-5-6");
    expect(body.fallbacks).toBe("default");
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.properties.photos.items.properties.area.enum).toHaveLength(25);
    expect(body.system).toContain("- travel: Travel, soft life and legacy");
    expect(body.messages[0].content[0]).toEqual({ type: "text", text: "Photo 1:" });
    expect(body.messages[0].content[1].source.media_type).toBe("image/jpeg");
  });

  it("turns API failures into plain messages", async () => {
    const fail = (error: unknown) => ({ beta: { messages: { create: async () => { throw error; } } } }) as unknown as SortClient;
    const headers = new Headers();
    await expect(suggestAreas(input, fail(new Anthropic.AuthenticationError(401, {}, "bad key", headers)))).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(suggestAreas(input, fail(new Anthropic.RateLimitError(429, {}, "slow", headers)))).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    await expect(suggestAreas(input, fail(new Error("network")))).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("allows 100 photos and stops a person after 40 requests in ten minutes", () => {
    const budget = createLimiter({ max: 40, windowMs: 600_000 });
    for (let i = 0; i < Math.ceil(100 / 6); i++) expect(() => takeSortBudget("u1", budget)).not.toThrow();
    for (let i = 17; i < 40; i++) takeSortBudget("u1", budget);
    expect(() => takeSortBudget("u1", budget)).toThrow(/a lot of photos/);
    expect(() => takeSortBudget("u2", budget)).not.toThrow();
  });
});
