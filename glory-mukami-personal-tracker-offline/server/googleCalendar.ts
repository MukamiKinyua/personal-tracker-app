/**
 * Google Calendar sync.
 *
 * Opt-in and separate from Google Sign-In: signing in proves who you are and
 * nothing more. Connecting a calendar is its own consent, for two narrow
 * scopes:
 *
 *  - calendar.app.created — create one secondary calendar ("Personal
 *    Tracker") and manage the events on it. The journal's dated items are
 *    written there, never to the person's own calendars.
 *  - calendar.events.readonly — read upcoming events, so the journal can show
 *    what is already in the person's day. Read-only: nothing of theirs is
 *    changed or deleted.
 *
 * The journal stays the source of truth for its own items: each sync makes
 * the Personal Tracker calendar match what the journal holds, adding,
 * updating and removing events. The refresh token is stored AES-GCM
 * encrypted, and disconnecting revokes it and removes the calendar.
 */

import { createHash } from "node:crypto";
import type { Express } from "express";
import { jwtVerify, SignJWT } from "jose";
import { getMongoDb } from "./mongo";
import { decryptSecret, encryptSecret } from "./totp";
import { encryptionKey } from "./twoFactor";

export const CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.app.created",
  "https://www.googleapis.com/auth/calendar.events.readonly",
];
export const CALENDAR_NAME = "Personal Tracker";
export const CALLBACK_PATH = "/api/calendar/google/callback";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

function clientId() {
  return process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
}
function clientSecret() {
  return process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
}
/** The full callback URL registered in Google Cloud, e.g. https://host/api/calendar/google/callback */
function redirectUri() {
  return process.env.GOOGLE_CALENDAR_REDIRECT_URI?.trim() ?? "";
}
/** Where to send the browser after connecting; defaults to the same origin. */
function appUrl() {
  return (process.env.APP_URL?.trim() || "/").replace(/\/+$/, "") || "/";
}

export function calendarConfigured(): boolean {
  return Boolean(clientId() && clientSecret() && redirectUri());
}

// ---------------------------------------------------------------------------
// The journal's items, as calendar events (pure; tested)
// ---------------------------------------------------------------------------

export type CalendarItem = {
  /** Stable across syncs: "<source>:<id>". */
  key: string;
  title: string;
  /** "YYYY-MM-DD" (all day) or local "YYYY-MM-DDTHH:mm". */
  date: string;
  /** An exact instant (a reminder), in epoch ms; wins over `date`. */
  atMs?: number;
  /** IANA zone the local date/time is in, e.g. "Africa/Nairobi". */
  timeZone: string;
};

export type GoogleEventBody = {
  summary: string;
  description: string;
  start: { date?: string; dateTime?: string; timeZone?: string };
  end: { date?: string; dateTime?: string; timeZone?: string };
  extendedProperties: { private: { ptKey: string } };
  reminders: { useDefault: boolean };
  transparency: "transparent";
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/;

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMinutesLocal(local: string, minutes: number): string {
  // Local wall-clock arithmetic, done in UTC so no zone shifts it.
  const d = new Date(`${local}:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return d.toISOString().slice(0, 19);
}

/** One journal item as a Google event, or null if its date can't be read. */
export function eventFor(item: CalendarItem): GoogleEventBody | null {
  const base = {
    summary: item.title.trim().slice(0, 200) || "Journal item",
    description: "From your Personal Tracker journal. Edit it there; changes here are replaced on the next sync.",
    extendedProperties: { private: { ptKey: item.key } },
    reminders: { useDefault: false },
    transparency: "transparent" as const,
  };
  if (typeof item.atMs === "number" && Number.isFinite(item.atMs)) {
    const start = new Date(item.atMs);
    const end = new Date(item.atMs + 30 * 60_000);
    return {
      ...base,
      start: { dateTime: start.toISOString(), timeZone: item.timeZone },
      end: { dateTime: end.toISOString(), timeZone: item.timeZone },
    };
  }
  if (DATE_ONLY.test(item.date)) {
    return { ...base, start: { date: item.date }, end: { date: addDays(item.date, 1) } };
  }
  const timed = LOCAL_DATE_TIME.exec(item.date);
  if (timed) {
    const local = `${timed[1]}T${timed[2]}:${timed[3]}`;
    return {
      ...base,
      start: { dateTime: `${local}:00`, timeZone: item.timeZone },
      end: { dateTime: addMinutesLocal(local, 60), timeZone: item.timeZone },
    };
  }
  return null;
}

/** Changes when, and only when, the event Google should hold changes. */
export function eventHash(body: GoogleEventBody): string {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 16);
}

export type SyncPlan = {
  create: Array<{ key: string; body: GoogleEventBody; hash: string }>;
  update: Array<{ key: string; eventId: string; body: GoogleEventBody; hash: string }>;
  remove: Array<{ key: string; eventId: string }>;
};

/** What to send so the calendar matches the journal (pure; tested). */
export function planSync(
  items: CalendarItem[],
  links: Array<{ key: string; eventId: string; hash: string }>
): SyncPlan {
  const plan: SyncPlan = { create: [], update: [], remove: [] };
  const linkByKey = new Map(links.map(link => [link.key, link]));
  const wanted = new Set<string>();
  for (const item of items) {
    const body = eventFor(item);
    if (!body || wanted.has(item.key)) continue;
    wanted.add(item.key);
    const hash = eventHash(body);
    const link = linkByKey.get(item.key);
    if (!link) plan.create.push({ key: item.key, body, hash });
    else if (link.hash !== hash) plan.update.push({ key: item.key, eventId: link.eventId, body, hash });
  }
  for (const link of links) {
    if (!wanted.has(link.key)) plan.remove.push({ key: link.key, eventId: link.eventId });
  }
  return plan;
}

// ---------------------------------------------------------------------------
// The consent round trip
// ---------------------------------------------------------------------------

function stateKey(): Uint8Array {
  return createHash("sha256")
    .update(`${process.env.JWT_SECRET ?? ""}:calendar-oauth-state`)
    .digest();
}

/** Signed, short-lived: the callback trusts only a state this server issued. */
export async function signState(ownerId: number): Promise<string> {
  return new SignJWT({ uid: ownerId, purpose: "calendar-connect" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(stateKey());
}

export async function verifyState(state: string): Promise<number> {
  const { payload } = await jwtVerify(state, stateKey(), { algorithms: ["HS256"] });
  if (payload.purpose !== "calendar-connect" || typeof payload.uid !== "number") {
    throw new Error("That calendar connection link is not valid.");
  }
  return payload.uid;
}

export async function connectUrl(ownerId: number): Promise<string> {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: CALENDAR_SCOPES.join(" "),
    access_type: "offline",
    // Always ask, so Google always returns a refresh token.
    prompt: "consent",
    include_granted_scopes: "false",
    state: await signState(ownerId),
  });
  return `${AUTH_URL}?${params}`;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

type Connection = {
  ownerId: number;
  refreshTokenEnc: string;
  calendarId: string;
  connectedAt: Date;
  lastSyncAt: Date | null;
  lastError: string | null;
};
type Link = { ownerId: number; key: string; eventId: string; hash: string };

let indexes: Promise<void> | null = null;
async function stores() {
  const db = await getMongoDb();
  const connections = db.collection<Connection>("calendar_connections");
  const links = db.collection<Link>("calendar_links");
  indexes ??= Promise.all([
    connections.createIndex({ ownerId: 1 }, { unique: true, name: "owner_unique" }),
    links.createIndex({ ownerId: 1, key: 1 }, { unique: true, name: "owner_key_unique" }),
  ]).then(() => undefined);
  await indexes;
  return { connections, links };
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

const accessTokens = new Map<number, { token: string; expiresAt: number }>();

async function tokenRequest(body: Record<string, string>) {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(String(json.error_description ?? json.error ?? `Google token error ${response.status}`));
    (error as Error & { code?: string }).code = String(json.error ?? "");
    throw error;
  }
  return json;
}

async function accessTokenFor(connection: Connection): Promise<string> {
  const cached = accessTokens.get(connection.ownerId);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  try {
    const json = await tokenRequest({
      client_id: clientId(),
      client_secret: clientSecret(),
      grant_type: "refresh_token",
      refresh_token: decryptSecret(connection.refreshTokenEnc, encryptionKey()),
    });
    const token = String(json.access_token);
    accessTokens.set(connection.ownerId, {
      token,
      expiresAt: Date.now() + Number(json.expires_in ?? 3000) * 1000,
    });
    return token;
  } catch (error) {
    // Revoked or expired consent: forget the connection so the app offers
    // to connect again instead of failing every sync.
    if ((error as { code?: string }).code === "invalid_grant") {
      await forgetConnection(connection.ownerId);
      throw new Error("Google Calendar access was removed. Connect again to keep syncing.");
    }
    throw error;
  }
}

async function google(
  token: string,
  method: string,
  path: string,
  body?: unknown
): Promise<Record<string, unknown>> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return {};
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const error = new Error(
      String((json.error as { message?: string } | undefined)?.message ?? `Google Calendar error ${response.status}`)
    );
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
  return json;
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

async function forgetConnection(ownerId: number) {
  const { connections, links } = await stores();
  accessTokens.delete(ownerId);
  await connections.deleteOne({ ownerId });
  await links.deleteMany({ ownerId });
}

export async function calendarStatus(ownerId: number) {
  if (!calendarConfigured()) return { configured: false, connected: false } as const;
  const { connections } = await stores();
  const connection = await connections.findOne({ ownerId });
  return {
    configured: true,
    connected: Boolean(connection),
    calendarName: CALENDAR_NAME,
    lastSyncAt: connection?.lastSyncAt?.toISOString() ?? null,
    lastError: connection?.lastError ?? null,
  } as const;
}

async function finishConnect(code: string, ownerId: number) {
  const json = await tokenRequest({
    client_id: clientId(),
    client_secret: clientSecret(),
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(),
  });
  const refreshToken = typeof json.refresh_token === "string" ? json.refresh_token : "";
  if (!refreshToken) throw new Error("Google did not grant lasting access. Try connecting again.");
  const token = String(json.access_token);
  accessTokens.set(ownerId, { token, expiresAt: Date.now() + Number(json.expires_in ?? 3000) * 1000 });

  const { connections, links } = await stores();
  const existing = await connections.findOne({ ownerId });
  let calendarId = existing?.calendarId ?? "";
  if (!calendarId) {
    const created = await google(token, "POST", "/calendars", {
      summary: CALENDAR_NAME,
      description: "Dates from your Personal Tracker journal: assignments, document renewals and reminders.",
    });
    calendarId = String(created.id);
    await links.deleteMany({ ownerId });
  }
  await connections.updateOne(
    { ownerId },
    {
      $set: {
        refreshTokenEnc: encryptSecret(refreshToken, encryptionKey()),
        calendarId,
        connectedAt: new Date(),
        lastError: null,
      },
      $setOnInsert: { lastSyncAt: null },
    },
    { upsert: true }
  );
}

export async function syncCalendar(ownerId: number, items: CalendarItem[]) {
  const { connections, links } = await stores();
  const connection = await connections.findOne({ ownerId });
  if (!connection) return { connected: false, created: 0, updated: 0, removed: 0 } as const;
  const token = await accessTokenFor(connection);
  const existing = await links.find({ ownerId }).toArray();
  const plan = planSync(items, existing);
  const calendar = `/calendars/${encodeURIComponent(connection.calendarId)}/events`;
  let created = 0;
  let updated = 0;
  let removed = 0;
  try {
    for (const entry of plan.create) {
      const event = await google(token, "POST", calendar, entry.body);
      await links.updateOne(
        { ownerId, key: entry.key },
        { $set: { eventId: String(event.id), hash: entry.hash } },
        { upsert: true }
      );
      created++;
    }
    for (const entry of plan.update) {
      try {
        await google(token, "PUT", `${calendar}/${encodeURIComponent(entry.eventId)}`, entry.body);
        await links.updateOne({ ownerId, key: entry.key }, { $set: { hash: entry.hash } });
      } catch (error) {
        // Deleted in Google: put it back, since the journal still has it.
        if ((error as { status?: number }).status !== 404 && (error as { status?: number }).status !== 410) throw error;
        const event = await google(token, "POST", calendar, entry.body);
        await links.updateOne({ ownerId, key: entry.key }, { $set: { eventId: String(event.id), hash: entry.hash } });
      }
      updated++;
    }
    for (const entry of plan.remove) {
      try {
        await google(token, "DELETE", `${calendar}/${encodeURIComponent(entry.eventId)}`);
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status !== 404 && status !== 410) throw error;
      }
      await links.deleteOne({ ownerId, key: entry.key });
      removed++;
    }
    await connections.updateOne({ ownerId }, { $set: { lastSyncAt: new Date(), lastError: null } });
  } catch (error) {
    await connections.updateOne({ ownerId }, { $set: { lastError: (error as Error).message.slice(0, 200) } });
    throw error;
  }
  return { connected: true, created, updated, removed } as const;
}

export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
};

/** The person's own upcoming events, read-only, from their primary calendar. */
export async function upcomingEvents(ownerId: number, days: number): Promise<CalendarEvent[]> {
  const { connections } = await stores();
  const connection = await connections.findOne({ ownerId });
  if (!connection) return [];
  const token = await accessTokenFor(connection);
  const now = new Date();
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + days * 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "50",
  });
  const json = await google(token, "GET", `/calendars/primary/events?${params}`);
  const items = Array.isArray(json.items) ? (json.items as Array<Record<string, any>>) : [];
  return items
    .filter(event => event.status !== "cancelled")
    .map(event => ({
      id: String(event.id),
      title: String(event.summary ?? "Busy"),
      start: String(event.start?.dateTime ?? event.start?.date ?? ""),
      end: String(event.end?.dateTime ?? event.end?.date ?? ""),
      allDay: Boolean(event.start?.date && !event.start?.dateTime),
    }));
}

export async function disconnectCalendar(ownerId: number) {
  const { connections } = await stores();
  const connection = await connections.findOne({ ownerId });
  if (!connection) return { disconnected: true };
  try {
    const token = await accessTokenFor(connection);
    // Remove the calendar this app made, then give the access back.
    await google(token, "DELETE", `/calendars/${encodeURIComponent(connection.calendarId)}`).catch(() => undefined);
    await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: decryptSecret(connection.refreshTokenEnc, encryptionKey()) }),
    }).catch(() => undefined);
  } catch {
    // Already revoked on Google's side: nothing more to undo there.
  }
  await forgetConnection(ownerId);
  return { disconnected: true };
}

// ---------------------------------------------------------------------------
// The callback Google redirects back to
// ---------------------------------------------------------------------------

export function registerCalendarRoutes(app: Express) {
  app.get(CALLBACK_PATH, async (req, res) => {
    const back = (outcome: string) => {
      const base = appUrl();
      const sep = base.includes("?") ? "&" : "?";
      res.redirect(302, `${base}${sep}view=integrations&calendar=${encodeURIComponent(outcome)}`);
    };
    if (!calendarConfigured()) return back("not-configured");
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return back(error === "access_denied" ? "declined" : "error");
    if (!code || !state) return back("error");
    try {
      const ownerId = await verifyState(state);
      await finishConnect(code, ownerId);
      back("connected");
    } catch (err) {
      console.error("[calendar] connect failed:", (err as Error).message);
      back("error");
    }
  });
}
