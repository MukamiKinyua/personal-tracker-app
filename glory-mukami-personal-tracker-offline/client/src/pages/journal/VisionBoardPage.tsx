// Vision board: unlimited photos, pinned like instant prints on a burlap
// board, one section per concept in the journal.
import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { isPhotoType, newFileId, resolveMimeType } from "@/lib/fileRefs";
import { loadFileBlob, syncFiles } from "@/lib/fileSync";
import { putLocalFile, removeLocalFile } from "@/lib/fileStore";
import { preparePhoto, preparedPhotoIdentity } from "@/lib/photo";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { JournalActions, displayGroups, type View } from "./shared";
import "../../vision-board.css";

type Pin = {
  id: string;
  concept: View;
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  caption: string;
  tilt: number;
  addedAt: string;
};

/** Every concept in the journal, grouped as the contents groups them. */
const sections = displayGroups
  .filter(group => group.label !== "Utilities")
  .map(group => ({
    label: group.label,
    concepts: group.items.filter(item => item.view !== "overview" && item.view !== "visionBoard"),
  }));

const tiltFor = () => Math.round((Math.random() * 10 - 5) * 10) / 10;

function Photo({ pin }: { pin: Pin }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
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
  }, [pin.fileId, pin.name, pin.mimeType, pin.size, pin.addedAt]);
  return url ? <img src={url} alt={pin.caption || pin.name} loading="lazy" decoding="async" /> : <span className="vision-photo-empty" />;
}

export function VisionBoardPage({ onContents, onCover }: { onContents: () => void; onCover: () => void }) {
  const [pins, setPins] = useState<Pin[]>([]);
  const [busy, setBusy] = useState<View | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<View | null>(null);

  useMongoJournalScope({
    scope: "visionBoard",
    payload: { pins },
    hydrate: payload => {
      if (Array.isArray(payload.pins)) setPins(payload.pins as Pin[]);
    },
  });

  const byConcept = useMemo(() => {
    const map = new Map<View, Pin[]>();
    for (const pin of pins) map.set(pin.concept, [...(map.get(pin.concept) ?? []), pin]);
    return map;
  }, [pins]);

  function pick(concept: View) {
    target.current = concept;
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

  function caption(pin: Pin, text: string) {
    setPins(current => current.map(entry => (entry.id === pin.id ? { ...entry, caption: text.slice(0, 80) } : entry)));
  }

  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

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
          <p>{pins.length} photo{pins.length === 1 ? "" : "s"} pinned · add as many as you like</p>
          <nav aria-label="Jump to a concept">
            {sections.flatMap(section => section.concepts).map(concept => (
              <button key={concept.view} type="button" onClick={() => jump(`vision-${concept.view}`)}>
                {concept.label}
                {byConcept.get(concept.view)?.length ? <b>{byConcept.get(concept.view)!.length}</b> : null}
              </button>
            ))}
          </nav>
        </header>

        {sections.map(section => (
          <div key={section.label} className="vision-group">
            <h2 className="vision-group-label">{section.label}</h2>
            <div className="vision-group-sections">
            {section.concepts.map(concept => {
              const list = byConcept.get(concept.view) ?? [];
              return (
                <section key={concept.view} id={`vision-${concept.view}`} className={list.length ? "vision-section has-photos" : "vision-section"}>
                  <h3>
                    {concept.label} <em>{concept.note}</em>
                  </h3>
                  <div className="vision-prints">
                    {list.map((pin, index) => (
                      <figure key={pin.id} className="vision-print" style={{ ["--tilt" as string]: `${pin.tilt}deg` }}>
                        {index % 4 === 1 ? <span className="vision-pin" aria-hidden /> : null}
                        <div className="vision-print-top">
                          <span>{concept.label}</span>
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
                          onChange={event => caption(pin, event.target.value)}
                        />
                        <button type="button" className="vision-remove" aria-label="Remove photo" onClick={() => remove(pin)}>
                          <X size={14} />
                        </button>
                      </figure>
                    ))}
                    <button type="button" className="vision-print vision-add" disabled={busy === concept.view} onClick={() => pick(concept.view)}>
                      <ImagePlus size={28} />
                      <span>{busy === concept.view ? "Adding…" : "Add photos"}</span>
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
