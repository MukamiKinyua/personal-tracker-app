import type { ReactNode } from "react";
import { ArrowRight, BookOpen, Home as HomeIcon } from "lucide-react";
import type { JournalView } from "../lib/journalState";
import { greetingFor } from "../lib/core/today";
import { GoogleCalendarAgenda } from "./GoogleCalendarAgenda";
import "../overview.css";

/**
 * The page between the cover and the table of contents: every page of the
 * journal at a glance, grouped as the contents groups them and ordered within
 * each group from most to least urgent to open.
 */

type OverviewItem = { label: string; view: JournalView; note: string };
type OverviewGroup = { label: string; eyebrow: string; items: OverviewItem[] };

/** Most urgent first within each group — deadlines, then daily, then occasional. */
const urgencyOrder: Record<string, JournalView[]> = {
  Body: ["water", "sleep", "nutrition", "cycle", "workouts", "portraits"],
  Mind: ["habits", "wellbeing", "productivity", "digitalLife", "reflections"],
  Life: [
    "assignments", "exams", "tasks", "time", "internships", "documents",
    "responsibilities", "finances", "studySessions", "certifications", "family",
    "social", "courses", "projects", "purchases", "environment", "career", "cv",
    "portfolio", "experiences", "hobbies", "achievements", "personalGrowth",
  ],
  "Goals & Growth": ["goals", "visionBoard", "learning"],
  Utilities: [
    "privacy", "security", "notifications", "exportData", "integrations",
    "insights", "recommendations", "analytics", "history",
  ],
};

function orderByUrgency(groups: OverviewGroup[]): OverviewGroup[] {
  return groups.map(group => {
    const order = urgencyOrder[group.label] ?? [];
    const rank = (view: JournalView) => {
      const index = order.indexOf(view);
      return index === -1 ? order.length : index;
    };
    return {
      ...group,
      // The dashboard itself is not a destination from the dashboard.
      items: group.items
        .filter(item => item.view !== "overview")
        .sort((a, b) => rank(a.view) - rank(b.view)),
    };
  });
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z]+/g, "-");

export function OverviewDashboard({
  groups,
  displayName,
  today,
  onOpen,
  onContents,
  onCover,
}: {
  groups: OverviewGroup[];
  displayName?: string;
  /** The live "today" cards, rendered by the journal so they use its data. */
  today: ReactNode;
  onOpen: (view: JournalView) => void;
  onContents: () => void;
  onCover: () => void;
}) {
  const ordered = orderByUrgency(groups);
  const greeting = greetingFor(new Date().getHours());
  const date = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const jump = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <section className="overview-page" aria-labelledby="overview-title">
      <div className="overview-wallpaper" aria-hidden="true" />
      <div className="overview-overlay" aria-hidden="true" />

      <div className="overview-content">
        <div className="journal-actions overview-actions" aria-label="Journal navigation">
          <button className="journal-action" onClick={onCover} type="button">
            <HomeIcon size={15} />
            <span>Cover</span>
          </button>
          <button className="journal-action" onClick={onContents} type="button">
            <BookOpen size={15} />
            <span>Contents</span>
          </button>
        </div>

        <p className="overview-kicker">your journal · dashboard</p>
        <div className="overview-heading">
          <div>
            <h2 id="overview-title">
              {greeting}
              {displayName ? (
                <>
                  , <em>{displayName}</em>
                </>
              ) : null}
            </h2>
            <p>{date}</p>
          </div>
          <button type="button" className="overview-contents-button" onClick={onContents}>
            Table of contents <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>

        <nav className="overview-nav" aria-label="Jump to a group">
          <button type="button" onClick={() => jump("overview-today")}>Today</button>
          {ordered.map(group => (
            <button type="button" key={group.label} onClick={() => jump(`overview-${slug(group.label)}`)}>
              {group.label}
            </button>
          ))}
        </nav>

        <div className="overview-section-label" id="overview-today">
          <h3>Today <em>at a glance</em></h3>
        </div>
        <div className="overview-today">{today}</div>
        <GoogleCalendarAgenda />

        {ordered.map(group => (
          <div key={group.label}>
            <div className="overview-section-label" id={`overview-${slug(group.label)}`}>
              <h3>
                {group.label} <em>{group.eyebrow}</em>
              </h3>
              <span>
                {group.items.length} page{group.items.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="overview-grid">
              {group.items.map(item => (
                <button
                  type="button"
                  key={item.view}
                  className="overview-card"
                  onClick={() => onOpen(item.view)}
                >
                  <span className="overview-card-top">
                    <span className="overview-card-label">{item.label}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </span>
                  <span className="overview-card-note">{item.note}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
