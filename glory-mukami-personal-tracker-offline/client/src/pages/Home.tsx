import { rememberView } from "@/lib/recentViews";
import {
  lazy as lazyPage,
  Suspense as PageSuspense,
  useState as usePageState,
  type ComponentType as PageComponentType,
} from "react";
import { createContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, CircleCheck, Clock3, HeartPulse, Menu, NotebookPen, Plus, Search, Star, Target, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/_core/hooks/useAuth";
import { greetingFor } from "@/lib/core/today";
import { TodayPanel } from "@/components/TodayPanel";
import { usePublishUpcoming } from "@/hooks/usePublishUpcoming";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { onAppResume, showWebNotification, takeWidgetLaunchTarget } from "@/lib/native";
import { pushActiveHere } from "@/lib/webPush";
import { publishNotificationSettings } from "@/lib/upcoming";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import type { AnyRecord } from "@/lib/core/recordStore";
import { localCalendarDay, shiftDayKey } from "@/lib/core/datetime";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { pageTurnDestinationClass, pageTurnDuration } from "../lib/journalMotion";
import { migratePixelRecords, setPixelCell, type PixelCells, updatePixelCell } from "../lib/pixelsTracker";
import { type MoodEntry } from "../lib/moodTracker";
import { type HabitRecord } from "../lib/habitTracker";
import { assignmentDueDetail, sortAssignments, type AssignmentPlan } from "../lib/assignmentTracker";
import { factualGoalProgress, type GoalWorkspaceRecord } from "../lib/goalTracker";
import { descriptiveActivityTrend } from "../lib/analyticsTracker";
import { OPEN_VIEW_EVENT } from "../lib/openView";
import { activePageAfterNavigation, resolveJournalView, toggleQuickAddVisibility, journalViews } from "../lib/journalState";
import { OverviewDashboard } from "../components/OverviewDashboard";
import "../journal.css";
import "../merged-tabs.css";
import "../log-boxes.css";
import "../liquid-glass.css";
import "../standard-type.css";
import "../contrast-fixes.css";
import "../refine.css";
import { type ContentsGroup, type InsightActivity, JournalActions, JournalNavContext, type LocalReminder, PixelsGrid, type PixelsProfileKey, PixelsTrackerContext, type ReminderPreferences, type TurnDirection, type View, allContentsItems, displayGroups, mergedPageFor } from "./journal/shared";

// Each journal page is its own module, loaded the first time it is
// needed; preloadJournalPages() fetches the rest once the cover is up.
const journalPageLoaders = {
  AchievementsPage: () => import("./journal/AchievementsPage"),
  AnalyticsPage: () => import("./journal/AnalyticsPage"),
  AnnualPortraitPage: () => import("./journal/AnnualPortraitPage"),
  CalendarPage: () => import("./journal/CalendarPage"),
  CareerPage: () => import("./journal/CareerPage"),
  CertificationsPage: () => import("./journal/CertificationsPage"),
  CourseWorkspacePage: () => import("./journal/CourseWorkspacePage"),
  CvPage: () => import("./journal/CvPage"),
  CyclePage: () => import("./journal/CyclePage"),
  DigitalLifePage: () => import("./journal/DigitalLifePage"),
  DocumentRenewalPage: () => import("./journal/DocumentRenewalPage"),
  EnhancedAssignmentsPage: () => import("./journal/EnhancedAssignmentsPage"),
  EnvironmentPage: () => import("./journal/EnvironmentPage"),
  ExamPlannerPage: () => import("./journal/ExamPlannerPage"),
  ExperiencesPage: () => import("./journal/ExperiencesPage"),
  ExportPage: () => import("./journal/ExportPage"),
  FamilyPage: () => import("./journal/FamilyPage"),
  FinanceCashflowPage: () => import("./journal/FinanceCashflowPage"),
  GoalsWorkspacePage: () => import("./journal/GoalsWorkspacePage"),
  HabitsPage: () => import("./journal/HabitsPage"),
  HistoryPage: () => import("./journal/HistoryPage"),
  HobbiesPage: () => import("./journal/HobbiesPage"),
  VisionBoardPage: () => import("./journal/VisionBoardPage"),
  InsightsPage: () => import("./journal/InsightsPage"),
  IntegrationsPage: () => import("./journal/IntegrationsPage"),
  InternshipsPage: () => import("./journal/InternshipsPage"),
  LearningWorkbenchPage: () => import("./journal/LearningWorkbenchPage"),
  NotificationPreviewPage: () => import("./journal/NotificationPreviewPage"),
  NutritionPage: () => import("./journal/NutritionPage"),
  PersonalGrowthPage: () => import("./journal/PersonalGrowthPage"),
  PortfolioPage: () => import("./journal/PortfolioPage"),
  PrivacyPage: () => import("./journal/PrivacyPage"),
  ProductivityPage: () => import("./journal/ProductivityPage"),
  ProjectsPage: () => import("./journal/ProjectsPage"),
  PurchasesPage: () => import("./journal/PurchasesPage"),
  RecommendationsPage: () => import("./journal/RecommendationsPage"),
  ReflectionPage: () => import("./journal/ReflectionPage"),
  ResponsibilitiesPage: () => import("./journal/ResponsibilitiesPage"),
  SecurityReviewWorkspacePage: () => import("./journal/SecurityReviewWorkspacePage"),
  SleepPage: () => import("./journal/SleepPage"),
  SocialLifePage: () => import("./journal/SocialLifePage"),
  StudyWorkbenchPage: () => import("./journal/StudyWorkbenchPage"),
  TasksPage: () => import("./journal/TasksPage"),
  TimePage: () => import("./journal/TimePage"),
  UtilitiesPage: () => import("./journal/UtilitiesPage"),
  WaterIntakePage: () => import("./journal/WaterIntakePage"),
  WellbeingPage: () => import("./journal/WellbeingPage"),
  WorkoutPage: () => import("./journal/WorkoutPage"),
};
type JournalPageKey = keyof typeof journalPageLoaders;
type JournalPageModule<K extends JournalPageKey> = Awaited<
  ReturnType<(typeof journalPageLoaders)[K]>
>;
// Pages whose module has arrived. A page that is already here renders
// directly, so a page turn never shows a blank frame while React resolves it.
const loadedJournalPages: Partial<
  Record<JournalPageKey, PageComponentType<any>>
> = {};
function rememberJournalPage<K extends JournalPageKey>(
  key: K,
  module: JournalPageModule<K>
) {
  const page = (module as unknown as Record<K, PageComponentType<any>>)[key];
  loadedJournalPages[key] = page;
  return page;
}
function lazyJournalPage<K extends JournalPageKey>(
  key: K
): JournalPageModule<K>[K & keyof JournalPageModule<K>] {
  const Lazy = lazyPage(() =>
    journalPageLoaders[key]().then(module => ({
      default: rememberJournalPage(key, module as JournalPageModule<K>),
    }))
  );
  function JournalPage(props: Record<string, unknown>) {
    // Fixed for the life of this page, so it never remounts mid-use.
    const [Direct] = usePageState<PageComponentType<any> | undefined>(
      () => loadedJournalPages[key]
    );
    const Page = (Direct ?? Lazy) as PageComponentType<any>;
    return <Page {...props} />;
  }
  return JournalPage as never;
}
/** Fetch every page in the background once the journal is on screen. */
function preloadJournalPages() {
  return Promise.all(
    (Object.keys(journalPageLoaders) as JournalPageKey[]).map(key =>
      journalPageLoaders[key]().then(module =>
        rememberJournalPage(key, module as JournalPageModule<typeof key>)
      )
    )
  );
}
const AchievementsPage = lazyJournalPage("AchievementsPage");
const AnalyticsPage = lazyJournalPage("AnalyticsPage");
const AnnualPortraitPage = lazyJournalPage("AnnualPortraitPage");
const CareerPage = lazyJournalPage("CareerPage");
const CertificationsPage = lazyJournalPage("CertificationsPage");
const CourseWorkspacePage = lazyJournalPage("CourseWorkspacePage");
const CvPage = lazyJournalPage("CvPage");
const CyclePage = lazyJournalPage("CyclePage");
const DigitalLifePage = lazyJournalPage("DigitalLifePage");
const DocumentRenewalPage = lazyJournalPage("DocumentRenewalPage");
const EnhancedAssignmentsPage = lazyJournalPage("EnhancedAssignmentsPage");
const EnvironmentPage = lazyJournalPage("EnvironmentPage");
const ExamPlannerPage = lazyJournalPage("ExamPlannerPage");
const ExperiencesPage = lazyJournalPage("ExperiencesPage");
const ExportPage = lazyJournalPage("ExportPage");
const FamilyPage = lazyJournalPage("FamilyPage");
const FinanceCashflowPage = lazyJournalPage("FinanceCashflowPage");
const GoalsWorkspacePage = lazyJournalPage("GoalsWorkspacePage");
const HabitsPage = lazyJournalPage("HabitsPage");
const HistoryPage = lazyJournalPage("HistoryPage");
const HobbiesPage = lazyJournalPage("HobbiesPage");
const VisionBoardPage = lazyJournalPage("VisionBoardPage");
const InsightsPage = lazyJournalPage("InsightsPage");
const IntegrationsPage = lazyJournalPage("IntegrationsPage");
const CalendarPage = lazyJournalPage("CalendarPage");
const InternshipsPage = lazyJournalPage("InternshipsPage");
const LearningWorkbenchPage = lazyJournalPage("LearningWorkbenchPage");
const NotificationPreviewPage = lazyJournalPage("NotificationPreviewPage");
const NutritionPage = lazyJournalPage("NutritionPage");
const PersonalGrowthPage = lazyJournalPage("PersonalGrowthPage");
const PortfolioPage = lazyJournalPage("PortfolioPage");
const PrivacyPage = lazyJournalPage("PrivacyPage");
const ProductivityPage = lazyJournalPage("ProductivityPage");
const ProjectsPage = lazyJournalPage("ProjectsPage");
const PurchasesPage = lazyJournalPage("PurchasesPage");
const RecommendationsPage = lazyJournalPage("RecommendationsPage");
const ReflectionPage = lazyJournalPage("ReflectionPage");
const ResponsibilitiesPage = lazyJournalPage("ResponsibilitiesPage");
const SecurityReviewWorkspacePage = lazyJournalPage("SecurityReviewWorkspacePage");
const SleepPage = lazyJournalPage("SleepPage");
const SocialLifePage = lazyJournalPage("SocialLifePage");
const StudyWorkbenchPage = lazyJournalPage("StudyWorkbenchPage");
const TasksPage = lazyJournalPage("TasksPage");
const TimePage = lazyJournalPage("TimePage");
const UtilitiesPage = lazyJournalPage("UtilitiesPage");
const WaterIntakePage = lazyJournalPage("WaterIntakePage");
const WellbeingPage = lazyJournalPage("WellbeingPage");
const WorkoutPage = lazyJournalPage("WorkoutPage");



function findContentsItem(view: View) {
  return allContentsItems.find(item => item.view === view);
}


function contentsGroupsMatchingSearch(query: string): ContentsGroup[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return displayGroups;
  return displayGroups
    .map(group => ({
      ...group,
      items: group.items.filter(
        item =>
          item.label.toLowerCase().includes(normalized) ||
          item.note.toLowerCase().includes(normalized) ||
          group.label.toLowerCase().includes(normalized) ||
          // A merged page is found by any of its tabs' names too.
          Boolean(
            mergedPageFor(item.view)?.tabs.some(tab =>
              tab.label.toLowerCase().includes(normalized)
            )
          )
      ),
    }))
    .filter(group => group.items.length > 0);
}


const viewTitles: Record<View, string> = {
  cover: "Glory Mukami’s Personal Tracker",
  overview: "Dashboard",
  contents: "Table of Contents",
  dashboard: "Life Dashboard",
  portraits: "Fitness & Portraits",
  workouts: "Workout Studio",
  assignments: "Assignments",
  courses: "Courses",
  exams: "Exams",
  studySessions: "Study Sessions",
  goals: "Goals",
  time: "Time",
  calendar: "Calendar",
  finances: "Finances",
  documents: "Documents",
  security: "Security",
  environment: "Environment",
  purchases: "Purchases",
  responsibilities: "Responsibilities",
  career: "Career Goals",
  portfolio: "Portfolio",
  projects: "Projects",
  certifications: "Certifications",
  cv: "CV",
  internships: "Internship Applications",
  analytics: "Analytics",
  insights: "Insights",
  recommendations: "Recommendations",
  privacy: "Privacy Controls",
  notifications: "Reminder Preview",
  integrations: "Integrations",
  exportData: "Export",
  history: "History",
  social: "Social Life",
  family: "Family",
  hobbies: "Hobbies",
  visionBoard: "Vision Board",
  experiences: "Experiences",
  achievements: "Achievements",
  personalGrowth: "Personal Growth",
  tasks: "Tasks",
  wellbeing: "Wellbeing",
  sleep: "Sleep",
  habits: "Habits",
  productivity: "Productivity",
  digitalLife: "Digital Life",
  learning: "Learning Something New",
  cycle: "Period & Cycle Tracker",
  nutrition: "Nutrition",
  water: "Water Intake",
  reflections: "Reflections",
  utilities: "Journal Tools",
};


const quickItems = [
  "New task",
  "Log a workout",
  "Add assignment",
  "Track today",
  "Start focus timer",
];

const pixelsTrackerForView: Partial<Record<View, PixelsProfileKey>> = {};

/**
 * Activity saved before createdAt was an instant holds "Sep 13"-style
 * strings, and some rows have no recordedOn at all. Rebuild whichever half
 * is missing from the other — createdAt from the recorded day so sorting
 * and formatting work, recordedOn from the instant's local day so the
 * period filters (which read recordedOn only) stop dropping the row. An
 * existing recordedOn is left as it is: a day off in old data is better
 * than a guessed correction.
 */
function normalizeInsightActivity(records: InsightActivity[]): InsightActivity[] {
  return records.map(record => {
    const isInstant = /^\d{4}-\d{2}-\d{2}T/.test(record.createdAt);
    const hasDay =
      typeof record.recordedOn === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(record.recordedOn);
    if (isInstant && hasDay) return record;
    if (isInstant) {
      const at = new Date(record.createdAt);
      return Number.isNaN(at.getTime())
        ? record
        : { ...record, recordedOn: localCalendarDay(at) };
    }
    return hasDay
      ? { ...record, createdAt: `${record.recordedOn}T12:00:00.000Z` }
      : record;
  });
}

type JournalShellPayload = {
  insightActivity?: InsightActivity[];
  privateMode?: boolean;
  showSensitiveSummaries?: boolean;
  notificationPreviewMode?: string;
  reminderPreferences?: ReminderPreferences;
  localReminders?: LocalReminder[];
  pixelRecords?: Record<string, PixelCells>;
  contentsPreferences?: {
    expandedGroup: string;
    lastVisitedPage: View;
    favorites?: View[];
    recentPages?: View[];
  };
};

const ReminderPreviewContext = createContext("Hide sensitive names");


/**
 * Carry across the live state cloneNode leaves behind, so a copy of a page
 * looks like the page did at that instant and not like a fresh render of
 * it: scroll offsets, what has been typed into fields, and canvas bitmaps.
 * The copy must already be in the document - scroll offsets need layout.
 */
function syncLiveState(source: Element, copy: Element) {
  const originals = [source, ...Array.from(source.querySelectorAll("*"))];
  const twins = [copy, ...Array.from(copy.querySelectorAll("*"))];
  if (originals.length !== twins.length) return;
  originals.forEach((original, index) => {
    const twin = twins[index];
    if (original.scrollTop || original.scrollLeft) {
      twin.scrollTop = original.scrollTop;
      twin.scrollLeft = original.scrollLeft;
    }
    if (
      original instanceof HTMLInputElement &&
      twin instanceof HTMLInputElement
    ) {
      twin.value = original.value;
      twin.checked = original.checked;
    } else if (
      (original instanceof HTMLTextAreaElement &&
        twin instanceof HTMLTextAreaElement) ||
      (original instanceof HTMLSelectElement &&
        twin instanceof HTMLSelectElement)
    ) {
      twin.value = original.value;
    } else if (
      original instanceof HTMLCanvasElement &&
      twin instanceof HTMLCanvasElement
    ) {
      twin.getContext("2d")?.drawImage(original, 0, 0);
    }
  });
  // Looping CSS animations (the cover art's slow drift) restart from zero on
  // a fresh clone; put the copy's clocks where the originals' are.
  const sourceAnimations = source.getAnimations({ subtree: true });
  copy.getAnimations({ subtree: true }).forEach((animation, index) => {
    const twin = sourceAnimations[index];
    if (twin) animation.currentTime = twin.currentTime;
  });
}


function reminderNotificationBody(
  mode: string,
  reminder: LocalReminder
): string {
  if (mode === "Hide all reminder previews") return "Reminder due";
  if (mode === "Show a general reminder only")
    return "You have a private reminder";
  if (mode === "Hide sensitive names") return `${reminder.kind} reminder`;
  return reminder.title;
}

/**
 * At-a-glance widgets for the dashboard: today's top tasks, habits, water and
 * check-ins, each read from what the journal holds and opening its page when
 * tapped. Nothing is written from here.
 */
function GlanceWidgets({
  ownerKey,
  masked,
  onOpen,
}: {
  ownerKey: string;
  masked: boolean;
  onOpen: (view: View) => void;
}) {
  const journal = useRecordStore();
  const today = journal.today;
  const week = Array.from({ length: 7 }, (_, index) => shiftDayKey(today, index - 6));
  const weekday = (day: string) =>
    new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "narrow" });

  function readScope<T>(scope: string): T | null {
    try {
      const raw = window.localStorage.getItem(`glory-personal-tracker:${scope}:${ownerKey}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  // Top 3: today's tasks, most important first, done ones last.
  const rank = { High: 0, Medium: 1, Low: 2 } as Record<string, number>;
  const todayTasks = journal
    .inScope("task")
    .map(record => record.body as { title?: string; when?: string; done?: boolean; priority?: string })
    .filter(task => task.when === "today" && task.title);
  const top = [...todayTasks]
    .sort((a, b) => Number(!!a.done) - Number(!!b.done) || (rank[a.priority ?? "Medium"] ?? 1) - (rank[b.priority ?? "Medium"] ?? 1))
    .slice(0, 3);
  const topDone = top.filter(task => task.done).length;

  // Habits today: active habits and today's mark on each.
  const habitScope = readScope<{ habits?: Array<{ id: string; name: string; archived?: boolean }>; records?: HabitRecord[] }>("habits");
  const habits = (habitScope?.habits ?? []).filter(habit => !habit.archived);
  const habitState = (id: string) =>
    (habitScope?.records ?? []).find(record => record.habitId === id && record.date === today)?.state;
  const habitsDone = habits.filter(habit => habitState(habit.id) === "complete").length;

  // Water: today against the goal, in 250 ml glasses, and the week's totals.
  const goal = journal.preferences.waterGoalMl || 2000;
  const mlOn = (day: string) =>
    journal.onDay("water", day).reduce((total, record) => total + (Number(record.body.amountMl) || 0), 0);
  const intake = mlOn(today);
  const glasses = Math.max(1, Math.round(goal / 250));
  const filled = Math.min(glasses, Math.floor(intake / 250));
  const weekWater = week.map(day => ({ day, ratio: Math.min(1, mlOn(day) / goal) }));

  // Mood: today's check-in and which days this week have one.
  const checkIns = readScope<{ entries?: MoodEntry[] }>("wellbeing")?.entries ?? [];
  const checkInOn = (day: string) =>
    [...checkIns].filter(entry => entry.date === day).sort((a, b) => b.date.localeCompare(a.date))[0];
  const todayMood = checkInOn(today);

  const ring = (state?: string) => {
    const amount = state === "complete" ? 1 : state === "partial" ? 0.5 : 0;
    const length = 2 * Math.PI * 15;
    return (
      <svg viewBox="0 0 36 36" className="glance-ring" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="glance-ring-track" />
        <circle
          cx="18"
          cy="18"
          r="15"
          className="glance-ring-fill"
          strokeDasharray={`${length * amount} ${length}`}
        />
      </svg>
    );
  };

  return (
    <>
      <button type="button" className="dashboard-card glance-card" onClick={() => onOpen("tasks")}>
        <span className="glance-head">
          <span className="card-label">top 3 today</span>
          <b className="glance-count">{top.length ? `${topDone}/${top.length}` : "—"}</b>
        </span>
        {top.length ? (
          <ol className="glance-tasks">
            {top.map((task, index) => (
              <li key={`${task.title}-${index}`} className={cn(task.done && "is-done")}>
                <span className="glance-tick" aria-hidden="true">
                  {task.done ? <CircleCheck size={16} /> : index + 1}
                </span>
                <span>{task.title}</span>
              </li>
            ))}
          </ol>
        ) : (
          <small className="glance-empty">No tasks for today yet — tap to add one.</small>
        )}
      </button>

      <button type="button" className="dashboard-card glance-card" onClick={() => onOpen("habits")}>
        <span className="glance-head">
          <span className="card-label">habits today</span>
          <b className="glance-count">{habits.length ? `${habitsDone} of ${habits.length}` : "—"}</b>
        </span>
        {habits.length ? (
          <ul className="glance-habits">
            {habits.slice(0, 4).map(habit => (
              <li key={habit.id}>
                {ring(habitState(habit.id))}
                <span>{habit.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <small className="glance-empty">No habits yet — tap to start one.</small>
        )}
      </button>

      <button type="button" className="dashboard-card glance-card" onClick={() => onOpen("water")}>
        <span className="glance-head">
          <span className="card-label">water</span>
          <b className="glance-count">{filled} of {glasses} glasses</b>
        </span>
        <span className="glance-glasses" aria-label={`${intake} of ${goal} ml today`}>
          {Array.from({ length: Math.min(glasses, 12) }, (_, index) => (
            <i key={index} className={cn(index < filled && "is-full")} />
          ))}
        </span>
        <span className="glance-week" aria-hidden="true">
          {weekWater.map(({ day, ratio }) => (
            <span key={day} className={cn(day === today && "is-today")}>
              <i><b style={{ height: `${Math.round(ratio * 100)}%` }} /></i>
              {weekday(day)}
            </span>
          ))}
        </span>
      </button>

      <button type="button" className="dashboard-card glance-card" onClick={() => onOpen("wellbeing")}>
        <span className="glance-head">
          <span className="card-label">mood</span>
          <b className="glance-count">{masked ? "hidden" : todayMood ? todayMood.mood : "not yet"}</b>
        </span>
        {masked ? (
          <small className="glance-empty">Private mode is on.</small>
        ) : (
          <>
            <small className="glance-empty">
              {todayMood ? `Energy ${todayMood.energy}/5 · tap to add another` : "How do you feel? Tap to check in."}
            </small>
            <span className="glance-week glance-moods" aria-hidden="true">
              {week.map(day => {
                const entry = checkInOn(day);
                return (
                  <span key={day} className={cn(day === today && "is-today")}>
                    <i className={cn(entry && "has-entry")} title={entry?.mood}>
                      {entry ? entry.mood.slice(0, 1) : ""}
                    </i>
                    {weekday(day)}
                  </span>
                );
              })}
            </span>
          </>
        )}
      </button>
    </>
  );
}


/**
 * The dashboard's cards, computed from what the journal actually holds.
 * Every line either comes from a saved record or says that nothing is saved
 * yet; nothing here is invented, scored, or predicted.
 */
function DashboardCards({
  activity,
  ownerKey,
  privateMode,
  showSensitiveSummaries,
  onOpen,
}: {
  activity: InsightActivity[];
  ownerKey: string;
  privateMode: boolean;
  showSensitiveSummaries: boolean;
  onOpen: (view: View) => void;
}) {
  const journal = useRecordStore();
  const today = journal.today;
  const localToday = localCalendarDay(new Date());
  const masked = privateMode || !showSensitiveSummaries;

  function readScope<T>(scope: string): T | null {
    try {
      const raw = window.localStorage.getItem(
        `glory-personal-tracker:${scope}:${ownerKey}`
      );
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }

  // What needs attention: open assignments by due date, plus today's open tasks.
  const assignments = (
    readScope<{ assignments?: AssignmentPlan[] }>("assignments")?.assignments ??
    []
  ).filter(item => !item.completed);
  const dueSoon = sortAssignments(assignments, "due")
    .map(item => ({ item, due: assignmentDueDetail(item.due, localToday) }))
    .filter(({ due }) => due.kind !== "none")
    .slice(0, 2);
  const openTasksToday = journal
    .inScope("task")
    .filter(
      record => record.body.when === "today" && !record.body.done
    ).length;

  // How you are doing: the latest check-in, in the user's own words.
  const checkIns =
    readScope<{ entries?: MoodEntry[] }>("wellbeing")?.entries ?? [];
  const latestCheckIn = [...checkIns].sort((a, b) =>
    b.date.localeCompare(a.date)
  )[0];

  // Toward your goals: active goals with milestone-derived progress.
  const goals = (
    readScope<{ goals?: GoalWorkspaceRecord[] }>("goals")?.goals ?? []
  ).filter(goal => goal.state === "active");
  const goalLines = goals.slice(0, 2).map(goal => ({
    title: goal.title,
    percent: factualGoalProgress(goal.milestones, goal.manualProgress),
    fromMilestones: goal.milestones.length > 0,
  }));

  // What's changing: saved actions this 7 days vs the 7 before, and sleep.
  const trend = descriptiveActivityTrend(activity);
  const weekAgo = shiftDayKey(today, -6);
  const twoWeeksAgo = shiftDayKey(today, -13);
  const nightHours = (records: AnyRecord[]) =>
    records
      .map(record => Number(record.body.hours))
      .filter(value => Number.isFinite(value) && value > 0);
  const thisWeekNights = nightHours(journal.between("sleep", weekAgo, today));
  const lastWeekNights = nightHours(
    journal.between("sleep", twoWeeksAgo, shiftDayKey(weekAgo, -1))
  );
  const average = (values: number[]) =>
    values.reduce((total, value) => total + value, 0) / values.length;
  const sleepDelta =
    thisWeekNights.length >= 3 && lastWeekNights.length >= 3
      ? Math.round((average(thisWeekNights) - average(lastWeekNights)) * 60)
      : null;


  // Next best step: the nearest deadline's next action, else a goal's, else
  // a plain suggestion — and it says which.
  const nextStep = dueSoon[0]
    ? {
        title: dueSoon[0].item.nextAction || `Open ${dueSoon[0].item.title}`,
        why: `${dueSoon[0].item.title} is ${dueSoon[0].due.label.toLowerCase()}.`,
        view: "assignments" as View,
        label: "Open assignments",
      }
    : goals[0]
      ? {
          title: (goals[0] as GoalWorkspaceRecord & { nextAction?: string })
            .nextAction || `Move “${goals[0].title}” one step`,
          why: "From your active goals.",
          view: "goals" as View,
          label: "Open goals",
        }
      : {
          title: "Choose one small task for today.",
          why: "Nothing is due and no goal is active, so today is yours to shape.",
          view: "tasks" as View,
          label: "Open tasks",
        };

  const nothingDue = dueSoon.length === 0 && openTasksToday === 0;
  const canCompareSleep = sleepDelta !== null;
  const canCompareActions = trend.evidence === "descriptive";
  // A fresh day: nothing due, no check-in, no goal, nothing to compare. One
  // welcoming card instead of a column of empty states.
  const freshDay =
    nothingDue &&
    !latestCheckIn &&
    goalLines.length === 0 &&
    !canCompareSleep &&
    !canCompareActions;

  const bottomBar = (
    <div className="dashboard-bottom-bar">
      <span>Only what you record shows here — nothing is scored.</span>
      <button type="button" onClick={() => onOpen("reflections")}>
        Write reflection <NotebookPen size={15} aria-hidden="true" />
      </button>
    </div>
  );

  if (freshDay) {
    return (
      <>
        <div className="dashboard-grid is-fresh">
          <article className="dashboard-card next-card fresh-card">
            <span className="card-label">start your day</span>
            <Target size={26} aria-hidden="true" />
            <h3>A fresh page. Pick one small thing to begin.</h3>
            <p>
              Nothing is due today. Use a shortcut above to begin — this page
              fills in as you go.
            </p>
          </article>
          <GlanceWidgets ownerKey={ownerKey} masked={masked} onOpen={onOpen} />
        </div>
        {bottomBar}
      </>
    );
  }

  return (
    <>
      <div className="dashboard-grid is-live">
          <GlanceWidgets ownerKey={ownerKey} masked={masked} onOpen={onOpen} />
        <article className="dashboard-card attention-card">
          <span className="card-label">what needs attention</span>
          {nothingDue ? (
            <div className="attention-row">
              <span className="priority-dot gold" aria-hidden="true" />
              <div>
                <b>Nothing due</b>
                <small>No dated assignments or tasks for today.</small>
              </div>
            </div>
          ) : null}
          {dueSoon.map(({ item, due }) => (
            <button
              type="button"
              className="attention-row"
              key={item.id}
              onClick={() => onOpen("assignments")}
            >
              <span
                className={cn(
                  "priority-dot",
                  due.kind === "overdue" || due.kind === "today"
                    ? "magenta"
                    : "gold"
                )}
                aria-hidden="true"
              />
              <div>
                <b>{item.title}</b>
                <small>
                  {due.label} · {due.exact}
                </small>
              </div>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ))}
          {openTasksToday > 0 ? (
            <button
              type="button"
              className="attention-row"
              onClick={() => onOpen("tasks")}
            >
              <span className="priority-dot gold" aria-hidden="true" />
              <div>
                <b>
                  {openTasksToday} task{openTasksToday === 1 ? "" : "s"} for
                  today
                </b>
                <small>Open in Tasks</small>
              </div>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : null}
        </article>
        {/* How you are doing is the Mood widget above. */}
        <article className="dashboard-card next-card">
          <span className="card-label">your next best step</span>
          <Target size={26} aria-hidden="true" />
          <h3>{nextStep.title}</h3>
          <p>{nextStep.why}</p>
          <button type="button" onClick={() => onOpen(nextStep.view)}>
            {nextStep.label} <ArrowRight size={15} aria-hidden="true" />
          </button>
        </article>
        {goalLines.length > 0 ? (
        <article className="dashboard-card goals-card">
          <span className="card-label">toward your goals</span>
          {goalLines.map((goal, index) => (
              <div key={goal.title}>
                <div className="goal-line">
                  <span>{goal.title}</span>
                  <b>
                    {goal.percent}%
                    <small>
                      {goal.fromMilestones ? " of milestones" : " estimated"}
                    </small>
                  </b>
                </div>
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={goal.percent}
                  aria-label={`${goal.title}, ${goal.percent}%`}
                >
                  <i
                    className={cn(index % 2 === 1 && "pink")}
                    style={{ width: `${goal.percent}%` }}
                  />
                </div>
              </div>
            ))}
        </article>
        ) : null}
        {canCompareSleep || canCompareActions ? (
        <article className="dashboard-card trends-card">
          <span className="card-label">what’s changing</span>
          {canCompareSleep ? (
            masked ? (
              <div className="dashboard-private-mask compact">
                <HeartPulse size={17} aria-hidden="true" />
                <b>Sleep trend hidden</b>
                <small>Private mode is on.</small>
              </div>
            ) : (
              <div className="trend-item">
                <span className={cn("trend-glyph", sleepDelta! >= 0 ? "up" : "soft")} aria-hidden="true">
                  {sleepDelta! >= 0 ? "↗" : "↘"}
                </span>
                <p>
                  <b>
                    You slept about {Math.abs(sleepDelta!)} min{" "}
                    {sleepDelta! >= 0 ? "more" : "less"} a night this week
                  </b>
                  <small>compared with the week before</small>
                </p>
              </div>
            )
          ) : null}
          {canCompareActions ? (
            <div className="trend-item">
              <span className={cn("trend-glyph", trend.direction === "more" ? "up" : "soft")} aria-hidden="true">
                {trend.direction === "more" ? "↗" : trend.direction === "fewer" ? "↘" : "~"}
              </span>
              <p>
                <b>
                  {trend.direction === "more"
                    ? "You saved more this week than last"
                    : trend.direction === "fewer"
                      ? "A quieter week than last"
                      : "About the same as last week"}
                </b>
                <small>
                  {trend.currentCount} this week · {trend.previousCount} the week before
                </small>
              </p>
            </div>
          ) : null}
        </article>
        ) : null}
      </div>
      {bottomBar}
    </>
  );
}



export default function Home() {
  const auth = useAuth();
  const [view, setView] = useState<View>(() =>
    resolveJournalView(window.location.search)
  );
  const [isTurning, setIsTurning] = useState(false);
  const [turnDirection, setTurnDirection] = useState<TurnDirection>("forward");
  const [turnDestination, setTurnDestination] = useState<View>("contents");
  const [turnCarriesContent, setTurnCarriesContent] = useState(false);
  const [turnVertical, setTurnVertical] = useState(false);
  const pendingTurnRef = useRef<{ nextView: View; duration: number } | null>(
    null
  );
  const turnOverlayRef = useRef<HTMLDivElement>(null);
  const journalStageRef = useRef<HTMLDivElement>(null);
  const flipFrontHostRef = useRef<HTMLDivElement>(null);
  const flipBackStandInRef = useRef<HTMLDivElement>(null);
  const flipRevealHostRef = useRef<HTMLDivElement>(null);
  const [expandedGroup, setExpandedGroup] = useState("Body");
  const [mobileContentsOpen, setMobileContentsOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [activePage, setActivePage] = useState<View>("overview");
  // Pages visited, newest first, for search's "Recent" list.
  useEffect(() => {
    rememberView(view);
  }, [view]);
  const [contentsPreferences, setContentsPreferences] = useState({
    expandedGroup: "Body",
    lastVisitedPage: "overview" as View,
    favorites: [] as View[],
    recentPages: [] as View[],
    /** Page-turn motion: follow the OS setting, always fade, or always flip. */
    motion: "system" as "system" | "reduced" | "full",
  });
  const [isFading, setIsFading] = useState(false);
  const [contentsSearch, setContentsSearch] = useState("");
  const [insightActivity, setInsightActivity] = useState<InsightActivity[]>([]);
  const [privateMode, setPrivateMode] = useState(false);
  useGoogleCalendarSync(privateMode);
  const [showSensitiveSummaries, setShowSensitiveSummaries] = useState(true);
  const [notificationPreviewMode, setNotificationPreviewMode] = useState(
    "Hide sensitive names"
  );
  const [reminderPreferences, setReminderPreferences] =
    useState<ReminderPreferences>({
      assignments: { enabled: true, timing: "1 day before" },
      habits: { enabled: true, timing: "Evening" },
      period: { enabled: true, timing: "Day of estimate" },
      documents: { enabled: true, timing: "30 days before" },
      responsibilities: { enabled: true, timing: "Day before" },
      security: { enabled: true, timing: "Monthly review" },
    });
  const [localReminders, setLocalReminders] = useState<LocalReminder[]>([]);
  // Search and the floating quick-add live outside the journal; they ask for a
  // page with an event and it is turned to the usual way.
  const turnToLatest = useRef<(next: View) => void>(() => undefined);
  turnToLatest.current = next => turnTo(next);
  useEffect(() => {
    const onOpen = (event: Event) => {
      const next = (event as CustomEvent<View>).detail;
      if (next) turnToLatest.current(next);
    };
    window.addEventListener(OPEN_VIEW_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_VIEW_EVENT, onOpen);
  }, []);
  // The cover (or whichever page was opened) is up: fetch the other pages
  // quietly in the background so turning to one doesn't wait on the network.
  useEffect(() => {
    const start = () => void preloadJournalPages().catch(() => undefined);
    const idle = (window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
    }).requestIdleCallback;
    if (idle) idle(start);
    else window.setTimeout(start, 1200);
  }, []);
  // The notification scheduler lives above the pages and cannot see this
  // state, so what it needs is published: the wording choice, the per-area
  // switches, and the reminders the person has set for a moment.
  useEffect(() => {
    publishNotificationSettings({
      previewMode: notificationPreviewMode,
      assignments: reminderPreferences.assignments,
      documents: reminderPreferences.documents,
    });
  }, [notificationPreviewMode, reminderPreferences]);
  usePublishUpcoming(
    "reminder",
    localReminders
      .filter(
        reminder =>
          reminder.enabled && !reminder.completed && !reminder.deliveredAt
      )
      .map(reminder => ({
        id: reminder.id,
        source: "reminder" as const,
        title: reminder.title,
        date: "",
        atMs: reminder.dueAt,
      }))
  );
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [pixelRecords, setPixelRecords] = useState<Record<string, PixelCells>>(
    {}
  );
  const hydratedOwnerRef = useRef<number | null>(null);
  const mongoConnection = trpc.journal.connection.useQuery(undefined, {
    retry: 1,
    retryDelay: 750,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
  const persistenceEnabled =
    auth.isAuthenticated && mongoConnection.data?.ready === true;
  const journalStateQuery = trpc.journal.state.get.useQuery(
    { scope: "journal-shell" },
    { enabled: persistenceEnabled, retry: false, refetchOnWindowFocus: false }
  );
  const saveJournalState = trpc.journal.state.upsert.useMutation({
    onError: error => {
      console.warn(
        "[Persistence] Could not save journal shell; local fallback remains active.",
        error
      );
    },
  });
  const recordJournalEvent = trpc.journal.events.record.useMutation();

  useEffect(() => {
    if (!persistenceEnabled || !auth.user || !journalStateQuery.isSuccess)
      return;
    if (hydratedOwnerRef.current === auth.user.id) return;
    const payload = (journalStateQuery.data?.payload ||
      {}) as JournalShellPayload;
    if (Array.isArray(payload.insightActivity))
      setInsightActivity(normalizeInsightActivity(payload.insightActivity));
    if (typeof payload.privateMode === "boolean")
      setPrivateMode(payload.privateMode);
    if (typeof payload.showSensitiveSummaries === "boolean")
      setShowSensitiveSummaries(payload.showSensitiveSummaries);
    if (typeof payload.notificationPreviewMode === "string")
      setNotificationPreviewMode(payload.notificationPreviewMode);
    if (
      payload.reminderPreferences &&
      typeof payload.reminderPreferences === "object"
    )
      setReminderPreferences(payload.reminderPreferences);
    if (Array.isArray(payload.localReminders))
      setLocalReminders(payload.localReminders as LocalReminder[]);
    if (payload.pixelRecords && typeof payload.pixelRecords === "object")
      setPixelRecords(migratePixelRecords(payload.pixelRecords));
    if (
      payload.contentsPreferences &&
      typeof payload.contentsPreferences === "object"
    )
      setContentsPreferences(prev => ({
        ...prev,
        ...payload.contentsPreferences,
        favorites: payload.contentsPreferences?.favorites ?? [],
        recentPages: payload.contentsPreferences?.recentPages ?? [],
      }));
    hydratedOwnerRef.current = auth.user.id;
  }, [
    auth.user,
    journalStateQuery.data,
    journalStateQuery.isSuccess,
    persistenceEnabled,
  ]);

  const journalShellPayload = useMemo<JournalShellPayload>(
    () => ({
      insightActivity,
      privateMode,
      showSensitiveSummaries,
      notificationPreviewMode,
      reminderPreferences,
      localReminders,
      pixelRecords,
      contentsPreferences,
    }),
    [
      insightActivity,
      privateMode,
      showSensitiveSummaries,
      notificationPreviewMode,
      reminderPreferences,
      localReminders,
      pixelRecords,
      contentsPreferences,
    ]
  );
  const shellLocalStorageKey = `glory-personal-tracker:journal-shell:${auth.user?.id ?? "guest"}`;
  const hydratedShellLocalKeyRef = useRef("");
  useEffect(() => {
    if (hydratedShellLocalKeyRef.current === shellLocalStorageKey) return;
    hydratedShellLocalKeyRef.current = shellLocalStorageKey;
    try {
      const raw = window.localStorage.getItem(shellLocalStorageKey);
      if (!raw) return;
      const payload = JSON.parse(raw) as JournalShellPayload;
      if (Array.isArray(payload.insightActivity))
        setInsightActivity(normalizeInsightActivity(payload.insightActivity));
      if (typeof payload.privateMode === "boolean")
        setPrivateMode(payload.privateMode);
      if (typeof payload.showSensitiveSummaries === "boolean")
        setShowSensitiveSummaries(payload.showSensitiveSummaries);
      if (typeof payload.notificationPreviewMode === "string")
        setNotificationPreviewMode(payload.notificationPreviewMode);
      if (
        payload.reminderPreferences &&
        typeof payload.reminderPreferences === "object"
      )
        setReminderPreferences(payload.reminderPreferences);
      if (Array.isArray(payload.localReminders))
        setLocalReminders(payload.localReminders as LocalReminder[]);
      if (payload.pixelRecords && typeof payload.pixelRecords === "object")
        setPixelRecords(migratePixelRecords(payload.pixelRecords));
      if (
        payload.contentsPreferences &&
        typeof payload.contentsPreferences === "object"
      )
        setContentsPreferences(prev => ({
          ...prev,
          ...payload.contentsPreferences,
          favorites: payload.contentsPreferences?.favorites ?? [],
          recentPages: payload.contentsPreferences?.recentPages ?? [],
        }));
    } catch {
      // A blocked or malformed browser-local store must not stop the journal shell.
    }
  }, [shellLocalStorageKey]);

  useEffect(() => {
    setExpandedGroup(contentsPreferences.expandedGroup);
  }, [contentsPreferences.expandedGroup]);

  useEffect(() => {
    if (hydratedShellLocalKeyRef.current !== shellLocalStorageKey) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          shellLocalStorageKey,
          JSON.stringify(journalShellPayload)
        );
      } catch {
        // Browser storage is an enhancement; the server path remains available.
      }
      if (
        persistenceEnabled &&
        auth.user &&
        hydratedOwnerRef.current === auth.user.id
      ) {
        saveJournalState.mutate({
          scope: "journal-shell",
          payload: journalShellPayload,
        });
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    auth.user,
    journalShellPayload,
    persistenceEnabled,
    saveJournalState,
    shellLocalStorageKey,
  ]);
  useEffect(() => {
    const flushJournalShell = () => {
      try {
        window.localStorage.setItem(
          shellLocalStorageKey,
          JSON.stringify(journalShellPayload)
        );
      } catch {
        // Browser storage may be unavailable; the UI remains usable.
      }
    };
    window.addEventListener("pagehide", flushJournalShell);
    return () => window.removeEventListener("pagehide", flushJournalShell);
  }, [journalShellPayload, shellLocalStorageKey]);
  useEffect(() => {
    const nextReminder = localReminders
      .filter(
        reminder =>
          reminder.enabled && !reminder.completed && !reminder.deliveredAt
      )
      .sort((first, second) => first.dueAt - second.dueAt)[0];
    if (!nextReminder) return;
    const delay = Math.max(
      0,
      Math.min(nextReminder.dueAt - Date.now(), 2_147_483_647)
    );
    const timer = window.setTimeout(() => {
      setLocalReminders(current =>
        current.map(reminder =>
          reminder.id === nextReminder.id
            ? { ...reminder, deliveredAt: Date.now() }
            : reminder
        )
      );
      const body = reminderNotificationBody(
        notificationPreviewMode,
        nextReminder
      );
      // With push on for this device the server delivers it (even while
      // closed); showing it here as well would make it arrive twice.
      if (pushActiveHere()) return;
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        void showWebNotification("Glory Mukami’s Personal Tracker", body).then(
          shown => {
            if (!shown) setReminderNotice(body);
          }
        );
      } else {
        setReminderNotice(body);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [localReminders, notificationPreviewMode]);

  function updatePixels(
    tracker: PixelsProfileKey,
    monthIndex: number,
    day: number,
    color: string
  ) {
    setPixelRecords(current => ({
      ...current,
      [tracker]: updatePixelCell(
        current[tracker] || {},
        monthIndex,
        day,
        color
      ),
    }));
  }

  function setPixels(
    tracker: PixelsProfileKey,
    monthIndex: number,
    day: number,
    color: string
  ) {
    setPixelRecords(current => ({
      ...current,
      [tracker]: setPixelCell(current[tracker] || {}, monthIndex, day, color),
    }));
  }

  function recordInsightActivity(
    activity: Omit<InsightActivity, "id" | "createdAt" | "recordedOn">
  ) {
    const now = new Date();
    const record = {
      ...activity,
      // The random part keeps two activities logged in the same moment
      // (one action can log more than one) from sharing an id.
      id: `${Date.now()}-${insightActivity.length}-${Math.random().toString(36).slice(2, 8)}`,
      // A real instant, not "Sep 13": History sorts on it and every
      // reader formats it. recordedOn is the local calendar day the
      // period filters key on; the UTC day was a day early east of
      // Greenwich in the evening.
      createdAt: now.toISOString(),
      recordedOn: localCalendarDay(now),
    };
    setInsightActivity(current => [record, ...current]);
    if (persistenceEnabled) {
      recordJournalEvent.mutate({
        scope: "activity",
        kind: record.module.toLowerCase().replaceAll(" ", "-"),
        summary: record.label,
        metadata: { amount: record.amount, recordedOn: record.recordedOn },
      });
    }
  }

  useLayoutEffect(() => {
    if (view === "cover") return;
    const resetRightPaneScroll = () => {
      const stage = document.querySelector<HTMLElement>(
        `.journal-stage[data-journal-view="${view}"]`
      );
      if (!stage) return;
      const scrollables = [
        stage,
        ...Array.from(
          stage.querySelectorAll<HTMLElement>(
            ".journal-spread > .spread-page:last-child, .dashboard-page, .contents-list"
          )
        ),
      ];
      scrollables.forEach(element => {
        if (element.scrollHeight > element.clientHeight + 1)
          element.scrollTop = 0;
      });
    };
    resetRightPaneScroll();
    const frame = window.requestAnimationFrame(resetRightPaneScroll);
    const timer = window.setTimeout(resetRightPaneScroll, 0);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [view]);

  const activeLabel = useMemo(() => viewTitles[view], [view]);
  const activePixelsTracker = pixelsTrackerForView[view];
  /**
   * After a turn lands, put keyboard focus on the new page's heading so a
   * keyboard or screen-reader user isn't left on an element that no longer
   * exists, and the live chapter marker announces the page name.
   */
  function focusArrivedPage() {
    window.requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>(
        '.journal-stage h2, .journal-stage [role="heading"]'
      );
      if (!heading) return;
      if (!heading.hasAttribute("tabindex"))
        heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    });
  }
  /**
   * The turning leaf's front face carries the page it is lifting off, so the
   * first frame of a turn is the resting page itself rather than a blank
   * sheet dropped over it. The whole spread is cloned inside a stand-in
   * .journal-stage that repeats the real stage's classes and
   * data-journal-view, so every ancestor-dependent rule (scene art,
   * per-view colours, glass buttons) resolves exactly as it does on the
   * real page; the stand-in is then slid so the spine lands on the leaf's
   * hinge. This runs as a layout effect because the overlay - and with it
   * the host element - only exists once isTurning has rendered, and it has
   * to be populated before that first frame paints.
   */
  useLayoutEffect(() => {
    if (!isTurning || !turnCarriesContent) return;
    const host = flipFrontHostRef.current;
    const stage = journalStageRef.current;
    if (!host || !stage) return;
    const standIn = document.createElement("div");
    standIn.className = stage.className;
    standIn.dataset.journalView = stage.dataset.journalView ?? "";
    standIn.setAttribute("aria-hidden", "true");
    const pairs: Array<[Element, Element]> = [];
    for (const selector of [
      ":scope > .journal-spread",
      ":scope > .journal-cover",
      ":scope > .overview-page",
      ":scope > .vision-page",
      ":scope > .pixels-floating",
    ]) {
      const original = stage.querySelector(selector);
      if (!original) continue;
      const copy = original.cloneNode(true) as Element;
      standIn.append(copy);
      pairs.push([original, copy]);
    }
    host.replaceChildren(standIn);
    // cloneNode copies markup, not the live state a reader would notice
    // missing: scroll offsets need layout, so they are copied only now
    // that the copy is in the document.
    pairs.forEach(([original, copy]) => syncLiveState(original, copy));
    // The slot the sheet lifts from uncovers the destination page: a static
    // copy of the flap's stand-in, so the page is rendered only once.
    const reveal = flipRevealHostRef.current;
    const back = flipBackStandInRef.current;
    if (reveal && back) reveal.replaceChildren(back.cloneNode(true));
  }, [isTurning, turnCarriesContent]);

  function turnTo(
    nextView: View,
    direction: TurnDirection = "forward",
    options?: { fade?: boolean }
  ) {
    // There is no table of contents any more: the dashboard lists every
    // chapter, so anything that asked for the contents opens it instead.
    if (nextView === "contents") nextView = "overview";
    if (isTurning || isFading || nextView === view) return;
    setMobileContentsOpen(false);
    setQuickAddOpen(false);
    // Every page turn is the flip; there is no fade-only setting.
    const reduced = false;
    // Tabs of a merged page fade rather than turn: they are one page.
    const duration = options?.fade ? 0 : pageTurnDuration(reduced);
    if (duration === 0) {
      // A short crossfade rather than a hard cut: no movement, but still a
      // cue that the page changed.
      setIsFading(true);
      window.setTimeout(() => {
        setActivePage(currentPage =>
          activePageAfterNavigation(currentPage, nextView)
        );
        setView(nextView);
        window.setTimeout(() => {
          setIsFading(false);
          focusArrivedPage();
        }, 20);
      }, 140);
      return;
    }
    // Below 821px the spread collapses to one column and "the half the
    // leaf sits in" no longer means anything.
    // In portrait the leaf hinges at the top edge and sweeps up
    // (flip-vertical). Its face is the whole page, so it always carries the
    // live page - there is no spread to be too narrow for.
    const portrait = Boolean(
      window.matchMedia?.("(orientation: portrait)").matches
    );
    setTurnVertical(portrait);
    setTurnCarriesContent(
      portrait || Boolean(window.matchMedia?.("(min-width: 821px)").matches)
    );
    setTurnDirection(direction);
    setTurnDestination(nextView);
    // The turn is finished by the effect below once the leaf has actually
    // landed, not by a timer started here: the overlay (and the copies of the
    // page on the leaf) take time to build, so a timer started now would tear
    // the overlay down before a late-starting animation finished.
    pendingTurnRef.current = { nextView, duration };
    setIsTurning(true);
  }

  useEffect(() => {
    if (!isTurning) return;
    const pending = pendingTurnRef.current;
    if (!pending) return;
    let finished = false;
    let timer: number | undefined;
    let frame = 0;
    const overlay = turnOverlayRef.current;
    const finish = () => {
      if (finished) return;
      finished = true;
      pendingTurnRef.current = null;
      setActivePage(currentPage =>
        activePageAfterNavigation(currentPage, pending.nextView)
      );
      setView(pending.nextView);
      setIsTurning(false);
      focusArrivedPage();
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if ((event.target as Element).classList.contains("flip-r3")) finish();
    };
    overlay?.addEventListener("animationend", onAnimationEnd);
    // Fallback, started after the overlay has painted, for the case where no
    // animationend arrives (interrupted animation, hidden tab).
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timer = window.setTimeout(finish, pending.duration + 150);
      });
    });
    return () => {
      overlay?.removeEventListener("animationend", onAnimationEnd);
      cancelAnimationFrame(frame);
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // finish() only touches state setters and a ref; re-running on anything
    // but isTurning would restart the fallback timer mid-turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTurning]);

  // A tap on a home-screen widget opens the app at the page it belongs to.
  // The native side holds the request until the web layer asks, so it is read
  // on launch and each time the app returns to the foreground.
  const turnToRef = useRef(turnTo);
  turnToRef.current = turnTo;
  useEffect(() => {
    const openRequested = () => {
      void takeWidgetLaunchTarget().then(target => {
        if (target && (journalViews as readonly string[]).includes(target)) {
          turnToRef.current(target as View);
        }
      });
    };
    openRequested();
    return onAppResume(openRequested);
  }, []);

  function selectContentsItem(nextView: View) {
    setContentsPreferences(prev => ({
      ...prev,
      lastVisitedPage: nextView,
      recentPages: [
        nextView,
        ...(prev.recentPages ?? []).filter(page => page !== nextView),
      ].slice(0, 5),
    }));
    turnTo(nextView, "forward");
  }

  function toggleFavoritePage(view: View) {
    setContentsPreferences(prev => {
      const favorites = prev.favorites ?? [];
      const isFavorite = favorites.includes(view);
      return {
        ...prev,
        favorites: isFavorite
          ? favorites.filter(page => page !== view)
          : [...favorites, view],
      };
    });
  }

  function renderPage(pageView: View = view) {
    switch (pageView) {
      case "cover":
        const lastVisitedPage = contentsPreferences?.lastVisitedPage;
        const canResumeSession = lastVisitedPage && lastVisitedPage !== "cover";
        return (
          <section
            className="journal-cover"
            aria-labelledby="cover-title"
            role="main"
          >
            <div className="cover-art" />
            <div className="cover-vignette" />
            <div className="cover-content">
              <div
                className="cover-emblem"
                aria-label="Glory Mukami personal journal emblem"
              >
                <span>GM</span>
                <i />
              </div>
              <p className="cover-kicker">a personal life journal</p>
              <h1 id="cover-title">
                Glory Mukami’s
                <br />
                Personal Tracker
              </h1>
              <p className="cover-copy">
                A beautifully practical place to notice your rhythms, plan with
                ease, and collect the moments that shape you.
              </p>

              <div className="cover-action-group">
                {canResumeSession ? (
                  <>
                    <Button
                      className="cover-button cover-button-primary"
                      onClick={() => turnTo(lastVisitedPage)}
                      aria-label={`Continue where you left off in ${lastVisitedPage}`}
                    >
                      Continue where you left off
                      <ArrowRight size={17} />
                    </Button>
                    <Button
                      variant="outline"
                      className="cover-button cover-button-secondary"
                      onClick={() => turnTo("overview")}
                      aria-label="Open journal dashboard"
                    >
                      Open journal
                    </Button>
                  </>
                ) : (
                  <Button
                    className="cover-button cover-button-primary"
                    onClick={() => turnTo("overview")}
                    aria-label="Open journal dashboard"
                  >
                    Open journal <ArrowRight size={17} />
                  </Button>
                )}
              </div>

              <div className="cover-rhythm-index" aria-label="Journal chapters">
                <span>01 Body</span>
                <span>02 Mind</span>
                <span>03 Life</span>
                <span>04 Growth</span>
                <span>05 Utilities</span>
              </div>

              {!navigator.onLine && (
                <div className="cover-offline-notice" role="status" aria-live="polite">
                  <span aria-label="Offline status">●</span> You are offline — your journal will load from local storage
                </div>
              )}
            </div>
          </section>
        );

      case "overview":
        return (
          <OverviewDashboard
            groups={displayGroups.map(group => ({
              label: group.label,
              eyebrow: group.eyebrow,
              items: group.items.filter(item => item.view !== "dashboard"),
            }))}
            displayName={auth.user?.name?.trim() || undefined}
            ownerKey={String(auth.user?.id ?? "guest")}
            masked={privateMode || !showSensitiveSummaries}
            activity={insightActivity}
            onRecord={recordInsightActivity}
            onOpen={destination => turnTo(destination)}
            onContents={() => turnTo("contents")}
            onCover={() => turnTo("cover", "backward")}
          />
        );

      case "contents": {
        const favorites = contentsPreferences.favorites ?? [];
        const recentPages = (contentsPreferences.recentPages ?? []).filter(
          page => page !== "contents"
        );
        const isSearching = contentsSearch.trim().length > 0;
        const filteredGroups = contentsGroupsMatchingSearch(contentsSearch);
        return (
          <section
            className="journal-spread contents-spread glass-scope"
            aria-labelledby="contents-title"
          >
            <div className="spread-page contents-intro">
              <JournalActions
                onContents={() => turnTo("contents", "backward")}
                onCover={() => turnTo("cover", "backward")}
                onDashboard={() => turnTo("overview", "backward")}
              />
              <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">your journal index</p>
              <h2 id="contents-title">
                Table of
                <br />
                <em>Contents</em>
              </h2>
              <p className="page-intro">
                Open a chapter, then choose where you would like to spend time.
                Each page keeps the journal in view while making the day easier
                to manage.
              </p>
            </div>
            <div className="spread-page contents-list">
              <label className="contents-search" htmlFor="contents-search-input">
                <Search size={16} aria-hidden="true" />
                <input
                  id="contents-search-input"
                  type="search"
                  placeholder="Search your journal…"
                  value={contentsSearch}
                  onChange={e => setContentsSearch(e.target.value)}
                  aria-label="Search chapters and pages"
                />
                {isSearching && (
                  <button
                    type="button"
                    className="contents-search-clear"
                    onClick={() => setContentsSearch("")}
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </label>
              {!isSearching && favorites.length > 0 && (
                <div className="contents-quick-section" aria-label="Favorite pages">
                  <div className="contents-quick-heading">
                    <Star size={13} /> <span>Favorites</span>
                  </div>
                  <div className="contents-quick-row">
                    {favorites.map(view => {
                      const item = findContentsItem(view);
                      if (!item) return null;
                      return (
                        <button
                          key={view}
                          type="button"
                          className={cn(
                            "contents-quick-chip",
                            activePage === view && "is-current"
                          )}
                          onClick={() => selectContentsItem(view)}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="contents-list-heading">
                <span>chapters</span>
                <span>
                  {isSearching
                    ? `${filteredGroups.reduce((sum, group) => sum + group.items.length, 0)} match${filteredGroups.reduce((sum, group) => sum + group.items.length, 0) === 1 ? "" : "es"}`
                    : "01 — 05"}
                </span>
              </div>

              {filteredGroups.length === 0 && (
                <p className="contents-empty-state" role="status">
                  No pages match “{contentsSearch}”. Try a different word.
                </p>
              )}

              {filteredGroups.map((group, index) => {
                const Icon = group.icon;
                const isOpen = isSearching || expandedGroup === group.label;
                return (
                  <div
                    className={cn("contents-group", isOpen && "is-open")}
                    key={group.label}
                  >
                    <button
                      className="contents-group-trigger"
                      type="button"
                      onClick={() => {
                        const newGroup =
                          expandedGroup === group.label ? "" : group.label;
                        setExpandedGroup(newGroup);
                        setContentsPreferences(prev => ({
                          ...prev,
                          expandedGroup: newGroup,
                        }));
                      }}
                      aria-expanded={isOpen}
                      onKeyDown={e => {
                        if (e.key === " " || e.key === "Enter") {
                          e.preventDefault();
                          const newGroup =
                            expandedGroup === group.label ? "" : group.label;
                          setExpandedGroup(newGroup);
                          setContentsPreferences(prev => ({
                            ...prev,
                            expandedGroup: newGroup,
                          }));
                        }
                      }}
                    >
                      <span className="contents-number">0{index + 1}</span>
                      <span className="contents-group-title">
                        <Icon size={17} />
                        <span>
                          <b>{group.label}</b>
                          <small>{group.eyebrow}</small>
                        </span>
                      </span>
                      {isOpen ? (
                        <ChevronDown size={17} />
                      ) : (
                        <ChevronRight size={17} />
                      )}
                    </button>
                    <div className="contents-subtopics">
                      {group.items.map(item => {
                        const isFavorite = favorites.includes(item.view);
                        return (
                          <div
                            key={item.label}
                            className={cn(
                              "contents-subtopic-row",
                              activePage === item.view && "is-current"
                            )}
                          >
                            <button
                              type="button"
                              className={cn(
                                "contents-subtopic",
                                activePage === item.view && "is-current"
                              )}
                              onClick={() => selectContentsItem(item.view)}
                              aria-current={
                                activePage === item.view ? "page" : undefined
                              }
                            >
                              <span>
                                <b>{item.label}</b>
                                <small>{item.note}</small>
                              </span>
                              {activePage === item.view ? (
                                <CircleCheck size={15} />
                              ) : (
                                <ArrowRight size={15} />
                              )}
                            </button>
                            <button
                              type="button"
                              className={cn(
                                "contents-favorite-toggle",
                                isFavorite && "is-favorite"
                              )}
                              onClick={() => toggleFavoritePage(item.view)}
                              aria-pressed={isFavorite}
                              aria-label={
                                isFavorite
                                  ? `Remove ${item.label} from favorites`
                                  : `Add ${item.label} to favorites`
                              }
                            >
                              <Star size={15} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      }

      case "dashboard":
        return (
          <section
            className="journal-spread dashboard-spread glass-scope"
            aria-labelledby="dashboard-title"
          >
            <div className="spread-page dashboard-intro">
              <JournalActions
                onContents={() => turnTo("contents", "backward")}
                onCover={() => turnTo("cover", "backward")}
              />
              <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">your day · dashboard</p>
              {(() => {
                // Computed from the real clock and the signed-in name, not
                // hardcoded — a fixed "Good morning, Glory." would eventually
                // say good morning at 4pm, and would name someone who never
                // signed in.
                const timeGreeting = greetingFor(new Date().getHours());
                const displayName = auth.user?.name?.trim();
                return (
                  <h2 id="dashboard-title">
                    {timeGreeting}
                    {displayName ? "," : "."}
                    {displayName ? (
                      <>
                        <br />
                        <em>{displayName}.</em>
                      </>
                    ) : null}
                  </h2>
                );
              })()}
              <p className="page-intro">
                Today's focus and what needs your attention. Open any chapter to
                dive deeper.
              </p>
            </div>
            <div className="spread-page dashboard-content">
              <TodayPanel />
              <div className="dashboard-heading">
                <div>
                  <p>Your focus for today:</p>
                </div>
                <button
                  className="quick-add-button"
                  onClick={() =>
                    setQuickAddOpen(current =>
                      toggleQuickAddVisibility(current)
                    )
                  }
                  type="button"
                >
                  <Plus size={18} /> Quick add
                </button>
              </div>
              <DashboardCards
                activity={insightActivity}
                ownerKey={String(auth.user?.id ?? "guest")}
                privateMode={privateMode}
                showSensitiveSummaries={showSensitiveSummaries}
                onOpen={destination => turnTo(destination)}
              />
            </div>
            {quickAddOpen && (
              <div
                className="quick-add-panel"
                role="dialog"
                aria-modal="true"
                aria-label="Quick add"
              >
                <button
                  className="quick-add-close"
                  onClick={() => setQuickAddOpen(false)}
                  aria-label="Close quick add"
                >
                  <X size={17} />
                </button>
                <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">capture a moment</p>
                <h3>What would you like to add?</h3>
                <div className="quick-options">
                  {quickItems.map(item => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setQuickAddOpen(false)}
                    >
                      {item}
                      <Plus size={15} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        );

      case "portraits":
        return (
          <AnnualPortraitPage
            onRecord={recordInsightActivity}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );

      case "workouts":
        return (
          <WorkoutPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "assignments":
        return (
          <EnhancedAssignmentsPage
            onFocus={() => turnTo("studySessions")}
            onRecord={recordInsightActivity}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "courses":
        return (
          <CourseWorkspacePage
            onFocus={() => turnTo("studySessions")}
            onAssignments={() => turnTo("assignments")}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "exams":
        return (
          <ExamPlannerPage
            onFocus={() => turnTo("studySessions")}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "studySessions":
        return (
          <StudyWorkbenchPage
            onRecord={(minutes, label) =>
              recordInsightActivity({
                module: "Study Sessions",
                amount: minutes,
                label,
              })
            }
            onAssignments={() => turnTo("assignments")}
            onCourses={() => turnTo("courses")}
            onExams={() => turnTo("exams")}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "goals":
        return (
          <GoalsWorkspacePage
            onRecord={label =>
              recordInsightActivity({ module: "Goals", amount: 1, label })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
            onTasks={() => turnTo("tasks")}
            onLearning={() => turnTo("learning")}
            onStudy={() => turnTo("studySessions")}
            onTime={() => turnTo("time")}
          />
        );
      case "time":
        return (
          <TimePage
            onRecord={(minutes, label) =>
              recordInsightActivity({ module: "Time", amount: minutes, label })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "finances":
        return (
          <FinanceCashflowPage
            onRecord={label =>
              recordInsightActivity({ module: "Finances", amount: 1, label })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "documents":
        return (
          <DocumentRenewalPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "security":
        return (
          <SecurityReviewWorkspacePage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "environment":
        return (
          <EnvironmentPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "purchases":
        return (
          <PurchasesPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "responsibilities":
        return (
          <ResponsibilitiesPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "career":
        return (
          <CareerPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "portfolio":
        return (
          <PortfolioPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "projects":
        return (
          <ProjectsPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "certifications":
        return (
          <CertificationsPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "cv":
        return (
          <CvPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "internships":
        return (
          <InternshipsPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "analytics":
        return (
          <AnalyticsPage
            activity={insightActivity}
            onOpenSource={destination => turnTo(destination)}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "insights":
        return (
          <InsightsPage
            activity={insightActivity}
            onOpenSource={destination => turnTo(destination)}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "recommendations":
        return (
          <RecommendationsPage
            activity={insightActivity}
            onOpenSource={destination => turnTo(destination)}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "privacy":
        return (
          <PrivacyPage
            privateMode={privateMode}
            setPrivateMode={setPrivateMode}
            sensitiveSummaries={showSensitiveSummaries}
            setSensitiveSummaries={setShowSensitiveSummaries}
            previewMode={notificationPreviewMode}
            setPreviewMode={setNotificationPreviewMode}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "notifications":
        return (
          <NotificationPreviewPage
            previewMode={notificationPreviewMode}
            preferences={reminderPreferences}
            setPreferences={setReminderPreferences}
            localReminders={localReminders}
            setLocalReminders={setLocalReminders}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "calendar":
        return (
          <CalendarPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
            onNavigate={destination => turnTo(destination as View)}
          />
        );
      case "integrations":
        return (
          <IntegrationsPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
            onNavigate={destination => turnTo(destination)}
          />
        );
      case "exportData":
        return (
          <ExportPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
            onNavigate={destination => turnTo(destination)}
          />
        );
      case "history":
        return (
          <HistoryPage
            activity={insightActivity}
            ownerKey={String(auth.user?.id ?? "guest")}
            privateMode={privateMode}
            showSensitiveSummaries={showSensitiveSummaries}
            onOpen={nextView => turnTo(nextView)}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "social":
        return (
          <SocialLifePage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "family":
        return (
          <FamilyPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "visionBoard":
        return (
          <VisionBoardPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "hobbies":
        return (
          <HobbiesPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "experiences":
        return (
          <ExperiencesPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "achievements":
        return (
          <AchievementsPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "personalGrowth":
        return (
          <PersonalGrowthPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "tasks":
        return (
          <TasksPage
            onRecord={recordInsightActivity}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "wellbeing":
        return (
          <WellbeingPage
            onRecord={recordInsightActivity}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "sleep":
        return (
          <SleepPage
            onRecord={recordInsightActivity}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "habits":
        return (
          <HabitsPage
            onRecordHabit={label =>
              recordInsightActivity({ module: "Habits", amount: 1, label })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "productivity":
        return (
          <ProductivityPage
            onRecordSession={(minutes, label) =>
              recordInsightActivity({
                module: "Productivity",
                amount: minutes,
                label,
              })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "digitalLife":
        return (
          <DigitalLifePage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "learning":
        return (
          <LearningWorkbenchPage
            onRecordPractice={(minutes, label) =>
              recordInsightActivity({
                module: "Learning",
                amount: minutes,
                label,
              })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "cycle":
        return (
          <CyclePage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "nutrition":
        return (
          <NutritionPage
            onRecord={recordInsightActivity}
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "water":
        return (
          <WaterIntakePage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "reflections":
        return (
          <ReflectionPage
            onRecordReflection={label =>
              recordInsightActivity({ module: "Reflections", amount: 1, label })
            }
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
          />
        );
      case "utilities":
        return (
          <UtilitiesPage
            onContents={() => turnTo("contents", "backward")}
            onCover={() => turnTo("cover", "backward")}
            onNavigate={destination => turnTo(destination)}
          />
        );
    }
  }

  return (
    <JournalNavContext.Provider
      value={{
        view,
        turnTo,
        switchTo: nextView => turnTo(nextView, "forward", { fade: true }),
      }}
    >
    <PixelsTrackerContext.Provider
      value={{ records: pixelRecords, update: updatePixels, set: setPixels }}
    >
      <ReminderPreviewContext.Provider value={notificationPreviewMode}>
        <main
          data-reminder-preview={notificationPreviewMode}
          className={cn(
            "journal-app",
            privateMode && "private-mode-active",
            !showSensitiveSummaries && "sensitive-summaries-hidden"
          )}
        >
          {/* Shared Liquid Glass defs, rendered once for the whole app so
              every page's .glass-scope elements can reference them by id
              without duplicating the filter/gradients per page. */}
          <svg
            role="presentation"
            aria-hidden="true"
            style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
          >
            <defs>
              <filter id="glass-distortion-fit" x="0%" y="0%" width="100%" height="100%" filterUnits="objectBoundingBox">
                <feTurbulence type="fractalNoise" baseFrequency="0.001 0.005" numOctaves={1} seed={17} result="turbulence" />
                <feComponentTransfer in="turbulence" result="mapped">
                  <feFuncR type="gamma" amplitude={1} exponent={10} offset={0.5} />
                  <feFuncG type="gamma" amplitude={0} exponent={1} offset={0} />
                  <feFuncB type="gamma" amplitude={0} exponent={1} offset={0.5} />
                </feComponentTransfer>
                <feGaussianBlur in="turbulence" stdDeviation={3} result="softMap" />
                <feSpecularLighting in="softMap" surfaceScale={5} specularConstant={1} specularExponent={100} lightingColor="white" result="specLight">
                  <fePointLight x={-200} y={-200} z={300} />
                </feSpecularLighting>
                <feComposite in="specLight" operator="arithmetic" k1={0} k2={1} k3={1} k4={0} result="litImage" />
                <feDisplacementMap in="SourceGraphic" in2="softMap" scale={200} xChannelSelector="R" yChannelSelector="G" />
              </filter>
              <linearGradient id="glassTopLeft" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="white" stopOpacity={0.72} />
                <stop offset="32%" stopColor="white" stopOpacity={0.48} />
                <stop offset="55%" stopColor="white" stopOpacity={0} />
                <stop offset="100%" stopColor="white" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="glassBottomRight" x1="1" y1="1" x2="0" y2="0">
                <stop offset="0%" stopColor="white" stopOpacity={0.58} />
                <stop offset="28%" stopColor="white" stopOpacity={0.42} />
                <stop offset="52%" stopColor="white" stopOpacity={0} />
                <stop offset="100%" stopColor="white" stopOpacity={0} />
              </linearGradient>
            </defs>
          </svg>

          <div
            ref={journalStageRef}
            className={cn(
              "journal-stage",
              view !== "cover" && "journal-open",
              isFading && "is-fading"
            )}
            data-journal-view={view}
          >
            <PageSuspense fallback={null}>{renderPage()}</PageSuspense>
            {activePixelsTracker && (
              <div className="pixels-floating">
                <PixelsGrid tracker={activePixelsTracker} />
              </div>
            )}
          </div>
          {/* The turn overlay sits beside the stage, not inside it: its
              stand-in stages carry the destination's data-journal-view, and
              nested inside the real stage they would also match every rule
              keyed on the *outgoing* view (descendant selectors), with the
              later rule in the file winning. */}
          {isTurning && (
              <div
                ref={turnOverlayRef}
                className={cn(
                  "page-turn",
                  "whole-page-turn",
                  "page-flip",
                  turnDirection,
                  turnVertical && "flip-vertical",
                  turnCarriesContent && "carries-content",
                  pageTurnDestinationClass(turnDestination)
                )}
                aria-label={`Turning ${turnDirection} through the journal`}
              >
                {/* Under the leaves, in the slot the sheet lifts from: the
                    page being uncovered. A copy of the flap's stand-in,
                    filled in by the layout effect below. */}
                <div className="flip-reveal" ref={flipRevealHostRef} />
                <div className="flip-r1">
                  <div className="flip-p1">
                    <div>
                      <div className="flip-face-content" ref={flipFrontHostRef} />
                      <div />
                    </div>
                  </div>
                </div>
                <div className="flip-p2">
                  <div />
                </div>
                <div className="flip-r3">
                  <div className="flip-p3">
                    <div>
                      {turnCarriesContent && (
                        // The flap's underside is the page it lands on. That
                        // page is not in the document yet (the real view
                        // swaps when the turn ends), so it is rendered here,
                        // inside a stand-in stage that repeats the real
                        // stage's classes and data-journal-view so every
                        // ancestor-keyed rule resolves as it will on arrival.
                        <div className="flip-face-content">
                          <div
                            ref={flipBackStandInRef}
                            className={cn(
                              "journal-stage",
                              turnDestination !== "cover" && "journal-open"
                            )}
                            data-journal-view={turnDestination}
                            aria-hidden="true"
                            inert
                          >
                            <PageSuspense fallback={null}>
                              {renderPage(turnDestination)}
                            </PageSuspense>
                          </div>
                        </div>
                      )}
                      <div />
                    </div>
                  </div>
                </div>
                <div className="flip-shadow">
                  <div className="flip-s3">
                    <div className="flip-sp3" />
                  </div>
                </div>
                <div className="flip-shadow flip-s4">
                  <div className="flip-s2">
                    <div className="flip-sp2" />
                  </div>
                </div>
              </div>
          )}
          {reminderNotice && (
            <div className="local-reminder-alert" role="status">
              <span>{reminderNotice}</span>
              <button
                type="button"
                onClick={() => setReminderNotice(null)}
                aria-label="Dismiss reminder notice"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="chapter-marker" aria-live="polite">
            Now on: {activeLabel}
          </div>
        </main>
      </ReminderPreviewContext.Provider>
    </PixelsTrackerContext.Provider>
    </JournalNavContext.Provider>
  );
}
