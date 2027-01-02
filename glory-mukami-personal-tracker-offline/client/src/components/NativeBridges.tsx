/**
 * Keeps the phone in step with the journal.
 *
 * Renders nothing. It exists so two things happen without any page asking:
 * the device's reminder schedule always matches the preferences, and the
 * home-screen widget always shows the latest numbers. In a browser the first
 * becomes a once-a-minute check while the app is open (the most a browser
 * can do) and the second is a no-op.
 */

import { useHealthConnectAutoImport, useImportUploader, usePhoneCalendarAutoImport, useScreenTimeAutoImport } from "@/hooks/useDeviceImports";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { useTimers } from "@/contexts/TimersContext";
import { markSent } from "@/lib/core/notifications";
import { formatTimer } from "@/lib/core/timers";
import { buildWidgetExtras } from "@/lib/widgetSummary";
import { plannedDatedNotifications, plannedPageReminders, wallClock } from "@/lib/notificationPlan";
import {
  isNative,
  onAppResume,
  publishWidget,
  scheduleAll,
  showNow,
  type WidgetSummary,
} from "@/lib/native";
import { dueNow, planDailyReminders } from "@/lib/reminders";
import { getUpcomingSnapshot, useUpcomingSnapshot } from "@/lib/upcoming";
import { buildPushSchedule, scheduleFingerprint } from "@/lib/pushSchedule";
import { PUSH_CHANGED_EVENT, pushActiveHere, readPushEndpoint, refreshPushFlag } from "@/lib/webPush";
import { trpc } from "@/lib/trpc";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import {
  EXTRAS_CHANGED_EVENT,
  readExtraSources,
} from "@/lib/extraReminders";


export function NativeBridges() {
  useReminderDelivery();
  useExtraReminderDelivery();
  useWidgetSync();
  usePushScheduleSync();
  // Imported device records: send what is queued, keep screen time current.
  useImportUploader();
  useScreenTimeAutoImport();
  usePhoneCalendarAutoImport();
  useHealthConnectAutoImport();
  return null;
}

function useReminderDelivery() {
  const journal = useRecordStore();
  const { preferences, today, ready } = journal;

  /*
   * Android: the plan is handed to the OS, which fires it whether or not the
   * app is open. Re-planned whenever the settings change, and once a day so
   * the quiet-hours decision is made against the current day.
   */
  const upcoming = useUpcomingSnapshot();
  // Each return to the foreground re-plans, so the fortnight of dated
  // notifications keeps rolling forward and anything since done is dropped.
  const [resumes, setResumes] = useState(0);
  useEffect(() => onAppResume(() => setResumes(count => count + 1)), []);

  // Reminders set on individual pages (habit cues, practice days, birthdays)
  // ride the same schedule; a page saving one bumps this so the plan re-runs.
  const auth = useAuth();
  const ownerKey = String(auth.user?.id ?? "guest");
  const [extrasVersion, setExtrasVersion] = useState(0);
  useEffect(() => {
    const bump = () => setExtrasVersion(v => v + 1);
    window.addEventListener(EXTRAS_CHANGED_EVENT, bump);
    return () => window.removeEventListener(EXTRAS_CHANGED_EVENT, bump);
  }, []);

  const planKey = JSON.stringify([
    extrasVersion,
    ownerKey,
    preferences.notifications,
    preferences.reminders.map(r => [r.kind, r.enabled, r.at, r.ignoredCount]),
    today,
    upcoming.items,
    upcoming.settings,
    resumes,
  ]);
  useEffect(() => {
    if (!ready || !isNative()) return;
    // Daily check-ins and dated notifications are scheduled in one call:
    // scheduling replaces everything pending, so two calls would erase each
    // other.
    // The same planning the notification list on the Notifications page uses.
    const now = new Date();
    const events = plannedDatedNotifications(upcoming, preferences, now);
    const extras = plannedPageReminders(readExtraSources(ownerKey), preferences, now)
      // Android keeps a limited number pending; the soonest matter most.
      .slice(0, 60)
      .map(({ id, title, body, at }) => ({ id, title, body, at }));
    void scheduleAll(planDailyReminders(preferences, today), [...events, ...extras]).catch(
      error => console.warn("[reminders] could not schedule", error)
    );
    // `planKey` is the dependency: it captures exactly what the plan reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey, ready]);

  /*
   * Browser: a check each minute while the app is open. This is the honest
   * limit of what a web page can do — nothing fires once the tab is closed —
   * but it does get to ask the one question the OS cannot: has this already
   * been logged today?
   */
  const lastMinute = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ready || isNative()) return;

    const tick = () => {
      // A device with push on gets these from the server, even while closed.
      if (pushActiveHere()) return;
      const now = wallClock();
      if (now === lastMinute.current) return;
      lastMinute.current = now;

      const due = dueNow({
        preferences,
        now,
        today,
        isLogged: scope => journal.onDay(scope, today).length > 0,
      });
      if (due.length === 0) return;

      for (const item of due) {
        void showNow(item.title, item.body);
      }
      journal.updatePreferences({
        reminders: preferences.reminders.map(reminder =>
          due.some(item => item.reminder.kind === reminder.kind)
            ? markSent(reminder, today)
            : reminder
        ),
      });
    };

    tick();
    const handle = window.setInterval(tick, 30_000);
    return () => window.clearInterval(handle);
  }, [journal, preferences, ready, today]);
}

/**
 * Browser delivery for page reminders and dated notices: each minute, anything planned for this
 * minute is shown. Planned fresh from the saved data every time, so a habit
 * logged a moment ago is not nagged about.
 */
function useExtraReminderDelivery() {
  const journal = useRecordStore();
  const { preferences, ready } = journal;
  const auth = useAuth();
  const ownerKey = String(auth.user?.id ?? "guest");
  const shown = useRef(new Set<number>());
  useEffect(() => {
    if (!ready || isNative()) return;
    const tick = () => {
      if (!preferences.notifications.enabled) return;
      if (pushActiveHere()) return;
      const now = new Date();
      const minuteStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());
      const from = new Date(minuteStart.getTime() - 1);
      const hhmm = wallClock(now);
      const thisMinute = (at: Date) => wallClock(at) === hhmm && at.getDate() === now.getDate();
      // Page reminders, and the assignment and document notices, which until
      // now only reached Android. Reminders added on the Notifications page
      // are left out: Home already shows those in the browser.
      const snapshot = getUpcomingSnapshot();
      const dated = { ...snapshot, items: snapshot.items.filter(item => item.source !== "reminder") };
      const due = [
        ...plannedPageReminders(readExtraSources(ownerKey), preferences, from, 1),
        ...plannedDatedNotifications(dated, preferences, from, 1),
      ].filter(r => thisMinute(r.at));
      for (const r of due) {
        if (shown.current.has(r.id)) continue;
        shown.current.add(r.id);
        void showNow(r.title, r.body);
      }
    };
    tick();
    const handle = window.setInterval(tick, 30_000);
    return () => window.clearInterval(handle);
  }, [ownerKey, preferences, ready]);
}

function useWidgetSync() {
  const journal = useRecordStore();
  const timers = useTimers();

  const waterMl = journal
    .onDay("water", journal.today)
    .reduce((sum, record) => sum + (Number(record.body.amountMl) || 0), 0);
  const tasksOpen = journal
    .inScope("task")
    .filter(record => !record.body.done).length;
  const timer = timers.primary
    ? `${timers.primary.label} · ${formatTimer(timers.primary, timers.now)}`
    : undefined;

  // Timers tick every second; the widget does not need to. Only a change in
  // the minute shown, or in the numbers, reaches the phone.
  const timerMinute = timer?.replace(/:\d\d$/, "");

  // What each widget may say is decided here, before anything is written, so
  // the native side can never show more than this chose to give it.
  const upcoming = useUpcomingSnapshot();
  const extras = buildWidgetExtras({
    tasks: journal.inScope("task").map(record => ({
      title: String(record.body.title ?? ""),
      done: Boolean(record.body.done),
      when: String(record.body.when ?? ""),
    })),
    sleep: journal.inScope("sleep").map(record => ({
      hours: Number(record.body.hours) || 0,
      quality: String(record.body.quality ?? ""),
      start: record.period.start,
    })),
    items: upcoming.items,
    previewMode: upcoming.settings?.previewMode ?? "Hide sensitive names",
    privacyMode: journal.preferences.privacyMode,
  });
  // The minute changes the day label's meaning near midnight, so the date is
  // part of the key.
  const summaryKey = JSON.stringify([
    waterMl,
    journal.preferences.waterGoalMl,
    tasksOpen,
    timerMinute,
    extras,
    journal.today,
  ]);

  useEffect(() => {
    if (!journal.ready || !isNative()) return;
    const summary: WidgetSummary = {
      waterMl,
      waterGoalMl: journal.preferences.waterGoalMl,
      tasksOpen,
      timer: timerMinute,
      ...extras,
      updatedAt: new Date().toISOString(),
    };
    void publishWidget(summary).catch(error =>
      console.warn("[widget] could not publish", error)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summaryKey, journal.ready]);
}

/**
 * Web push: keeps the server's copy of this account's notification plan up
 * to date, so it can push each one on time while the app is closed (the only
 * way a Home Screen web app on an iPhone gets reminders). Planned from the
 * same data as everything above; uploaded only when the plan changes.
 */
function usePushScheduleSync() {
  const journal = useRecordStore();
  const { preferences, ready, today } = journal;
  const auth = useAuth();
  const signedIn = Boolean(auth.user);
  const ownerKey = String(auth.user?.id ?? "guest");
  const upcoming = useUpcomingSnapshot();
  const [endpoint, setEndpoint] = useState<string | null>(() => readPushEndpoint());
  const [extrasVersion, setExtrasVersion] = useState(0);
  const [hour, setHour] = useState(() => Math.floor(Date.now() / 3_600_000));
  const uploadSchedule = trpc.push.schedule.useMutation();
  const uploaded = useRef("");

  useEffect(() => {
    if (isNative()) return;
    const onChange = () => setEndpoint(readPushEndpoint());
    window.addEventListener(PUSH_CHANGED_EVENT, onChange);
    void refreshPushFlag().then(setEndpoint).catch(() => undefined);
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, onChange);
  }, []);
  useEffect(() => {
    const bump = () => setExtrasVersion(version => version + 1);
    window.addEventListener(EXTRAS_CHANGED_EVENT, bump);
    // Re-plan every hour so the two-week window keeps rolling forward.
    const handle = window.setInterval(() => setHour(Math.floor(Date.now() / 3_600_000)), 60_000);
    return () => {
      window.removeEventListener(EXTRAS_CHANGED_EVENT, bump);
      window.clearInterval(handle);
    };
  }, []);

  // Logging water (say) drops today's water check-in from the plan.
  const loggedToday = ["water", "sleep", "habit", "reflection", "mood"]
    .map(scope => (journal.onDay(scope, today).length > 0 ? "1" : "0"))
    .join("");

  useEffect(() => {
    if (!ready || isNative() || !signedIn || !endpoint) return;
    const handle = window.setTimeout(() => {
      const items = buildPushSchedule({
        preferences,
        upcoming,
        sources: readExtraSources(ownerKey),
        isLoggedToday: scope => journal.onDay(scope, today).length > 0,
      });
      const fingerprint = `${ownerKey}|${scheduleFingerprint(items)}`;
      if (fingerprint === uploaded.current) return;
      uploadSchedule.mutate(
        { items },
        { onSuccess: () => { uploaded.current = fingerprint; } }
      );
    }, 1500);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signedIn, endpoint, preferences, upcoming, ownerKey, extrasVersion, loggedToday, hour, today]);
}
