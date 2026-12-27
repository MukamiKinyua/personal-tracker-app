import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerAuthRateLimit } from "./rateLimit";
import { registerCors } from "./cors";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { registerFileRoutes } from "../filesRoutes";
import { registerCalendarRoutes } from "../googleCalendar";
import { registerPushTick, startPushScheduler } from "../pushSender";
import compression from "compression";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

/**
 * Settings the server can start without but cannot do its job without. Each
 * is reported once at startup, by name only (never the value), so a missing
 * one is obvious in the log instead of surfacing later as failed sign-ins.
 */
function warnAboutMissingSettings() {
  const problems: string[] = [];
  if (!process.env.MONGODB_URI?.trim()) problems.push("MONGODB_URI is not set: accounts, sync and backups are off.");
  const secret = process.env.JWT_SECRET?.trim() ?? "";
  if (!secret) problems.push("JWT_SECRET is not set: nobody can stay signed in.");
  else if (secret.length < 32) problems.push("JWT_SECRET is shorter than 32 characters: use a longer random value.");
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) problems.push("GOOGLE_CLIENT_ID is not set: Google sign-in is off.");
  for (const problem of problems) console.warn(`[Config] ${problem}`);
}

async function startServer() {
  warnAboutMissingSettings();
  const app = express();
  const server = createServer(app);
  // The app's script and stylesheet are about 2 MB uncompressed and roughly a
  // fifth of that gzipped; without this every first visit pays for all of it.
  // Already-compressed media (png, jpg, mp4) is skipped by the default filter.
  app.use(compression());
  // Basic hardening headers. A content security policy is left out on
  // purpose: Google sign-in and the inline styles would need a tuned one.
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    next();
  });
  // Configure body parser with larger size limit for file uploads
  // Before anything that answers under /api, so preflights never reach a
  // handler that would want a body or a session first.
  registerCors(app);
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  // A body that is not valid JSON (or too large) gets a short JSON answer,
  // not Express's HTML error page with a stack trace.
  app.use(
    (
      err: { type?: string; status?: number },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "invalid-json" });
      if (err?.type === "entity.too.large") return res.status(413).json({ error: "body-too-large" });
      return next(err);
    }
  );
  registerStorageProxy(app);
  registerOAuthRoutes(app);
  registerFileRoutes(app);
  registerCalendarRoutes(app);
  registerPushTick(app);
  // Per-address limit on the sign-in steps, ahead of the API itself.
  registerAuthRateLimit(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // An /api address nothing answered is a 404, not the app's HTML page.
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not-found" });
  });
  // Errors thrown by a route's own body parser (an upload over its size
  // limit, for one) answer in JSON too, without a stack trace.
  app.use(
    "/api",
    (
      err: { type?: string; status?: number },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) return next(err);
      if (err?.type === "entity.too.large") return res.status(413).json({ error: "body-too-large" });
      if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "invalid-body" });
      console.error("[API] Unhandled error", err);
      return res.status(err?.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({ error: "server-error" });
    }
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    // Sends planned web push notifications once a minute (when configured).
    startPushScheduler();
  });
}

startServer().catch(console.error);
