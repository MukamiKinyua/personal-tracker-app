// Export addition: remember when a backup file was last saved, and remind
// on a chosen rhythm. The reminder itself is sent by the app's reminder
// system (lib/extraReminders) and shows in the dashboard's Coming up.
import { useEffect } from "react";
import { useExtraScope } from "../../hooks/useExtraScope";

export const BACKUP_RHYTHMS: Array<[number, string]> = [
  [0, "No reminder"],
  [7, "Every week"],
  [14, "Every two weeks"],
  [30, "Every month"],
];

/** When the next backup is due, or null when there's no rhythm. */
export function nextBackupDue(lastAt: string | undefined, everyDays: number, now = new Date()): Date | null {
  if (!everyDays) return null;
  if (!lastAt) return now;
  const due = new Date(lastAt);
  due.setDate(due.getDate() + everyDays);
  return due;
}

export function BackupReminder({ lastExport }: { lastExport: { at: string } | null }) {
  const [store, setStore] = useExtraScope("export-extras", { lastAt: "" as string, everyDays: 0 });

  // Each new export is remembered, so the reminder resets.
  useEffect(() => {
    if (lastExport?.at && lastExport.at !== store.lastAt) setStore(s => ({ ...s, lastAt: lastExport.at }));
  }, [lastExport?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  const due = nextBackupDue(store.lastAt || undefined, store.everyDays);
  const days = due ? Math.ceil((due.getTime() - Date.now()) / 86400000) : null;

  return (
    <section className="px-card" aria-label="Backup reminder">
      <h3 className="px-title">Backup reminder</h3>
      <div className="px-row">
        <span>
          {store.lastAt
            ? `Last saved ${new Date(store.lastAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`
            : "No backup file saved from this device yet"}
        </span>
        <select aria-label="Backup reminder rhythm" value={store.everyDays} onChange={e => setStore(s => ({ ...s, everyDays: Number(e.target.value) }))}>
          {BACKUP_RHYTHMS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
        </select>
      </div>
      {days !== null && <small>{days <= 0 ? "A backup is due now." : days === 1 ? "Next backup due tomorrow." : `Next backup due in ${days} days.`}</small>}
      <small>The reminder follows your notification settings, and shows on the dashboard when it's close.</small>
    </section>
  );
}
