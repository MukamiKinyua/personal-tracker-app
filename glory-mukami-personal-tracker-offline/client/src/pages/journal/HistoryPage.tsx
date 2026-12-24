// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { filterHistoryEntries, historyModuleTotals, readPersistedHistoryRecords } from "../../lib/historyTracker";
import { formatHistoryActivityMetric } from "../../lib/journalState";
import { type InsightActivity, JournalActions, type View } from "./shared";


export function HistoryPage({
  onContents,
  onCover,
  activity,
  ownerKey,
  privateMode,
  showSensitiveSummaries,
  onOpen,
}: {
  onContents: () => void;
  onCover: () => void;
  activity: InsightActivity[];
  ownerKey: string;
  privateMode: boolean;
  showSensitiveSummaries: boolean;
  onOpen: (view: View) => void;
}) {
  const recent = activity;
  const [savedRecords, setSavedRecords] = useState<
    ReturnType<typeof readPersistedHistoryRecords>
  >([]);
  const [historyQuery, setHistoryQuery] = useState("");
  const [moduleFilter, setModuleFilter] = useState("All");
  useEffect(() => {
    setSavedRecords(readPersistedHistoryRecords(window.localStorage, ownerKey));
  }, [ownerKey, recent.length]);
  // Every module that records activity has a page; an entry can always be
  // opened at its source, not only the ones read back from page storage.
  const moduleViews: Record<string, View | undefined> = {
    Productivity: "productivity",
    Habits: "habits",
    Learning: "learning",
    Reflections: "reflections",
    Wellbeing: "wellbeing",
    Sleep: "sleep",
    Nutrition: "nutrition",
    Portrait: "portraits",
    Tasks: "tasks",
    Assignments: "assignments",
    "Study Sessions": "studySessions",
    Goals: "goals",
    Time: "time",
    Finances: "finances",
    "Menstrual health": "cycle",
    Water: "water",
    Environment: "environment",
    Responsibilities: "responsibilities",
    Purchases: "purchases",
    "Personal growth": "personalGrowth",
    Documents: "documents",
    Security: "security",
  };
  const unifiedEntries = useMemo(
    () =>
      [
        ...recent.map(entry => ({
          ...entry,
          detail: formatHistoryActivityMetric(entry.module, entry.amount),
          view: moduleViews[entry.module],
        })),
        ...savedRecords,
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [recent, savedRecords]
  );
  function formatWhen(value: string) {
    // Most "saved-record" sources (Achievements, Hobbies, Career, …) only
    // ever stored a bare "YYYY-MM-DD", never a time. Parsing that plain
    // reads it as UTC midnight — a day early west of Greenwich — and
    // showing an hour/minute on it invents a time of day that never
    // happened. Anchor to local noon and drop the clock for those.
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = isDateOnly ? new Date(`${value}T12:00:00`) : new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString([], {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
      ...(isDateOnly ? {} : { hour: "numeric", minute: "2-digit" }),
    });
  }
  const visibleEntries = useMemo(() => {
    const sensitiveModules = new Set([
      "Wellbeing",
      "Sleep",
      "Menstrual health",
      "Finances",
      "Documents",
      "Security",
    ]);
    const shouldMask = privateMode || !showSensitiveSummaries;
    return unifiedEntries.map(entry =>
      shouldMask && sensitiveModules.has(entry.module)
        ? {
            ...entry,
            label: "Private entry",
            detail: "Hidden by privacy controls.",
          }
        : entry
    );
  }, [privateMode, showSensitiveSummaries, unifiedEntries]);
  const moduleOptions = useMemo(
    () => Array.from(new Set(visibleEntries.map(entry => entry.module))).sort(),
    [visibleEntries]
  );
  const filteredRecent = useMemo(
    () => filterHistoryEntries(visibleEntries, historyQuery, moduleFilter),
    [historyQuery, moduleFilter, visibleEntries]
  );
  const moduleTotals = useMemo(
    () => historyModuleTotals(visibleEntries),
    [visibleEntries]
  );
  function downloadHistoryCsv() {
    const escape = (value: string) =>
      /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    const rows = filteredRecent.map(entry =>
      [entry.createdAt, entry.module, entry.label, entry.detail]
        .map(value => escape(String(value ?? "")))
        .join(",")
    );
    const csv = ["saved_at,module,label,detail", ...rows].join("\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" })
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `history-${sleepDateInputValue(new Date())}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast(`${filteredRecent.length} record${filteredRecent.length === 1 ? "" : "s"} exported`);
  }
  const destinations: Array<{ label: string; note: string; view: View }> = [
    {
      label: "Fitness & Portraits",
      note: "movement pixels and recovery",
      view: "portraits",
    },
    {
      label: "Workout Studio",
      note: "guided movement completion",
      view: "workouts",
    },
    {
      label: "Assignments",
      note: "coursework and completed items",
      view: "assignments",
    },
    { label: "Tasks", note: "captured work and completions", view: "tasks" },
    {
      label: "Study sessions",
      note: "planned focus and reviews",
      view: "studySessions",
    },
    { label: "Learning", note: "dated practice sessions", view: "learning" },
    {
      label: "Reflections",
      note: "weekly & monthly entries",
      view: "reflections",
    },
    { label: "Habits", note: "gentle consistency", view: "habits" },
    {
      label: "Productivity",
      note: "focus-session history",
      view: "productivity",
    },
    { label: "Sleep", note: "rest history", view: "sleep" },
    { label: "Wellbeing", note: "private check-ins", view: "wellbeing" },
    { label: "Menstrual health", note: "private cycle history", view: "cycle" },
    { label: "Water", note: "hydration log", view: "water" },
    { label: "Nutrition", note: "meal and grocery entries", view: "nutrition" },
    {
      label: "Environment",
      note: "care completion history",
      view: "environment",
    },
    {
      label: "Responsibilities",
      note: "recurring follow-through",
      view: "responsibilities",
    },
    { label: "Purchases", note: "plans and review notes", view: "purchases" },
    {
      label: "Personal growth",
      note: "values and growth notes",
      view: "personalGrowth",
    },
  ];
  return (
    <section
      className="journal-spread history-spread glass-scope"
      aria-labelledby="history-title"
    >
      <div className="spread-page history-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">utilities · history</p>
        <h2 id="history-title">
          Look back
          <br />
          <em>with useful context.</em>
        </h2>
        <p className="page-intro">
          This durable ledger gathers tracked entries, reflections, completed
          work, and annual portrait progress. Each recorded workspace has its
          own detailed history below. Your activity is saved to your private
          journal and restores across reloads.
        </p>
      </div>
      <div className="spread-page history-page">
        <div className="history-filters" aria-label="History filters">
          <label>
            Search history
            <input
              value={historyQuery}
              onChange={event => setHistoryQuery(event.target.value)}
              placeholder="Module, action, or date"
            />
          </label>
          <label>
            Module
            <select
              value={moduleFilter}
              onChange={event =>
                setModuleFilter(
                  event.target.value as "All" | InsightActivity["module"]
                )
              }
            >
              <option>All</option>
              {moduleOptions.map(module => (
                <option key={module}>{module}</option>
              ))}
            </select>
          </label>
          {historyQuery || moduleFilter !== "All" ? (
            <button
              type="button"
              onClick={() => {
                setHistoryQuery("");
                setModuleFilter("All");
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
        <div
          className="history-module-summary"
          aria-label="Activity totals by module"
        >
          {moduleTotals.length ? (
            moduleTotals.map(([module, count]) => (
              <span key={module}>
                <b>{count}</b>
                {module}
              </span>
            ))
          ) : (
            <small>No activity totals yet.</small>
          )}
        </div>
        <div className="session-history">
          <div>
            <span>durable journal activity</span>
            <b>
              {filteredRecent.length} shown · {visibleEntries.length} total
              {filteredRecent.length > 0 && (
                <button
                  type="button"
                  className="history-export"
                  onClick={downloadHistoryCsv}
                >
                  Export shown as CSV
                </button>
              )}
            </b>
          </div>
          {visibleEntries.length === 0 ? (
            <small>
              Save a tracker record, complete a task or habit, fill a portrait
              mark, practise, focus, or reflect to see it appear in this
              journal.
            </small>
          ) : filteredRecent.length === 0 ? (
            <small>
              No durable activity matches these filters. Clear them to see the
              full ledger.
            </small>
          ) : (
            filteredRecent.map(entry => (
              <article key={entry.id}>
                <i aria-hidden="true">{entry.module.slice(0, 1)}</i>
                <p>
                  <b>{entry.module}</b>
                  <small>
                    {entry.label} · {entry.detail} ·{" "}
                    <time dateTime={entry.createdAt}>
                      {formatWhen(entry.createdAt)}
                    </time>
                  </small>
                  {entry.view ? (
                    <button
                      type="button"
                      onClick={() => onOpen(entry.view as View)}
                    >
                      Open source
                    </button>
                  ) : null}
                </p>
              </article>
            ))
          )}
        </div>
        <div className="history-destinations">
          <span>recorded workspaces</span>
          {destinations.map(destination => (
            <button
              key={destination.label}
              type="button"
              onClick={() => onOpen(destination.view)}
            >
              <p>
                <b>{destination.label}</b>
                <small>{destination.note}</small>
              </p>
              <ArrowRight size={14} />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
