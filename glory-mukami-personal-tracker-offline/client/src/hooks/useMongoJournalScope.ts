import { useAuth } from "@/_core/hooks/useAuth";
import { readMark, writeMark } from "@/lib/scopeSync";
import { trpc } from "@/lib/trpc";
import {
  conflictBackupKey,
  decideHydration,
  payloadFingerprint,
  readSyncMeta,
  writeSyncMeta,
  type PageSyncMeta,
} from "@/lib/pageSync";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import { useIsJournalGhost } from "./journalGhost";

type ScopeOptions<T extends Record<string, unknown>> = {
  scope: string;
  payload: T;
  hydrate: (payload: Partial<T>) => void;
  delay?: number;
};

/** How often unsaved changes are retried, and how often an open page asks
 * whether another device has changed it. */
const RETRY_MS = 30_000;

/**
 * Gradually migrates an existing tracker’s page-local state without changing its
 * interaction model. It remains local when the owner is signed out or MongoDB
 * has not yet been configured; no credential or readiness detail is rendered.
 *
 * Saves are versioned (see lib/pageSync.ts): changes made offline are uploaded
 * when the connection returns instead of being replaced by the server's older
 * copy, and a save based on an out-of-date copy is refused by the server
 * rather than overwriting another device's newer changes. When both sides
 * changed, the server's copy is shown and this device's copy is kept as a
 * backup in local storage, and the person is told.
 *
 * An open page also picks up changes made on another device: on returning to
 * the app, on reconnecting and every half minute. The "edited" mark from
 * lib/scopeSync.ts is kept in step, so the sign-in sync and adding from a file
 * never take the account's copy over changes this device has not sent yet.
 */
export function useMongoJournalScope<T extends Record<string, unknown>>({
  scope,
  payload,
  hydrate,
  delay = 500,
}: ScopeOptions<T>) {
  const auth = useAuth();
  // A ghost copy reads exactly like the real page - it has to, or the turning
  // leaf would show different data from the page it is standing in for - but it
  // never writes.
  const isGhost = useIsJournalGhost();
  const connection = trpc.journal.connection.useQuery(undefined, {
    retry: 1,
    retryDelay: 750,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
    refetchInterval: query => (query.state.data?.ready ? false : RETRY_MS),
  });
  const enabled = auth.isAuthenticated && connection.data?.ready === true;
  const stateQuery = trpc.journal.state.get.useQuery(
    { scope },
    {
      enabled,
      retry: false,
      refetchOnWindowFocus: "always",
      refetchOnReconnect: "always",
      refetchInterval: RETRY_MS,
    }
  );
  const owner = String(auth.user?.id ?? "guest");
  const hydratedOwner = useRef<number | null>(null);
  const hydratedLocalKey = useRef("");
  const payloadKey = useMemo(() => JSON.stringify(payload), [payload]);
  const latest = useRef({ payload, payloadKey });
  latest.current = { payload, payloadKey };
  const localStorageKey = `glory-personal-tracker:${scope}:${auth.user?.id ?? "guest"}`;

  const meta = useCallback((): PageSyncMeta => {
    const current = readSyncMeta(window.localStorage, localStorageKey);
    try {
      // Changes written by the older sync, or held back by the sign-in sync.
      if (readMark(scope, owner) === "edited") return { ...current, dirty: true };
    } catch {
      // Storage blocked: the sync meta alone decides.
    }
    return current;
  }, [localStorageKey, owner, scope]);
  const setMeta = useCallback(
    (next: PageSyncMeta) => {
      writeSyncMeta(window.localStorage, localStorageKey, next);
      try {
        writeMark(scope, owner, next.dirty ? "edited" : null);
      } catch {
        // Storage blocked: nothing more to keep in step.
      }
    },
    [localStorageKey, owner, scope]
  );

  /** Keeps this device's copy somewhere safe before the server's replaces it. */
  const backUpLocal = useCallback(
    (announce: boolean) => {
      try {
        window.localStorage.setItem(conflictBackupKey(localStorageKey, Date.now()), latest.current.payloadKey);
      } catch {
        // Storage full or blocked; the server copy still stands.
      }
      if (announce) {
        toast("This page was also changed on another device", {
          description:
            "Its newer version is shown. What you changed here while offline was kept as a backup copy on this device.",
        });
      }
    },
    [localStorageKey]
  );

  const utils = trpc.useUtils();
  const saveState = trpc.journal.state.upsert.useMutation({
    onSuccess: (result, variables) => {
      if (!result) return;
      // Keep the cached copy current, so a page opened again this session
      // never starts from an older version than this device just saved.
      const { conflict, ...state } = result;
      utils.journal.state.get.setData({ scope }, state);
      if (conflict) {
        // Someone else saved first: show theirs, keep ours as a backup.
        backUpLocal(true);
        setMeta({ version: result.version, dirty: false, synced: payloadFingerprint(JSON.stringify(result.payload)) });
        hydrate(result.payload as Partial<T>);
        return;
      }
      setMeta({ version: result.version, dirty: false, synced: payloadFingerprint(JSON.stringify(variables.payload)) });
    },
    onError: error => {
      // Stays marked unsaved; retried when the connection returns.
      console.warn(`[Persistence] Could not save ${scope}; local fallback remains active.`, error);
    },
  });
  const save = saveState.mutate;

  /** Uploads the current payload if it differs from what the server last accepted. */
  const pushIfChanged = useCallback(() => {
    if (!auth.user || hydratedOwner.current !== auth.user.id || saveState.isPending) return;
    const current = meta();
    const fingerprint = payloadFingerprint(latest.current.payloadKey);
    if (current.synced === fingerprint && !current.dirty) return;
    setMeta({ ...current, dirty: true });
    save({ scope, payload: latest.current.payload, baseVersion: current.version });
  }, [auth.user, meta, save, saveState.isPending, scope, setMeta]);

  useEffect(() => {
    if (hydratedLocalKey.current === localStorageKey) return;
    hydratedLocalKey.current = localStorageKey;
    try {
      const raw = window.localStorage.getItem(localStorageKey);
      if (!raw) return;
      const stored = JSON.parse(raw) as unknown;
      if (stored && typeof stored === "object") hydrate(stored as Partial<T>);
    } catch {
      // A blocked or malformed browser-local store must not stop the tracker.
    }
  }, [hydrate, localStorageKey]);

  useEffect(() => {
    if (isGhost) return;
    const flushLocalState = () => {
      try {
        window.localStorage.setItem(localStorageKey, JSON.stringify(payload));
      } catch {
        // Browser storage remains an enhancement and may be unavailable.
      }
    };
    window.addEventListener("pagehide", flushLocalState);
    return () => window.removeEventListener("pagehide", flushLocalState);
  }, [isGhost, localStorageKey, payload, payloadKey]);

  // The server's copy arrives: take it, keep ours, or keep both.
  useEffect(() => {
    if (
      !enabled ||
      !auth.user ||
      !stateQuery.isSuccess ||
      hydratedOwner.current === auth.user.id
    )
      return;
    const server = stateQuery.data;
    const current = meta();
    const decision = decideHydration(current, server?.version, Boolean(server?.payload));
    hydratedOwner.current = auth.user.id;
    if (isGhost) {
      if (server?.payload) hydrate(server.payload as Partial<T>);
      return;
    }
    if (decision === "stale-server") return;
    if (decision === "keep-local") {
      // Offline changes on a copy nobody else touched: upload them.
      setMeta({ ...current, version: server?.version ?? 0, dirty: true });
      save({ scope, payload: latest.current.payload, baseVersion: server?.version ?? 0 });
      return;
    }
    if (decision === "conflict") backUpLocal(current.version !== undefined);
    if (server?.payload) {
      // The page saved this payload itself, so its JSON is what the page will
      // hold once applied; if a page reshapes it, the next settle simply
      // uploads once more against this version.
      setMeta({ version: server.version, dirty: false, synced: payloadFingerprint(JSON.stringify(server.payload)) });
      hydrate(server.payload as Partial<T>);
    } else {
      setMeta({ ...current, version: 0 });
    }
  }, [auth.user, backUpLocal, enabled, hydrate, isGhost, meta, save, scope, setMeta, stateQuery.data, stateQuery.isSuccess]);

  // Later refreshes: another device saved a newer copy. Take it when nothing
  // here is waiting to be sent; otherwise the next save is refused as out of
  // date and the conflict is handled there (theirs shown, ours kept).
  useEffect(() => {
    if (!enabled || !auth.user || !stateQuery.isSuccess || hydratedOwner.current !== auth.user.id) return;
    const server = stateQuery.data;
    if (!server?.payload) return;
    const current = meta();
    if (current.version !== undefined && server.version <= current.version) return;
    if (isGhost) {
      hydrate(server.payload as Partial<T>);
      return;
    }
    if (current.dirty) {
      pushIfChanged();
      return;
    }
    setMeta({ version: server.version, dirty: false, synced: payloadFingerprint(JSON.stringify(server.payload)) });
    try {
      window.localStorage.setItem(localStorageKey, JSON.stringify(server.payload));
    } catch {
      // Browser storage is an enhancement.
    }
    hydrate(server.payload as Partial<T>);
  }, [auth.user, enabled, hydrate, isGhost, localStorageKey, meta, pushIfChanged, setMeta, stateQuery.data, stateQuery.isSuccess]);

  // Every settled change: kept on this device, then offered to the server.
  useEffect(() => {
    if (isGhost) return;
    if (hydratedLocalKey.current !== localStorageKey) return;
    const timeout = window.setTimeout(() => {
      try {
        window.localStorage.setItem(localStorageKey, payloadKey);
      } catch {
        // Browser storage is an enhancement; Mongo remains the durable path.
      }
      if (!auth.user) return;
      const current = meta();
      if (current.synced === payloadFingerprint(payloadKey) && !current.dirty) return;
      // Changed since the server last had it: unsaved until the server says so.
      if (!current.dirty) setMeta({ ...current, dirty: true });
      if (enabled) pushIfChanged();
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [auth.user, delay, enabled, isGhost, localStorageKey, meta, payloadKey, pushIfChanged, setMeta]);

  // Unsaved changes are retried when the browser comes back online, and
  // every so often while the server could not be reached.
  useEffect(() => {
    if (isGhost || !enabled) return;
    const retry = () => {
      if (meta().dirty) pushIfChanged();
    };
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, RETRY_MS);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(timer);
    };
  }, [enabled, isGhost, meta, pushIfChanged]);

  return {
    enabled,
    isHydrating: enabled && !stateQuery.isSuccess,
    isSaving: saveState.isPending,
    persistenceUnavailable:
      Boolean(connection.error) || Boolean(stateQuery.error) || Boolean(saveState.error),
  };
}
