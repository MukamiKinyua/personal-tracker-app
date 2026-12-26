/**
 * "What will notify me this week?" — the real plan, not a sample.
 *
 * Built by planAllNotifications, the same planning delivery uses, from what
 * is saved now. It only reads; nothing is sent or changed from here.
 */
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { EXTRAS_CHANGED_EVENT, readExtraSources } from "@/lib/extraReminders";
import { NOTIFICATION_TITLE } from "@/lib/eventReminders";
import { isNative } from "@/lib/native";
import { planAllNotifications, type PlannedItem } from "@/lib/notificationPlan";
import { useUpcomingSnapshot } from "@/lib/upcoming";

const SOURCE_LABEL: Record<PlannedItem["source"], string> = {
  daily: "Daily check-in",
  dated: "From a page's dates",
  page: "Set on a page",
};
const KIND_LABEL: Record<string, string> = {
  habit: "Habit",
  practice: "Practice",
  birthday: "Birthday",
  backup: "Backup",
  calendar: "Calendar",
};

function dayHeading(at: Date, now: Date) {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(at) - start(now)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return at.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

export function NotificationSchedule() {
  const journal = useRecordStore();
  const auth = useAuth();
  const ownerKey = String(auth.user?.id ?? "guest");
  const upcoming = useUpcomingSnapshot();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion(v => v + 1);
    window.addEventListener(EXTRAS_CHANGED_EVENT, bump);
    const minute = window.setInterval(bump, 60_000);
    return () => {
      window.removeEventListener(EXTRAS_CHANGED_EVENT, bump);
      window.clearInterval(minute);
    };
  }, []);

  const now = useMemo(() => new Date(), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(
    () =>
      planAllNotifications({
        preferences: journal.preferences,
        today: journal.today,
        upcoming,
        sources: readExtraSources(ownerKey),
        now,
        days: 7,
      }),
    [journal.preferences, journal.today, upcoming, ownerKey, now]
  );

  const groups: Array<{ heading: string; items: PlannedItem[] }> = [];
  for (const item of items) {
    const heading = dayHeading(item.at, now);
    const last = groups[groups.length - 1];
    if (last && last.heading === heading) last.items.push(item);
    else groups.push({ heading, items: [item] });
  }

  const off = !journal.preferences.notifications.enabled;
  return (
    <section className="notification-schedule" aria-labelledby="notification-schedule-title">
      <div className="notification-preview-title">
        <span id="notification-schedule-title">coming up · next 7 days</span>
        <b>{items.length ? `${items.length} planned` : "Nothing planned"}</b>
      </div>
      <p className="notification-schedule-note">
        {off
          ? "Notifications are switched off in Settings, so only reminders you set for an exact time below are planned."
          : isNative()
            ? "This is what the phone has been told to deliver, even with the app closed. Quiet hours are already applied."
            : "In a browser these appear only while the app is open in a tab. Daily check-ins are skipped if you have already logged that thing today. Quiet hours are already applied."}
      </p>
      {groups.length === 0 ? (
        <small className="notification-schedule-empty">
          No notifications in the next week. Habit cue times, birthdays, calendar events with a reminder, assignment and
          document dates, and the daily check-ins in Settings all show up here once set.
        </small>
      ) : (
        groups.map(group => (
          <div className="notification-schedule-day" key={group.heading}>
            <h3>{group.heading}</h3>
            <ul>
              {group.items.map(item => (
                <li key={`${item.source}-${item.id}-${item.at.getTime()}`}>
                  <time dateTime={item.at.toISOString()}>
                    {item.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                  </time>
                  <span>
                    <b>{item.title === NOTIFICATION_TITLE ? item.body : item.title}</b>
                    {item.title !== NOTIFICATION_TITLE && item.body ? <small>{item.body}</small> : null}
                  </span>
                  <em>
                    {item.kind ? KIND_LABEL[item.kind] ?? SOURCE_LABEL[item.source] : SOURCE_LABEL[item.source]}
                    {item.repeatsDaily ? " · every day" : ""}
                  </em>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
