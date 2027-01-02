// Helpers, contexts and constants shared by several journal pages and the
// journal shell (pages/Home.tsx).
import { createContext, useContext, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Compass, HeartPulse, Home as HomeIcon, Moon, Sparkles, LayoutDashboard } from "lucide-react";
import { cn } from "@/lib/utils";
import { pixelsCellKey, pixelsDaysInMonth, pixelsMonthNames, pixelsMonths, type PixelCells } from "../../lib/pixelsTracker";
import { journalViews, type JournalView } from "../../lib/journalState";
import "../../list-tools.css";


export type View = JournalView;


export type TurnDirection = "forward" | "backward";


export type ContentsGroup = {
  label: string;
  eyebrow: string;
  icon: LucideIcon;
  items: Array<{ label: string; view: View; note: string }>;
};


export const groups: ContentsGroup[] = [
  {
    label: "Body",
    eyebrow: "care & energy",
    icon: HeartPulse,
    items: [
      { label: "Water Intake", view: "water", note: "hydrate with intention" },
      { label: "Nutrition", view: "nutrition", note: "nourish & plan meals" },
      { label: "Sleep", view: "sleep", note: "rest, routine & recovery" },
      {
        label: "Workout Studio",
        view: "workouts",
        note: "guided motion & routines",
      },
      {
        label: "Fitness & Portraits",
        view: "portraits",
        note: "movement, recovery & color",
      },
      {
        label: "Period & Cycle Tracker",
        view: "cycle",
        note: "private cycle overview",
      },
    ],
  },
  {
    label: "Mind",
    eyebrow: "focus & reflection",
    icon: Moon,
    items: [
      { label: "Wellbeing", view: "wellbeing", note: "mood & restful rituals" },
      { label: "Habits", view: "habits", note: "gentle consistency" },
      { label: "Productivity", view: "productivity", note: "focus & flow" },
      {
        label: "Digital Life",
        view: "digitalLife",
        note: "screen time & boundaries",
      },
      {
        label: "Weekly & Monthly Reflections",
        view: "reflections",
        note: "notice, learn & reset",
      },
    ],
  },
  {
    label: "Life",
    eyebrow: "plan & move",
    icon: CalendarDays,
    items: [
      { label: "Calendar", view: "calendar", note: "every date in one place" },
      { label: "Tasks", view: "tasks", note: "capture & complete" },
      { label: "Time", view: "time", note: "shape your day" },
      {
        label: "Assignments",
        view: "assignments",
        note: "deadlines & next steps",
      },
      {
        label: "Study Sessions",
        view: "studySessions",
        note: "focus & review",
      },
      { label: "Finances", view: "finances", note: "private money notes" },
      { label: "Exams", view: "exams", note: "prepare with perspective" },
      { label: "Courses", view: "courses", note: "subjects & materials" },
      { label: "Purchases", view: "purchases", note: "plan & reflect" },
      {
        label: "Responsibilities",
        view: "responsibilities",
        note: "repeat & follow through",
      },
      {
        label: "Environment",
        view: "environment",
        note: "care for your space",
      },
      { label: "Projects", view: "projects", note: "plan & make progress" },
      { label: "Social Life", view: "social", note: "people & connection" },
      { label: "Family", view: "family", note: "shared care & dates" },
      { label: "Hobbies", view: "hobbies", note: "play & practice" },
      { label: "Experiences", view: "experiences", note: "plans & memories" },
      {
        label: "Achievements",
        view: "achievements",
        note: "notice your growth",
      },
      {
        label: "Personal Growth",
        view: "personalGrowth",
        note: "values & becoming",
      },
      {
        label: "Internship Applications",
        view: "internships",
        note: "apply & follow through",
      },
      { label: "Career Goals", view: "career", note: "direction & evidence" },
      {
        label: "Portfolio",
        view: "portfolio",
        note: "projects & presentation",
      },
      {
        label: "Certifications",
        view: "certifications",
        note: "prepare & renew",
      },
      { label: "CV", view: "cv", note: "shape your story" },
      { label: "Documents", view: "documents", note: "metadata & renewals" },
    ],
  },
  {
    label: "Goals & Growth",
    eyebrow: "learn & become",
    icon: Compass,
    items: [
      { label: "Goals", view: "goals", note: "progress with intention" },
      { label: "Vision Board", view: "visionBoard", note: "pictures of where you're going" },
      {
        label: "Learning Something New",
        view: "learning",
        note: "skills, practice & milestones",
      },
    ],
  },
  {
    label: "Utilities",
    eyebrow: "review & guidance",
    icon: Sparkles,
    items: [
      { label: "Security", view: "security", note: "hygiene & privacy" },
      {
        label: "Privacy Controls",
        view: "privacy",
        note: "sensitive data choices",
      },
      {
        label: "Integrations",
        view: "integrations",
        note: "consent before connection",
      },
      {
        label: "Reminder Preview",
        view: "notifications",
        note: "what a reminder reveals",
      },
      { label: "Analytics", view: "analytics", note: "local facts & review" },
      { label: "Insights", view: "insights", note: "evidence with context" },
      {
        label: "Recommendations",
        view: "recommendations",
        note: "optional next steps",
      },
      { label: "History", view: "history", note: "session records & review" },
      {
        label: "Export",
        view: "exportData",
        note: "download your local session",
      },
    ],
  },
];


export const allContentsItems = groups.flatMap(group =>
  group.items.map(item => ({ ...item, groupLabel: group.label }))
);


/**
 * Pages that overlap closely share one entry in the contents and switch
 * between each other with tabs. Each page, and everything saved on it, is
 * unchanged; the first tab is the one the contents opens, and it keeps that
 * page's place in its group.
 */
export const mergedPages: Array<{
  label: string;
  note: string;
  tabs: Array<{ view: View; label: string }>;
}> = [
  {
    label: "Plan Your Day",
    note: "tasks, time & focus",
    tabs: [
      { view: "tasks", label: "Tasks" },
      { view: "time", label: "Time" },
      { view: "productivity", label: "Focus" },
      { view: "responsibilities", label: "Responsibilities" },
      { view: "environment", label: "Home & Space" },
    ],
  },
  {
    label: "Goals",
    note: "goals, career & wins",
    tabs: [
      { view: "goals", label: "Goals" },
      { view: "career", label: "Career" },
      { view: "achievements", label: "Achievements" },
    ],
  },
  {
    label: "Projects & CV",
    note: "projects, portfolio, CV & internships",
    tabs: [
      { view: "projects", label: "Projects" },
      { view: "portfolio", label: "Portfolio" },
      { view: "cv", label: "CV" },
      { view: "internships", label: "Internships" },
    ],
  },
  {
    label: "Privacy & Security",
    note: "privacy, security, connections & export",
    tabs: [
      { view: "privacy", label: "Privacy" },
      { view: "security", label: "Security" },
      { view: "notifications", label: "Reminder Preview" },
      { view: "integrations", label: "Integrations" },
      { view: "exportData", label: "Export" },
    ],
  },
  {
    label: "Reflections",
    note: "reflections & personal growth",
    tabs: [
      { view: "reflections", label: "Reflections" },
      { view: "personalGrowth", label: "Growth" },
    ],
  },
  {
    label: "Finances",
    note: "money notes & purchases",
    tabs: [
      { view: "finances", label: "Finances" },
      { view: "purchases", label: "Purchases" },
    ],
  },
  {
    label: "Workout Studio",
    note: "workouts & progress portraits",
    tabs: [
      { view: "workouts", label: "Workouts" },
      { view: "portraits", label: "Portraits" },
    ],
  },
  {
    label: "Review",
    note: "insights, analytics, suggestions & history",
    tabs: [
      { view: "insights", label: "Review" },
      { view: "analytics", label: "Analytics" },
      { view: "recommendations", label: "Recommendations" },
      { view: "history", label: "History" },
    ],
  },
  {
    label: "Studies",
    note: "courses, assignments, exams & study time",
    tabs: [
      { view: "courses", label: "Courses" },
      { view: "assignments", label: "Assignments" },
      { view: "exams", label: "Exams" },
      { view: "studySessions", label: "Study Sessions" },
    ],
  },
  {
    label: "Learning",
    note: "skills, practice & certifications",
    tabs: [
      { view: "learning", label: "Learning" },
      { view: "certifications", label: "Certifications" },
    ],
  },
];


export function mergedPageFor(view: View) {
  return mergedPages.find(page => page.tabs.some(tab => tab.view === view));
}


/** A tab other than the first: reached from its merged page, not the contents. */
export function isSecondaryTab(view: View) {
  const page = mergedPageFor(view);
  return Boolean(page) && page!.tabs[0].view !== view;
}


/** The contents as shown: merged pages appear once, under their shared name. */
export const displayGroups: ContentsGroup[] = groups.map(group => ({
  ...group,
  items: group.items
    .filter(item => !isSecondaryTab(item.view))
    .map(item => {
      const page = mergedPageFor(item.view);
      return page ? { ...item, label: page.label, note: page.note } : item;
    }),
}));


export const utilityItems: Array<{ label: string; note: string; view: View }> = [
  {
    label: "Tasks",
    note: "Capture and complete what needs attention.",
    view: "tasks",
  },
  {
    label: "Time",
    note: "Plan your day and make space for focus.",
    view: "time",
  },
  {
    label: "Security",
    note: "Review private account and safety habits.",
    view: "security",
  },
  {
    label: "Analytics",
    note: "See the local record across your journal.",
    view: "analytics",
  },
  {
    label: "Insights",
    note: "Notice evidence with context.",
    view: "insights",
  },
  {
    label: "Recommendations",
    note: "Choose one optional next step.",
    view: "recommendations",
  },
  {
    label: "Integrations",
    note: "Record consent before any future connection.",
    view: "integrations",
  },
];


export type PixelsStatus = { label: string; color: string };


export const pixelsProfiles = {
  movement: {
    title: "Movement Pixels",
    eyebrow: "fitness · shared with workout studio",
    source:
      "A day fills in as “Session logged” when you save a Workout Studio note. Strength, Mobility and Rest are set by hand here.",
    statuses: [
      { label: "Session logged", color: "#06b6d4" },
      { label: "Strength", color: "#d94889" },
      { label: "Mobility", color: "#29a8ad" },
      { label: "Rest", color: "#efb93d" },
    ],
  },
  mood: {
    title: "Check-in Pixels",
    eyebrow: "wellbeing · daily check-in",
    source:
      "Days fill in with the word you chose at check-in, or by hand here. The colours are just labels — there is no good end or bad end.",
    statuses: [
      { label: "Low", color: "#e6ae42" },
      { label: "Tender", color: "#9673c6" },
      { label: "Steady", color: "#3a9ba0" },
      { label: "Bright", color: "#e65c97" },
      { label: "Joyful", color: "#e35d48" },
    ],
  },
  water: {
    title: "Hydration Pixels",
    eyebrow: "water · daily rhythm",
    source: "Days fill in when you log water, or by hand here.",
    statuses: [
      { label: "Goal met", color: "#32a7cf" },
      { label: "Some water", color: "#8fd4e7" },
      { label: "Gentle reminder", color: "#f0bd5d" },
    ],
  },
  nutrition: {
    title: "Nourishment Pixels",
    eyebrow: "nutrition · meal rhythm",
    source:
      "A day fills in as “Meal noted” when you log a meal. The other keys are optional notes you add by hand — none of them is a score.",
    statuses: [
      { label: "Meal noted", color: "#ec4899" },
      { label: "Fruit / veg", color: "#e35d48" },
      { label: "Comfort", color: "#d34c93" },
      { label: "Something new", color: "#249a9e" },
    ],
  },
  sleep: {
    title: "Rest Pixels",
    eyebrow: "sleep · hours per night",
    source: "Days fill in when you log a night's sleep, or by hand here.",
    statuses: [
      { label: "Under 5 h", color: "#df7c9e" },
      { label: "5–6 h 59", color: "#8e7ac0" },
      { label: "7–8 h 59", color: "#4b79b8" },
      { label: "9 h or more", color: "#29a8ad" },
    ],
  },
  habits: {
    title: "Habit Pixels",
    eyebrow: "habits · daily rhythm",
    source: "Days fill in from your habit check-ins, or by hand here.",
    statuses: [
      { label: "Complete", color: "#e75e93" },
      { label: "Partial", color: "#e3a83a" },
      { label: "Rest day", color: "#3c9aa1" },
      { label: "Skipped", color: "#8b7b82" },
    ],
  },
  focus: {
    title: "Focus Pixels",
    eyebrow: "productivity · practice rhythm",
    source: "Days fill in when you finish a focus session, or by hand here.",
    statuses: [
      { label: "Deep focus", color: "#5b63b9" },
      { label: "Gentle focus", color: "#d64496" },
      { label: "Reset", color: "#e9b640" },
    ],
  },
  learning: {
    title: "Practice Pixels",
    eyebrow: "learning · skill rhythm",
    source: "Days fill in when you log practice, or by hand here.",
    statuses: [
      { label: "Practised", color: "#c94894" },
      { label: "Reviewed", color: "#2a9fa2" },
      { label: "Milestone", color: "#e5b13c" },
    ],
  },
} as const;


export type PixelsProfileKey = keyof typeof pixelsProfiles;

export type PixelsTrackerStore = {
  records: Record<string, PixelCells>;
  update: (
    tracker: PixelsProfileKey,
    monthIndex: number,
    day: number,
    color: string
  ) => void;
  set: (
    tracker: PixelsProfileKey,
    monthIndex: number,
    day: number,
    color: string
  ) => void;
};

export const PixelsTrackerContext = createContext<PixelsTrackerStore | null>(null);


export function PixelsGrid({
  tracker,
  inkText = true,
  describeDay,
}: {
  tracker: PixelsProfileKey;
  inkText?: boolean;
  /** The entry behind a cell, for its label and tooltip — so a colour is
   * never the only way to find out what a day held. */
  describeDay?: (monthIndex: number, day: number) => string | undefined;
}) {
  const store = useContext(PixelsTrackerContext);
  if (!store) return null;
  const profile = pixelsProfiles[tracker];
  const [selectedColor, setSelectedColor] = useState<string>(
    profile.statuses[0].color
  );
  const cells = store.records[tracker] || {};
  const statusByColor = useMemo(
    () =>
      new Map<string, PixelsStatus>(
        profile.statuses.map(status => [status.color as string, status])
      ),
    [profile]
  );
  const { countsByStatus, unlabelledCount } = useMemo(() => {
    const counts = new Map<string, number>();
    let unlabelled = 0;
    for (const color of Object.values(cells)) {
      const status = statusByColor.get(color);
      if (!status) {
        unlabelled += 1;
        continue;
      }
      counts.set(status.label, (counts.get(status.label) ?? 0) + 1);
    }
    return { countsByStatus: counts, unlabelledCount: unlabelled };
  }, [cells, statusByColor]);
  const textStyle = inkText
    ? {
        color: "#000000",
        WebkitTextFillColor: "#000000",
        opacity: 1,
        textShadow: "none",
      }
    : undefined;
  return (
    <section
      className={cn("pixels-tracker", inkText && "pixels-tracker-ink")}
      style={textStyle}
      aria-label={`${profile.title} year-at-a-glance tracker`}
    >
      <div className="pixels-tracker-heading">
        <div>
          <span style={textStyle}>{profile.eyebrow}</span>
          <h3 style={textStyle}>{profile.title}</h3>
        </div>
        <b style={textStyle}>{Object.keys(cells).length} marked</b>
      </div>
      <p style={textStyle} className="pixels-summary">
        {Object.keys(cells).length === 0
          ? "Nothing logged yet — every day starts blank."
          : [
              ...profile.statuses.map(
                status =>
                  `${countsByStatus.get(status.label) ?? 0} ${status.label}`
              ),
              ...(unlabelledCount > 0
                ? [`${unlabelledCount} marked with a retired colour`]
                : []),
            ].join(" · ")}
      </p>
      <div className="pixels-key" aria-label={`${profile.title} status key`}>
        {profile.statuses.map((status: PixelsStatus) => (
          <button
            type="button"
            style={textStyle}
            className={cn(selectedColor === status.color && "selected")}
            onClick={() => setSelectedColor(status.color)}
            key={status.label}
            aria-pressed={selectedColor === status.color}
          >
            <i style={{ background: status.color }} />
            <span style={textStyle}>{status.label}</span>
          </button>
        ))}
      </div>
      <div className="pixels-matrix" role="grid" aria-label="Days by month">
        <div className="pixels-month-row">
          <i aria-hidden="true" />
          {pixelsMonths.map((month, monthIndex) => (
            <span
              style={textStyle}
              key={`${month}-${monthIndex}`}
              title={pixelsMonthNames[monthIndex]}
            >
              {month}
            </span>
          ))}
        </div>
        {Array.from({ length: 31 }, (_, index) => index + 1).map(day => (
          <div className="pixels-day-row" role="row" key={day}>
            <b style={textStyle}>{day}</b>
            {pixelsMonths.map((_month, monthIndex) => {
              if (day > pixelsDaysInMonth(monthIndex)) {
                return (
                  <span
                    aria-hidden="true"
                    className="pixels-day-empty"
                    key={`${monthIndex}-${day}`}
                  />
                );
              }
              const key = pixelsCellKey(monthIndex, day);
              const fill = cells[key];
              const status = fill ? statusByColor.get(fill) : undefined;
              const fullMonth = pixelsMonthNames[monthIndex];
              const detail = fill ? describeDay?.(monthIndex, day) : undefined;
              const label = status
                ? `${fullMonth} ${day}, ${status.label} logged${detail ? ` — ${detail}` : ""}`
                : fill
                  ? `${fullMonth} ${day}, logged with a retired colour — tap to relabel`
                  : `${fullMonth} ${day}, not logged`;
              return (
                <button
                  type="button"
                  role="gridcell"
                  key={`${monthIndex}-${day}`}
                  aria-label={label}
                  title={label}
                  style={fill ? { background: fill } : undefined}
                  onClick={() =>
                    store.update(tracker, monthIndex, day, selectedColor)
                  }
                />
              );
            })}
          </div>
        ))}
      </div>
      <p style={textStyle} className="pixels-help">
        Choose a key, then tap a day to fill it. Tap the same colour again to
        clear it. {profile.source}
      </p>
    </section>
  );
}


export type InsightActivity = {
  id: string;
  module:
    | "Productivity"
    | "Habits"
    | "Learning"
    | "Reflections"
    | "Wellbeing"
    | "Sleep"
    | "Nutrition"
    | "Portrait"
    | "Tasks"
    | "Assignments"
    | "Study Sessions"
    | "Goals"
    | "Time"
    | "Finances";
  amount: number;
  label: string;
  createdAt: string;
  recordedOn?: string;
};


export type ReminderPreferenceKey =
  | "assignments"
  | "habits"
  | "period"
  | "documents"
  | "responsibilities"
  | "security";

export type ReminderPreferences = Record<
  ReminderPreferenceKey,
  { enabled: boolean; timing: string }
>;

export type LocalReminder = {
  id: string;
  title: string;
  kind: string;
  dueAt: number;
  enabled: boolean;
  completed: boolean;
  deliveredAt?: number;
};


// Annotated as View[] (not Exclude<View, "cover" | "contents">[]) so it can
// still be searched with a plain View, e.g. `chapterViews.indexOf(nav.view)`
// when nav.view happens to be "cover" or "contents" — TS would otherwise
// auto-narrow the filtered array's element type and reject that lookup.
// Previous/Next follow the contents order (most-used pages first), then any
// view the contents does not list.
// Merged pages count once, at their first tab.
export const chapterViews: View[] = [
  ...displayGroups.flatMap(group => group.items.map(item => item.view)),
  ...journalViews.filter(
    candidate =>
      candidate !== "cover" &&
      candidate !== "overview" &&
      candidate !== "contents" &&
      !isSecondaryTab(candidate) &&
      !allContentsItems.some(item => item.view === candidate)
  ),
];


export const JournalNavContext = createContext<{
  view: View;
  turnTo: (nextView: View, direction?: TurnDirection) => void;
  /** Switch tabs within a merged page: a quick fade, not a page turn. */
  switchTo: (nextView: View) => void;
} | null>(null);

/**
 * Long lists show their first few items and a "See more" button, so the page
 * stays short enough to move around in. Each press reveals another batch;
 * "See less" folds it back. Nothing is hidden for good: the count says how
 * many are waiting.
 */
export function useSeeMore<T>(items: readonly T[], initial = 5) {
  const [limit, setLimit] = useState(initial);
  const visible = items.slice(0, limit);
  const hidden = items.length - visible.length;
  const control =
    items.length > initial ? (
      <div className="see-more-row">
        {hidden > 0 ? (
          <button
            type="button"
            className="see-more"
            onClick={() => setLimit(current => current + initial * 2)}
          >
            See more ({hidden})
          </button>
        ) : null}
        {limit > initial ? (
          <button
            type="button"
            className="see-more is-less"
            onClick={() => setLimit(initial)}
          >
            See less
          </button>
        ) : null}
      </div>
    ) : null;
  return { visible, control };
}

export function JournalActions({
  onContents,
  onCover,
  onDashboard,
}: {
  onContents: () => void;
  onCover: () => void;
  /** Where Dashboard goes; defaults to turning back to the dashboard page. */
  onDashboard?: () => void;
}) {
  const nav = useContext(JournalNavContext);
  const merged = nav ? mergedPageFor(nav.view) : undefined;
  // On any tab of a merged page, Previous/Next count from the page itself.
  const chapterIndex = nav
    ? chapterViews.indexOf(merged ? merged.tabs[0].view : nav.view)
    : -1;
  const previousView = chapterIndex > 0 ? chapterViews[chapterIndex - 1] : null;
  const nextView =
    chapterIndex >= 0 && chapterIndex < chapterViews.length - 1
      ? chapterViews[chapterIndex + 1]
      : null;

  return (
    <div className="journal-actions" aria-label="Journal navigation">
      <button className="journal-action" onClick={onCover} type="button" aria-label="Cover">
        <HomeIcon size={15} />
        <span>Cover</span>
      </button>
      {/* There is no table of contents: the dashboard lists every chapter. */}
      <button
        className="journal-action"
        onClick={
          onDashboard ??
          (nav ? () => nav.turnTo("overview", "backward") : onContents)
        }
        type="button"
        aria-label="Dashboard"
      >
        <LayoutDashboard size={15} />
        <span>Dashboard</span>
      </button>
      {chapterIndex >= 0 && (
        <>
          <button
            className="journal-action journal-action-prev"
            type="button"
            disabled={!previousView}
            onClick={() => previousView && nav?.turnTo(previousView, "backward")}
            aria-label="Previous chapter"
          >
            <ArrowLeft size={14} />
          </button>
          <span className="journal-action-chapter">
            {chapterIndex + 1} / {chapterViews.length}
          </span>
          <button
            className="journal-action journal-action-next"
            type="button"
            disabled={!nextView}
            onClick={() => nextView && nav?.turnTo(nextView)}
            aria-label="Next chapter"
          >
            <ArrowRight size={14} />
          </button>
        </>
      )}
      {merged && nav && (
        <div className="merged-tabs" role="tablist" aria-label={merged.label}>
          {merged.tabs.map(tab => (
            <button
              key={tab.view}
              type="button"
              role="tab"
              aria-selected={tab.view === nav.view}
              className={cn("merged-tab", tab.view === nav.view && "is-active")}
              onClick={() => tab.view !== nav.view && nav.switchTo(tab.view)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
