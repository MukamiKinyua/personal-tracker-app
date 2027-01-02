// Vision board: unlimited photos, pinned like instant prints on a burlap
// board, organised by 24 areas of a life in six parts. Each area can be
// scored, marked as a focus, and given pictures with one action each.
import { useEffect, useMemo, useRef, useState } from "react";
import { Crop as CropIcon, ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { isPhotoType, newFileId, resolveMimeType } from "@/lib/fileRefs";
import { fetchFileBlob, loadFileBlob, syncFiles } from "@/lib/fileSync";
import { putLocalFile, removeLocalFile } from "@/lib/fileStore";
import { preparePhoto, preparedPhotoIdentity } from "@/lib/photo";
import { fingerprint } from "@/lib/photoDuplicates";
import { cropPlacement, readCrop, type SavedCrop } from "@/lib/photoCrop";
import { VISION_AREAS, VISION_PARTS, areaForConcept, splitPlace, type VisionArea } from "@/lib/visionAreas";
import { useExtraScope } from "../../hooks/useExtraScope";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { JournalActions } from "./shared";
import "../../vision-board.css";

import { BackupNotice } from "./BackupNotice";
import { CropPhoto } from "./CropPhoto";
import { DuplicatePhotos } from "./DuplicatePhotos";
import { SortPhotos } from "./SortPhotos";
import { VisionExtras } from "./VisionExtras";
export type Pin = {
  id: string;
  /** The area id (older pins held a journal page name; mapped on load). */
  concept: string;
  /** A group within the area, for areas that have them (Beauty). */
  part?: string;
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  caption: string;
  /** One small action that makes the picture real. */
  action?: string;
  tilt: number;
  addedAt: string;
  /** What the picture looks like, for finding duplicates (see photoDuplicates). */
  hash?: string;
  /** The part of the picture shown; the whole picture is kept (see photoCrop). */
  crop?: SavedCrop;
};

type AreaState = {
  scores: Record<string, number>;
  focus: Array<{ id: string; since: string }>;
  picked: Record<string, string[]>;
  checkIns: Array<{ date: string; scores: Record<string, number> }>;
};

const MAX_FOCUS = 3;
const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const shortDate = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
function plusMonths(key: string, months: number) {
  const d = new Date(`${key}T12:00:00`);
  d.setMonth(d.getMonth() + months);
  return dayKey(d);
}

const tiltFor = () => Math.round((Math.random() * 10 - 5) * 10) / 10;

/** Waits before trying a failed download again; after these it waits for the app to come back into view. */
const RETRY_AFTER_MS = [2_000, 6_000, 15_000];

export function Photo({ pin }: { pin: Pin }) {
  const [url, setUrl] = useState<string | null>(null);
  const [near, setNear] = useState(false);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);
  /** Retries so far in this round; a new round starts when the app comes back. */
  const [attempt, setAttempt] = useState(0);
  const [round, setRound] = useState(0);
  const holder = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = holder.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    let timer: number | undefined;
    void fetchFileBlob({ id: pin.fileId, name: pin.name, mimeType: pin.mimeType, size: pin.size, addedAt: pin.addedAt }).then(result => {
      if (cancelled) return;
      if ("blob" in result) {
        objectUrl = URL.createObjectURL(result.blob);
        setProblem(null);
        setUrl(objectUrl);
        return;
      }
      setProblem(result.problem);
      // A busy server or a dropped connection: try again shortly, a few times.
      const wait = result.problem === "failed" ? RETRY_AFTER_MS[attempt] : undefined;
      if (wait !== undefined) timer = window.setTimeout(() => setAttempt(n => n + 1), wait);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [near, attempt, round, pin.fileId, pin.name, pin.mimeType, pin.size, pin.addedAt]);
  // Still not showing: try again when the connection or the app comes back,
  // since the device that added it may have backed it up by then.
  useEffect(() => {
    if (!problem) return;
    const again = () => {
      if (document.visibilityState !== "visible") return;
      setAttempt(0);
      setRound(n => n + 1);
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [problem]);
  const crop = readCrop(pin.crop);
  if (url && crop) {
    // A window the shape of the crop, with the whole picture placed so only
    // the chosen part shows through it.
    return (
      <span
        className="vision-crop"
        style={{ aspectRatio: String(crop.ratio), maxWidth: `calc(min(340px, 60vh) * ${crop.ratio})` }}
      >
        <img src={url} alt={pin.caption || pin.name} decoding="async" style={{ position: "absolute", ...cropPlacement(crop) }} />
      </span>
    );
  }
  return url ? (
    <img src={url} alt={pin.caption || pin.name} decoding="async" />
  ) : (
    <span ref={holder} className="vision-photo-empty">
      {problem ? (
        <small className="vision-photo-problem">
          {problem === "missing"
            ? "Not backed up yet. Open the board on the device you added it from."
            : attempt < RETRY_AFTER_MS.length
              ? "Couldn't load this photo. Trying again…"
              : "Couldn't load this photo. It will try again when you come back to the app."}
        </small>
      ) : null}
    </span>
  );
}

/**
 * Longest side of a board photo as saved. The board shows photos at most
 * about 340px tall, so this is plenty, and it keeps the account's photo
 * storage from filling up after a big batch.
 */
const BOARD_PHOTO_EDGE = 1600;

/** Saves one picture on this device and returns the pin for it. */
async function storePhoto(file: File, mimeType: string, place: string): Promise<Pin> {
  const { area: concept, part } = splitPlace(place);
  const prepared = await preparePhoto(file, mimeType, BOARD_PHOTO_EDGE);
  const identity = preparedPhotoIdentity(file, prepared, mimeType);
  const hash = await fingerprint(prepared);
  const pin: Pin = {
    id: newFileId(),
    concept,
    ...(part ? { part } : {}),
    fileId: newFileId(),
    name: identity.name,
    mimeType: identity.mimeType,
    size: prepared.size,
    caption: "",
    action: "",
    tilt: tiltFor(),
    addedAt: new Date().toISOString(),
    ...(hash ? { hash } : {}),
  };
  await putLocalFile({
    id: pin.fileId,
    name: pin.name,
    mimeType: pin.mimeType,
    size: pin.size,
    addedAt: pin.addedAt,
    blob: prepared instanceof File ? prepared : new Blob([prepared], { type: pin.mimeType }),
    synced: false,
  });
  return pin;
}

export function VisionBoardPage({ onContents, onCover }: { onContents: () => void; onCover: () => void }) {
  const [pins, setPins] = useState<Pin[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [cropping, setCropping] = useState<Pin | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);
  const [areas, setAreas] = useExtraScope<AreaState>("vision-areas", { scores: {}, focus: [], picked: {}, checkIns: [] });

  useMongoJournalScope({
    scope: "visionBoard",
    payload: { pins },
    hydrate: payload => {
      if (Array.isArray(payload.pins))
        setPins((payload.pins as Pin[]).map(pin => ({ ...pin, concept: areaForConcept(pin.concept) })));
    },
  });

  const byArea = useMemo(() => {
    const map = new Map<string, Pin[]>();
    for (const pin of pins) map.set(pin.concept, [...(map.get(pin.concept) ?? []), pin]);
    return map;
  }, [pins]);

  const today = dayKey();
  const lastCheckIn = areas.checkIns[areas.checkIns.length - 1];
  const checkInDue = !lastCheckIn || plusMonths(lastCheckIn.date, 1) <= today;
  const scored = Object.keys(areas.scores).length;

  function pick(place: string) {
    target.current = place;
    input.current?.click();
  }

  async function add(files: FileList | null) {
    const place = target.current;
    if (!files || !place) return;
    setBusy(place);
    const added: Pin[] = [];
    let skipped = 0;
    for (const file of Array.from(files)) {
      const mimeType = resolveMimeType(file.name, file.type);
      if (!isPhotoType(mimeType)) {
        skipped += 1;
        continue;
      }
      try {
        added.push(await storePhoto(file, mimeType, place));
      } catch {
        skipped += 1;
      }
    }
    if (added.length) {
      setPins(current => [...current, ...added]);
      void syncFiles();
    }
    if (skipped) toast.error(`${skipped} file${skipped === 1 ? "" : "s"} skipped — photos only.`);
    setBusy(null);
    if (input.current) input.current.value = "";
  }

  async function addSorted(chosen: Array<{ file: File; area: string }>) {
    const added: Pin[] = [];
    for (const { file, area } of chosen) {
      try {
        added.push(await storePhoto(file, resolveMimeType(file.name, file.type), area));
      } catch {
        toast.error(`${file.name} could not be saved.`);
      }
    }
    if (added.length) {
      setPins(current => [...current, ...added]);
      void syncFiles();
      toast(`${added.length} photo${added.length === 1 ? "" : "s"} added`);
    }
  }

  function remove(pin: Pin) {
    setPins(current => current.filter(entry => entry.id !== pin.id));
    void removeLocalFile(pin.fileId).then(() => syncFiles());
  }

  function removeMany(doomed: Pin[]) {
    const ids = new Set(doomed.map(pin => pin.id));
    // A file still used by a photo that stays is kept.
    const kept = new Set(latestPins.current.filter(pin => !ids.has(pin.id)).map(pin => pin.fileId));
    const files = Array.from(new Set(doomed.map(pin => pin.fileId))).filter(fileId => !kept.has(fileId));
    setPins(current => current.filter(entry => !ids.has(entry.id)));
    void Promise.all(files.map(fileId => removeLocalFile(fileId))).then(() => syncFiles());
    toast(`${doomed.length} photo${doomed.length === 1 ? "" : "s"} deleted`);
  }

  const latestPins = useRef(pins);
  latestPins.current = pins;
  /**
   * Every board photo with its fingerprint, oldest first. Photos added before
   * fingerprints existed are read once and their fingerprints saved.
   */
  async function fingerprints(progress: (done: number, total: number) => void = () => {}) {
    const all = [...latestPins.current].sort((a, b) => a.addedAt.localeCompare(b.addedAt));
    const found: Array<{ pin: Pin; hash: string }> = [];
    const fresh = new Map<string, string>();
    let done = 0;
    for (const pin of all) {
      let hash = pin.hash ?? null;
      if (!hash) {
        const blob = await loadFileBlob({ id: pin.fileId, name: pin.name, mimeType: pin.mimeType, size: pin.size, addedAt: pin.addedAt });
        hash = blob ? await fingerprint(blob) : null;
        if (hash) fresh.set(pin.id, hash);
      }
      if (hash) found.push({ pin, hash });
      progress(++done, all.length);
    }
    if (fresh.size) setPins(current => current.map(pin => (fresh.has(pin.id) ? { ...pin, hash: fresh.get(pin.id) } : pin)));
    return found;
  }

  const editPin = (pin: Pin, patch: Partial<Pin>) =>
    setPins(current => current.map(entry => (entry.id === pin.id ? { ...entry, ...patch } : entry)));

  function setScore(id: string, score: number) {
    setAreas(a => {
      const scores = { ...a.scores };
      if (scores[id] === score) delete scores[id];
      else scores[id] = score;
      return { ...a, scores };
    });
  }

  function toggleFocus(id: string) {
    const on = areas.focus.some(f => f.id === id);
    if (!on && areas.focus.length >= MAX_FOCUS) {
      toast("Three at a time works best. Take one off first.");
      return;
    }
    setAreas(a => ({ ...a, focus: on ? a.focus.filter(f => f.id !== id) : [...a.focus, { id, since: today }] }));
  }

  function toggleItem(id: string, item: string) {
    setAreas(a => {
      const list = a.picked[id] ?? [];
      return { ...a, picked: { ...a.picked, [id]: list.includes(item) ? list.filter(x => x !== item) : [...list, item] } };
    });
  }

  function saveCheckIn() {
    setAreas(a => ({ ...a, checkIns: [...a.checkIns.filter(c => c.date !== today), { date: today, scores: { ...a.scores } }].slice(-36) }));
    toast("This month's scores are saved");
  }

  // The change since the check-in before the latest one (or since the last
  // one, when scores have moved after it).
  function change(id: string): number | null {
    const now = areas.scores[id];
    if (now === undefined) return null;
    const history = areas.checkIns.filter(c => c.scores[id] !== undefined);
    const last = history[history.length - 1];
    const compare = last && last.scores[id] === now && last.date === lastCheckIn?.date ? history[history.length - 2] : last;
    return compare ? now - compare.scores[id] : null;
  }

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const areaLabel = (id: string) => VISION_AREAS.find(a => a.id === id)?.label ?? id;

  const prints = (area: VisionArea, list: Pin[], place: string) => (
    <div className="vision-prints">
                      {list.map((pin, index) => (
                        <figure key={pin.id} className="vision-print" style={{ ["--tilt" as string]: `${pin.tilt}deg` }}>
                          {index % 4 === 1 ? <span className="vision-pin" aria-hidden /> : null}
                          <div className="vision-print-top">
                            <span>{area.label}</span>
                            <span>{new Date(pin.addedAt).getFullYear()}</span>
                          </div>
                          <div className="vision-photo">
                            <Photo pin={pin} />
                          </div>
                          <input
                            className="vision-caption"
                            value={pin.caption}
                            placeholder="write a caption…"
                            aria-label="Caption"
                            onChange={event => editPin(pin, { caption: event.target.value.slice(0, 80) })}
                          />
                          {area.parts ? (
                            <select
                              className="vision-move"
                              aria-label="Move to a part"
                              value={area.parts.some(sub => sub.id === pin.part) ? pin.part : ""}
                              onChange={event => editPin(pin, { part: event.target.value || undefined })}
                            >
                              <option value="">Other</option>
                              {area.parts.map(sub => (
                                <option key={sub.id} value={sub.id}>{sub.label}</option>
                              ))}
                            </select>
                          ) : null}
                          <button type="button" className="vision-remove" aria-label="Remove photo" onClick={() => remove(pin)}>
                            <X size={14} />
                          </button>
                          <button type="button" className="vision-remove vision-crop-button" aria-label="Crop photo" onClick={() => setCropping(pin)}>
                            <CropIcon size={14} />
                          </button>
                        </figure>
                      ))}
                      <button type="button" className="vision-print vision-add" disabled={busy === place} onClick={() => pick(place)}>
                        <ImagePlus size={28} />
                        <span>{busy === place ? "Adding…" : "Add photos"}</span>
                      </button>
                    </div>
  );

  return (
    <section className="vision-page" aria-labelledby="vision-title">
      <JournalActions onContents={onContents} onCover={onCover} />
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={event => void add(event.target.files)}
      />
      <span className="vision-deco vision-star one" aria-hidden />
      <span className="vision-deco vision-star two" aria-hidden />
      <span className="vision-deco vision-star three" aria-hidden />

      <div className="vision-content">
        <header className="vision-header">
          <h1 id="vision-title">Vision Board</h1>
          <p>
            24 areas in six parts. A menu, not a report card: nobody has all 24 sorted, so you don't have to
            work on every area. Start with Part 1.
          </p>
          <nav aria-label="Jump to a part">
            {VISION_PARTS.map((part, i) => (
              <button key={part.label} type="button" onClick={() => jump(`vision-part-${i + 1}`)}>
                {i + 1}. {part.label}
                {part.areas.some(a => byArea.get(a.id)?.length) ? <b>{part.areas.reduce((n, a) => n + (byArea.get(a.id)?.length ?? 0), 0)}</b> : null}
              </button>
            ))}
          </nav>

          <details className="vision-panel vision-tricks">
            <summary>Guideline</summary>
            <div className="vision-guide">
              {VISION_PARTS.map((part, i) => (
                <div key={part.label} className="vision-guide-part">
                  <h4>Part {i + 1} · {part.label}</h4>
                  {part.areas.map(area => (
                    <div key={area.id} className="vision-guide-area">
                      <b>{area.number}. {area.label}</b>
                      <ul>
                        {area.items.map(item => <li key={item}>{item}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </details>

          <SortPhotos onAdd={addSorted} board={() => fingerprints()} />

          <DuplicatePhotos count={pins.length} fingerprints={fingerprints} onDelete={removeMany} />

          <BackupNotice fileIds={pins.map(pin => pin.fileId)} />

          <VisionExtras pins={pins} />
        </header>

        {VISION_PARTS.map((part, partIndex) => (
          <div key={part.label} id={`vision-part-${partIndex + 1}`} className="vision-group">
            <h2 className="vision-group-label">Part {partIndex + 1} · {part.label}</h2>
            <div className="vision-group-sections">
              {part.areas.map(area => {
                const list = byArea.get(area.id) ?? [];
                const score = areas.scores[area.id];
                const delta = change(area.id);
                const focused = areas.focus.some(f => f.id === area.id);
                const picked = areas.picked[area.id] ?? [];
                return (
                  <section key={area.id} id={`vision-${area.id}`} className={list.length ? "vision-section has-photos" : "vision-section"}>
                    <h3>
                      {area.number}. {area.label}
                    </h3>
                    {area.parts ? (
                      <>
                        {area.parts.map(sub => (
                          <div key={sub.id} className="vision-subpart">
                            <h4>{sub.label}</h4>
                            {prints(area, list.filter(pin => pin.part === sub.id), `${area.id}/${sub.id}`)}
                          </div>
                        ))}
                        <div className="vision-subpart">
                          <h4>Other</h4>
                          {prints(area, list.filter(pin => !area.parts?.some(sub => sub.id === pin.part)), area.id)}
                        </div>
                      </>
                    ) : (
                      prints(area, list, area.id)
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {cropping ? (
        <CropPhoto
          pin={cropping}
          onSave={crop => editPin(cropping, { crop })}
          onClose={() => setCropping(null)}
        />
      ) : null}
    </section>
  );
}
