import { describe, expect, it } from "vitest";
import express from "express";
import { createLimiter, isLimitedPath, registerAuthRateLimit } from "./_core/rateLimit";

describe("auth rate limit", () => {
  it("allows the budget, refuses the next, and resets after the window", () => {
    const limiter = createLimiter({ max: 3, windowMs: 1000 });
    expect([1, 2, 3].map(() => limiter.take("a", 0))).toEqual([true, true, true]);
    expect(limiter.take("a", 10)).toBe(false);
    expect(limiter.take("b", 10)).toBe(true); // other addresses unaffected
    expect(limiter.retryAfter("a", 10)).toBe(1);
    expect(limiter.take("a", 1001)).toBe(true);
  });

  it("never grows past its key cap", () => {
    const limiter = createLimiter({ max: 1, windowMs: 1000, maxKeys: 2 });
    limiter.take("a", 0);
    limiter.take("b", 0);
    expect(limiter.take("c", 0)).toBe(false);
    expect(limiter.size()).toBe(2);
    expect(limiter.take("c", 2000)).toBe(true); // expired entries are swept
  });

  it("matches only sign-in procedures, batched or not", () => {
    expect(isLimitedPath("/auth.google")).toBe(true);
    expect(isLimitedPath("/records.pull,auth.verifyTotp")).toBe(true);
    expect(isLimitedPath("/records.push")).toBe(false);
    expect(isLimitedPath("/auth.me")).toBe(false);
  });

  it("answers 429 with Retry-After once the budget is spent", async () => {
    const app = express();
    registerAuthRateLimit(app, createLimiter({ max: 2, windowMs: 60_000 }));
    app.use("/api/trpc", (_req, res) => res.json({ ok: true }));
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    const post = (path: string) => fetch(`http://127.0.0.1:${port}/api/trpc/${path}`, { method: "POST" });
    try {
      expect((await post("auth.google")).status).toBe(200);
      expect((await post("auth.google")).status).toBe(200);
      const refused = await post("auth.google");
      expect(refused.status).toBe(429);
      expect(refused.headers.get("retry-after")).toBeTruthy();
      expect(await refused.json()).toMatchObject({ error: "too-many-attempts" });
      expect((await post("records.push")).status).toBe(200);
    } finally {
      server.close();
    }
  });
});
