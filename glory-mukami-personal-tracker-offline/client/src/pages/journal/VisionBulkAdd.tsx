// Add up to 100 photos to the Vision Board at once. Claude suggests an
// area for each (when the server has it set up); every suggestion is shown
// for review, and nothing is pinned until the person confirms.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Images, X } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { isPhotoType, newFileId, resolveMimeType } from "@/lib/fileRefs";
import { putLocalFile } from "@/lib/fileStore";
import { preparePhoto, preparedPhotoIdentity } from "@/lib/photo";
import { VISION_PARTS } from "@/lib/visionAreas";
import { BULK_MAX, SORT_BATCH, SORT_PARALLEL, chunk, readSortSetting, runLimited, sortingCopy, writeSortSetting } from "@/lib/visionSort";
import type { Pin } from "./VisionBoardPage";

type Entry = {
  key: string;
  blob: Blob;
  name: string;
  mimeType: string;
  url: string;
  area: string;
  /** suggested: Claude chose it; unsure: Claude couldn't tell; failed: not sorted. */
  state: "waiting" | "suggested" | "unsure" | "failed" | "manual";
  sure: boolean;
};

const tiltFor = () => Math.round((Math.random() * 10 - 5) * 10) / 10;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function AreaOptions() {
  return (
    <>
      {VISION_PARTS.map((part, i) => (
        <optgroup key={part.label} label={`Part ${i + 1} · ${part.label}`}>
          {part.areas.map(area => (
            <option key={area.id} value={area.id}>
              {area.number}. {area.label}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

export function VisionBulkAdd({ onAdd }: { onAdd: (pins: Pin[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  const [sorting, setSorting] = useState<{ done: number; total: number } | null>(null);
  const [sortError, setSortError] = useState<string | null>(null);
  const [withClaude, setWithClaude] = useState(readSortSetting);
  const [saving, setSaving] = useState(false);
  const run = useRef(0);
  const urls = useRef<string[]>([]);

  const status = trpc.vision.sortStatus.useQuery(undefined, { staleTime: 5 * 60_000, retry: false });
  const available = status.data?.available === true;
  const suggest = trpc.vision.suggestAreas.useMutation();

  const open = entries.length > 0 || preparing !== null;

  useEffect(() => () => urls.current.forEach(url => URL.revokeObjectURL(url)), []);

  function close() {
    run.current += 1;
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current = [];
    setEntries([]);
    setPreparing(null);
    setSorting(null);
    setSortError(null);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const patch = (key: string, change: Partial<Entry>) =>
    setEntries(current => current.map(entry => (entry.key === key ? { ...entry, ...change } : entry)));

  async function start(files: FileList | null) {
    if (!files?.length) return;
    const id = ++run.current;
    let list = Array.from(files);
    if (list.length > BULK_MAX) {
      toast(`The first ${BULK_MAX} photos are here. Add the rest after these.`);
      list = list.slice(0, BULK_MAX);
    }
    if (input.current) input.current.value = "";
    setSortError(null);
    setPreparing({ done: 0, total: list.length });
    const ready: Entry[] = [];
    let skipped = 0;
    for (const file of list) {
      if (run.current !== id) return;
      const mimeType = resolveMimeType(file.name, file.type);
      if (!isPhotoType(mimeType)) {
        skipped += 1;
      } else {
        try {
          const blob = await preparePhoto(file, mimeType);
          const identity = preparedPhotoIdentity(file, blob, mimeType);
          const url = URL.createObjectURL(blob);
          urls.current.push(url);
          const entry: Entry = { key: newFileId(), blob, name: identity.name, mimeType: identity.mimeType, url, area: "", state: "waiting", sure: false };
          ready.push(entry);
          setEntries(current => [...current, entry]);
        } catch {
          skipped += 1;
        }
      }
      setPreparing({ done: ready.length + skipped, total: list.length });
    }
    setPreparing(null);
    if (skipped) toast.error(`${plural(skipped, "file")} skipped — photos only.`);
    if (!ready.length || run.current !== id) return;

    if (!available || !withClaude) {
      setEntries(current => current.map(entry => (entry.state === "waiting" ? { ...entry, state: "manual" } : entry)));
      return;
    }

    const batches = chunk(ready, SORT_BATCH);
    let done = 0;
    let firstError: string | null = null;
    setSorting({ done: 0, total: ready.length });
    await runLimited(
      batches.map(batch => async () => {
        try {
          const photos = [];
          for (const entry of batch) {
            const data = await sortingCopy(entry.blob);
            if (data) photos.push({ id: entry.key, mediaType: "image/jpeg" as const, data });
            else patch(entry.key, { state: "failed" });
          }
          if (run.current !== id || !photos.length) return;
          const results = await suggest.mutateAsync({ photos });
          if (run.current !== id) return;
          setEntries(current =>
            current.map(entry => {
              const hit = results.find(r => r.id === entry.key);
              if (!hit || entry.state === "manual") return entry;
              // A choice the person already made wins over a late suggestion.
              if (entry.area) return { ...entry, state: "manual" };
              return hit.area ? { ...entry, area: hit.area, state: "suggested", sure: hit.sure } : { ...entry, state: "unsure" };
            })
          );
        } catch (error) {
          firstError ??= error instanceof Error ? error.message : "Couldn't reach the photo sorter.";
          setEntries(current => current.map(entry => (batch.some(b => b.key === entry.key) && entry.state === "waiting" ? { ...entry, state: "failed" } : entry)));
        } finally {
          done += batch.length;
          if (run.current === id) setSorting({ done, total: ready.length });
        }
      }),
      SORT_PARALLEL
    );
    if (run.current !== id) return;
    setSorting(null);
    if (firstError) setSortError(firstError);
  }

  function choose(key: string, area: string) {
    patch(key, { area, state: "manual", sure: true });
  }

  function drop(entry: Entry) {
    URL.revokeObjectURL(entry.url);
    urls.current = urls.current.filter(url => url !== entry.url);
    setEntries(current => current.filter(e => e.key !== entry.key));
  }

  function fillRest(area: string) {
    if (!area) return;
    setEntries(current => current.map(entry => (entry.area ? entry : { ...entry, area, state: "manual", sure: true })));
  }

  async function confirm() {
    const chosen = entries.filter(entry => entry.area);
    if (!chosen.length) return;
    setSaving(true);
    const pins: Pin[] = [];
    const saved = new Set<string>();
    let failed = 0;
    for (const entry of chosen) {
      const pin: Pin = {
        id: newFileId(),
        concept: entry.area,
        fileId: newFileId(),
        name: entry.name,
        mimeType: entry.mimeType,
        size: entry.blob.size,
        caption: "",
        action: "",
        tilt: tiltFor(),
        addedAt: new Date().toISOString(),
      };
      try {
        await putLocalFile({ id: pin.fileId, name: pin.name, mimeType: pin.mimeType, size: pin.size, addedAt: pin.addedAt, blob: entry.blob, synced: false });
        pins.push(pin);
        saved.add(entry.key);
      } catch {
        failed += 1;
      }
    }
    setSaving(false);
    if (pins.length) onAdd(pins);
    const areas = new Set(pins.map(pin => pin.concept)).size;
    if (pins.length) toast(`${plural(pins.length, "photo")} pinned across ${plural(areas, "area")}`);
    if (failed) toast.error(`${plural(failed, "photo")} couldn't be saved on this device.`);
    // Pinned photos leave the list; the rest stay for another go.
    const left = entries.filter(entry => !saved.has(entry.key));
    if (!left.length) return close();
    for (const entry of entries) {
      if (!saved.has(entry.key)) continue;
      URL.revokeObjectURL(entry.url);
      urls.current = urls.current.filter(url => url !== entry.url);
    }
    setEntries(left);
  }

  const need = entries.filter(entry => !entry.area).length;
  const ready = entries.length - need;
  const busy = preparing !== null || sorting !== null;

  const panel = open
    ? createPortal(
        <div className="vision-bulk" role="dialog" aria-modal="true" aria-labelledby="vision-bulk-title">
          <div className="vision-bulk-panel">
            <header className="vision-bulk-head">
              <div>
                <h2 id="vision-bulk-title">Sort your photos</h2>
                <p aria-live="polite">
                  {preparing
                    ? `Getting photos ready: ${preparing.done} of ${preparing.total}`
                    : sorting
                      ? `Claude is sorting: ${sorting.done} of ${sorting.total}`
                      : need
                        ? `${plural(ready, "photo")} ready. ${need} still need${need === 1 ? "s" : ""} an area.`
                        : `All ${plural(entries.length, "photo")} have an area. Check them, then pin.`}
                </p>
                {sortError ? <p className="vision-bulk-error">{sortError} Choose areas for the rest yourself.</p> : null}
              </div>
              <button type="button" className="vision-bulk-x" aria-label="Close without adding" disabled={saving} onClick={close}>
                <X size={18} />
              </button>
            </header>

            <ul className="vision-bulk-grid">
              {entries.map(entry => (
                <li key={entry.key} className={entry.area ? "vision-bulk-item" : "vision-bulk-item needs-area"}>
                  <img src={entry.url} alt="" />
                  <button type="button" className="vision-bulk-drop" aria-label="Leave this photo out" onClick={() => drop(entry)}>
                    <X size={14} />
                  </button>
                  <label>
                    <span className="vision-bulk-state">
                      {entry.state === "waiting"
                        ? "Sorting…"
                        : entry.state === "suggested"
                          ? entry.sure
                            ? "Suggested"
                            : "Suggested, check it"
                          : entry.state === "unsure"
                            ? "Claude wasn't sure"
                            : entry.state === "failed"
                              ? "Not sorted"
                              : entry.area
                                ? "Your choice"
                                : "Choose an area"}
                    </span>
                    <select value={entry.area} aria-label={`Area for ${entry.name}`} onChange={event => choose(entry.key, event.target.value)}>
                      <option value="" disabled>
                        Choose an area…
                      </option>
                      <AreaOptions />
                    </select>
                  </label>
                </li>
              ))}
            </ul>

            <footer className="vision-bulk-foot">
              {need > 0 && !busy ? (
                <label className="vision-bulk-rest">
                  <span>{need === entries.length ? `Put ${need === 1 ? "it" : `all ${need}`} in` : `Put the ${need === 1 ? "other one" : `other ${need}`} in`}</span>
                  <select value="" onChange={event => fillRest(event.target.value)}>
                    <option value="" disabled>
                      an area…
                    </option>
                    <AreaOptions />
                  </select>
                </label>
              ) : null}
              <div className="vision-bulk-actions">
                <button type="button" disabled={saving} onClick={close}>
                  Cancel
                </button>
                <button type="button" className="primary" disabled={!ready || saving || preparing !== null} onClick={() => void confirm()}>
                  {saving ? "Pinning…" : `Pin ${plural(ready, "photo")}`}
                </button>
              </div>
            </footer>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <div className="vision-bulk-row">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={event => void start(event.target.files)} />
      <button type="button" className="vision-bulk-open" disabled={open} onClick={() => input.current?.click()}>
        <Images size={16} aria-hidden />
        Add photos to the board
      </button>
      {available ? (
        <label className="vision-bulk-toggle">
          <input
            type="checkbox"
            checked={withClaude}
            onChange={event => {
              setWithClaude(event.target.checked);
              writeSortSetting(event.target.checked);
            }}
          />
          <span>
            Let Claude suggest an area for each. Small copies go to Anthropic for this; you check every one before it's pinned.
          </span>
        </label>
      ) : (
        <span className="vision-bulk-note">Up to {BULK_MAX} at a time. You choose an area for each.</span>
      )}
      {panel}
    </div>
  );
}
