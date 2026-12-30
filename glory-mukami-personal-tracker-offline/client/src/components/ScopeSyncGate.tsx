import { adoptGuestRecords } from "@/lib/core/adoptGuest";
import { openStore } from "@/lib/core/storage";
import { claimGuestScopes, localScopes, readMark, scopeKey, writeMark } from "@/lib/scopeSync";
import { trpc } from "@/lib/trpc";
import { useEffect, useState, type ReactNode } from "react";

/** The longest a first sync may hold the app closed on a slow connection. */
const FIRST_SYNC_WAIT_MS = 8000;

/**
 * Brings every page's data down to this device (and sends up what is waiting)
 * before the app opens, so the dashboard and search are right on a new device
 * without each page having to be visited first. Then keeps doing so.
 */
export function ScopeSyncGate({ owner, children }: { owner: string; children: ReactNode }) {
  // Only a device that has never synced this account waits: afterwards the
  // journal opens at once from what is stored here and syncs behind it.
  const syncedKey = `glory-personal-tracker-device:synced:${owner}`;
  const [open, setOpen] = useState(() => localStorage.getItem(syncedKey) === "1");
  const utils = trpc.useUtils();
  const { mutateAsync: upsert } = trpc.journal.state.upsert.useMutation();

  useEffect(() => {
    let cancelled = false;
    let running = false;

    async function sync() {
      if (running || !navigator.onLine) return;
      running = true;
      try {
        const remote = await utils.journal.state.list.fetch(undefined, { staleTime: 0 });
        if (cancelled) return;
        const onServer = new Set<string>();
        for (const state of remote) {
          onServer.add(state.scope);
          if (readMark(state.scope, owner) === "edited") continue;
          localStorage.setItem(scopeKey(state.scope, owner), JSON.stringify(state.payload));
          writeMark(state.scope, owner, null);
        }
        for (const scope of localScopes(owner)) {
          if (onServer.has(scope) && readMark(scope, owner) !== "edited") continue;
          const raw = localStorage.getItem(scopeKey(scope, owner));
          if (!raw) continue;
          await upsert({ scope, payload: JSON.parse(raw) });
          if (localStorage.getItem(scopeKey(scope, owner)) === raw) writeMark(scope, owner, null);
        }
        localStorage.setItem(syncedKey, "1");
      } catch (error) {
        console.warn("[sync] could not reach the account; will retry", error);
      } finally {
        running = false;
      }
    }

    void (async () => {
      try {
        if (claimGuestScopes(owner)) await adoptGuestRecords(await openStore(), owner);
      } catch (error) {
        console.warn("[sync] could not bring over data saved before sign-in", error);
      }
      await Promise.race([
        sync(),
        new Promise(resolve => window.setTimeout(resolve, FIRST_SYNC_WAIT_MS)),
      ]);
      if (!cancelled) setOpen(true);
    })();

    const run = () => void sync();
    window.addEventListener("online", run);
    window.addEventListener("focus", run);
    const timer = window.setInterval(run, 60_000);
    return () => {
      cancelled = true;
      window.removeEventListener("online", run);
      window.removeEventListener("focus", run);
      window.clearInterval(timer);
    };
  }, [owner, syncedKey, upsert, utils]);

  if (!open) {
    return (
      <main className="login-screen" role="status">
        <div className="login-card">
          <p className="login-lede">Syncing your journal…</p>
        </div>
      </main>
    );
  }
  return <>{children}</>;
}
