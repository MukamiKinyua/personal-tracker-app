// Home & Space addition: when each room was last cared for, from the page's
// own care items plus a one-tap "cleaned today" per room.
import { useState } from "react";
import { toast } from "sonner";
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";

const ROOMS = ["Workspace", "Bedroom", "Kitchen", "Laundry", "Home"];

function daysAgo(date: string, today: string) {
  return Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${date}T12:00:00`).getTime()) / 86400000);
}

export function RoomsLastCleaned({
  items,
  history,
}: {
  items: Array<{ title: string; area: string; lastDone?: string }>;
  history: Array<{ title: string; date: string }>;
}) {
  const [extras, setExtras] = useExtraScope("environment-extras", { rooms: {} as Record<string, string> });
  const today = sleepDateInputValue(new Date());
  const areaOf = new Map(items.map(i => [i.title, i.area]));
  const latest: Record<string, string> = { ...extras.rooms };
  const bump = (area: string | undefined, date: string | undefined) => {
    if (!area || !date) return;
    if (!latest[area] || latest[area] < date) latest[area] = date;
  };
  for (const i of items) bump(i.area, i.lastDone);
  for (const h of history) bump(areaOf.get(h.title), h.date);

  return (
    <section className="px-card" aria-label="Rooms last cared for">
      <h3 className="px-title">Each room, last cared for</h3>
      <ul className="px-list">
        {ROOMS.map(room => {
          const date = latest[room];
          const ago = date ? daysAgo(date, today) : null;
          return (
            <li key={room} className="px-row">
              <span>{room}</span>
              <small>{ago === null ? "Not yet" : ago <= 0 ? "Today" : ago === 1 ? "Yesterday" : `${ago} days ago`}</small>
              <button
                type="button"
                className="px-btn is-quiet"
                disabled={ago === 0}
                onClick={() => setExtras(c => ({ ...c, rooms: { ...c.rooms, [room]: today } }))}
              >
                Cared for today
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type RoomItem = { id: string; text: string; done: boolean };
type RoomList = { id: string; name: string; items: RoomItem[] };

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const ROOM_IDEAS = ["Bedroom", "Kitchen", "Bathroom", "Living room", "Workspace"];

/**
 * A checklist per room, like the grocery run: name a room, list what it
 * needs, tick things off. Ticked items stay (crossed out) until cleared, so a
 * mis-tap is one tap to undo.
 */
export function RoomLists() {
  const [state, setState] = useExtraScope("room-lists", { rooms: [] as RoomList[] });
  const [roomName, setRoomName] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const rooms = Array.isArray(state.rooms) ? state.rooms : [];

  const updateRoom = (id: string, change: (room: RoomList) => RoomList) =>
    setState(current => ({ ...current, rooms: current.rooms.map(room => (room.id === id ? change(room) : room)) }));

  function addRoom(name: string) {
    const clean = name.trim();
    if (!clean) return;
    if (rooms.some(room => room.name.toLowerCase() === clean.toLowerCase())) {
      toast(`${clean} is already on the list`);
      return;
    }
    setState(current => ({ ...current, rooms: [...current.rooms, { id: newId("room"), name: clean, items: [] }] }));
    setRoomName("");
  }

  function addItem(room: RoomList) {
    const text = (drafts[room.id] ?? "").trim();
    if (!text) return;
    updateRoom(room.id, r => ({ ...r, items: [...r.items, { id: newId("item"), text, done: false }] }));
    setDrafts(current => ({ ...current, [room.id]: "" }));
  }

  function removeRoom(room: RoomList) {
    if (room.items.length && !window.confirm(`Remove ${room.name} and its ${room.items.length} item${room.items.length === 1 ? "" : "s"}?`)) return;
    setState(current => ({ ...current, rooms: current.rooms.filter(r => r.id !== room.id) }));
  }

  return (
    <section className="px-card room-lists" aria-label="Room lists">
      <h3 className="px-title">Room by room</h3>
      <p>List a room, then what it needs. Tick things off as they're done.</p>
      <form
        onSubmit={event => {
          event.preventDefault();
          addRoom(roomName);
        }}
      >
        <input value={roomName} onChange={event => setRoomName(event.target.value)} aria-label="Room name" placeholder="Add a room, e.g. Bedroom" maxLength={40} />
        <button type="submit" className="px-btn is-primary">Add room</button>
      </form>
      {rooms.length === 0 ? (
        <div className="px-row" style={{ marginTop: 10 }}>
          {ROOM_IDEAS.map(idea => (
            <button key={idea} type="button" className="px-chip" onClick={() => addRoom(idea)}>
              + {idea}
            </button>
          ))}
        </div>
      ) : null}
      <div className="room-lists-grid">
        {rooms.map(room => {
          const open = room.items.filter(item => !item.done).length;
          const ticked = room.items.length - open;
          return (
            <article key={room.id} className="room-list" aria-label={room.name}>
              <header>
                <b>{room.name}</b>
                <small>{room.items.length === 0 ? "Nothing listed" : open === 0 ? "All done" : `${open} to do`}</small>
              </header>
              {room.items.length ? (
                <ul>
                  {room.items.map(item => (
                    <li key={item.id} className={item.done ? "is-done" : undefined}>
                      <label>
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={() => updateRoom(room.id, r => ({ ...r, items: r.items.map(i => (i.id === item.id ? { ...i, done: !i.done } : i)) }))}
                        />
                        <span>{item.text}</span>
                      </label>
                      <button
                        type="button"
                        className="px-btn is-quiet"
                        aria-label={`Remove ${item.text} from ${room.name}`}
                        onClick={() => updateRoom(room.id, r => ({ ...r, items: r.items.filter(i => i.id !== item.id) }))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <form
                onSubmit={event => {
                  event.preventDefault();
                  addItem(room);
                }}
              >
                <input
                  value={drafts[room.id] ?? ""}
                  onChange={event => setDrafts(current => ({ ...current, [room.id]: event.target.value }))}
                  aria-label={`Add to ${room.name}`}
                  placeholder={`Add something for the ${room.name.toLowerCase()}`}
                  maxLength={120}
                />
                <button type="submit" className="px-btn">Add</button>
              </form>
              <div className="px-row room-list-actions">
                {ticked ? (
                  <button type="button" className="px-btn is-quiet" onClick={() => updateRoom(room.id, r => ({ ...r, items: r.items.filter(i => !i.done) }))}>
                    Clear {ticked} done
                  </button>
                ) : null}
                <button type="button" className="px-btn is-quiet" onClick={() => removeRoom(room)}>
                  Remove room
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
