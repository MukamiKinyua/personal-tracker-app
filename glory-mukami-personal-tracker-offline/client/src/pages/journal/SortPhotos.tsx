// Choose up to 100 pictures. Ten at a time get a suggested area; once those are
// checked and added, the next ten are sorted, until the queue is empty. "Scan all
// now" sorts everything still waiting, ten per request, to review in one go.
// Photos that look the same as one on the board, or as another one chosen,
// are marked and not sent to Google; they are only added if given an area.
import { useEffect, useRef, useState } from "react";
import { Wand2, X } from "lucide-react";
import { findLookAlike, fingerprint } from "@/lib/photoDuplicates";
import { choosePhotos, sortingCopy, sortWithRetry, SORT_BATCH, SORT_LIMIT } from "@/lib/photoSorting";
import { trpc } from "@/lib/trpc";
import { VISION_PARTS } from "@/lib/visionAreas";

type Item = { id: number; file: File; url: string; area: string; waiting: boolean; dupe?: string };

export function SortPhotos({
  onAdd,
  board,
}: {
  onAdd: (chosen: Array<{ file: File; area: string }>) => Promise<void>;
  /** Fingerprints of the photos already on the board. */
  board: () => Promise<Array<{ hash: string }>>;
}) {
  const status = trpc.vision.sortStatus.useQuery(undefined, { retry: false });
  const sort = trpc.vision.sortPhotos.useMutation();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  /** Photos chosen but not yet shown; they are sorted ten at a time. */
  const queue = useRef<File[]>([]);
  const nextId = useRef(0);
  /** Fingerprints of the board's photos and of every photo seen in this run. */
  const onBoard = useRef<Array<{ hash: string }>>([]);
  const seen = useRef<Array<{ hash: string }>>([]);
  const [totals, setTotals] = useState<{ chosen: number; added: number; left: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [scanning, setScanning] = useState(false);
  // Changes whenever the list is replaced or dropped, so an older run stops.
  const run = useRef(0);
  const urls = useRef<string[]>([]);
  const release = () => {
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current = [];
  };
  useEffect(
    () => () => {
      run.current += 1;
      release();
    },
    []
  );

  const sorting = scanning || items.some(item => item.waiting);
  const ready = items.filter(item => item.area);
  const dupeCount = items.filter(item => item.dupe).length;
  const update = (id: number, patch: Partial<Item>) =>
    setItems(current => current.map(item => (item.id === id ? { ...item, ...patch } : item)));

  function open() {
    if (status.data?.configured) input.current?.click();
    else if (status.data) setMessage("Photo sorting isn't set up yet.");
    else setMessage("Connect to the internet and sign in, then try again.");
  }

  async function choose(files: File[]) {
    const { photos, notPhotos, over } = choosePhotos(files);
    if (input.current) input.current.value = "";
    run.current += 1;
    release();
    setItems([]);
    queue.current = photos;
    setTotals({ chosen: photos.length, added: 0, left: photos.length });
    setMessage(
      [
        over ? `Only the first ${SORT_LIMIT} are sorted at a time; ${over} left out.` : "",
        notPhotos ? `${notPhotos} skipped, photos only.` : "",
      ]
        .filter(Boolean)
        .join(" ")
    );
    const mine = run.current;
    seen.current = [];
    try {
      onBoard.current = await board();
    } catch {
      onBoard.current = [];
    }
    if (run.current === mine) await sortNext(mine);
  }

  /** Takes the next ten from the queue, shows them, and asks for their areas.
   *  Returns false when sorting stopped, so a scan of the rest stops too. */
  async function sortNext(mine: number): Promise<boolean> {
    const files = queue.current.slice(0, SORT_BATCH);
    queue.current = queue.current.slice(SORT_BATCH);
    setTotals(t => (t ? { ...t, left: queue.current.length } : t));
    if (!files.length) return false;
    let ok = true;
    const batch: Item[] = files.map(file => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { id: nextId.current++, file, url, area: "", waiting: true };
    });
    setItems(current => [...current, ...batch]);
    const found = new Map<number, string>();
    const dupes = new Map<number, string>();
    for (const item of batch) {
      const hash = await fingerprint(item.file);
      if (!hash) continue;
      if (findLookAlike(hash, onBoard.current)) dupes.set(item.id, "Already on your board");
      else if (findLookAlike(hash, seen.current)) dupes.set(item.id, "Same as another one here");
      seen.current.push({ hash });
    }
    if (run.current !== mine) return false;
    try {
      const copies: Array<{ id: number; copy: NonNullable<Awaited<ReturnType<typeof sortingCopy>>> }> = [];
      for (const item of batch) {
        if (dupes.has(item.id)) continue;
        const copy = await sortingCopy(item.file);
        if (copy) copies.push({ id: item.id, copy });
      }
      if (run.current !== mine) return false;
      if (copies.length) {
        const reply = await sortWithRetry(() => sort.mutateAsync({ photos: copies.map(c => c.copy) }), {
          onWait: () => {
            if (run.current === mine) setPaused(true);
          },
          stopped: () => run.current !== mine,
        });
        copies.forEach((c, i) => {
          const area = reply.areas[i];
          if (area) found.set(c.id, area);
        });
      }
    } catch (error) {
      if (run.current !== mine) return false;
      ok = false;
      setMessage(
        `${error instanceof Error ? error.message : "Sorting stopped."} You can still choose the areas for these yourself; the rest wait for the next round.`
      );
    }
    if (run.current !== mine) return false;
    setPaused(false);
    const ids = new Set(batch.map(item => item.id));
    setItems(current =>
      current.map(entry =>
        ids.has(entry.id)
          ? { ...entry, area: entry.area || found.get(entry.id) || "", waiting: false, dupe: dupes.get(entry.id) }
          : entry
      )
    );
    return ok;
  }

  /** Sorts every photo still waiting, ten per request, one request at a time. */
  async function scanAll() {
    const mine = run.current;
    setScanning(true);
    try {
      while (queue.current.length && run.current === mine) {
        if (!(await sortNext(mine))) break;
      }
    } finally {
      setScanning(false);
    }
  }

  function cancel() {
    run.current += 1;
    release();
    queue.current = [];
    setItems([]);
    setMessage("");
    setTotals(null);
    setPaused(false);
    setScanning(false);
  }

  /** Adds the checked photos, then sorts the next ten. */
  async function addAll() {
    setSaving(true);
    await onAdd(ready.map(({ file, area }) => ({ file, area })));
    setSaving(false);
    const added = new Set(ready.map(item => item.id));
    for (const item of ready) {
      URL.revokeObjectURL(item.url);
      urls.current = urls.current.filter(url => url !== item.url);
    }
    const left = items.filter(item => !added.has(item.id));
    setItems(left);
    setTotals(t => (t ? { ...t, added: t.added + ready.length } : t));
    setMessage(left.length ? "Choose an area for the ones still here, or remove them." : "");
    if (queue.current.length) await sortNext(run.current);
    else if (!left.length) setTotals(null);
  }

  // Every photo of a round removed by hand: carry on with the next ten.
  useEffect(() => {
    if (!saving && !sorting && items.length === 0 && queue.current.length > 0) void sortNext(run.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, saving, sorting]);

  return (
    <div className="vision-sort">
      <button type="button" className="vision-sort-button" onClick={open}>
        <Wand2 size={18} /> Sort photos for me
      </button>
      <p className="vision-sort-note">
        Each photo you choose here is sent to Google's Gemini to suggest its area. On Google's free service they may use it to improve their products, and people may review it, so leave out faces, documents and anything private. Nothing is saved to your board until you add it.
      </p>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) void choose(files);
        }}
      />
      {totals ? (
        <p className="vision-sort-note" role="status" aria-live="polite">
          {[
            sorting ? (paused ? "Google asked for a pause; carrying on shortly…" : scanning ? "Scanning all of them, ten at a time…" : `Sorting the next ${Math.min(SORT_BATCH, items.filter(i => i.waiting).length)}…`) : "Check these, then add them.",
            `${totals.added} of ${totals.chosen} added`,
            totals.left ? `${totals.left} waiting` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {message ? <p className="vision-sort-note" role="status">{message}</p> : null}
      {items.length ? (
        <>
          <ul className="vision-sort-list">
            {items.map(item => (
              <li key={item.id}>
                <img src={item.url} alt={item.file.name} />
                <select
                  aria-label={`Area for ${item.file.name}`}
                  value={item.area}
                  onChange={event => update(item.id, { area: event.target.value })}
                >
                  <option value="">{item.waiting ? "Looking…" : "Choose an area"}</option>
                  {VISION_PARTS.map(part => (
                    <optgroup key={part.label} label={part.label}>
                      {part.areas.flatMap(area => [
                        <option key={area.id} value={area.id}>
                          {area.number}. {area.label}
                        </option>,
                        ...(area.parts ?? []).map(sub => (
                          <option key={`${area.id}/${sub.id}`} value={`${area.id}/${sub.id}`}>
                            {area.number}. {sub.label}
                          </option>
                        )),
                      ])}
                    </optgroup>
                  ))}
                </select>
                {item.dupe ? <span className="vision-dupe-note">{item.dupe}</span> : null}
                <button
                  type="button"
                  aria-label={`Remove ${item.file.name}`}
                  disabled={saving}
                  onClick={() => setItems(current => current.filter(entry => entry.id !== item.id))}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
          <div className="vision-sort-actions">
            <button type="button" disabled={sorting || saving || !ready.length} onClick={() => void addAll()}>
              {sorting
                ? "Sorting…"
                : `Add to board (${ready.length})${totals?.left ? `, then sort the next ${Math.min(SORT_BATCH, totals.left)}` : ""}`}
            </button>
            {dupeCount ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setItems(current => current.filter(item => !item.dupe))}
              >
                Remove duplicates ({dupeCount})
              </button>
            ) : null}
            {totals?.left ? (
              <button type="button" disabled={sorting || saving} onClick={() => void scanAll()}>
                Scan all now ({totals.left})
              </button>
            ) : null}
            <button type="button" disabled={saving} onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
