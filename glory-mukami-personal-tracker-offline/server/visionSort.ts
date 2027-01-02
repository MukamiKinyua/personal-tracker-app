/**
 * Vision Board auto-sort: suggests one of the 24 areas for each photo.
 *
 * The client sends small copies (about 512px) a few at a time. They go to
 * Claude with the list of areas and come straight back as suggestions; this
 * server stores nothing. The person reviews every suggestion before a photo
 * is pinned, so a wrong guess costs one tap.
 *
 * Off unless the host sets ANTHROPIC_API_KEY. VISION_SORT_MODEL overrides
 * the model; VISION_SORT=off turns the feature off with a key present.
 */
import Anthropic from "@anthropic-ai/sdk";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { VISION_AREAS, VISION_PARTS } from "@shared/visionAreas";
import { createLimiter, type Limiter } from "./_core/rateLimit";

export const SORT_BATCH_MAX = 6;
/** Base64 characters per photo: roughly 300 KB, far above a 512px JPEG. */
const MAX_IMAGE_CHARS = 400_000;
export const UNSURE = "unsure";

const AREA_IDS = VISION_AREAS.map(area => area.id);

export const sortInputSchema = z.object({
  photos: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
        data: z.string().min(16).max(MAX_IMAGE_CHARS).regex(/^[A-Za-z0-9+/]+={0,2}$/, "Not base64"),
      })
    )
    .min(1)
    .max(SORT_BATCH_MAX),
});
export type SortInput = z.infer<typeof sortInputSchema>;
export type Suggestion = { id: string; area: string | null; sure: boolean };

const replySchema = z.object({
  photos: z.array(
    z.object({
      index: z.number().int(),
      area: z.string(),
      confidence: z.enum(["high", "low"]),
    })
  ),
});

export function visionSortConfigured(env = process.env): boolean {
  if (env.VISION_SORT === "off") return false;
  return Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
}

const modelName = () => process.env.VISION_SORT_MODEL || "claude-opus-5-6";

// Fixed text first, so it is identical on every request.
const SYSTEM = [
  "You sort photos onto a personal vision board. The board has these areas, grouped in parts:",
  ...VISION_PARTS.flatMap(part => [
    `\n${part.label}:`,
    ...part.areas.map(area => `- ${area.id}: ${area.label} (${area.items.join("; ")})`),
  ]),
  "",
  "For each photo, choose the single area it most clearly belongs to, judging by what the picture shows and what a person pinning it would most likely hope for.",
  `If a photo fits no area, or you cannot tell, answer "${UNSURE}". Use confidence "low" when two areas fit about equally well.`,
  "Return one entry per photo, using the photo's number as index.",
].join("\n");

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["photos"],
  properties: {
    photos: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "area", "confidence"],
        properties: {
          index: { type: "integer" },
          area: { type: "string", enum: [...AREA_IDS, UNSURE] },
          confidence: { type: "string", enum: ["high", "low"] },
        },
      },
    },
  },
};

/** The part of the SDK this module uses, so tests can stand in for it. */
export type SortClient = {
  beta: { messages: { create: (body: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage> } };
};

let sharedClient: SortClient | null = null;
const defaultClient = (): SortClient => (sharedClient ??= new Anthropic({ maxRetries: 2, timeout: 60_000 }));

/** Reads Claude's reply into one suggestion per photo, in the order sent. */
export function readSuggestions(message: Pick<Anthropic.Beta.BetaMessage, "stop_reason" | "content">, input: SortInput): Suggestion[] {
  const unsure = input.photos.map(photo => ({ id: photo.id, area: null, sure: false }));
  if (message.stop_reason !== "end_turn") return unsure;
  const text = message.content.map(block => (block.type === "text" ? block.text : "")).join("");
  let parsed: z.infer<typeof replySchema>;
  try {
    const result = replySchema.safeParse(JSON.parse(text));
    if (!result.success) return unsure;
    parsed = result.data;
  } catch {
    return unsure;
  }
  return input.photos.map((photo, i) => {
    const entry = parsed.photos.find(p => p.index === i + 1);
    if (!entry || !AREA_IDS.includes(entry.area)) return { id: photo.id, area: null, sure: false };
    return { id: photo.id, area: entry.area, sure: entry.confidence === "high" };
  });
}

export async function suggestAreas(input: SortInput, client: SortClient = defaultClient()): Promise<Suggestion[]> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = input.photos.flatMap((photo, i) => [
    { type: "text" as const, text: `Photo ${i + 1}:` },
    { type: "image" as const, source: { type: "base64" as const, media_type: photo.mediaType, data: photo.data } },
  ]);
  content.push({ type: "text", text: `Sort these ${input.photos.length} photo${input.photos.length === 1 ? "" : "s"}.` });

  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await client.beta.messages.create({
      model: modelName(),
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
  } catch (error) {
    throw toTrpcError(error);
  }
  return readSuggestions(message, input);
}

function toTrpcError(error: unknown): TRPCError {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new TRPCError({ code: "PRECONDITION_FAILED", message: "Photo sorting isn't set up correctly on this server." });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new TRPCError({ code: "TOO_MANY_REQUESTS", message: "The photo sorter is busy. Try again in a minute." });
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new TRPCError({ code: "BAD_REQUEST", message: "These photos couldn't be read for sorting." });
  }
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Couldn't reach the photo sorter." });
}

/** 40 requests of up to six photos per person every ten minutes: 240 photos. */
const limiter: Limiter = createLimiter({ max: 40, windowMs: 10 * 60_000 });

export function takeSortBudget(ownerId: string | number, budget: Limiter = limiter): void {
  const key = String(ownerId);
  if (!budget.take(key)) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: `That's a lot of photos at once. Try again in ${Math.ceil(budget.retryAfter(key) / 60)} min.`,
    });
  }
}
