/**
 * React side of imported device records: reading the cache (and refreshing
 * it from the server), the background uploader, and the screen-time source.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { trpc } from "@/lib/trpc";
import { onAppResume } from "@/lib/native";
import {
  applyServerRecords,
  flushQueue,
  forgetLocal,
  IMPORTS_CHANGED_EVENT,
  pendingBatches,
  readCache,
  readSourceSetting,
  recordLocalImport,
  writeSourceSetting,
  type ImportCategory,
  type ImportedRecord,
  type ImportSource,
  type SourceSetting,
} from "@/lib/deviceImports";
import { openUsageSettings, readUsage, screenTimeSupported, usageStatus, type UsageStatus } from "@/lib/deviceUsage";
import { usageToImportItems } from "@/lib/screenTime";
import {
  calendarStatus,
  calendarToImportItems,
  listPhoneCalendars,
  openAppSettings,
  phoneCalendarSupported,
  readPhoneCalendar,
  requestCalendarAccess,
  type CalendarStatus,
  type PhoneCalendar,
} from "@/lib/deviceCalendar";
import {
  HEALTH_CATEGORIES,
  HEALTH_CATEGORY_LABELS,
  HEALTH_DAYS,
  healthConnectSupported,
  healthStatus,
  healthToImportBatches,
  openHealthInstall,
  openHealthSettings,
  readHealth,
  requestHealthAccess,
  type HealthCategory,
  type HealthStatus,
} from "@/lib/healthConnect";

export function useImportOwner() {
  const auth = useAuth();
  const journal = useRecordStore();
  return {
    owner: String(auth.user?.id ?? "guest"),
    signedIn: Boolean(auth.user),
    online: journal.online,
    device: journal.device,
  };
}

function useImportsVersion() {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion(v => v + 1);
    window.addEventListener(IMPORTS_CHANGED_EVENT, bump);
    return () => window.removeEventListener(IMPORTS_CHANGED_EVENT, bump);
  }, []);
  return version;
}

/** Imported records of one category, from the cache, refreshed from the server when online. */
export function useImportedRecords(category: ImportCategory, range: { from: string; to: string }) {
  const { owner, signedIn, online } = useImportOwner();
  const version = useImportsVersion();
  const query = trpc.imports.list.useQuery(
    { category, from: range.from, to: range.to },
    { enabled: signedIn && online, staleTime: 60_000, refetchOnWindowFocus: true }
  );
  const applied = useRef<unknown>(null);
  useEffect(() => {
    if (!query.data || applied.current === query.data) return;
    applied.current = query.data;
    applyServerRecords(owner, category, range, query.data as ImportedRecord[]);
  }, [owner, category, range.from, range.to, query.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const records = useMemo(() => readCache(owner, category), [owner, category, version]); // eslint-disable-line react-hooks/exhaustive-deps
  return { records, refreshing: query.isFetching, refetch: query.refetch, fromServer: Boolean(query.data) };
}

/**
 * Sends queued imports whenever there is a chance: at start, on coming back
 * online or to the foreground, and right after a new read.
 */
export function useImportUploader() {
  const { owner, signedIn, online } = useImportOwner();
  const { mutateAsync: upsert } = trpc.imports.upsert.useMutation();
  const utils = trpc.useUtils();
  const version = useImportsVersion();
  const busy = useRef(false);
  const [resumes, setResumes] = useState(0);
  useEffect(() => onAppResume(() => setResumes(n => n + 1)), []);

  useEffect(() => {
    if (!signedIn || !online || busy.current || !pendingBatches(owner).length) return;
    busy.current = true;
    void flushQueue(owner, batch =>
      upsert({
        source: batch.source,
        deviceId: batch.deviceId,
        deviceName: batch.deviceName,
        items: batch.items,
        replaceDays: batch.replaceDays,
      })
    )
      .then(result => {
        if (result.sent) void utils.imports.invalidate();
        if (!result.sent && !result.failed) return;
        for (const source of ["android-usage", "android-calendar", "health-connect"] as ImportSource[]) {
          const setting = readSourceSetting(owner, source);
          if (!setting.connected) continue;
          writeSourceSetting(owner, source, {
            ...setting,
            ...(result.sent ? { lastUploadedAt: new Date().toISOString() } : {}),
            uploadError: result.failed ? `Upload waiting to retry: ${result.error}` : undefined,
          });
        }
      })
      .finally(() => {
        busy.current = false;
      });
  }, [owner, signedIn, online, version, resumes, upsert, utils]);
}

export function useSourceSetting(source: ImportSource) {
  const { owner } = useImportOwner();
  const version = useImportsVersion();
  const setting = useMemo(() => readSourceSetting(owner, source), [owner, source, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const update = useCallback(
    (patch: Partial<SourceSetting>) => writeSourceSetting(owner, source, { ...readSourceSetting(owner, source), ...patch }),
    [owner, source]
  );
  return [setting, update] as const;
}

const AUTO_READ_EVERY_MS = 15 * 60_000;

/** Screen time on this device: permission state, connect, read, pause, disconnect. */
export function useScreenTimeSource() {
  const { owner, signedIn, device } = useImportOwner();
  const [setting, update] = useSourceSetting("android-usage");
  const [status, setStatus] = useState<UsageStatus>({ available: screenTimeSupported(), granted: false });
  const [reading, setReading] = useState(false);
  const removeRemote = trpc.imports.remove.useMutation();
  const awaitingGrant = useRef(false);

  const check = useCallback(async () => {
    const next = await usageStatus();
    setStatus(next);
    return next;
  }, []);

  const readNow = useCallback(async () => {
    if (!device) return { ok: false as const, reason: "no-device" };
    const current = await check();
    if (!current.granted) {
      update({ lastError: "Usage access is off. Turn it on again in Settings to keep importing." });
      return { ok: false as const, reason: "not-granted" };
    }
    setReading(true);
    try {
      const read = await readUsage(10);
      const { items, days } = usageToImportItems(read);
      recordLocalImport(
        owner,
        { source: "android-usage", deviceId: device.deviceId, deviceName: device.label, items, replaceDays: { category: "screen-time", days } },
        { queue: signedIn }
      );
      update({ lastReadAt: new Date().toISOString(), lastError: undefined });
      return { ok: true as const, days: days.length };
    } catch (error) {
      update({ lastError: error instanceof Error ? error.message : "Could not read screen time" });
      return { ok: false as const, reason: "read-failed" };
    } finally {
      setReading(false);
    }
  }, [check, device, owner, signedIn, update]);

  // Status on mount and whenever the app comes back (the person may have just
  // granted, or revoked, Usage access in Settings).
  useEffect(() => {
    if (!screenTimeSupported()) return;
    void check();
    return onAppResume(() => {
      void check().then(next => {
        if (awaitingGrant.current && next.granted) {
          awaitingGrant.current = false;
          update({ connected: true, paused: false, connectedAt: new Date().toISOString() });
        }
      });
    });
  }, [check, update]);

  const connect = useCallback(async () => {
    const current = await check();
    if (current.granted) {
      update({ connected: true, paused: false, connectedAt: new Date().toISOString(), lastError: undefined });
      return "connected" as const;
    }
    awaitingGrant.current = true;
    await openUsageSettings();
    return "opened-settings" as const;
  }, [check, update]);

  const disconnect = useCallback(
    async (deleteImported: boolean) => {
      update({ connected: false, paused: false, lastError: undefined });
      if (deleteImported && device) {
        forgetLocal(owner, "android-usage", device.deviceId, ["screen-time"]);
        if (signedIn) await removeRemote.mutateAsync({ source: "android-usage", deviceId: device.deviceId });
      }
    },
    [device, owner, removeRemote, signedIn, update]
  );

  return { status, setting, reading, connect, readNow, disconnect, setPaused: (paused: boolean) => update({ paused }), supported: screenTimeSupported() };
}

/** Keeps screen time current: reads on open and on each return, at most every 15 minutes. */
export function useScreenTimeAutoImport() {
  const source = useScreenTimeSource();
  const { connected, paused, lastReadAt } = source.setting;
  const [resumes, setResumes] = useState(0);
  useEffect(() => onAppResume(() => setResumes(n => n + 1)), []);
  const readNow = source.readNow;
  useEffect(() => {
    if (!source.supported || !connected || paused) return;
    if (lastReadAt && Date.now() - Date.parse(lastReadAt) < AUTO_READ_EVERY_MS) return;
    void readNow();
  }, [source.supported, connected, paused, lastReadAt, resumes, readNow]);
}

/**
 * The phone's own calendars on this device: permission, which calendars,
 * read, pause, disconnect. Read only; nothing is ever written to the phone.
 */
export function usePhoneCalendarSource() {
  const { owner, signedIn, device } = useImportOwner();
  const [setting, update] = useSourceSetting("android-calendar");
  const [status, setStatus] = useState<CalendarStatus>({ available: phoneCalendarSupported(), granted: false });
  const [calendars, setCalendars] = useState<PhoneCalendar[]>([]);
  const [reading, setReading] = useState(false);
  const removeRemote = trpc.imports.remove.useMutation();
  const awaitingSettings = useRef(false);

  const check = useCallback(async () => {
    const next = await calendarStatus();
    setStatus(next);
    if (next.granted) setCalendars(await listPhoneCalendars().catch(() => []));
    return next;
  }, []);

  const readNow = useCallback(
    async (calendarIds?: string[]) => {
      if (!device) return { ok: false as const, reason: "no-device" };
      const current = await check();
      if (!current.granted) {
        update({ lastError: "Calendar access is off. Turn it on again to keep importing." });
        return { ok: false as const, reason: "not-granted" };
      }
      const ids = calendarIds ?? readSourceSetting(owner, "android-calendar").calendars ?? [];
      setReading(true);
      try {
        const read = await readPhoneCalendar(ids);
        const { items, days } = calendarToImportItems(read);
        recordLocalImport(
          owner,
          { source: "android-calendar", deviceId: device.deviceId, deviceName: device.label, items, replaceDays: { category: "calendar-event", days } },
          { queue: signedIn }
        );
        update({ lastReadAt: new Date().toISOString(), lastError: read.truncated ? "Only the first 3,000 events were read." : undefined });
        return { ok: true as const, events: items.length };
      } catch (error) {
        update({ lastError: error instanceof Error ? error.message : "Could not read the calendar" });
        return { ok: false as const, reason: "read-failed" };
      } finally {
        setReading(false);
      }
    },
    [check, device, owner, signedIn, update]
  );

  const finishConnecting = useCallback(async () => {
    const list = await listPhoneCalendars().catch(() => []);
    setCalendars(list);
    const saved = readSourceSetting(owner, "android-calendar").calendars;
    const chosen = saved?.length ? saved : list.filter(calendar => calendar.visible).map(calendar => calendar.id);
    update({ connected: true, paused: false, connectedAt: new Date().toISOString(), calendars: chosen, lastError: undefined });
    await readNow(chosen);
    return "connected" as const;
  }, [owner, readNow, update]);

  const connect = useCallback(async () => {
    // Refused before: Android shows no prompt any more, so open the app's settings instead.
    if ((await calendarStatus()).state === "denied") {
      awaitingSettings.current = true;
      await openAppSettings();
      return "opened-settings" as const;
    }
    const next = await requestCalendarAccess();
    setStatus(next);
    if (!next.granted) return "denied" as const;
    return finishConnecting();
  }, [finishConnecting]);

  // Status on mount and on each return: access may have been switched off in
  // Settings, or switched on there after Connect sent the person to it.
  useEffect(() => {
    if (!phoneCalendarSupported()) return;
    void check();
    return onAppResume(() => {
      void check().then(next => {
        if (awaitingSettings.current && next.granted) {
          awaitingSettings.current = false;
          void finishConnecting();
        }
      });
    });
  }, [check, finishConnecting]);

  const chooseCalendars = useCallback(
    async (ids: string[]) => {
      update({ calendars: ids });
      return readNow(ids);
    },
    [readNow, update]
  );

  const disconnect = useCallback(
    async (deleteImported: boolean) => {
      update({ connected: false, paused: false, lastError: undefined });
      if (deleteImported && device) {
        forgetLocal(owner, "android-calendar", device.deviceId, ["calendar-event"]);
        if (signedIn) await removeRemote.mutateAsync({ source: "android-calendar", deviceId: device.deviceId });
      }
    },
    [device, owner, removeRemote, signedIn, update]
  );

  return {
    status,
    setting,
    calendars,
    reading,
    connect,
    readNow,
    chooseCalendars,
    disconnect,
    setPaused: (paused: boolean) => update({ paused }),
    supported: phoneCalendarSupported(),
  };
}

/** Keeps the phone's calendar current: reads on open and on each return, at most every 15 minutes. */
export function usePhoneCalendarAutoImport() {
  const source = usePhoneCalendarSource();
  const { connected, paused, lastReadAt } = source.setting;
  const [resumes, setResumes] = useState(0);
  useEffect(() => onAppResume(() => setResumes(n => n + 1)), []);
  const readNow = source.readNow;
  useEffect(() => {
    if (!source.supported || !connected || paused) return;
    if (lastReadAt && Date.now() - Date.parse(lastReadAt) < AUTO_READ_EVERY_MS) return;
    void readNow();
  }, [source.supported, connected, paused, lastReadAt, resumes, readNow]);
}

const HEALTH_IMPORT_CATEGORIES: ImportCategory[] = ["steps", "sleep", "exercise", "heart-rate"];

/**
 * Health Connect on this device: which categories, permission on Health
 * Connect's own screen, read, pause, disconnect. Read only.
 */
export function useHealthConnectSource() {
  const { owner, signedIn, device } = useImportOwner();
  const [setting, update] = useSourceSetting("health-connect");
  const [status, setStatus] = useState<HealthStatus>({ available: false, granted: [] });
  const [checked, setChecked] = useState(false);
  const [reading, setReading] = useState(false);
  const removeRemote = trpc.imports.remove.useMutation();

  const check = useCallback(async () => {
    const next = await healthStatus();
    setStatus(next);
    setChecked(true);
    return next;
  }, []);

  const chosenNow = useCallback(
    () => (readSourceSetting(owner, "health-connect").categories ?? []).filter((c): c is HealthCategory => HEALTH_CATEGORIES.includes(c as HealthCategory)),
    [owner]
  );

  const readNow = useCallback(async () => {
    if (!device) return { ok: false as const, reason: "no-device" };
    const current = await check();
    const chosen = chosenNow();
    if (!current.available) {
      update({ lastError: "Health Connect is not available on this phone." });
      return { ok: false as const, reason: "unavailable" };
    }
    if (!chosen.some(category => current.granted.includes(category))) {
      update({ lastError: "Health Connect access is off. Allow it again to keep importing." });
      return { ok: false as const, reason: "not-granted" };
    }
    setReading(true);
    try {
      const read = await readHealth(HEALTH_DAYS);
      const batches = healthToImportBatches(read, chosen);
      for (const batch of batches) {
        recordLocalImport(
          owner,
          { source: "health-connect", deviceId: device.deviceId, deviceName: device.label, items: batch.items, replaceDays: { category: batch.category, days: batch.days } },
          { queue: signedIn }
        );
      }
      const off = chosen.filter(category => !read.granted.includes(category)).map(category => HEALTH_CATEGORY_LABELS[category]);
      update({ lastReadAt: new Date().toISOString(), lastError: off.length ? `${off.join(", ")} switched off in Health Connect.` : undefined });
      return { ok: true as const, records: batches.reduce((sum, batch) => sum + batch.items.length, 0) };
    } catch (error) {
      update({ lastError: error instanceof Error ? error.message : "Could not read Health Connect" });
      return { ok: false as const, reason: "read-failed" };
    } finally {
      setReading(false);
    }
  }, [check, chosenNow, device, owner, signedIn, update]);

  /** Asks Health Connect for the chosen categories, then reads what was allowed. */
  const connect = useCallback(
    async (categories: HealthCategory[]) => {
      const current = await check();
      if (!current.available) {
        if (current.needsUpdate) await openHealthInstall();
        return current.needsUpdate ? ("opened-install" as const) : ("unavailable" as const);
      }
      const missing = categories.filter(category => !current.granted.includes(category));
      const next = missing.length ? await requestHealthAccess(missing) : current;
      setStatus(next);
      update({ categories });
      if (!categories.some(category => next.granted.includes(category))) return "denied" as const;
      update({ connected: true, paused: false, connectedAt: readSourceSetting(owner, "health-connect").connectedAt ?? new Date().toISOString(), lastError: undefined });
      await readNow();
      return "connected" as const;
    },
    [check, owner, readNow, update]
  );

  // Status on mount and on each return: permissions may have changed in Health Connect.
  useEffect(() => {
    if (!healthConnectSupported()) return;
    void check();
    return onAppResume(() => void check());
  }, [check]);

  const disconnect = useCallback(
    async (deleteImported: boolean) => {
      update({ connected: false, paused: false, lastError: undefined });
      if (deleteImported && device) {
        forgetLocal(owner, "health-connect", device.deviceId, HEALTH_IMPORT_CATEGORIES);
        if (signedIn) await removeRemote.mutateAsync({ source: "health-connect", deviceId: device.deviceId });
      }
    },
    [device, owner, removeRemote, signedIn, update]
  );

  return {
    status,
    checked,
    setting,
    reading,
    connect,
    readNow,
    disconnect,
    openSettings: openHealthSettings,
    openInstall: openHealthInstall,
    setPaused: (paused: boolean) => update({ paused }),
    supported: healthConnectSupported(),
  };
}

/** Keeps Health Connect readings current: reads on open and on each return, at most every 15 minutes. */
export function useHealthConnectAutoImport() {
  const source = useHealthConnectSource();
  const { connected, paused, lastReadAt } = source.setting;
  const [resumes, setResumes] = useState(0);
  useEffect(() => onAppResume(() => setResumes(n => n + 1)), []);
  const readNow = source.readNow;
  useEffect(() => {
    if (!source.supported || !connected || paused) return;
    if (lastReadAt && Date.now() - Date.parse(lastReadAt) < AUTO_READ_EVERY_MS) return;
    void readNow();
  }, [source.supported, connected, paused, lastReadAt, resumes, readNow]);
}
