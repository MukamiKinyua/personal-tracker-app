// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isNative, notificationsPermitted, requestNotificationPermission } from "@/lib/native";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { JournalActions, type LocalReminder, type ReminderPreferences } from "./shared";
import { NotificationSchedule } from "@/components/NotificationSchedule";
import { PushNotificationsCard } from "@/components/PushNotificationsCard";


export function NotificationPreviewPage({
  onContents,
  onCover,
  previewMode,
  preferences,
  setPreferences,
  localReminders,
  setLocalReminders,
}: {
  onContents: () => void;
  onCover: () => void;
  previewMode: string;
  preferences: ReminderPreferences;
  setPreferences: React.Dispatch<React.SetStateAction<ReminderPreferences>>;
  localReminders: LocalReminder[];
  setLocalReminders: React.Dispatch<React.SetStateAction<LocalReminder[]>>;
}) {
  // Sample wording only — these six cards show how much a reminder from
  // each area would reveal under the chosen preview mode. They are not
  // real reminders and none of these items exist in the journal.
  const reminders = [
    ["assignments", "Assignment", "Sample: an assignment is due tomorrow"],
    ["habits", "Habit", "Sample: an evening habit is ready"],
    ["period", "Period", "Sample: cycle check-in"],
    ["documents", "Document", "Sample: a document renewal is approaching"],
    ["responsibilities", "Responsibility", "Sample: a recurring task is due"],
    ["security", "Security", "Sample: a security review is due"],
  ] as const;
  const [lastReminders, setLastReminders] = useState<LocalReminder[] | null>(
    null
  );
  const [permission, setPermission] = useState<
    NotificationPermission | "unsupported"
  >(() =>
    // The Android WebView has no Notification API, but the app can still
    // notify through the phone, so it is never "unsupported" there.
    isNative()
      ? "default"
      : typeof window !== "undefined" && "Notification" in window
        ? Notification.permission
        : "unsupported"
  );
  useEffect(() => {
    if (!isNative()) return;
    void notificationsPermitted().then(granted => {
      if (granted) setPermission("granted");
    });
  }, []);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftKind, setDraftKind] = useState("General");
  const [draftDueAt, setDraftDueAt] = useState(() => {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [draftMessage, setDraftMessage] = useState("");
  function visibleText(kind: string, detail: string) {
    if (previewMode === "Hide all reminder previews")
      return "Reminder preview hidden";
    if (previewMode === "Show a general reminder only")
      return "You have a private reminder";
    if (previewMode === "Hide sensitive names") return `${kind} reminder`;
    return detail;
  }
  function saveLocalReminder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dueAt = new Date(draftDueAt).getTime();
    if (!draftTitle.trim() || !Number.isFinite(dueAt) || dueAt <= Date.now()) {
      setDraftMessage("Add a title and choose a future time.");
      return;
    }
    setLocalReminders(current => [
      {
        id: `${Date.now()}-reminder`,
        title: draftTitle.trim(),
        kind: draftKind,
        dueAt,
        enabled: true,
        completed: false,
      },
      ...current,
    ]);
    setDraftTitle("");
    // Otherwise a second reminder added right after the first defaults to
    // the same due time — easy to miss and save by accident.
    setDraftDueAt(() => {
      const date = new Date(Date.now() + 60 * 60 * 1000);
      date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      return date.toISOString().slice(0, 16);
    });
    setDraftMessage("Reminder saved locally.");
  }
  function requestReminderPermission() {
    if (isNative()) {
      void requestNotificationPermission().then(granted =>
        setPermission(granted ? "granted" : "denied")
      );
      return;
    }
    if (typeof Notification === "undefined") return;
    void Notification.requestPermission().then(nextPermission =>
      setPermission(nextPermission)
    );
  }
  return (
    <section
      className="journal-spread notifications-spread glass-scope"
      aria-labelledby="notifications-title"
    >
      <div className="spread-page notifications-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">utilities · reminder preview</p>
        <h2 id="notifications-title">
          Decide what a<br />
          <em>reminder reveals.</em>
        </h2>
        <p className="page-intro">
          Choose what a reminder reveals for each journal area, or add a
          due-time reminder. In the Android app these are delivered by the
          phone, even with the app closed; in a browser they only appear while
          the app is open.
        </p>
      </div>
      <div className="spread-page notifications-page">
        <PushNotificationsCard />
        <NotificationSchedule />
        <div className="notification-preview-title">
          <span>how a reminder would read</span>
          <b>Preview mode: {previewMode}</b>
        </div>
        <small className="notification-sample-note">
          Sample wording: these show how much each area would reveal on a lock
          screen under the preview mode above. Assignment and Document are
          live: they are planned from the dates on those pages, delivered by
          the phone in the Android app (even when it is closed) and while the
          app is open in a browser. They respect the master switch and quiet
          hours in Settings. The other areas are saved preferences only for
          now, and Period never sends anything. Reminders you add further down
          always fire.
        </small>
        {reminders.map(([key, kind, detail]) => {
          const preference = preferences[key];
          return (
            <article
              className={cn(
                "notification-preview",
                !preference.enabled && "is-paused"
              )}
              key={key}
            >
              <i>{kind.slice(0, 1)}</i>
              <p>
                <b>Sample · {kind}</b>
                <small>
                  {preference.enabled
                    ? visibleText(kind, detail)
                    : "Reminder preference is off"}
                </small>
              </p>
              <div className="notification-controls">
                <label>
                  <input
                    type="checkbox"
                    checked={preference.enabled}
                    onChange={() =>
                      setPreferences(current => ({
                        ...current,
                        [key]: {
                          ...current[key],
                          enabled: !current[key].enabled,
                        },
                      }))
                    }
                  />{" "}
                  <span>{preference.enabled ? "On" : "Off"}</span>
                </label>
                <select
                  aria-label={`${kind} reminder timing`}
                  disabled={!preference.enabled}
                  value={preference.timing}
                  onChange={event =>
                    setPreferences(current => ({
                      ...current,
                      [key]: { ...current[key], timing: event.target.value },
                    }))
                  }
                >
                  <option>1 week before</option>
                  <option>3 days before</option>
                  <option>1 day before</option>
                  <option>Morning of</option>
                  <option>Evening</option>
                  <option>Day of estimate</option>
                  <option>30 days before</option>
                  <option>Monthly review</option>
                </select>
              </div>
            </article>
          );
        })}
        <section
          className="local-reminder-workbench"
          aria-labelledby="local-reminders-title"
        >
          <div className="notification-preview-title">
            <span id="local-reminders-title">your local reminder queue</span>
            <b>Best effort in this browser</b>
          </div>
          <p className="local-reminder-boundary">
            These reminders are stored in this journal. With "When the app is
            closed" turned on for this device, they arrive even when the
            tracker is closed. Otherwise they only appear while the site is
            open.
          </p>
          <form className="local-reminder-form" onSubmit={saveLocalReminder}>
            <label>
              Reminder title
              <input
                required
                value={draftTitle}
                onChange={event => setDraftTitle(event.target.value)}
                placeholder="e.g. Review passport renewal"
              />
            </label>
            <div>
              <label>
                Area
                <select
                  value={draftKind}
                  onChange={event => setDraftKind(event.target.value)}
                >
                  <option>General</option>
                  <option>Assignment</option>
                  <option>Habit</option>
                  <option>Period</option>
                  <option>Document</option>
                  <option>Responsibility</option>
                  <option>Security</option>
                </select>
              </label>
              <label>
                Due date & time
                <input
                  required
                  type="datetime-local"
                  value={draftDueAt}
                  onChange={event => setDraftDueAt(event.target.value)}
                />
              </label>
            </div>
            <Button type="submit" className="ink-button">
              <Plus size={15} /> Save local reminder
            </Button>
            {draftMessage ? (
              <small className="local-reminder-message">{draftMessage}</small>
            ) : null}
          </form>
          {permission === "unsupported" ? (
            <small className="local-reminder-message">
              This browser does not support notifications. The reminder remains
              visible in the queue.
            </small>
          ) : permission !== "granted" ? (
            <button
              type="button"
              className="local-reminder-permission"
              onClick={requestReminderPermission}
            >
              {isNative() ? "Allow notifications" : "Allow browser notifications"}
            </button>
          ) : (
            <small className="local-reminder-message">
              {isNative()
                ? "Notifications are enabled on this device."
                : "Browser notifications are enabled on this device."}
            </small>
          )}
          <div className="local-reminder-list">
            {lastReminders && (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setLocalReminders(lastReminders);
                  setLastReminders(null);
                  toast("Reminder restored");
                }}
              >
                Undo remove
              </button>
            )}
            {localReminders.length === 0 ? (
              <small>
                No local reminders yet. Add one when a date deserves a gentle
                nudge.
              </small>
            ) : (
              localReminders
                .slice()
                .sort((first, second) => first.dueAt - second.dueAt)
                .map(reminder => (
                  <article
                    className={cn(
                      "local-reminder-row",
                      reminder.completed && "is-complete",
                      reminder.deliveredAt && "is-delivered"
                    )}
                    key={reminder.id}
                  >
                    <div>
                      <b>{reminder.title}</b>
                      <small>
                        {reminder.kind} ·{" "}
                        <time dateTime={new Date(reminder.dueAt).toISOString()}>
                          {new Date(reminder.dueAt).toLocaleString([], {
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </time>
                      </small>
                      <em>
                        {reminder.completed
                          ? "Completed"
                          : reminder.deliveredAt
                            ? reminder.deliveredAt - reminder.dueAt > 60_000
                              ? `Shown late, at ${new Date(reminder.deliveredAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} — this tab wasn't open at the due time`
                              : `Shown at ${new Date(reminder.deliveredAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                            : reminder.dueAt < Date.now()
                              ? "Due — will show as soon as this tab is open"
                              : "Pending · fires while this tab is open"}
                      </em>
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setLocalReminders(current =>
                            current.map(item =>
                              item.id === reminder.id
                                ? { ...item, completed: !item.completed }
                                : item
                            )
                          )
                        }
                      >
                        {reminder.completed ? "Reopen" : "Complete"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setLocalReminders(current =>
                            current.map(item =>
                              item.id === reminder.id
                                ? {
                                    ...item,
                                    deliveredAt: undefined,
                                    completed: false,
                                  }
                                : item
                            )
                          )
                        }
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLastReminders(localReminders);
                          setLocalReminders(current =>
                            current.filter(item => item.id !== reminder.id)
                          );
                          toast(`Removed reminder “${reminder.title}”`);
                        }}
                        aria-label={`Remove reminder ${reminder.title}`}
                      >
                        Remove
                      </button>
                    </div>
                  </article>
                ))
            )}
          </div>
        </section>
        <small className="notification-footnote">
          What is true today: the reminders you add above fire while this
          site is open in a tab, as a browser notification if you allowed it
          and as an in-page notice otherwise; one that falls due while the
          tab is closed shows the next time it opens, marked late. In a
          browser, Assignment and Document notices also show while the tab is
          open. There is no background delivery in a browser; the Android app
          has it.
        </small>
      </div>
    </section>
  );
}
