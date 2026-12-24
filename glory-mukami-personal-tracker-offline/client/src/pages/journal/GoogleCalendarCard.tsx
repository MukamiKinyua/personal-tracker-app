import { useEffect } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";

const returnMessages: Record<string, [kind: "success" | "error", text: string]> = {
  connected: ["success", "Google Calendar connected. Your dates will appear shortly."],
  declined: ["error", "Google Calendar wasn't connected. Nothing was shared."],
  error: ["error", "Couldn't connect Google Calendar. Please try again."],
  "not-configured": ["error", "Google Calendar isn't set up on this server yet."],
};

/** Integrations card: connect, see and disconnect the Google Calendar sync. */
export function GoogleCalendarCard() {
  const utils = trpc.useUtils();
  const status = trpc.calendar.status.useQuery(undefined, { retry: false });
  const connect = trpc.calendar.connectUrl.useMutation({
    onSuccess: ({ url }) => window.location.assign(url),
    onError: error => toast.error(error.message),
  });
  const disconnect = trpc.calendar.disconnect.useMutation({
    onSuccess: () => {
      toast.success("Google Calendar disconnected and its calendar removed.");
      void utils.calendar.invalidate();
    },
    onError: () => toast.error("Couldn't disconnect. Please try again."),
  });

  // Coming back from Google's consent screen.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("calendar");
    if (!result) return;
    const message = returnMessages[result];
    if (message) toast[message[0]](message[1]);
    params.delete("calendar");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    void utils.calendar.status.invalidate();
  }, [utils]);

  const data = status.data;
  const connected = Boolean(data?.connected);
  const configured = data?.configured !== false;
  const lastSync = data && "lastSyncAt" in data && data.lastSyncAt ? new Date(data.lastSyncAt).toLocaleString() : null;
  const lastError = data && "lastError" in data ? data.lastError : null;

  return (
    <article className="integration-live-card">
      <div className="integration-live-heading">
        <div>
          <span>{connected ? "Connected" : configured ? "Not connected" : "Unavailable"}</span>
          <b>Google Calendar</b>
        </div>
        {connected ? (
          <button type="button" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
            {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
          </button>
        ) : (
          <button type="button" disabled={!configured || connect.isPending} onClick={() => connect.mutate()}>
            {connect.isPending ? "Opening Google…" : "Connect"}
          </button>
        )}
      </div>
      <dl>
        <div>
          <dt>What it does</dt>
          <dd>
            Puts your assignment due dates, document renewals and reminders on a separate
            "Personal Tracker" calendar, and shows your own upcoming events on the dashboard.
          </dd>
        </div>
        <div>
          <dt>Permissions requested</dt>
          <dd>
            Manage only the calendar this app creates, and read your events. It can't change or
            delete anything else in your calendar.
          </dd>
        </div>
        <div>
          <dt>What is sent</dt>
          <dd>
            Dates, and titles only when notification previews are set to "Show everything" and
            private mode is off. Otherwise just "Assignment due", "Document renewal" or "Reminder".
          </dd>
        </div>
        {connected ? (
          <div>
            <dt>Last synced</dt>
            <dd>{lastError ? `Failed: ${lastError}` : lastSync ?? "Not yet"}</dd>
          </div>
        ) : null}
        <div>
          <dt>Disconnect</dt>
          <dd>Removes the "Personal Tracker" calendar and revokes access. Your own events are untouched.</dd>
        </div>
      </dl>
    </article>
  );
}
