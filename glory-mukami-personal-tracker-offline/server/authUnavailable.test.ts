import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const ctx = (extra: Partial<TrpcContext>): TrpcContext => ({
  req: { headers: {}, protocol: "https" } as TrpcContext["req"],
  res: { clearCookie: () => undefined, cookie: () => undefined } as unknown as TrpcContext["res"],
  user: null,
  ...extra,
});

describe("signed-in procedures when the database is down", () => {
  it("answers SERVICE_UNAVAILABLE, not UNAUTHORIZED, so the app keeps its session", async () => {
    const caller = appRouter.createCaller(ctx({ authUnavailable: true }));
    await expect(caller.records.status()).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("still answers UNAUTHORIZED when there is simply no session", async () => {
    const caller = appRouter.createCaller(ctx({}));
    await expect(caller.records.status()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
