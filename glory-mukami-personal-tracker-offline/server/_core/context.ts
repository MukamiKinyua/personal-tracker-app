import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { parse as parseCookies } from "cookie";
import { COOKIE_NAME } from "../../shared/const";
import type { User } from "../../drizzle/schema";
import { readSessionToken } from "../googleAuth";
import { getUserById, type StoredUser } from "../mongoUsers";
import { sdk } from "./sdk";

/** A valid session whose account could not be looked up (database down). */
export class AccountLookupUnavailable extends Error {
  constructor(cause: unknown) {
    super("The account could not be checked right now.");
    this.name = "AccountLookupUnavailable";
    this.cause = cause;
  }
}

/**
 * Presents a Mongo-stored account in the shape the rest of the server already
 * expects, so a Google session and a Manus session are indistinguishable to
 * every procedure downstream.
 */
function asUser(stored: StoredUser): User {
  return {
    id: stored.id,
    openId: stored.openId,
    name: stored.name,
    email: stored.email,
    loginMethod: stored.provider,
    role: stored.role,
    createdAt: stored.createdAt,
    updatedAt: stored.lastSignedIn,
    lastSignedIn: stored.lastSignedIn,
  } as User;
}

/**
 * Resolves the signed-in account from this server's own session cookie.
 *
 * Kept separate from the Manus SDK path so the app can stand on its own — the
 * Android build has no Manus OAuth server to talk to, and an account it cannot
 * reach is an account that does not survive reinstalling the app.
 */
async function userFromSession(
  req: CreateExpressContextOptions["req"]
): Promise<User | null> {
  // Parsed from the header directly: no cookie-parser middleware is installed,
  // so `req.cookies` is always undefined and reading it would silently mean
  // nobody is ever signed in.
  const header = req.headers?.cookie;
  const fromCookie = header ? parseCookies(header)[COOKIE_NAME] : undefined;

  // The same token may arrive as a bearer header instead: the Android build
  // is served from inside the APK and cannot depend on a cookie for another
  // origin surviving its WebView. Either carries identical claims.
  const authorization = req.headers?.authorization;
  const fromHeader =
    typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length).trim()
      : undefined;

  const raw = fromCookie ?? fromHeader;
  if (!raw) return null;

  const claims = await readSessionToken(raw);
  if (!claims) return null;

  let stored: StoredUser | null;
  try {
    stored = await getUserById(claims.userId);
  } catch (error) {
    // The session itself is valid; the database could not be asked about
    // it. That is "try again", not "you are signed out".
    throw new AccountLookupUnavailable(error);
  }
  // A session naming an account that no longer exists is signed out, not an
  // error — this is the path a deleted account takes.
  if (!stored || stored.openId !== claims.openId) return null;
  // Revoking a device signs out every session issued before the revoke.
  if (stored.sessionsValidAfter && claims.issuedAtMs < new Date(stored.sessionsValidAfter).getTime()) return null;

  return asUser(stored);
}

/**
 * Who is calling a plain HTTP route (one that bypasses tRPC), by the same two
 * routes createContext uses: this server's own session, then the Manus one.
 */
export async function authenticateUser(
  req: CreateExpressContextOptions["req"]
): Promise<User | null> {
  try {
    const own = await userFromSession(req);
    if (own) return own;
  } catch (error) {
    if (error instanceof AccountLookupUnavailable) throw error;
    // Fall through to the Manus session.
  }
  try {
    return await sdk.authenticateRequest(req);
  } catch {
    return null;
  }
}

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
  /** Set when a valid session could not be checked because the database is down. */
  authUnavailable?: boolean;
};

export async function createContext(
  opts: CreateExpressContextOptions
): Promise<TrpcContext> {
  let user: User | null = null;
  let authUnavailable = false;

  // This server's own session first: it is the one the Android build uses, it
  // needs no external service, and it is cheap to check.
  try {
    user = await userFromSession(opts.req);
  } catch (error) {
    user = null;
    authUnavailable = error instanceof AccountLookupUnavailable;
  }

  if (!user && !authUnavailable) {
    try {
      user = await sdk.authenticateRequest(opts.req);
    } catch {
      // Authentication is optional for public procedures.
      user = null;
    }
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
    authUnavailable,
  };
}
