// Says when board photos aren't backed up to the account (so they only show
// on the device that added them), and when the account's photo storage is
// nearly full. Shows nothing when all is well.
import { useEffect, useRef, useState } from "react";
import { fileStorageUse } from "@/lib/fileSync";
import { FILES_CHANGED_EVENT, listFilesToSync } from "@/lib/fileStore";

/** Storage this full (share of the limit) is worth mentioning. */
const NEARLY_FULL = 0.9;

/** Ask the server how full storage is at most this often. */
const ASK_EVERY_MS = 60_000;

const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

export function BackupNotice({ fileIds }: { fileIds: string[] }) {
  const [stuck, setStuck] = useState<{ count: number; reason: string }>({ count: 0, reason: "" });
  const [use, setUse] = useState<{ usedBytes: number; quotaBytes: number } | null>(null);
  const key = fileIds.join(",");
  const askedAt = useRef(0);

  useEffect(() => {
    const ids = new Set(key ? key.split(",") : []);
    let cancelled = false;
    const check = async () => {
      try {
        const waiting = (await listFilesToSync()).filter(file => !file.deleted && file.syncError && ids.has(file.id));
        if (!cancelled) setStuck({ count: waiting.length, reason: waiting[0]?.syncError ?? "" });
      } catch {
        // The local store is unavailable; nothing to say.
      }
      if (Date.now() - askedAt.current < ASK_EVERY_MS) return;
      askedAt.current = Date.now();
      const now = await fileStorageUse();
      if (!cancelled) setUse(now);
    };
    // Photos arriving in a burst fire many events; check once they settle.
    let timer: number | undefined;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void check(), 800);
    };
    void check();
    window.addEventListener(FILES_CHANGED_EVENT, soon);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener(FILES_CHANGED_EVENT, soon);
    };
  }, [key]);

  const nearlyFull = use && use.quotaBytes > 0 && use.usedBytes / use.quotaBytes >= NEARLY_FULL;
  if (!stuck.count && !nearlyFull) return null;
  return (
    <div className="vision-sort vision-backup">
      {stuck.count ? (
        <p className="vision-sort-note" role="status">
          {stuck.count} photo{stuck.count === 1 ? " on this board isn't" : "s on this board aren't"} backed up to your account yet, so{" "}
          {stuck.count === 1 ? "it only shows" : "they only show"} on this device. {stuck.reason}
        </p>
      ) : null}
      {nearlyFull && use ? (
        <p className="vision-sort-note" role="status">
          Photo storage: {mb(use.usedBytes)} of {mb(use.quotaBytes)} MB used. Photos added once it's full stay on this device only; remove ones you don't need to make room.
        </p>
      ) : null}
    </div>
  );
}
