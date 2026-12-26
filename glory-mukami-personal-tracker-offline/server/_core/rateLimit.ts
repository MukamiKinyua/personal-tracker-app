/**
 * A small per-address limit on the sign-in steps.
 *
 * Two-step codes already lock an account after repeated wrong guesses
 * (twoFactor.ts). This adds the missing per-client limit, so one address
 * cannot hammer Google token checks or spread guesses across accounts.
 * In memory on purpose: one server process, nothing to configure, and a
 * restart only ever forgives.
 *
 * Behind a host's proxy (Render, Fly) every request arrives from the proxy,
 * so set TRUST_PROXY_HOPS=1 there; otherwise everyone shares one budget.
 * It stays off by default because trusting a proxy that is not there would
 * let a client choose its own address.
 */
import type express from "express";

/** Procedures that start or finish a sign-in, or check a two-step code. */
const LIMITED = ["auth.google", "auth.verifyTotp", "auth.confirmTotpSetup", "auth.regenerateRecoveryCodes"];

export type Limiter = {
  /** True when the request is within budget; counts it either way. */
  take: (key: string, now?: number) => boolean;
  /** Seconds until the key's window resets. */
  retryAfter: (key: string, now?: number) => number;
  size: () => number;
};

export function createLimiter({ max, windowMs, maxKeys = 10_000 }: { max: number; windowMs: number; maxKeys?: number }): Limiter {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const sweep = (now: number) => {
    hits.forEach((entry, key) => {
      if (entry.resetAt <= now) hits.delete(key);
    });
  };
  return {
    take(key, now = Date.now()) {
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        if (hits.size >= maxKeys) sweep(now);
        // Still full of live windows: refuse rather than grow without bound.
        if (hits.size >= maxKeys) return false;
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      return entry.count <= max;
    },
    retryAfter(key, now = Date.now()) {
      const entry = hits.get(key);
      return entry ? Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) : 0;
    },
    size: () => hits.size,
  };
}

/** Whether a tRPC path (single or batched, "a.b,c.d") names a limited procedure. */
export function isLimitedPath(path: string): boolean {
  const names = decodeURIComponent(path.replace(/^\/+/, "").split("?")[0]).split(",");
  return names.some(name => LIMITED.includes(name));
}

export function registerAuthRateLimit(app: express.Express, limiter = createLimiter({ max: 30, windowMs: 10 * 60_000 })) {
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (Number.isInteger(hops) && hops > 0) app.set("trust proxy", hops);
  app.use("/api/trpc", (req, res, next) => {
    if (req.method !== "POST" || !isLimitedPath(req.path)) return next();
    const key = req.ip ?? "unknown";
    if (limiter.take(key)) return next();
    res.setHeader("Retry-After", String(limiter.retryAfter(key)));
    return res.status(429).json({ error: "too-many-attempts", message: "Too many sign-in attempts. Wait a few minutes and try again." });
  });
}
