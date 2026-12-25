// Home & Space addition: when each room was last cared for, from the page's
// own care items plus a one-tap "cleaned today" per room.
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
