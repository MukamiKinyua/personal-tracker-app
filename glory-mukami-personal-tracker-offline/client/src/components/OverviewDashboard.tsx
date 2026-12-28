import { cloneElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { MonthlySummary } from "@/pages/journal/ReviewExtras";
import { DashboardComingUp } from "./DashboardComingUp";
import { CommandCenter, type DashboardPrefs } from "./CommandCenter";
import { useExtraScope } from "@/hooks/useExtraScope";
import { DashboardArrange } from "./DashboardArrange";
import { useCalendarData } from "@/hooks/useCalendarData";
import { collectCalendarItems } from "@/lib/unifiedCalendar";
import { arrangeCards, laneOf, normaliseLayout, timelineItems, type DashboardCardId, type DashboardLayout } from "@/lib/dashboardLayout";
import { useRepeatingTasks } from "../pages/journal/TasksExtras";
import { createPortal } from "react-dom";
import { ArrowRight, Home as HomeIcon, LayoutGrid } from "lucide-react";
import { toast } from "sonner";
import type { JournalView } from "../lib/journalState";
import { greetingFor } from "../lib/core/today";
import { shiftDayKey, localCalendarDay } from "../lib/core/datetime";
import { habitStreak, setHabitDayState, type HabitDailyState, type HabitRecord } from "../lib/habitTracker";
import type { MoodEntry } from "../lib/moodTracker";
import type { FocusSession } from "../lib/productivityTracker";
import { assignmentDueDetail, sortAssignments, type AssignmentPlan } from "../lib/assignmentTracker";
import { factualGoalProgress, type GoalWorkspaceRecord } from "../lib/goalTracker";
import { formatSleepDuration, sleepDateInputValue, sleepDurationBand, sleepDurationHours, sleepNightStart } from "../lib/sleepTracker";
import { descriptiveActivityTrend } from "../lib/analyticsTracker";
import { pixelsCellKey } from "../lib/pixelsTracker";
import { useAuth } from "@/_core/hooks/useAuth";
import { PixelsTrackerContext, pixelsProfiles, type InsightActivity } from "../pages/journal/shared";
import { useMongoJournalScope } from "../hooks/useMongoJournalScope";
import { GoogleCalendarAgenda } from "./GoogleCalendarAgenda";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { pageSummary, type PageSummary } from "./pageSummaries";
import { useImportedRecords } from "@/hooks/useDeviceImports";
import { summariseSteps } from "@/lib/healthConnect";
import "../overview.css";
import "../living-dashboard.css";

/**
 * The dashboard: one living page. Today's rings, the day line and the widgets
 * all read the same saved records, so logging something in one place moves
 * the others. Water, tasks, habits and check-ins are saved exactly as their
 * own pages save them; everything else opens its page. Nothing is scored or
 * invented — an empty journal shows empty rings and an empty day line.
 */

type OverviewItem = { label: string; view: JournalView; note: string };
type OverviewGroup = { label: string; eyebrow: string; items: OverviewItem[] };
type Summary = NonNullable<PageSummary>;

/** One colour per chapter group (validated against the dark glass). */
const groupAccent: Record<string, string> = {
  Body: "#1fa3c2",
  Mind: "#e0559f",
  Life: "#c98a12",
  "Goals & Growth": "#9466e6",
  Utilities: "#3fae63",
};
const RING = { tasks: "#e0559f", habits: "#9466e6", water: "#1fa3c2", focus: "#c98a12" } as const;
type RingKey = keyof typeof RING;

/** Pages that get a wider card, so the grid never reads as a list. */
const WIDE = new Set<string>(["water", "habits", "assignments", "courses", "finances", "nutrition", "visionBoard", "goals"]);
/** Health pages that private mode keeps off the dashboard. */
const SENSITIVE = new Set<string>(["wellbeing", "cycle"]);
/** The app's own check-in words; there is no good or bad end. */
const MOODS = ["Low", "Tender", "Steady", "Bright", "Joyful"];
/** A focus aim for the ring when no other is set: two 30-minute sessions. */
const FOCUS_AIM = 60;

const QUOTES: Array<[string, string]> = [
  ["Small steps, soft heart, big glow.", "for today"],
  ["You don't have to see the whole staircase, just the first step.", "Martin Luther King Jr."],
  ["Rest is part of the work.", "a reminder"],
];

const hourOf = (date: Date) => date.getHours() + date.getMinutes() / 60;
const fmtHour = (h: number) =>
  `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const weekdayShort = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });
const weekdayNarrow = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });
const weekdayLong = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "long" });

/** "Today · 5:00 PM" → 17. Tasks without a time stay off the day line. */
function taskHour(due: unknown): number | null {
  const match = String(due ?? "").match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!match) return null;
  let h = Number(match[1]) % 24;
  if (match[3]?.toUpperCase() === "PM" && h < 12) h += 12;
  if (match[3]?.toUpperCase() === "AM" && h === 12) h = 0;
  return h + Number(match[2]) / 60;
}
/** Entries whose id starts with a timestamp ("1735…-Steady") carry their time. */
function idHour(id: string): number | null {
  const stamp = Number(String(id).split("-")[0]);
  return stamp > 1e12 ? hourOf(new Date(stamp)) : null;
}
function readScope<T>(scope: string, ownerKey: string): T | null {
  try {
    const raw = window.localStorage.getItem(`glory-personal-tracker:${scope}:${ownerKey}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

function Tip({ tip }: { tip: { text: string; x: number; y: number } | null }) {
  if (!tip) return null;
  return createPortal(
    <div className="ld-tip" role="tooltip" style={{ left: tip.x + 12, top: tip.y - 34 }}>
      {tip.text}
    </div>,
    document.body
  );
}

function WeekBars({ week, unit }: { week: Array<{ day: string; value: number }>; unit?: string }) {
  const max = Math.max(...week.map(point => point.value), 1);
  return (
    <div className="ld-bars">
      {week.map(point => (
        <span key={point.day} data-tip={`${weekdayShort(point.day)} · ${point.value} ${unit ?? ""}`.trim()}>
          <i style={{ height: `${Math.max(point.value > 0 ? 5 : 2, (point.value / max) * 46)}px` }} />
          {weekdayNarrow(point.day)}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The dashboard                                                       */
/* ------------------------------------------------------------------ */

export function OverviewDashboard({
  groups,
  displayName,
  ownerKey,
  masked,
  onOpen,
  onCover,
  activity = [],
  onRecord,
}: {
  /** Saved actions, for the week-over-week card. */
  activity?: InsightActivity[];
  /** Adds to Insights the way each page does when something is logged. */
  onRecord?: (activity: Omit<InsightActivity, "id" | "createdAt" | "recordedOn">) => void;
  ownerKey: string;
  masked: boolean;
  groups: OverviewGroup[];
  displayName?: string;
  /** Kept for compatibility; the dashboard now builds its own today view. */
  today?: ReactNode;
  onOpen: (view: JournalView) => void;
  onContents?: () => void;
  onCover: () => void;
}) {
  const journal = useRecordStore();
  useRepeatingTasks();
  const auth = useAuth();
  const pixelStore = useContext(PixelsTrackerContext);
  type PixelKey = Parameters<NonNullable<typeof pixelStore>["set"]>[0];
  const paintToday = (key: PixelKey, color: string, onlyIfEmpty = false) => {
    const now = new Date();
    if (onlyIfEmpty && pixelStore?.records[key]?.[pixelsCellKey(now.getMonth(), now.getDate())]) return;
    pixelStore?.set(key, now.getMonth(), now.getDate(), color);
  };
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const today = journal.today;
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => shiftDayKey(today, i - 6)), [today]);
  // Measured steps from Health Connect count on the Workout tile. Heart rate stays off the dashboard.
  const stepsRange = useMemo(() => ({ from: shiftDayKey(today, -7), to: today }), [today]);
  const stepRecords = useImportedRecords("steps", stepsRange).records;
  const stepsToday = useMemo(() => summariseSteps(stepRecords, today, [today]).today, [stepRecords, today]);
  const [now, setNow] = useState(() => hourOf(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(hourOf(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [quote, setQuote] = useState(0);
  const [hot, setHot] = useState<RingKey | null>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setDrawn(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);

  /* ---------- Habits: read and written like the Habits page ---------- */
  type HabitPayload = {
    habits: Array<{ id: string; name: string; archived?: boolean; schedule?: string; days?: number[] }>;
    states: Record<string, HabitDailyState>;
    records: HabitRecord[];
    avoidanceHabits: unknown[];
  } & Record<string, unknown>;
  const [habitPayload, setHabitPayload] = useState<HabitPayload>({ habits: [], states: {}, records: [], avoidanceHabits: [] });
  const hydrateHabits = useCallback((payload: Partial<HabitPayload>) => {
    setHabitPayload(current => ({
      ...current,
      ...payload,
      habits: Array.isArray(payload.habits) ? payload.habits : current.habits,
      records: Array.isArray(payload.records) ? payload.records : current.records,
      states: payload.states && typeof payload.states === "object" ? payload.states : current.states,
      avoidanceHabits: Array.isArray(payload.avoidanceHabits) ? payload.avoidanceHabits : current.avoidanceHabits,
    }));
  }, []);
  useMongoJournalScope({ scope: "habits", payload: habitPayload, hydrate: hydrateHabits });
  const habits = habitPayload.habits.filter(habit => !habit.archived);
  const habitState = (id: string) =>
    habitPayload.records.find(record => record.habitId === id && record.date === today)?.state;
  // The same engine as the Habits page, so both show the same streak.
  const streak = (id: string) => {
    const habit = habitPayload.habits.find(item => item.id === id);
    return habit ? habitStreak(habitPayload.records, habit, today).current : 0;
  };
  const toggleHabit = (id: string, name: string) => {
    const done = habitState(id) === "complete";
    setHabitPayload(current => {
      if (done) {
        const states = { ...current.states };
        delete states[id];
        return { ...current, states, records: current.records.filter(r => !(r.habitId === id && r.date === today)) };
      }
      return { ...current, states: { ...current.states, [id]: "complete" }, records: setHabitDayState(current.records, id, today, "complete") };
    });
    if (!done) {
      paintToday("habits", "#e75e93");
      onRecord?.({ module: "Habits", amount: 1, label: name });
      toast(`${name} — done for today`);
    }
  };

  /** The same write as toggleHabit, for any day (the day panel can look back). */
  const setHabitOn = useCallback((id: string, day: string, done: boolean) => {
    setHabitPayload(current => {
      if (!done) {
        const states = day === today ? { ...current.states } : current.states;
        if (day === today) delete states[id];
        return { ...current, states, records: current.records.filter(r => !(r.habitId === id && r.date === day)) };
      }
      return {
        ...current,
        states: day === today ? { ...current.states, [id]: "complete" } : current.states,
        records: setHabitDayState(current.records, id, day, "complete"),
      };
    });
    const name = habitPayload.habits.find(h => h.id === id)?.name ?? "Habit";
    if (done) {
      if (day === today) paintToday("habits", "#e75e93");
      onRecord?.({ module: "Habits", amount: 1, label: name });
    }
    toast(done ? `${name} — done` : `${name} — not done`, { action: { label: "Undo", onClick: () => setHabitOn(id, day, !done) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today, habitPayload.habits, onRecord]);

  /* ---------- Dashboard settings: snoozes and layout, synced like a page ---------- */
  const [dashboardPrefs, setDashboardPrefsState] = useExtraScope("dashboard", {
    snoozed: {} as Record<string, string>,
    hidden: [] as string[],
    order: [] as string[],
    wide: [] as string[],
    pinned: [] as string[],
    collapsed: [] as string[],
    density: "comfortable" as string,
  });
  const layout = useMemo(() => normaliseLayout(dashboardPrefs), [dashboardPrefs]);
  const setLayout = useCallback((next: DashboardLayout) => setDashboardPrefsState(current => ({ ...current, ...next })), [setDashboardPrefsState]);
  const [arranging, setArranging] = useState(false);
  const setDashboardPrefs = useCallback(
    (update: (current: DashboardPrefs) => DashboardPrefs) =>
      setDashboardPrefsState(current => ({ ...current, ...update({ snoozed: current.snoozed ?? {} }) })),
    [setDashboardPrefsState]
  );

  /* ---------- Check-ins: read and written like the Wellbeing page ---------- */
  const [moodPayload, setMoodPayload] = useState<{ entries: MoodEntry[] } & Record<string, unknown>>({ entries: [] });
  const hydrateMood = useCallback((payload: Partial<{ entries: MoodEntry[] }>) => {
    if (Array.isArray(payload.entries)) setMoodPayload(current => ({ ...current, entries: payload.entries as MoodEntry[] }));
  }, []);
  useMongoJournalScope({ scope: "wellbeing", payload: moodPayload, hydrate: hydrateMood });
  const dashboardEntryId = useRef<string | null>(null);
  const checkInOn = (day: string) => moodPayload.entries.filter(entry => entry.date === day).sort((a, b) => b.id.localeCompare(a.id))[0];
  const todayMood = checkInOn(sleepDateInputValue(new Date())) ?? checkInOn(today);
  const pickMood = (mood: string) => {
    const color = pixelsProfiles.mood.statuses.find(status => status.label === mood)?.color;
    if (color) paintToday("mood", color);
    if (!dashboardEntryId.current) onRecord?.({ module: "Wellbeing", amount: 1, label: `${mood} check-in` });
    setMoodPayload(current => {
      const id = dashboardEntryId.current;
      if (id && current.entries.some(entry => entry.id === id)) {
        return { ...current, entries: current.entries.map(entry => (entry.id === id ? { ...entry, mood } : entry)) };
      }
      const entry: MoodEntry = { id: `${Date.now()}-${mood}`, date: sleepDateInputValue(new Date()), mood, energy: 3, note: "", contexts: [] };
      dashboardEntryId.current = entry.id;
      return { ...current, entries: [entry, ...current.entries] };
    });
  };
  const setEnergy = (energy: number) => {
    const id = todayMood?.id;
    if (!id) return;
    setMoodPayload(current => ({ ...current, entries: current.entries.map(entry => (entry.id === id ? { ...entry, energy } : entry)) }));
  };

  /* ---------- Records the store already keeps ---------- */
  const tasks = journal
    .inScope("task")
    .map(record => ({ id: record.id, body: record.body as Record<string, unknown> }))
    .filter(task => task.body.when === "today" && task.body.title);
  const rank: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
  const top = [...tasks]
    .sort((a, b) => Number(!!a.body.done) - Number(!!b.body.done) || (rank[String(a.body.priority)] ?? 1) - (rank[String(b.body.priority)] ?? 1))
    .slice(0, 3);
  const toggleTask = (id: string, body: Record<string, unknown>) => {
    const done = !body.done;
    journal.edit(id, { ...body, done, completedAt: done ? new Date().toISOString() : undefined }, done ? `Completed ${String(body.title)}` : `Reopened ${String(body.title)}`);
  };

  const waterGoal = journal.preferences.waterGoalMl || 2000;
  const waterToday = journal.onDay("water", today);
  const waterMl = waterToday.reduce((total, record) => total + (Number(record.body.amountMl) || 0), 0);
  const addWater = () => {
    journal.add({ scope: "water", body: { amountMl: 250 }, undoLabel: "Added 250 ml" });
    paintToday("water", waterMl + 250 >= waterGoal ? "#32a7cf" : "#8fd4e7");
  };

  /* ---------- Quick log: sleep and meals, saved like their pages ---------- */
  const [bedtime, setBedtime] = useState("23:00");
  const [wakeTime, setWakeTime] = useState("07:00");
  const sleepHours = sleepDurationHours(bedtime, wakeTime);
  const logSleep = () => {
    if (!(sleepHours > 0)) return;
    const wakeDate = sleepDateInputValue(new Date());
    const start = sleepNightStart(wakeDate, bedtime, wakeTime);
    const end = new Date(start.getTime() + sleepHours * 3_600_000);
    journal.add({
      scope: "sleep",
      body: { bedtime, wakeTime, wakeDate, hours: sleepHours, quality: "", windDown: false, note: "" },
      period: { start: start.toISOString(), end: end.toISOString() },
      undoLabel: `Saved ${formatSleepDuration(sleepHours)} of sleep`,
    });
    const [year, month, dayOfMonth] = wakeDate.split("-").map(Number);
    if (year && month && dayOfMonth) pixelStore?.set("sleep", month - 1, dayOfMonth, sleepDurationBand(sleepHours).color);
    onRecord?.({ module: "Sleep", amount: sleepHours, label: `${formatSleepDuration(sleepHours)} sleep log` });
  };
  const mealsToday = journal.onDay("meal", today).map(record => String(record.body.meal ?? ""));
  const logMeal = (meal: string) => {
    journal.add({ scope: "meal", body: { meal, note: "", tags: [] }, undoLabel: `Logged ${meal.toLowerCase()}` });
    onRecord?.({ module: "Nutrition", amount: 1, label: `${meal} meal note` });
    paintToday("nutrition", "#ec4899", true);
  };

  const focusSessions = (readScope<{ sessions?: FocusSession[] }>("productivity", ownerKey)?.sessions ?? []).filter(s => s.date === today);
  const focusMinutes = focusSessions.reduce((total, session) => total + (Number(session.minutes) || 0), 0);

  const ratios: Record<RingKey, number> = {
    tasks: tasks.length ? tasks.filter(t => t.body.done).length / tasks.length : 0,
    habits: habits.length ? habits.filter(h => habitState(h.id) === "complete").length / habits.length : 0,
    water: Math.min(1, waterMl / waterGoal),
    focus: Math.min(1, focusMinutes / FOCUS_AIM),
  };
  const ringRows: Array<[RingKey, string, number, string]> = [
    ["tasks", "Tasks today", 92, `${tasks.filter(t => t.body.done).length}/${tasks.length}`],
    ["habits", "Habits", 72, `${habits.filter(h => habitState(h.id) === "complete").length}/${habits.length}`],
    ["water", "Water", 52, `${waterMl} ml`],
    ["focus", "Focus", 32, `${focusMinutes}/${FOCUS_AIM} min`],
  ];
  const overall = (ratios.tasks + ratios.habits + ratios.water + ratios.focus) / 4;
  const closed = Object.values(ratios).filter(v => v >= 1).length;

  /* ---------- Attention, next step, goals ---------- */
  const localToday = localCalendarDay(new Date());
  const assignments = (readScope<{ assignments?: AssignmentPlan[] }>("assignments", ownerKey)?.assignments ?? []).filter(item => !item.completed);
  const dueSoon = sortAssignments(assignments, "due")
    .map(item => ({ item, due: assignmentDueDetail(item.due, localToday) }))
    .filter(({ due }) => due.kind !== "none")
    .slice(0, 3);
  const goals = (readScope<{ goals?: GoalWorkspaceRecord[] }>("goals", ownerKey)?.goals ?? []).filter(goal => goal.state === "active");
  const goalLines = goals.slice(0, 3).map(goal => ({ title: goal.title, percent: factualGoalProgress(goal.milestones, goal.manualProgress) }));
  const nextStep = dueSoon[0]
    ? { title: dueSoon[0].item.nextAction || `Open ${dueSoon[0].item.title}`, why: `${dueSoon[0].item.title} is ${dueSoon[0].due.label.toLowerCase()}.`, view: "assignments" as JournalView, label: "Open assignments" }
    : goals[0]
      ? { title: (goals[0] as GoalWorkspaceRecord & { nextAction?: string }).nextAction || `Move “${goals[0].title}” one step`, why: "From your active goals.", view: "goals" as JournalView, label: "Open goals" }
      : null;

  /* ---------- What's changing: this week against the one before ---------- */
  const trend = descriptiveActivityTrend(activity);
  const nights = (from: string, to: string) =>
    journal.between("sleep", from, to).map(r => Number(r.body.hours)).filter(v => Number.isFinite(v) && v > 0);
  const thisWeekNights = nights(shiftDayKey(today, -6), today);
  const lastWeekNights = nights(shiftDayKey(today, -13), shiftDayKey(today, -7));
  const avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const sleepDelta = thisWeekNights.length >= 3 && lastWeekNights.length >= 3 ? Math.round((avg(thisWeekNights) - avg(lastWeekNights)) * 60) : null;

  /* ---------- Day line (06:00 → 24:00) ---------- */
  const x = (h: number) => `${Math.max(0, Math.min(100, ((h - 6) / 18) * 100))}%`;
  const drops = waterToday
    .map(record => {
      const at = (record as { createdAt?: string }).createdAt;
      return at ? { h: hourOf(new Date(at)), ml: Number(record.body.amountMl) || 0, id: record.id } : null;
    })
    .filter((d): d is { h: number; ml: number; id: string } => d !== null);
  const taskFlags = top
    .map((task, index) => ({ index, task, h: taskHour(task.body.due) }))
    .filter((f): f is { index: number; task: (typeof top)[number]; h: number } => f.h !== null);
  const focusBlocks = focusSessions
    .map(session => ({ end: idHour(session.id), minutes: Number(session.minutes) || 0, label: session.taskLabel }))
    .filter((b): b is { end: number; minutes: number; label: string } => b.end !== null);
  const moodHour = todayMood ? idHour(todayMood.id) : null;
  // Timed things from every page (events, plans, time blocks, classes, deadlines).
  const calendarData = useCalendarData();
  const dayLine = useMemo(() => {
    const calendar = collectCalendarItems(calendarData.payloads, calendarData.store, { from: shiftDayKey(today, -1), to: shiftDayKey(today, 1), today });
    const items = timelineItems(calendar, today);
    return { items, lanes: laneOf(items) };
  }, [calendarData.payloads, calendarData.store, today]);
  const upcoming = taskFlags.filter(f => !f.task.body.done && f.h > now).sort((a, b) => a.h - b.h)[0];
  const nextScheduled = dayLine.items.find(item => !item.done && item.start > now);
  const nextUp =
    upcoming && (!nextScheduled || upcoming.h <= nextScheduled.start)
      ? { title: String(upcoming.task.body.title), h: upcoming.h }
      : nextScheduled
        ? { title: masked ? nextScheduled.source : nextScheduled.title, h: nextScheduled.start }
        : null;

  /* ---------- Chapters ---------- */
  const [group, setGroup] = useState("all");
  const [filter, setFilter] = useState<"all" | "active" | "quiet" | "month">("all");
  const [day, setDay] = useState<number | null>(null);
  const [flipped, setFlipped] = useState<string | null>(null);
  const items = groups.flatMap(g =>
    g.items
      .filter(item => item.view !== "overview")
      .map(item => {
        const hidden = masked && SENSITIVE.has(item.view);
        let summary = hidden ? null : (pageSummary(item.view, journal, ownerKey, masked) as Summary | null);
        if (!hidden && item.view === "workouts" && stepsToday !== null) {
          const steps = `${stepsToday.toLocaleString()} steps today, measured`;
          summary = summary
            ? { ...summary, next: summary.next ? `${steps} · ${summary.next}` : steps }
            : { value: stepsToday.toLocaleString(), unit: "steps today", next: "Measured by Health Connect" };
        }
        return { group: g.label, item, summary, hidden };
      })
  );
  const isActive = (s: Summary | null) => !!s?.week?.some(point => point.value > 0);
  const inGroup = items.filter(entry => group === "all" || entry.group === group);
  const shown = inGroup.filter(entry => filter === "all" || filter === "month" || (filter === "active" ? isActive(entry.summary) : !isActive(entry.summary)));
  const perDay = week.map((_, i) => inGroup.filter(entry => (entry.summary?.week?.[i]?.value ?? 0) > 0).length);
  const activeDays = perDay.filter(Boolean).length;
  const peak = perDay.indexOf(Math.max(...perDay));
  const maxPerDay = Math.max(...perDay, 1);
  const accentFor = (label: string) => groupAccent[label] ?? "#e0559f";

  const greeting = greetingFor(new Date().getHours());
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  const onPointerMove = (event: React.PointerEvent) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-tip]");
    setTip(target ? { text: target.dataset.tip!, x: event.clientX, y: event.clientY } : null);
    const card = (event.target as HTMLElement).closest<HTMLElement>(".ld-tile");
    if (card && window.matchMedia("(hover: hover)").matches && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--ry", `${((event.clientX - r.left) / r.width - 0.5) * 8}deg`);
      card.style.setProperty("--rx", `${-((event.clientY - r.top) / r.height - 0.5) * 8}deg`);
    }
  };
  const resetTilt = (event: React.PointerEvent) => {
    const card = event.currentTarget as HTMLElement;
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
  };

  /* ---------- Bespoke chapter widgets (real data only) ---------- */
  function widget(view: string, summary: Summary | null, note: string): ReactNode {
    switch (view) {
      case "water":
        return (
          <>
            <div className="ld-row2">
              <div className="ld-mini-glass"><i style={{ height: `${Math.min(100, (waterMl / waterGoal) * 100)}%` }} /></div>
              <div><div className="ld-big">{waterMl}<span className="ld-unit"> ml</span></div><span className="ld-unit">{Math.max(0, waterGoal - waterMl)} ml to go</span></div>
            </div>
            <button type="button" className="ld-act" onClick={addWater}>+ 250 ml</button>
          </>
        );
      case "habits":
        return habits.length ? (
          <div className="ld-checks">
            {habits.map(habit => (
              <button type="button" key={habit.id} className={habitState(habit.id) === "complete" ? "is-done" : ""} onClick={() => toggleHabit(habit.id, habit.name)} aria-pressed={habitState(habit.id) === "complete"}>
                <span className="ld-bx" /><span className="ld-tx">{habit.name}</span><small>{streak(habit.id)}d</small>
              </button>
            ))}
          </div>
        ) : null;
      case "wellbeing":
        return (
          <>
            <div className="ld-pill-row">
              {MOODS.map(mood => (
                <button type="button" key={mood} className={`ld-pill${todayMood?.mood === mood ? " is-on" : ""}`} onClick={() => pickMood(mood)} aria-pressed={todayMood?.mood === mood}>{mood}</button>
              ))}
            </div>
            <span className="ld-unit">{todayMood ? `Checked in: ${todayMood.mood.toLowerCase()}` : "No check-in yet today"}</span>
          </>
        );
      case "goals":
        return goalLines.length ? (
          <>
            {goalLines.map(goal => (
              <div key={goal.title}>
                <div className="ld-limit-lab is-strong"><span>{goal.title}</span><span>{goal.percent}%</span></div>
                <div className="ld-limit is-thin"><i style={{ width: `${goal.percent}%` }} /></div>
              </div>
            ))}
          </>
        ) : null;
      case "sleep": {
        const hours = parseFloat(summary?.value ?? "");
        if (!Number.isFinite(hours)) break;
        const L = Math.PI * 40;
        return (
          <>
            <svg className="ld-gauge" viewBox="0 0 100 58" width="140" role="img" aria-label={`${hours} hours`}>
              <path d="M10 52a40 40 0 0 1 80 0" fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="8" strokeLinecap="round" />
              <path d="M10 52a40 40 0 0 1 80 0" fill="none" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${L * Math.min(1, hours / 9)} ${L}`} />
              <text x="50" y="50">{hours}h</text>
            </svg>
            <span className="ld-unit">{summary?.unit}</span>
          </>
        );
      }
      case "assignments":
        if (!dueSoon.length) break;
        return (
          <div className="ld-checks is-readonly">
            {dueSoon.map(({ item, due }) => (
              <button type="button" key={item.id} onClick={() => onOpen("assignments")}>
                <span className={`ld-dot ${due.kind === "overdue" || due.kind === "today" ? "is-urgent" : ""}`} /><span className="ld-tx">{item.title}</span><small>{due.label}</small>
              </button>
            ))}
          </div>
        );
    }
    if (!summary) return <p className="ld-muted">Nothing saved here yet</p>;
    const max = summary.week ? Math.max(...summary.week.map(p => p.value), 1) : 1;
    return (
      <>
        <div className="ld-big">{summary.value}</div>
        <span className="ld-unit">{summary.unit}</span>
        {summary.ratio !== undefined ? (
          <div className="ld-meter"><i style={{ width: `${summary.ratio * 100}%` }} /></div>
        ) : summary.week ? (
          <div className="ld-dots">
            {summary.week.map(point => (
              <i key={point.day} style={{ opacity: point.value > 0 ? 0.3 + 0.7 * (point.value / max) : 0.1 }} data-tip={`${weekdayShort(point.day)} · ${point.value} ${summary.weekUnit ?? ""}`.trim()} />
            ))}
          </div>
        ) : null}
        {summary.next ? <p className={`ld-next${summary.urgent ? " is-urgent" : ""}`}>{summary.next}</p> : null}
      </>
    );
  }

  const ringStyle = (key: RingKey, rad: number): CSSProperties => {
    const len = 2 * Math.PI * rad;
    return { strokeDasharray: len, strokeDashoffset: drawn ? len * (1 - ratios[key]) : len, color: RING[key] };
  };

  /* ---------- Cards, in the order and shape chosen under Arrange ---------- */
  const cardNodes: Record<DashboardCardId, ReactElement<Record<string, unknown>>> = {
    "day": (
          <CommandCenter
            habits={habitPayload.habits}
            habitRecords={habitPayload.records}
            toggleHabit={setHabitOn}
            prefs={{ snoozed: dashboardPrefs.snoozed ?? {} }}
            setPrefs={setDashboardPrefs}
            onOpen={onOpen}
          />
    ),
    "rings": (
          <section className="ld-cell ld-glass ld-span-5" aria-label="Today's rings">
            <div className="ld-cell-head"><span className="ld-label">today's rings</span><span className="ld-count">{hot ? `${ringRows.find(r => r[0] === hot)![1]} · ${Math.round(ratios[hot] * 100)}%` : `${closed} of 4 closed`}</span></div>
            <div className="ld-rings">
              <svg viewBox="-110 -110 220 220" role="img" aria-label={`Today's rings, ${Math.round(overall * 100)}% overall`} onPointerLeave={() => setHot(null)}>
                {ringRows.map(([key, , rad]) => (
                  <g key={key}>
                    <circle className="ld-ring-track" r={rad} strokeWidth={14} />
                    <circle className={`ld-ring-arc${hot === key ? " is-hot" : ""}${hot && hot !== key ? " is-dim" : ""}`} r={rad} strokeWidth={14} stroke={RING[key]} transform="rotate(-90)" style={ringStyle(key, rad)} onPointerEnter={() => setHot(key)} />
                  </g>
                ))}
                <text className="ld-ring-center" y={8}>{Math.round((hot ? ratios[hot] : overall) * 100)}%</text>
              </svg>
              <div className="ld-legend">
                {ringRows.map(([key, label, , value]) => (
                  <button type="button" key={key} className={hot === key ? "is-hot" : ""} onPointerEnter={() => setHot(key)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(key)} onBlur={() => setHot(null)} onClick={() => onOpen(key === "tasks" ? "tasks" : key === "focus" ? "productivity" : key)}>
                    <i style={{ background: RING[key] }} /><span>{label}</span><b>{value}</b>
                  </button>
                ))}
              </div>
            </div>
            <div className="ld-next">
              {nextStep ? (
                <>
                  <span className="ld-label">your next best step</span>
                  <h3>{nextStep.title}</h3>
                  <p className="ld-muted">{nextStep.why}</p>
                  <button type="button" className="ld-go" onClick={() => onOpen(nextStep.view)}>{nextStep.label} <ArrowRight size={14} aria-hidden="true" /></button>
                </>
              ) : (
                <>
                  <span className="ld-label">start your day</span>
                  <h3>A fresh page. Fill a ring to begin.</h3>
                  <p className="ld-muted">Add a glass, tick a habit, or start a focus session.</p>
                </>
              )}
            </div>
          </section>
    ),
    "timeline": (
          <section className="ld-cell ld-glass ld-span-7" aria-label="Your day">
            <div className="ld-cell-head">
              <span className="ld-label">your day</span>
              <span className="ld-tl-legend">
                <span style={{ ["--c" as string]: RING.water }}>water</span>
                <span style={{ ["--c" as string]: RING.tasks }}>tasks</span>
                <span style={{ ["--c" as string]: RING.focus }}>focus</span>
                <span style={{ ["--c" as string]: "#ffc0e0" }}>check-in</span>
                <span className="ld-tl-plan">scheduled</span>
              </span>
            </div>
            <div className="ld-timeline">
              <span className="ld-axis" />
              <span className="ld-past" style={{ width: x(now) }} />
              {[6, 9, 12, 15, 18, 21, 24].map(h => (
                <span key={h} className="ld-hour" style={{ left: x(h) }}>{h === 24 ? "00" : String(h).padStart(2, "0")}</span>
              ))}
              {focusBlocks.map((b, i) => (
                <span key={`f${i}`} className="ld-block" style={{ left: x(b.end - b.minutes / 60), width: `calc(${x(b.end)} - ${x(b.end - b.minutes / 60)})` }} data-tip={`${fmtHour(b.end - b.minutes / 60)}–${fmtHour(b.end)} · focus${b.label ? ` · ${b.label}` : ""}`} />
              ))}
              {dayLine.items.map(item => {
                // Two lanes above the line; a third overlap shares the second.
                const top = 26 + Math.min(1, dayLine.lanes.get(item.id) ?? 0) * 12;
                const tip = `${fmtHour(item.start)}${item.end !== undefined ? `–${fmtHour(item.end)}` : ""} · ${masked ? item.source : `${item.title} · ${item.source}`}${item.done ? " · done" : ""}`;
                const style = { left: x(item.start), top, ["--c" as string]: item.color } as CSSProperties;
                return item.end !== undefined ? (
                  <span key={item.id} className={`ld-plan${item.done ? " is-done" : ""}`} style={{ ...style, width: `calc(${x(item.end)} - ${x(item.start)})` }} data-tip={tip} />
                ) : (
                  <span key={item.id} className={`ld-event is-plan${item.done ? " is-done" : ""}`} style={{ ...style, top: top + 4 }} data-tip={tip} />
                );
              })}
              {drops.map(d => (
                <span key={d.id} className="ld-event is-water" style={{ left: x(d.h) }} data-tip={`${fmtHour(d.h)} · ${d.ml} ml water`} />
              ))}
              {taskFlags.map(f => (
                <span key={f.task.id} className={`ld-event is-task${f.task.body.done ? " is-done" : ""}`} style={{ left: x(f.h) }} data-tip={`${fmtHour(f.h)} · ${String(f.task.body.title)}${f.task.body.done ? " · done" : ""}`}>{f.index + 1}</span>
              ))}
              {todayMood && moodHour !== null && !masked ? (
                <span className="ld-event is-mood" style={{ left: x(moodHour) }} data-tip={`${fmtHour(moodHour)} · checked in: ${todayMood.mood.toLowerCase()}`} />
              ) : null}
              <span className="ld-now" style={{ left: x(now) }} />
            </div>
            <p className="ld-muted">
              {nextUp ? `Next up: ${nextUp.title} at ${fmtHour(nextUp.h)}.` : drops.length || taskFlags.length || focusBlocks.length || dayLine.items.length ? "Nothing else with a time today." : "Your day line fills in as you log things."}
            </p>
          </section>
    ),
    "top3": (
          <section className="ld-cell ld-glass ld-span-3">
            <div className="ld-cell-head"><span className="ld-label">top 3 today</span><span className="ld-count">{top.length ? `${top.filter(t => t.body.done).length}/${top.length}` : "—"}</span></div>
            {top.length ? (
              <ul className="ld-tasks">
                {top.map(task => (
                  <li key={task.id}>
                    <button type="button" className={task.body.done ? "is-done" : ""} onClick={() => toggleTask(task.id, task.body)} aria-pressed={!!task.body.done}>
                      <span className="ld-box"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg></span>
                      <span className="ld-t">{String(task.body.title)}</span>
                      {taskHour(task.body.due) !== null ? <span className="ld-time">{fmtHour(taskHour(task.body.due)!)}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="ld-muted">No tasks for today yet.</p>
                <button type="button" className="ld-act" onClick={() => onOpen("tasks")}>Add a task</button>
              </>
            )}
          </section>
    ),
    "habits": (
          <section className="ld-cell ld-glass ld-span-3">
            <div className="ld-cell-head"><span className="ld-label">habits</span><span className="ld-count">{habits.length ? `${habits.filter(h => habitState(h.id) === "complete").length} of ${habits.length}` : "—"}</span></div>
            {habits.length ? (
              <div className="ld-habits">
                {habits.map(habit => {
                  const done = habitState(habit.id) === "complete";
                  const len = 2 * Math.PI * 19;
                  const days = streak(habit.id);
                  return (
                    <button type="button" key={habit.id} className={`ld-habit${done ? " is-on" : ""}`} onClick={() => toggleHabit(habit.id, habit.name)} aria-pressed={done}>
                      <svg viewBox="0 0 46 46" aria-hidden="true"><circle className="ld-trk" cx="23" cy="23" r="19" /><circle className="ld-arc" cx="23" cy="23" r="19" strokeDasharray={`${done ? len : 0} ${len}`} /></svg>
                      <span className="ld-name">{habit.name}</span>
                      <span className="ld-streak">{days ? `${days}-day streak` : "start a streak"}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <>
                <p className="ld-muted">No habits yet.</p>
                <button type="button" className="ld-act" onClick={() => onOpen("habits")}>Start a habit</button>
              </>
            )}
          </section>
    ),
    "water": (
          <section className="ld-cell ld-glass ld-span-3">
            <div className="ld-cell-head"><span className="ld-label">water</span><span className="ld-count">{Math.floor(waterMl / 250)} of {Math.round(waterGoal / 250)} glasses</span></div>
            <div className="ld-water">
              <div className="ld-vessel"><div className={`ld-liquid${waterMl ? "" : " is-empty"}`} style={{ height: `${Math.min(100, (waterMl / waterGoal) * 100)}%` }} /></div>
              <div>
                <div className="ld-big">{waterMl}<small>ml</small></div>
                <p className="ld-muted">{waterMl >= waterGoal ? "Goal reached — anything more is a bonus." : `${waterGoal - waterMl} ml to your goal`}</p>
                <button type="button" className="ld-act" onClick={addWater}>+ a glass</button>
              </div>
            </div>
          </section>
    ),
    "checkin": (
          <section className="ld-cell ld-glass ld-span-3">
            <div className="ld-cell-head"><span className="ld-label">check-in</span><span className="ld-count">{masked ? "hidden" : todayMood ? todayMood.mood : "not yet"}</span></div>
            {masked ? (
              <p className="ld-muted">Private mode is on — check-ins stay off the dashboard.</p>
            ) : (
              <>
                <div className="ld-faces">
                  {MOODS.map(mood => (
                    <button type="button" key={mood} className={`ld-face${todayMood?.mood === mood ? " is-on" : ""}`} onClick={() => pickMood(mood)} aria-pressed={todayMood?.mood === mood}><span />{mood}</button>
                  ))}
                </div>
                {todayMood ? (
                  <label className="ld-energy">Energy <input type="range" min={1} max={5} value={todayMood.energy} onChange={event => setEnergy(Number(event.target.value))} /> <b>{todayMood.energy}/5</b></label>
                ) : null}
                <div className="ld-mood-week">
                  {week.map(d => {
                    const entry = checkInOn(d);
                    return (
                      <span key={d} className={d === today ? "is-today" : ""}>
                        <b className={entry ? "has" : ""} data-tip={entry ? `${weekdayShort(d)} · ${entry.mood}` : `${weekdayShort(d)} · no check-in`} />
                        {weekdayNarrow(d)}
                      </span>
                    );
                  })}
                </div>
              </>
            )}
          </section>
    ),
    "focus": (
          <section className="ld-cell ld-glass ld-span-4">
            <div className="ld-cell-head"><span className="ld-label">focus</span><span className="ld-count">{focusMinutes} of {FOCUS_AIM} min</span></div>
            <div className="ld-focus">
              <div className="ld-dial">
                <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="ld-trk" cx="60" cy="60" r="52" /><circle className="ld-arc" cx="60" cy="60" r="52" strokeDasharray={`${2 * Math.PI * 52 * ratios.focus} ${2 * Math.PI * 52}`} /></svg>
                <span className="ld-clock">{focusMinutes}<small>min</small></span>
              </div>
              <p className="ld-muted">{focusSessions.length ? `${focusSessions.length} session${focusSessions.length === 1 ? "" : "s"} today` : "No focus session yet today"}</p>
              <button type="button" className="ld-act" onClick={() => onOpen("productivity")}>Start a focus session</button>
            </div>
          </section>
    ),
    "attention": (
          <section className="ld-cell ld-glass ld-span-4">
            <div className="ld-cell-head"><span className="ld-label">needs attention</span></div>
            {dueSoon.length ? (
              <div className="ld-attention">
                {dueSoon.map(({ item, due }) => (
                  <button type="button" key={item.id} onClick={() => onOpen("assignments")}>
                    <b>{item.title}</b>
                    <span className={due.kind === "overdue" || due.kind === "today" ? "is-urgent" : "is-soon"}>● {due.label}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="ld-muted">Nothing dated is due. Enjoy the space.</p>
            )}
          </section>
    ),
    "coming-up": (
          <DashboardComingUp onOpen={onOpen} />
    ),
    "goals": (
          <section className="ld-cell ld-glass ld-span-4 ld-goals">
            <div className="ld-cell-head"><span className="ld-label">toward your goals</span></div>
            {goalLines.length ? (
              goalLines.map((goal, index) => (
                <div key={goal.title} className="ld-goal">
                  <div className="ld-limit-lab is-strong"><span>{goal.title}</span><b>{goal.percent}%</b></div>
                  <div className="ld-limit"><i style={{ width: `${goal.percent}%`, background: index % 2 ? RING.tasks : RING.habits }} /></div>
                </div>
              ))
            ) : (
              <>
                <p className="ld-muted">No active goal yet.</p>
                <button type="button" className="ld-act" onClick={() => onOpen("goals")}>Set a goal</button>
              </>
            )}
          </section>
    ),
    "changing": (
          <section className="ld-cell ld-glass ld-span-6">
            <div className="ld-cell-head"><span className="ld-label">what's changing</span><span className="ld-count">this week vs last</span></div>
            {sleepDelta === null && trend.evidence !== "descriptive" ? (
              <p className="ld-muted">Not enough yet to compare — this fills in after two weeks of logging.</p>
            ) : (
              <div className="ld-trends">
                {sleepDelta !== null ? (
                  masked ? (
                    <p className="ld-muted">Sleep trend hidden — private mode is on.</p>
                  ) : (
                    <div className="ld-trend">
                      <span className={sleepDelta >= 0 ? "is-up" : "is-soft"} aria-hidden="true">{sleepDelta >= 0 ? "↗" : "↘"}</span>
                      <p><b>You slept about {Math.abs(sleepDelta)} min {sleepDelta >= 0 ? "more" : "less"} a night this week</b><small>compared with the week before</small></p>
                    </div>
                  )
                ) : null}
                {trend.evidence === "descriptive" ? (
                  <div className="ld-trend">
                    <span className={trend.direction === "more" ? "is-up" : "is-soft"} aria-hidden="true">{trend.direction === "more" ? "↗" : trend.direction === "fewer" ? "↘" : "~"}</span>
                    <p>
                      <b>{trend.direction === "more" ? "You saved more this week than last" : trend.direction === "fewer" ? "A quieter week than last" : "About the same as last week"}</b>
                      <small>{trend.currentCount} this week · {trend.previousCount} the week before</small>
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </section>
    ),
    "quick-log": (
          <section className="ld-cell ld-glass ld-span-6">
            <div className="ld-cell-head"><span className="ld-label">quick log</span><span className="ld-count">saved to its page</span></div>
            <div className="ld-quick">
              <div>
                <span className="ld-quick-title">Sleep last night</span>
                <div className="ld-quick-row">
                  <label>Bed <input type="time" value={bedtime} onChange={e => setBedtime(e.target.value)} /></label>
                  <label>Woke <input type="time" value={wakeTime} onChange={e => setWakeTime(e.target.value)} /></label>
                  <button type="button" className="ld-act" disabled={!(sleepHours > 0)} onClick={logSleep}>Save {sleepHours > 0 ? formatSleepDuration(sleepHours) : ""}</button>
                </div>
              </div>
              <div>
                <span className="ld-quick-title">A meal</span>
                <div className="ld-pill-row" style={{ ["--accent" as string]: groupAccent.Body }}>
                  {["Breakfast", "Lunch", "Dinner", "Snack"].map(meal => (
                    <button type="button" key={meal} className={`ld-pill${mealsToday.includes(meal) ? " is-on" : ""}`} onClick={() => logMeal(meal)}>{meal}</button>
                  ))}
                </div>
                <span className="ld-unit">{mealsToday.length ? `${mealsToday.length} logged today` : "Nothing logged today"} · notes and tags on Nutrition</span>
              </div>
            </div>
          </section>
    ),
  };
  const arranged = [
    ...(arranging ? [<DashboardArrange key="arrange" layout={layout} onChange={setLayout} onClose={() => setArranging(false)} />] : []),
    ...arrangeCards(layout).map(id =>
      cloneElement(cardNodes[id], {
        key: id,
        "data-card": id,
        "data-wide": layout.wide.includes(id) ? "true" : undefined,
        "data-collapsed": layout.collapsed.includes(id) ? "true" : undefined,
      })
    ),
  ];

  return (
    <section className="overview-page ld" aria-labelledby="overview-title" onPointerMove={onPointerMove} onPointerLeave={() => setTip(null)}>
      <div className="overview-wallpaper ld-wallpaper" aria-hidden="true" />
      <div className="overview-overlay ld-overlay" aria-hidden="true" />

      <div className="overview-content ld-content">
        <div className="ld-top">
          <div className="ld-top-actions">
            <button className="ld-chip" onClick={onCover} type="button"><HomeIcon size={14} aria-hidden="true" /> Cover</button>
            <button className="ld-chip" onClick={() => setArranging(open => !open)} type="button" aria-expanded={arranging}><LayoutGrid size={14} aria-hidden="true" /> Arrange</button>
          </div>
          <div className="ld-daybar" aria-label="How much of the day has passed">
            <span>{Math.round((now / 24) * 100)}% of today has passed · {Math.max(0, Math.round(24 - now))} h left</span>
            <span className="ld-track"><i style={{ width: `${Math.min(100, (now / 24) * 100)}%` }} /></span>
          </div>
        </div>

        <div className="ld-hello">
          <div>
            <p className="ld-label">your journal · dashboard</p>
            <h2 id="overview-title">{greeting}{displayName ? <>, <em>{displayName}</em></> : null}</h2>
            <p className="ld-date">{date}</p>
          </div>
          <div className="ld-quote ld-glass">
            “{QUOTES[quote % QUOTES.length][0]}”<small>{QUOTES[quote % QUOTES.length][1]}</small>
            <button type="button" onClick={() => setQuote(q => q + 1)}>another one</button>
          </div>
        </div>

        <nav className="ld-jump" aria-label="Jump to a group">
          {groups.map(g => (
            <button type="button" key={g.label} style={{ ["--accent" as string]: accentFor(g.label) }} onClick={() => { setGroup(g.label); setDay(null); setFlipped(null); document.getElementById("ld-chapters")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
              <i />{g.label}
            </button>
          ))}
        </nav>

        <div className="ld-bento" data-density={layout.density}>
          {arranged}
        </div>

        <GoogleCalendarAgenda />

        {/* Chapters */}
        <div className="ld-section-head" id="ld-chapters">
          <h2>Your journal <em>every chapter, at a glance</em></h2>
          <div className="ld-filters ld-glass" role="group" aria-label="Filter chapters">
            {(["all", "active", "quiet", "month"] as const).map(f => (
              <button type="button" key={f} className={filter === f ? "is-on" : ""} onClick={() => setFilter(f)} aria-pressed={filter === f}>
                {f === "all" ? "All" : f === "active" ? "Active this week" : f === "quiet" ? "Quiet" : "Month wrap"}
              </button>
            ))}
          </div>
        </div>

        <div className="ld-ch-tabs" role="group" aria-label="Chapter groups">
          {[{ label: "all", count: items.length }, ...groups.map(g => ({ label: g.label, count: g.items.filter(i => i.view !== "overview").length }))].map(tab => (
            <button type="button" key={tab.label} className={`ld-glass${group === tab.label ? " is-on" : ""}`} style={{ ["--accent" as string]: tab.label === "all" ? "#fff6fb" : accentFor(tab.label) }} onClick={() => { setGroup(tab.label); setDay(null); setFlipped(null); }} aria-pressed={group === tab.label}>
              <i />{tab.label === "all" ? "All" : tab.label} <small>{tab.count}</small>
            </button>
          ))}
        </div>

        {filter === "month" ? <div className="ld-monthwrap"><MonthlySummary /></div> : null}

        <div hidden={filter === "month"} className="ld-pulse ld-glass" style={{ ["--accent" as string]: group === "all" ? "#ffc0e0" : accentFor(group) }}>
          <div>
            <span className="ld-label">{group === "all" ? "this week" : `${group} · ${groups.find(g => g.label === group)?.eyebrow ?? ""}`}</span>
            <div><b>{activeDays}</b> <span className="ld-unit">of 7 days active</span></div>
            <p>
              {day !== null
                ? `Showing pages you used on ${weekdayLong(week[day])}. Tap again to clear.`
                : activeDays
                  ? `Busiest on ${weekdayLong(week[peak])}. Tap a day to see what you used.`
                  : "Nothing logged this week yet."}
            </p>
          </div>
          <div className="ld-pulse-days">
            {perDay.map((n, i) => (
              <button type="button" key={week[i]} className={day === i ? "is-on" : ""} onClick={() => setDay(day === i ? null : i)} aria-pressed={day === i} data-tip={`${weekdayShort(week[i])} · ${n} page${n === 1 ? "" : "s"} used`}>
                <span className="ld-stack">{n || ""}<i style={{ height: `${n ? Math.max(4, (n / maxPerDay) * 44) : 2}px` }} /></span>
                {weekdayNarrow(week[i])}
              </button>
            ))}
          </div>
        </div>

        <div hidden={filter === "month"} className="ld-tiles">
          {shown.length ? (
            shown.map(({ group: g, item, summary, hidden }) => {
              const dim = day !== null && !((summary?.week?.[day]?.value ?? 0) > 0);
              const wide = WIDE.has(item.view) && !hidden && (summary || item.view === "water" || (item.view === "habits" && habits.length));
              const busiest = summary?.week ? summary.week.reduce((best, p, i, arr) => (p.value > arr[best].value ? i : best), 0) : -1;
              const insight = hidden
                ? "Hidden in private mode."
                : summary?.week && summary.week.some(p => p.value > 0)
                  ? `Busiest: ${weekdayLong(summary.week[busiest].day)} · ${summary.week.filter(p => p.value > 0).length} active days`
                  : summary?.ratio !== undefined
                    ? `${Math.round(summary.ratio * 100)}% of the way there`
                    : summary
                      ? "No daily history for this page yet."
                      : "Nothing saved here yet.";
              const isFlipped = flipped === item.view;
              return (
                <article key={item.view} className={`ld-tile${summary ? "" : " is-empty"}${wide ? " is-wide" : ""}${isFlipped ? " is-flipped" : ""}${dim ? " is-dim" : ""}`} style={{ ["--accent" as string]: accentFor(g) }} onPointerLeave={resetTilt}>
                  <div className="ld-tile-inner">
                    <div className="ld-side ld-front" aria-hidden={isFlipped}>
                      {summary?.week ? <button type="button" className="ld-flipbtn" onClick={() => setFlipped(item.view)}>Week</button> : null}
                      <span className="ld-grp"><i />{g}</span>
                      <button type="button" className="ld-nm" onClick={() => onOpen(item.view)}>{item.label} <ArrowRight size={13} aria-hidden="true" /></button>
                      <span className="ld-note">{item.note}</span>
                      <div className="ld-w">{hidden ? <p className="ld-muted">Hidden in private mode.</p> : widget(item.view, summary, item.note)}</div>
                    </div>
                    <div className="ld-side ld-back" aria-hidden={!isFlipped}>
                      <button type="button" className="ld-flipbtn" onClick={() => setFlipped(null)}>Back</button>
                      <span className="ld-grp"><i />{item.label}</span>
                      {summary?.week && !hidden ? <WeekBars week={summary.week} unit={summary.weekUnit} /> : null}
                      <span className="ld-insight">{insight}</span>
                      <button type="button" className="ld-open" onClick={() => onOpen(item.view)}>Open {item.label} →</button>
                    </div>
                  </div>
                </article>
              );
            })
          ) : (
            <p className="ld-muted">No pages match this filter.</p>
          )}
        </div>

        <div className="ld-bottom ld-glass">
          <span>Only what you record shows here — nothing is scored.</span>
          <div>
            <button type="button" className="ld-act" onClick={() => setPrivacyOpen(true)}>How your data is handled</button>
            <button type="button" className="ld-go" onClick={() => onOpen("reflections")}>Write reflection <ArrowRight size={14} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
      <Tip tip={tip} />
      {privacyOpen ? <DataHandling signedIn={auth.isAuthenticated} onClose={() => setPrivacyOpen(false)} onOpen={view => { setPrivacyOpen(false); onOpen(view); }} /> : null}
    </section>
  );
}


/**
 * The data-handling notes that used to sit on each page, word for word, in
 * one readable sheet (solid panel, not glass over art).
 */
function DataHandling({ signedIn, onClose, onOpen }: { signedIn: boolean; onClose: () => void; onOpen: (view: JournalView) => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const link = (view: JournalView, label: string) => (
    <button type="button" className="ld-sheet-link" onClick={() => onOpen(view)}>{label}</button>
  );
  return createPortal(
    <div className="ld-sheet-backdrop" onClick={onClose}>
      <div className="ld-sheet" role="dialog" aria-modal="true" aria-labelledby="ld-sheet-title" onClick={event => event.stopPropagation()}>
        <div className="ld-sheet-head">
          <h2 id="ld-sheet-title">How your data is handled</h2>
          <button type="button" onClick={onClose} aria-label="Close">Close</button>
        </div>

        <section>
          <h3>Tasks</h3>
          <p>
            Saved as you go on this device{signedIn ? ", and synced to your account" : " (sign in to sync across devices)"}. Every add, edit, complete, move and delete can be undone from the message that appears right after.
          </p>
        </section>

        <section>
          <h3>Finances — how this money data is handled</h3>
          <ul>
            <li><b>Where:</b> {signedIn ? "on this device and in your own account’s database. " : "on this device only until you sign in. "}Never sent to a bank, a third party, or anyone else.</li>
            <li><b>Amounts:</b> stored to the cent and shown with two decimals, in whichever currency label you set. No conversion is ever applied.</li>
            <li><b>Recurring:</b> a label so you notice it — nothing is re-added on your behalf.</li>
            <li><b>Transfers:</b> there is one pot here, not accounts. Record a transfer as money out only if it left the amount you’re tracking; otherwise leave it out.</li>
            <li><b>Correct or delete:</b> any record, from the history on {link("finances", "Finances")}. Export everything as CSV there too.</li>
          </ul>
        </section>

        <section>
          <h3>Documents — how documents are handled</h3>
          <ul>
            <li><b>Dates and notes:</b> {signedIn ? "on this device and in your own account’s database." : "on this device only until you sign in."}</li>
            <li><b>Attached files:</b> stored under your account in managed file storage, not in the database. A file opens only while you are signed in to the account that uploaded it — a link on its own is not enough.</li>
            <li><b>Removing:</b> “Forget this file” and Remove drop this journal’s reference. The stored file itself is not deleted individually; it goes when the account is deleted in {link("privacy", "Privacy Controls")}. If a file must not exist anywhere, don’t attach it.</li>
            <li><b>Limits:</b> PDF, images, text, or Office documents up to 15 MB.</li>
          </ul>
        </section>

        <section>
          <h3>Period &amp; Cycle Tracker — how this data is handled</h3>
          <ul>
            <li><b>Where it lives:</b> {signedIn ? "on this device, and in your own account's database so it survives reinstalling. " : "on this device only, until you sign in. "}It is never shared with anyone else and nothing here is sent to a third party.</li>
            <li><b>How long:</b> until you delete it. Nothing expires on its own.</li>
            <li><b>Delete:</b> any single entry, or everything at once, on the {link("cycle", "Cycle Tracker")}.</li>
            <li><b>Export:</b> download everything on that page as a file you keep, from the {link("cycle", "Cycle Tracker")}.</li>
          </ul>
        </section>

        <section>
          <h3>Digital Life</h3>
          <p>Everything here is typed in by you. Nothing is read from your phone, browser, or any app — there is no sync, no permission to grant, and nothing that can silently fail.</p>
        </section>

        <section>
          <h3>Reflections</h3>
          <p>This is a notebook, not a measurement. It doesn’t diagnose, score, or watch for anything — it only keeps the words you choose. If things feel heavy for a while, talking with someone you trust, or a local support line, is a real next step; this page can’t be that.</p>
        </section>

        <section>
          <h3>Export — your data, in plain terms</h3>
          <ul>
            <li><b>Format:</b> one JSON file with a readme and a field dictionary inside it, so it can be read without this app. Any single area can also go out as CSV.</li>
            <li><b>What’s included:</b> exactly what the manifest lists. Records include ones you deleted, marked with a deletion time, so nothing is a silent gap.</li>
            <li><b>Where it goes:</b> your downloads folder. Only you decide where it goes after that.</li>
            <li><b>Deleting afterwards:</b> exporting changes nothing here. Removal of what the app holds is in {link("privacy", "Privacy Controls")}.</li>
          </ul>
        </section>
      </div>
    </div>,
    document.body
  );
}
