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
        if (result.sent) {
          void utils.imports.invalidate();
          for (const source of ["android-usage", "android-calendar", "health-connect"] as ImportSource[]) {
            const setting = readSourceSetting(owner, source);
            if (setting.connected) writeSourceSetting(owner, source, { ...setting, lastUploadedAt: new Date().toISOString(), lastError: result.failed ? result.error : undefined });
          }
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
