// Additions to Hobbies (practice time, photos per hobby) and Experiences
// (photos per memory, places, a bucket list). Photos use the app's own
// attachment store; only the small file references are kept here.
import { useState } from "react";
import { FileAttachments } from "@/components/FileAttachments";
import type { FileRef } from "@/lib/fileRefs";
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";

type Practice = { id: string; hobbyId: string; date: string; minutes: number };

function weekStart(d = new Date()) {
  const m = new Date(d);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return sleepDateInputValue(m);
}

export function HobbyExtras({ hobbies }: { hobbies: Array<{ id?: string; title: string }> }) {
  const [store, setStore] = useExtraScope("hobbies-extras", { practice: [] as Practice[], photos: {} as Record<string, FileRef[]> });
  const [minutes, setMinutes] = useState<Record<string, string>>({});
  const [photosFor, setPhotosFor] = useState<string | null>(null);
  const list = hobbies.filter(h => h.id);
  if (!list.length) return null;
  const today = sleepDateInputValue(new Date());
  const monday = weekStart();

  function log(id: string) {
    const m = Number(minutes[id] || 30);
    if (!(m > 0)) return;
    setStore(s => ({ ...s, practice: [{ id: `${Date.now()}-practice`, hobbyId: id, date: today, minutes: m }, ...s.practice] }));
    setMinutes(x => ({ ...x, [id]: "" }));
  }

  return (
    <section className="px-card" aria-label="Practice and photos">
      <h3 className="px-title">Practice and photos</h3>
      <ul className="px-list">
        {list.map(h => {
          const id = h.id!;
          const mine = store.practice.filter(p => p.hobbyId === id);
          const week = mine.filter(p => p.date >= monday).reduce((n, p) => n + p.minutes, 0);
          const total = mine.reduce((n, p) => n + p.minutes, 0);
          const photos = store.photos[id] ?? [];
          return (
            <li key={id} className="px-stack">
              <div className="px-row">
                <b>{h.title}</b>
                <small>{week} min this week · {total < 60 ? `${total} min` : `${(total / 60).toFixed(1)} h`} in all</small>
              </div>
              <div className="px-row">
                <input type="number" min="1" step="1" style={{ width: "6rem" }} placeholder="30" aria-label={`Minutes of ${h.title}`} value={minutes[id] ?? ""} onChange={e => setMinutes(x => ({ ...x, [id]: e.target.value }))} />
                <button type="button" className="px-btn" onClick={() => log(id)}>Log practice</button>
                <button type="button" className="px-btn is-quiet" aria-expanded={photosFor === id} onClick={() => setPhotosFor(p => (p === id ? null : id))}>
                  Photos{photos.length ? ` (${photos.length})` : ""}
                </button>
              </div>
              {photosFor === id && (
                <FileAttachments label={`Photos of ${h.title}`} files={photos} onChange={next => setStore(s => ({ ...s, photos: { ...s.photos, [id]: next } }))} />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Place = { id: string; name: string; visited: boolean };
type Bucket = { id: string; text: string; done: boolean };

export function ExperienceExtras({ experiences }: { experiences: Array<{ id?: string; title: string }> }) {
  const [store, setStore] = useExtraScope("experiences-extras", {
    photos: {} as Record<string, FileRef[]>,
    places: [] as Place[],
    bucket: [] as Bucket[],
  });
  const [photosFor, setPhotosFor] = useState("");
  const [place, setPlace] = useState("");
  const [wish, setWish] = useState("");
  const withId = experiences.filter(e => e.id);

  return (
    <>
      {withId.length > 0 && (
        <section className="px-card" aria-label="Photos for a memory">
          <h3 className="px-title">A photo for each memory</h3>
          <select aria-label="Choose a memory" value={photosFor} onChange={e => setPhotosFor(e.target.value)}>
            <option value="">Choose a memory</option>
            {withId.map(e => (
              <option key={e.id} value={e.id}>
                {e.title}
                {store.photos[e.id!]?.length ? ` (${store.photos[e.id!].length})` : ""}
              </option>
            ))}
          </select>
          {photosFor && (
            <FileAttachments label="Photos" files={store.photos[photosFor] ?? []} onChange={next => setStore(s => ({ ...s, photos: { ...s.photos, [photosFor]: next } }))} />
          )}
        </section>
      )}

      <section className="px-card" aria-label="Places">
        <h3 className="px-title">Places</h3>
        {store.places.length > 0 && (
          <ul className="px-list">
            {store.places.map(p => (
              <li key={p.id} className="px-row">
                <label className="px-row">
                  <input type="checkbox" checked={p.visited} onChange={() => setStore(s => ({ ...s, places: s.places.map(x => (x.id === p.id ? { ...x, visited: !x.visited } : x)) }))} />
                  <span>{p.name}</span>
                </label>
                <small>{p.visited ? "Been" : "Want to go"}</small>
                <button type="button" className="px-btn is-quiet" aria-label={`Remove ${p.name}`} onClick={() => setStore(s => ({ ...s, places: s.places.filter(x => x.id !== p.id) }))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <form className="px-row" onSubmit={e => { e.preventDefault(); if (!place.trim()) return; setStore(s => ({ ...s, places: [...s.places, { id: `${Date.now()}-place`, name: place.trim(), visited: false }] })); setPlace(""); }}>
          <input aria-label="Place" placeholder="A place" value={place} onChange={e => setPlace(e.target.value)} />
          <button type="submit" className="px-btn is-primary">Add place</button>
        </form>
        {store.places.length > 0 && <small>{store.places.filter(p => p.visited).length} of {store.places.length} visited</small>}
      </section>

      <section className="px-card" aria-label="Bucket list">
        <h3 className="px-title">Bucket list</h3>
        {store.bucket.length > 0 && (
          <ul className="px-list">
            {store.bucket.map(b => (
              <li key={b.id} className="px-row">
                <label className="px-row">
                  <input type="checkbox" checked={b.done} onChange={() => setStore(s => ({ ...s, bucket: s.bucket.map(x => (x.id === b.id ? { ...x, done: !x.done } : x)) }))} />
                  <span style={b.done ? { textDecoration: "line-through", opacity: 0.7 } : undefined}>{b.text}</span>
                </label>
                <button type="button" className="px-btn is-quiet" aria-label={`Remove ${b.text}`} onClick={() => setStore(s => ({ ...s, bucket: s.bucket.filter(x => x.id !== b.id) }))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <form className="px-row" onSubmit={e => { e.preventDefault(); if (!wish.trim()) return; setStore(s => ({ ...s, bucket: [...s.bucket, { id: `${Date.now()}-bucket`, text: wish.trim(), done: false }] })); setWish(""); }}>
          <input aria-label="Bucket list item" placeholder="Something to do one day" value={wish} onChange={e => setWish(e.target.value)} />
          <button type="submit" className="px-btn is-primary">Add</button>
        </form>
      </section>
    </>
  );
}
