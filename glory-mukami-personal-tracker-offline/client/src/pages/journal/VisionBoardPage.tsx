// Vision board: unlimited photos, pinned like instant prints on a burlap
// board, organised by 24 areas of a life in six parts. Each area can be
// scored, marked as a focus, and given pictures with one action each.
import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { isPhotoType, newFileId, resolveMimeType } from "@/lib/fileRefs";
import { loadFileBlob, syncFiles } from "@/lib/fileSync";
import { putLocalFile, removeLocalFile } from "@/lib/fileStore";
import { preparePhoto, preparedPhotoIdentity } from "@/lib/photo";
import { VISION_AREAS, VISION_PARTS, areaForConcept } from "@/lib/visionAreas";
import { useExtraScope } from "../../hooks/useExtraScope";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { JournalActions } from "./shared";
import "../../vision-board.css";

import { VisionExtras } from "./VisionExtras";
import { VisionBulkAdd } from "./VisionBulkAdd";
export type Pin = {
  id: string;
  /** The area id (older pins held a journal page name; mapped on load). */
  concept: string;
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  caption: string;
  /** One small action that makes the picture real. */
  action?: string;
  tilt: number;
  addedAt: string;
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

export function Photo({ pin }: { pin: Pin }) {
  const [url, setUrl] = useState<string | null>(null);
  const [near, setNear] = useState(false);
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
    void loadFileBlob({ id: pin.fileId, name: pin.name, mimeType: pin.mimeType, size: pin.size, addedAt: pin.addedAt }).then(blob => {
      if (cancelled || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [near, pin.fileId, pin.name, pin.mimeType, pin.size, pin.addedAt]);
  return url ? (
    <img src={url} alt={pin.caption || pin.name} decoding="async" />
  ) : (
    <span ref={holder} className="vision-photo-empty" />
  );
}

export function VisionBoardPage({ onContents, onCover }: { onContents: () => void; onCover: () => void }) {
  const [pins, setPins] = useState<Pin[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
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

  function pick(area: string) {
    target.current = area;
    input.current?.click();
  }

  async function add(files: FileList | null) {
    const concept = target.current;
    if (!files || !concept) return;
    setBusy(concept);
    const added: Pin[] = [];
    let skipped = 0;
    for (const file of Array.from(files)) {
      const mimeType = resolveMimeType(file.name, file.type);
      if (!isPhotoType(mimeType)) {
        skipped += 1;
        continue;
      }
      try {
        const prepared = await preparePhoto(file, mimeType);
        const identity = preparedPhotoIdentity(file, prepared, mimeType);
        const pin: Pin = {
          id: newFileId(),
          concept,
          fileId: newFileId(),
          name: identity.name,
          mimeType: identity.mimeType,
          size: prepared.size,
          caption: "",
          action: "",
          tilt: tiltFor(),
          addedAt: new Date().toISOString(),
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
        added.push(pin);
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

  function remove(pin: Pin) {
    setPins(current => current.filter(entry => entry.id !== pin.id));
    void removeLocalFile(pin.fileId).then(() => syncFiles());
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

          <VisionBulkAdd
            onAdd={added => {
              setPins(current => [...current, ...added]);
              void syncFiles();
            }}
          />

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
                    <div className="vision-prints">
                      {list.map((pin, index) => (
                        <figure key={pin.id} className="vision-print" style={{ ["--tilt" as string]: `${pin.tilt}deg` }}>
                          {index % 4 === 1 ? <span className="vision-pin" aria-hidden /> : null}
                          <div className="vision-print-top">
                            <select
                              className="vision-move"
                              value={area.id}
                              aria-label="Move this photo to another area"
                              title="Move to another area"
                              onChange={event => editPin(pin, { concept: event.target.value })}
                            >
                              {VISION_PARTS.map((p, i) => (
                                <optgroup key={p.label} label={`Part ${i + 1} · ${p.label}`}>
                                  {p.areas.map(a => (
                                    <option key={a.id} value={a.id}>
                                      {a.label}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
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
                          <button type="button" className="vision-remove" aria-label="Remove photo" onClick={() => remove(pin)}>
                            <X size={14} />
                          </button>
                        </figure>
                      ))}
                      <button type="button" className="vision-print vision-add" disabled={busy === area.id} onClick={() => pick(area.id)}>
                        <ImagePlus size={28} />
                        <span>{busy === area.id ? "Adding…" : "Add photos"}</span>
                      </button>
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
