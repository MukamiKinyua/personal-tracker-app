// Choose several pictures, get a suggested area for each, check them, then add.
import { useEffect, useRef, useState } from "react";
import { Wand2, X } from "lucide-react";
import { choosePhotos, chunk, runLimited, sortingCopy, sortWithRetry, SORT_BATCH, SORT_LIMIT, SORT_PARALLEL } from "@/lib/photoSorting";
import { trpc } from "@/lib/trpc";
import { VISION_PARTS } from "@/lib/visionAreas";

type Item = { id: number; file: File; url: string; area: string; waiting: boolean };

export function SortPhotos({
  onAdd,
}: {
  onAdd: (chosen: Array<{ file: File; area: string }>) => Promise<void>;
}) {
  const status = trpc.vision.sortStatus.useQuery(undefined, { retry: false });
  const sort = trpc.vision.sortPhotos.useMutation();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; waiting: boolean } | null>(null);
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

  const sorting = items.some(item => item.waiting);
  const ready = items.filter(item => item.area);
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
    const mine = ++run.current;
    release();
    const next = photos.map((file, id) => {
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      return { id, file, url, area: "", waiting: true };
    });
    setItems(next);
    setMessage(
      [
        over ? `Only the first ${SORT_LIMIT} are sorted at a time; ${over} left out.` : "",
        notPhotos ? `${notPhotos} skipped, photos only.` : "",
      ]
        .filter(Boolean)
        .join(" ")
    );
    let done = 0;
    let stopped = false;
    setProgress({ done: 0, total: next.length, waiting: false });
    await runLimited(
      chunk(next, SORT_BATCH).map(batch => async () => {
        const found = new Map<number, string>();
        try {
          const copies: Array<{ id: number; copy: NonNullable<Awaited<ReturnType<typeof sortingCopy>>> }> = [];
          for (const item of batch) {
            const copy = await sortingCopy(item.file);
            if (copy) copies.push({ id: item.id, copy });
          }
          if (run.current !== mine || stopped) return;
          if (copies.length) {
            const reply = await sortWithRetry(() => sort.mutateAsync({ photos: copies.map(c => c.copy) }), {
              onWait: () => {
                if (run.current === mine) setProgress(p => (p ? { ...p, waiting: true } : p));
              },
            });
            copies.forEach((c, i) => {
              const area = reply.areas[i];
              if (area) found.set(c.id, area);
            });
          }
        } catch (error) {
          if (run.current !== mine || stopped) return;
          stopped = true;
          setMessage(
            `${error instanceof Error ? error.message : "Sorting stopped."} You can still choose the areas yourself.`
          );
          setItems(current => current.map(entry => ({ ...entry, waiting: false })));
          return;
        }
        if (run.current !== mine) return;
        done += batch.length;
        setProgress({ done, total: next.length, waiting: false });
        const ids = new Set(batch.map(item => item.id));
        setItems(current =>
          current.map(entry =>
            ids.has(entry.id) ? { ...entry, area: entry.area || found.get(entry.id) || "", waiting: false } : entry
          )
        );
      }),
      SORT_PARALLEL,
      () => stopped || run.current !== mine
    );
    if (run.current === mine) setProgress(null);
  }

  function cancel() {
    run.current += 1;
    release();
    setItems([]);
    setMessage("");
    setProgress(null);
  }

  async function addAll() {
    setSaving(true);
    await onAdd(ready.map(({ file, area }) => ({ file, area })));
    setSaving(false);
    const left = items.filter(item => !item.area);
    setItems(left);
    setMessage(left.length ? "Choose an area for the ones still here, or remove them." : "");
  }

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
      {progress ? (
        <p className="vision-sort-note" role="status" aria-live="polite">
          {progress.waiting
            ? `Sorted ${progress.done} of ${progress.total}. Google asked for a pause; carrying on shortly…`
            : `Sorted ${progress.done} of ${progress.total}…`}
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
              {sorting ? "Sorting…" : `Add to board (${ready.length})`}
            </button>
            <button type="button" disabled={saving} onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
