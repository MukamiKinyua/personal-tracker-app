import { useAuth } from "@/_core/hooks/useAuth";
import { readMark, scopeKey, writeMark } from "@/lib/scopeSync";
import { trpc } from "@/lib/trpc";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIsJournalGhost } from "./journalGhost";

type ScopeOptions<T extends Record<string, unknown>> = {
  scope: string;
  payload: T;
  hydrate: (payload: Partial<T>) => void;
  delay?: number;
};

/** How often an open page asks whether another device has changed it. */
const REFRESH_MS = 30_000;

/**
 * Keeps one page's state on this device and on the account, so the same person
 * sees the same page everywhere. Edits made here are sent; changes made on
 * another device are picked up on opening, on returning to the app, on
 * reconnecting and every half minute. The latest edit wins.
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
  const owner = String(auth.user?.id ?? "guest");
  const key = scopeKey(scope, owner);
  const utils = trpc.useUtils();
  const connection = trpc.journal.connection.useQuery(undefined, {
    retry: 1,
    retryDelay: 750,
    staleTime: 15_000,
    refetchInterval: query => (query.state.data?.ready ? false : REFRESH_MS),
  });
  const enabled = auth.isAuthenticated && connection.data?.ready === true;
  const stateQuery = trpc.journal.state.get.useQuery(
    { scope },
    {
      enabled,
      retry: false,
      refetchOnMount: "always",
      refetchOnWindowFocus: "always",
      refetchInterval: REFRESH_MS,
    }
  );
  const saveState = trpc.journal.state.upsert.useMutation({
    onError: error => {
      console.warn(`[Persistence] Could not save ${scope}; it will be retried.`, error);
    },
  });
  const payloadKey = useMemo(() => JSON.stringify(payload), [payload]);

  // Bumped together with every hydrate, so a change that came from storage or
  // the account is not mistaken for one the person made.
  const [hydration, setHydration] = useState(0);
  const baseline = useRef({ key: "", payload: "", hydration: 0 });
  const seenAt = useRef(0);
  const [ready, setReady] = useState(false);
  // Pages do not all memoise hydrate, so it is read through a ref.
  const hydrateRef = useRef(hydrate);
  hydrateRef.current = hydrate;

  useEffect(() => {
    seenAt.current = 0;
    setReady(false);
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return;
      const stored = JSON.parse(raw) as unknown;
      if (stored && typeof stored === "object") {
        hydrateRef.current(stored as Partial<T>);
        setHydration(n => n + 1);
      }
    } catch {
      // A blocked or malformed browser-local store must not stop the tracker.
    }
  }, [key]);

  // Take the account's copy when it is newer, or send ours when we are ahead.
  useEffect(() => {
    if (!enabled || !stateQuery.isFetchedAfterMount || !stateQuery.isSuccess) return;
    const server = stateQuery.data;
    const mark = readMark(scope, owner);
    const at = server ? new Date(server.updatedAt).getTime() : 0;
    if (server && mark !== "edited" && at > seenAt.current) {
      seenAt.current = at;
      if (mark) writeMark(scope, owner, null);
      window.localStorage.setItem(key, JSON.stringify(server.payload));
      hydrateRef.current(server.payload as Partial<T>);
      setHydration(n => n + 1);
    }
    setReady(true);
  }, [enabled, key, owner, scope, stateQuery.data, stateQuery.isFetchedAfterMount, stateQuery.isSuccess]);

  // Save: on this device at once, then to the account if anything is waiting.
  useEffect(() => {
    if (isGhost) return;
    const last = baseline.current;
    const fromStorage = last.key !== key || last.hydration !== hydration;
    const edited = !fromStorage && last.payload !== payloadKey;
    baseline.current = { key, payload: payloadKey, hydration };
    // Right after a storage read the state has not caught up yet.
    if (fromStorage && last.key !== key) return;

    const store = () => {
      try {
        window.localStorage.setItem(key, payloadKey);
      } catch {
        // Browser storage is an enhancement; the account is the durable path.
      }
    };
    if (edited) {
      writeMark(scope, owner, "edited");
      store();
    }
    const timeout = window.setTimeout(() => {
      store();
      if (!enabled || !ready) return;
      const mark = readMark(scope, owner);
      // Also uploads a page the account has never received.
      const missing = stateQuery.data === null;
      if (mark !== "edited" && !missing) return;
      saveState.mutate(
        { scope, payload: JSON.parse(payloadKey) as T },
        {
          onSuccess: saved => {
            if (!saved) return;
            seenAt.current = new Date(saved.updatedAt).getTime();
            utils.journal.state.get.setData({ scope }, saved);
            if (window.localStorage.getItem(key) === payloadKey) writeMark(scope, owner, null);
          },
        }
      );
    }, delay);
    window.addEventListener("pagehide", store);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("pagehide", store);
    };
    // saveState and stateQuery.data are read, not watched: a finished save must
    // not schedule another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delay, enabled, hydration, isGhost, key, owner, payloadKey, ready, scope]);

  return {
    enabled,
    isHydrating: enabled && !stateQuery.isSuccess,
    isSaving: saveState.isPending,
    persistenceUnavailable:
      Boolean(connection.error) || Boolean(stateQuery.error) || Boolean(saveState.error),
  };
}
