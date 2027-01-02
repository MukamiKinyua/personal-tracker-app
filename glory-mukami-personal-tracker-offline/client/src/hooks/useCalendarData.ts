/**
 * Everything the calendar projects, gathered without opening a single page.
 *
 * Each page saves its data on this device (localStorage) and, when signed in,
 * to the account. The calendar reads both: the account copy wins when it has
 * one, because another device may have changed it since this one last saw the
 * page; the device copy covers signed-out use and an unreachable server. The
 * device copy also wins while it holds a change the account has not accepted
 * yet (offline, or a save still on its way), so a tick never looks undone.
 * Nothing here writes.
 */
import { useAuth } from "@/_core/hooks/useAuth";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { EXTRAS_CHANGED_EVENT } from "@/lib/extraReminders";
import { readSyncMeta, type PageSyncMeta } from "@/lib/pageSync";
import { trpc } from "@/lib/trpc";
import { CALENDAR_SCOPES, type ScopePayloads, type StoreItems } from "@/lib/unifiedCalendar";
import { useEffect, useMemo, useState } from "react";
import { useImportedRecords } from "@/hooks/useDeviceImports";
import { CALENDAR_DAYS_AHEAD, CALENDAR_DAYS_BACK } from "@/lib/deviceCalendar";
import { shiftDayKey } from "@/lib/core/datetime";

function readLocal(ownerKey: string): { payloads: ScopePayloads; meta: Record<string, PageSyncMeta> } {
  const payloads: ScopePayloads = {};
  const meta: Record<string, PageSyncMeta> = {};
  for (const scope of CALENDAR_SCOPES) {
    try {
      const key = `glory-personal-tracker:${scope}:${ownerKey}`;
      const raw = window.localStorage.getItem(key);
      if (raw) {
        payloads[scope] = JSON.parse(raw);
        meta[scope] = readSyncMeta(window.localStorage, key);
      }
    } catch {
      // One unreadable page must not empty the whole calendar.
    }
  }
  return { payloads, meta };
}

/** True when this device's copy of a page is ahead of what the account sent. */
export function localIsAhead(meta: PageSyncMeta | undefined, remoteVersion: number | undefined) {
  if (!meta) return false;
  if (meta.dirty) return true;
  return meta.version !== undefined && remoteVersion !== undefined && meta.version > remoteVersion;
}

export function useCalendarData() {
  const auth = useAuth();
  const journal = useRecordStore();
  const ownerKey = String(auth.user?.id ?? "guest");

  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion(v => v + 1);
    window.addEventListener(EXTRAS_CHANGED_EVENT, bump);
    window.addEventListener("storage", bump);
    window.addEventListener("focus", bump);
    return () => {
      window.removeEventListener(EXTRAS_CHANGED_EVENT, bump);
      window.removeEventListener("storage", bump);
      window.removeEventListener("focus", bump);
    };
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const local = useMemo(() => readLocal(ownerKey), [ownerKey, version]);

  const connection = trpc.journal.connection.useQuery(undefined, {
    retry: 1,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
  const enabled = auth.isAuthenticated && connection.data?.ready === true;
  const remote = trpc.useQueries(t =>
    CALENDAR_SCOPES.map(scope =>
      t.journal.state.get(
        { scope },
        // A page's own cached copy can predate its last save, so always ask.
        { enabled, retry: false, refetchOnMount: "always", refetchOnWindowFocus: false, staleTime: 0 }
      )
    )
  );
  const remoteKey = remote.map(q => q.dataUpdatedAt).join(",");

  // Events imported from a phone's own calendar (on this or another device).
  const phoneRange = useMemo(() => ({ from: shiftDayKey(journal.today, -CALENDAR_DAYS_BACK), to: shiftDayKey(journal.today, CALENDAR_DAYS_AHEAD) }), [journal.today]);
  const phone = useImportedRecords("calendar-event", phoneRange);

  const payloads = useMemo(() => {
    const merged: ScopePayloads = { ...local.payloads, "phone-calendar": phone.records };
    CALENDAR_SCOPES.forEach((scope, index) => {
      const data = remote[index]?.data as { payload?: unknown; version?: number } | null | undefined;
      if (local.payloads[scope] !== undefined && localIsAhead(local.meta[scope], data?.version)) return;
      if (data?.payload && typeof data.payload === "object") merged[scope] = data.payload;
    });
    return merged;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local, remoteKey, phone.records]);

  const store = useMemo<StoreItems>(
    () => ({
      tasks: journal.inScope("task").map(record => ({
        id: record.id,
        day: journal.dayOf(record),
        title: String(record.body.title ?? "Task"),
        done: Boolean(record.body.done),
        due: typeof record.body.due === "string" ? record.body.due : undefined,
      })),
      plans: journal.inScope("plan").map(record => ({
        id: record.id,
        day: journal.dayOf(record),
        title: String(record.body.title ?? ""),
        start: typeof record.body.start === "string" ? record.body.start : undefined,
        end: typeof record.body.end === "string" ? record.body.end : undefined,
        done: Boolean(record.body.done),
      })),
      sleep: journal.inScope("sleep").map(record => {
        const startDay = journal.dayOf(record);
        const end = record.period.end;
        let endDay = startDay;
        if (end) {
          const d = new Date(end);
          if (!Number.isNaN(d.getTime()))
            endDay = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        }
        return { id: record.id, startDay, endDay, hours: Number(record.body.hours) || 0 };
      }),
    }),
    [journal]
  );

  return {
    payloads,
    store,
    today: journal.today,
    weekStartsOn: journal.preferences.weekStartsOn ?? 1,
    locale: journal.preferences.locale,
    syncing: enabled && remote.some(q => q.isFetching),
  };
}
