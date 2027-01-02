import { ApiError, GoogleGenAI } from "@google/genai";
import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { mongoReadiness } from "./mongo";
import { deleteImports, importSummary, IMPORT_CATEGORIES, IMPORT_SOURCES, listImports, purgeImportsForOwner, upsertImports } from "./mongoImports";
import { hasSubscription, plannedCount, purgePushForOwner, removeSubscription, replaceSchedule, saveSubscription } from "./mongoPush";
import { pushConfigured, pushPublicKey, sendToOwner } from "./pushSender";
import {
  photoSortingConfigured,
  SORT_BATCH,
  suggestArea,
  suggestAreas,
  takeDailySlots,
} from "./photoSorting";
import {
  createSessionToken,
  googleConfigured,
  SESSION_MAX_AGE_MS,
  signInWithGoogle,
} from "./googleAuth";
import {
  deleteUser,
  enableTwoFactor,
  getUserById,
  replaceRecoveryCodes,
  endSessionsBefore,
  type StoredUser,
} from "./mongoUsers";
import {
  checkSecondFactor,
  encryptionKey,
  readChallenge,
  signChallenge,
  TWO_FACTOR_ISSUER,
  twoFactorRequired,
  assertNotLocked,
  clearFailures,
  recordFailure,
} from "./twoFactor";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateSecret,
  hashRecoveryCode,
  otpauthUri,
  verifyTotp,
} from "./totp";
import { TRPCError } from "@trpc/server";
import { purgeFilesForOwner } from "./mongoFiles";
import {
  isDeviceActive,
  listDevices,
  purgeDevices,
  renameDevice,
  revokeDevice,
  touchDevice,
} from "./mongoDevices";
import {
  countRecords,
  currentCursor,
  pullRecords,
  purgeOwner,
  pushRecords,
} from "./mongoRecords";
import {
  getMongoJournalState,
  listMongoJournalStates,
  listMongoJournalEvents,
  purgeMongoJournalForOwner,
  recordMongoJournalEvent,
  upsertMongoJournalState,
} from "./mongoJournal";
import {
  calendarConfigured,
  calendarStatus,
  connectUrl,
  disconnectCalendar,
  syncCalendar,
  upcomingEvents,
} from "./googleCalendar";

const calendarItemSchema = z.object({
  key: z.string().trim().min(1).max(200),
  title: z.string().max(300),
  date: z.string().max(40),
  atMs: z.number().finite().optional(),
  timeZone: z.string().trim().min(1).max(64),
});

const journalScopeSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/i);
const journalPayloadSchema = z.record(z.string(), z.unknown());

const recordPeriodSchema = z.object({
  start: z.string(),
  end: z.string().optional(),
});

const pushWriteSchema = z.object({
  recordId: z.string().min(1).max(200),
  scope: journalScopeSchema,
  body: journalPayloadSchema,
  period: recordPeriodSchema,
  source: z.string().min(1).max(32),
  baseRevision: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().optional(),
  provider: z.string().max(64).optional(),
  externalId: z.string().max(200).optional(),
});

/** Creates the session cookie and the matching token for the Android build. */
async function startSession(
  ctx: { req: Parameters<typeof getSessionCookieOptions>[0]; res: { cookie: (name: string, value: string, options: object) => unknown } },
  user: StoredUser
) {
  const token = await createSessionToken(user);
  ctx.res.cookie(COOKIE_NAME, token, {
    ...getSessionCookieOptions(ctx.req),
    maxAge: SESSION_MAX_AGE_MS,
  });
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    picture: user.picture,
    // Returned as well as set, for clients that cannot rely on the cookie
    // reaching a server on another origin (the Android build).
    sessionToken: token,
  };
}

const sortImageSchema = z.object({
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  data: z.string().min(1).max(6_000_000).regex(/^[A-Za-z0-9+/]+=*$/),
});

function assertSortingReady(count: number) {
  if (!photoSortingConfigured()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Photo sorting isn't set up on this server yet." });
  }
  if (!takeDailySlots(count)) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Today's photo sorting limit is used up. Try again tomorrow." });
  }
}

const geminiClient = () => new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { timeout: 60_000 } });

/** A picture the service cannot read is the user's to place by hand. A bad key
 * is also a 400, so the message has to be about the image. */
function pictureRejected(error: unknown): boolean {
  const status = error instanceof ApiError ? error.status : undefined;
  const message = error instanceof Error ? error.message : String(error);
  if (status === 400 && /image/i.test(message)) {
    console.warn("[Vision] Picture not accepted:", message);
    return true;
  }
  return false;
}

function sortingError(error: unknown): TRPCError {
  const status = error instanceof ApiError ? error.status : undefined;
  console.error("[Vision] Sorting failed:", error instanceof Error ? error.message : String(error));
  if (status === 429) {
    return new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Google's free limit is reached for now. Try again later." });
  }
  return new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Sorting didn't work just now. Try again later." });
}

export const appRouter = router({
  // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(({ ctx }) => {
      // A database outage is not a sign-out: say so, and the app keeps the
      // already signed-in person in with the copy on their device.
      if (ctx.authUnavailable) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Accounts are temporarily unreachable.",
        });
      }
      return ctx.user;
    }),
    /** Lets the sign-in screen offer only what this server can actually do. */
    methods: publicProcedure.query(() => ({
      google: googleConfigured(),
    })),
    /**
     * Exchanges a Google ID token for a session on this server.
     *
     * The token is verified against Google's published keys before anything is
     * created — the client is never trusted to say who it is.
     */
    google: publicProcedure
      .input(z.object({ idToken: z.string().min(1).max(4096) }))
      .mutation(async ({ ctx, input }) => {
        const user = await signInWithGoogle(input.idToken);

        // Google has said who this is. That is not yet a session: an account
        // with an authenticator linked must present a code first.
        if (user.twoFactor) {
          return {
            status: "totp_required" as const,
            challengeToken: await signChallenge({
              purpose: "verify",
              userId: user.id,
            }),
          };
        }

        // No authenticator yet. Linking one is part of signing in, unless
        // this server has been told (for local development) not to insist.
        if (twoFactorRequired()) {
          const secret = generateSecret();
          return {
            status: "totp_setup" as const,
            secret,
            otpauthUri: otpauthUri({
              secret,
              account: user.email ?? user.name ?? `account-${user.id}`,
              issuer: TWO_FACTOR_ISSUER,
            }),
            // The secret rides in the signed challenge, encrypted, so nothing
            // is stored until the person proves their app can produce codes.
            challengeToken: await signChallenge({
              purpose: "setup",
              userId: user.id,
              secretEnc: encryptSecret(secret, encryptionKey()),
            }),
          };
        }

        return { status: "signed_in" as const, ...(await startSession(ctx, user)) };
      }),
    /** Second step for an account that already has an authenticator. */
    verifyTotp: publicProcedure
      .input(
        z.object({
          challengeToken: z.string().min(1).max(4096),
          code: z.string().min(1).max(32),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const claims = await readChallenge(input.challengeToken, "verify");
        const user = await getUserById(claims.userId);
        if (!user) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "No such account." });
        }
        const result = await checkSecondFactor(user, input.code);
        return {
          ...(await startSession(ctx, user)),
          usedRecoveryCode: result.usedRecoveryCode,
          recoveryCodesLeft: Math.max(
            0,
            (user.twoFactor?.recoveryHashes.length ?? 0) -
              (result.usedRecoveryCode ? 1 : 0)
          ),
        };
      }),
    /**
     * Finishes linking an authenticator: the person types a code from the app
     * they just scanned, which proves the secret really reached it. Only then
     * is anything saved, and the recovery codes are shown exactly once.
     */
    confirmTotpSetup: publicProcedure
      .input(
        z.object({
          challengeToken: z.string().min(1).max(4096),
          code: z.string().min(1).max(32),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const claims = await readChallenge(input.challengeToken, "setup");
        if (claims.purpose !== "setup") {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "Bad setup step." });
        }
        const user = await getUserById(claims.userId);
        if (!user) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "No such account." });
        }
        if (user.twoFactor) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "An authenticator is already linked. Sign in again.",
          });
        }

        assertNotLocked(user.id);
        const secret = decryptSecret(claims.secretEnc, encryptionKey());
        const step = verifyTotp(secret, input.code);
        if (step === null) {
          recordFailure(user.id);
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message:
              "That code didn't match. Make sure the app shows this account, and use the current code.",
          });
        }

        const recoveryCodes = generateRecoveryCodes(10);
        const saved = await enableTwoFactor(user.id, {
          secretEnc: claims.secretEnc,
          lastStep: step,
          recoveryHashes: recoveryCodes.map(hashRecoveryCode),
        });
        if (!saved) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "An authenticator is already linked. Sign in again.",
          });
        }
        clearFailures(user.id);
        return { ...(await startSession(ctx, user)), recoveryCodes };
      }),
    twoFactorStatus: protectedProcedure.query(async ({ ctx }) => {
      const user = await getUserById(ctx.user.id);
      return {
        enabled: Boolean(user?.twoFactor),
        recoveryCodesLeft: user?.twoFactor?.recoveryHashes.length ?? 0,
      };
    }),
    /** New recovery codes, replacing the old ones. Needs a current code. */
    regenerateRecoveryCodes: protectedProcedure
      .input(z.object({ code: z.string().min(1).max(32) }))
      .mutation(async ({ ctx, input }) => {
        const user = await getUserById(ctx.user.id);
        if (!user?.twoFactor) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Two-step verification is not set up.",
          });
        }
        await checkSecondFactor(user, input.code);
        const recoveryCodes = generateRecoveryCodes(10);
        await replaceRecoveryCodes(user.id, recoveryCodes.map(hashRecoveryCode));
        return { recoveryCodes };
      }),
    /**
     * Deletes the account and everything in it.
     *
     * Ordered deliberately: records first, then devices, then the account. If
     * it fails part-way the account still exists, so the user can ask again —
     * whereas deleting the account first would orphan the records with no
     * owner left to reach them.
     */
    deleteAccount: protectedProcedure
      .input(z.object({ confirm: z.literal("delete everything") }))
      .mutation(async ({ ctx }) => {
        const deleted = await purgeOwner(ctx.user.id);
        // Page workspaces and events live in their own collections; without
        // this the cycle, finance and wellbeing pages survived account
        // deletion.
        const journal = await purgeMongoJournalForOwner(ctx.user.id);
        await purgeDevices(ctx.user.id);
        // Photos and documents backed up to the account go with it.
        await purgeFilesForOwner(ctx.user.id);
        await purgePushForOwner(ctx.user.id).catch(() => undefined);
        await purgeImportsForOwner(ctx.user.id).catch(() => undefined);
        // A connected Google Calendar: remove its calendar, revoke access.
        await disconnectCalendar(ctx.user.id).catch(() => undefined);
        await deleteUser(ctx.user.id);

        ctx.res.clearCookie(COOKIE_NAME, {
          ...getSessionCookieOptions(ctx.req),
          maxAge: -1,
        });
        return {
          deleted,
          workspaces: journal.states,
          events: journal.events,
        };
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),
  /**
   * The durable copy. Records are stored individually with a per-owner
   * sequence number so a client can pull only what it has not seen, and every
   * write states the revision it was made against so a replayed offline queue
   * cannot overwrite another device's edit.
   */
  records: router({
    pull: protectedProcedure
      .input(
        z.object({
          since: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(1000).default(500),
        })
      )
      .query(({ ctx, input }) =>
        pullRecords(ctx.user.id, input.since, input.limit)
      ),
    push: protectedProcedure
      .input(z.object({ writes: z.array(pushWriteSchema).max(200) }))
      .mutation(({ ctx, input }) => pushRecords(ctx.user.id, input.writes)),
    status: protectedProcedure.query(async ({ ctx }) => ({
      cursor: await currentCursor(ctx.user.id),
      records: await countRecords(ctx.user.id),
    })),
  }),
  /**
   * One row per device, each with its own cursor — the laptop being up to
   * date says nothing about what the tablet has seen.
   */
  devices: router({
    register: protectedProcedure
      .input(
        z.object({
          deviceId: z.string().min(1).max(100),
          label: z.string().trim().min(1).max(60),
          kind: z.string().min(1).max(20),
          cursor: z.number().int().min(0).optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        touchDevice({ ownerId: ctx.user.id, ...input })
      ),
    list: protectedProcedure.query(({ ctx }) => listDevices(ctx.user.id)),
    check: protectedProcedure
      .input(z.object({ deviceId: z.string().min(1).max(100) }))
      .query(({ ctx, input }) => isDeviceActive(ctx.user.id, input.deviceId)),
    rename: protectedProcedure
      .input(
        z.object({
          deviceId: z.string().min(1).max(100),
          label: z.string().trim().min(1).max(60),
        })
      )
      .mutation(({ ctx, input }) =>
        renameDevice(ctx.user.id, input.deviceId, input.label)
      ),
    /**
     * Cuts a device off. Marking it revoked alone would leave its session
     * working, so every session issued before now is ended too, and the
     * device doing the revoking gets a fresh one in the same answer. Other
     * devices the person still uses sign in again.
     */
    revoke: protectedProcedure
      .input(z.object({ deviceId: z.string().min(1).max(100) }))
      .mutation(async ({ ctx, input }) => {
        const revoked = await revokeDevice(ctx.user.id, input.deviceId);
        if (!revoked) return { revoked: false as const };
        await endSessionsBefore(ctx.user.id);
        const user = await getUserById(ctx.user.id);
        if (!user) return { revoked: true as const };
        const session = await startSession(ctx, user);
        return { revoked: true as const, sessionToken: session.sessionToken };
      }),
    // The account-deletion path the privacy requirements ask for.
    purge: protectedProcedure
      .input(z.object({ confirm: z.literal("delete everything") }))
      .mutation(async ({ ctx }) => {
        const deleted = await purgeOwner(ctx.user.id);
        await purgeDevices(ctx.user.id);
        await purgeFilesForOwner(ctx.user.id);
        await purgePushForOwner(ctx.user.id).catch(() => undefined);
        await purgeImportsForOwner(ctx.user.id).catch(() => undefined);
        return { deleted };
      }),
  }),
  /**
   * Web push, so a web app saved to an iPhone's Home Screen (and Chrome or
   * Edge anywhere) gets reminders while closed. The device plans them; the
   * server keeps time. See server/pushSender.ts for set-up.
   */
  push: router({
    config: publicProcedure.query(() => ({
      available: pushConfigured(),
      publicKey: pushConfigured() ? pushPublicKey() : "",
    })),
    status: protectedProcedure
      .input(z.object({ endpoint: z.string().url().max(1000) }))
      .query(async ({ ctx, input }) => ({
        subscribed: await hasSubscription(ctx.user.id, input.endpoint),
        planned: await plannedCount(ctx.user.id),
      })),
    subscribe: protectedProcedure
      .input(
        z.object({
          endpoint: z
            .string()
            .url()
            .max(1000)
            .refine(value => value.startsWith("https://"), "push endpoints are https"),
          keys: z.object({
            p256dh: z.string().min(1).max(200),
            auth: z.string().min(1).max(100),
          }),
          label: z.string().trim().min(1).max(60),
        })
      )
      .mutation(async ({ ctx, input }) => {
        await saveSubscription(ctx.user.id, {
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          label: input.label,
        });
        return { subscribed: true as const };
      }),
    unsubscribe: protectedProcedure
      .input(z.object({ endpoint: z.string().url().max(1000) }))
      .mutation(async ({ ctx, input }) => ({
        removed: await removeSubscription(ctx.user.id, input.endpoint),
      })),
    schedule: protectedProcedure
      .input(
        z.object({
          items: z
            .array(
              z.object({
                key: z.string().min(1).max(160),
                title: z.string().trim().min(1).max(120),
                body: z.string().max(300),
                at: z.string().datetime(),
              })
            )
            .max(400),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const now = Date.now();
        // Only the near future: nothing in the past, nothing past 16 days.
        const items = input.items
          .map(item => ({ ...item, at: new Date(item.at) }))
          .filter(
            item =>
              item.at.getTime() > now - 5 * 60_000 &&
              item.at.getTime() < now + 16 * 86_400_000
          );
        return replaceSchedule(ctx.user.id, items);
      }),
    test: protectedProcedure.mutation(async ({ ctx }) =>
      sendToOwner(ctx.user.id, {
        title: "Notifications are on",
        body: "Reminders will arrive here even when the tracker is closed.",
        tag: "push-test",
      })
    ),
  }),
  /**
   * Records read from a device or platform API (Android screen time, the
   * phone's calendar, Health Connect). Each device uploads only what it read
   * itself; every row keeps its source, device and external id, so repeat
   * imports update in place. See server/mongoImports.ts.
   */
  imports: router({
    upsert: protectedProcedure
      .input(
        z.object({
          source: z.enum(IMPORT_SOURCES),
          deviceId: z.string().min(1).max(100),
          deviceName: z.string().trim().min(1).max(60),
          items: z
            .array(
              z.object({
                externalId: z.string().min(1).max(200),
                category: z.enum(IMPORT_CATEGORIES),
                start: z.string().datetime(),
                end: z.string().datetime().nullable(),
                day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
                timeZone: z.string().min(1).max(64),
                value: z
                  .record(z.string().max(40), z.union([z.string().max(300), z.number().finite(), z.boolean(), z.null()]))
                  .refine(value => Object.keys(value).length <= 24, "too many fields"),
              })
            )
            .max(1000),
          replaceDays: z
            .object({
              category: z.enum(IMPORT_CATEGORIES),
              days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(62),
            })
            .optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        upsertImports({
          ownerId: ctx.user.id,
          source: input.source,
          deviceId: input.deviceId,
          deviceName: input.deviceName,
          replaceDays: input.replaceDays,
          items: input.items.map(item => ({
            ...item,
            start: new Date(item.start),
            end: item.end ? new Date(item.end) : null,
          })),
        })
      ),
    list: protectedProcedure
      .input(
        z.object({
          category: z.enum(IMPORT_CATEGORIES),
          from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
      )
      .query(({ ctx, input }) => listImports(ctx.user.id, input)),
    summary: protectedProcedure.query(({ ctx }) => importSummary(ctx.user.id)),
    remove: protectedProcedure
      .input(
        z.object({
          source: z.enum(IMPORT_SOURCES),
          deviceId: z.string().min(1).max(100).optional(),
          category: z.enum(IMPORT_CATEGORIES).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => ({ removed: await deleteImports(ctx.user.id, input) })),
  }),
  journal: router({
    connection: publicProcedure.query(async () => {
      const status = await mongoReadiness();
      return {
        ready: status.reachable,
        configured: status.configured,
        supported: status.supported,
      };
    }),
    state: router({
      list: protectedProcedure.query(({ ctx }) =>
        listMongoJournalStates(ctx.user.id)
      ),
      get: protectedProcedure
        .input(z.object({ scope: journalScopeSchema }))
        .query(({ ctx, input }) =>
          getMongoJournalState(ctx.user.id, input.scope)
        ),
      upsert: protectedProcedure
        .input(
          z.object({
            scope: journalScopeSchema,
            payload: journalPayloadSchema,
            // The stored version this device last saw; omitted by older clients.
            baseVersion: z.number().int().min(0).optional(),
          })
        )
        .mutation(({ ctx, input }) =>
          upsertMongoJournalState(ctx.user.id, input.scope, input.payload, input.baseVersion)
        ),
    }),
    events: router({
      list: protectedProcedure
        .input(
          z.object({
            scope: journalScopeSchema.optional(),
            limit: z.number().int().min(1).max(100).default(25),
          })
        )
        .query(({ ctx, input }) =>
          listMongoJournalEvents(ctx.user.id, input.limit, input.scope)
        ),
      record: protectedProcedure
        .input(
          z.object({
            scope: journalScopeSchema,
            kind: z.string().trim().min(1).max(64),
            summary: z.string().trim().min(1).max(240),
            metadata: journalPayloadSchema.optional(),
            occurredAt: z.date().optional(),
          })
        )
        .mutation(({ ctx, input }) =>
          recordMongoJournalEvent(ctx.user.id, input)
        ),
    }),
  }),
  /** Vision Board photo sorting; see server/photoSorting.ts. */
  vision: router({
    sortStatus: protectedProcedure.query(() => ({
      configured: photoSortingConfigured(),
    })),
    sortPhoto: protectedProcedure
      .input(sortImageSchema)
      .mutation(async ({ input }) => {
        assertSortingReady(1);
        try {
          return { area: await suggestArea(geminiClient(), input) };
        } catch (error) {
          if (pictureRejected(error)) return { area: null };
          throw sortingError(error);
        }
      }),
    /** Up to ten pictures in one request, for choosing many at once. */
    sortPhotos: protectedProcedure
      .input(z.object({ photos: z.array(sortImageSchema).min(1).max(SORT_BATCH) }))
      .mutation(async ({ input }) => {
        assertSortingReady(input.photos.length);
        try {
          return { areas: await suggestAreas(geminiClient(), input.photos) };
        } catch (error) {
          if (pictureRejected(error)) return { areas: input.photos.map(() => null) };
          throw sortingError(error);
        }
      }),
  }),
  /** Opt-in Google Calendar sync; see server/googleCalendar.ts. */
  calendar: router({
    status: protectedProcedure.query(({ ctx }) => calendarStatus(ctx.user.id)),
    connectUrl: protectedProcedure.mutation(async ({ ctx }) => {
      if (!calendarConfigured()) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Google Calendar isn't set up on this server yet.",
        });
      }
      return { url: await connectUrl(ctx.user.id) };
    }),
    sync: protectedProcedure
      .input(z.object({ items: z.array(calendarItemSchema).max(500) }))
      .mutation(({ ctx, input }) => syncCalendar(ctx.user.id, input.items)),
    events: protectedProcedure
      .input(z.object({ days: z.number().int().min(1).max(31).default(7) }))
      .query(({ ctx, input }) => upcomingEvents(ctx.user.id, input.days)),
    disconnect: protectedProcedure.mutation(({ ctx }) =>
      disconnectCalendar(ctx.user.id)
    ),
  }),
});

export type AppRouter = typeof appRouter;
