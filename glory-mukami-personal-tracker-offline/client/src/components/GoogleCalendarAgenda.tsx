import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";

function whenLabel(start: string, allDay: boolean) {
  const date = allDay ? new Date(`${start}T00:00:00`) : new Date(start);
  if (Number.isNaN(date.getTime())) return "";
  const day = date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return allDay ? `${day} · all day` : `${day} · ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

/** Read-only list of the next week's events from the user's own Google Calendar. */
export function GoogleCalendarAgenda() {
  const auth = useAuth();
  const signedIn = Boolean(auth.user);
  const status = trpc.calendar.status.useQuery(undefined, { enabled: signedIn, retry: false });
  const connected = Boolean(status.data?.connected);
  const events = trpc.calendar.events.useQuery({ days: 7 }, { enabled: connected, retry: false, staleTime: 5 * 60_000 });

  if (!connected) return null;
  const list = events.data ?? [];

  return (
    <section className="overview-calendar">
      <h3>From your Google Calendar</h3>
      {events.isLoading ? (
        <small>Loading…</small>
      ) : list.length === 0 ? (
        <small>Nothing in the next 7 days.</small>
      ) : (
        <ul>
          {list.slice(0, 8).map(event => (
            <li key={event.id}>
              <b>{event.title}</b>
              <span>{whenLabel(event.start, event.allDay)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
