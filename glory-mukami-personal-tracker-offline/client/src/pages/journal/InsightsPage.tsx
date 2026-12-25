// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { periodLabel } from "../../lib/financeTracker";
import { compareLocalActivitySources, filterAnalyticsActivityByPeriod, localActivitySummary, type AnalyticsPeriod } from "../../lib/analyticsTracker";
import { type InsightActivity, JournalActions, type View } from "./shared";


import { MonthlySummary, WeeklyReview } from "./ReviewExtras";
export function InsightsPage({
  onContents,
  onCover,
  activity,
  onOpenSource,
}: {
  onContents: () => void;
  onCover: () => void;
  activity: InsightActivity[];
  onOpenSource: (destination: View) => void;
}) {
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [muted, setMuted] = useState<Record<string, boolean>>({});
  const [period, setPeriod] = useState<AnalyticsPeriod>("7d");
  const [firstSource, setFirstSource] = useState("Productivity");
  const [secondSource, setSecondSource] = useState("Habits");
  useMongoJournalScope({
    scope: "insights",
    payload: { saved, muted, period, firstSource, secondSource },
    hydrate: payload => {
      if (payload.saved && typeof payload.saved === "object")
        setSaved(payload.saved as Record<string, boolean>);
      if (payload.muted && typeof payload.muted === "object")
        setMuted(payload.muted as Record<string, boolean>);
      if (
        payload.period === "today" ||
        payload.period === "7d" ||
        payload.period === "30d" ||
        payload.period === "all"
      )
        setPeriod(payload.period);
      if (typeof payload.firstSource === "string")
        setFirstSource(payload.firstSource);
      if (typeof payload.secondSource === "string")
        setSecondSource(payload.secondSource);
    },
  });
  const reviewActivity = filterAnalyticsActivityByPeriod(activity, period);
  const activitySummary = localActivitySummary(reviewActivity);
  const sourceOptions = Array.from(
    new Set([
      "Productivity",
      "Habits",
      "Learning",
      "Study Sessions",
      "Time",
      "Goals",
      "Finances",
      "Tasks",
      "Assignments",
      "Reflections",
      "Wellbeing",
      "Sleep",
      "Nutrition",
      "Portrait",
      ...activity.map(entry => entry.module),
    ])
  ).sort();
  const sourceComparison = compareLocalActivitySources(
    reviewActivity,
    firstSource,
    secondSource
  );
  const sourceDestinations: Record<string, View | undefined> = {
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
  };
  const evidenceLabel =
    reviewActivity.length >= 6
      ? "descriptive evidence"
      : reviewActivity.length >= 3
        ? "early evidence"
        : "too little for a pattern";
  const visibleDays = Array.from(
    new Set(
      reviewActivity.map(entry => {
        // recordedOn is a local calendar day; parsing it bare would read it
        // as UTC midnight and show the previous day west of Greenwich.
        const date = entry.recordedOn
          ? new Date(`${entry.recordedOn}T12:00:00`)
          : new Date(entry.createdAt);
        return Number.isNaN(date.getTime())
          ? entry.createdAt
          : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
      })
    )
  );
  const visibleDates =
    visibleDays.length === 0
      ? "no saved days"
      : visibleDays.length <= 4
        ? visibleDays.join(", ")
        : `${visibleDays.slice(0, 3).join(", ")} and ${visibleDays.length - 3} more day${visibleDays.length - 3 === 1 ? "" : "s"}`;
  const periodLabel: Record<AnalyticsPeriod, string> = {
    today: "Today",
    "7d": "Last 7 days",
    "30d": "Last 30 days",
    all: "All time",
  };
  const insights = reviewActivity.length
    ? [
        {
          id: "local-ledger",
          label: "Direct local summary",
          title: `${activitySummary.recordCount} saved action${activitySummary.recordCount === 1 ? "" : "s"} across ${activitySummary.moduleSummaries.length} journal area${activitySummary.moduleSummaries.length === 1 ? "" : "s"}`,
          source: `Source: ${activitySummary.recordCount} explicit saved entries on ${visibleDates}. This is a record summary, not a pattern or a judgement.`,
          evidence: "direct records",
          destination: undefined,
        },
        ...activitySummary.moduleSummaries.slice(0, 3).map(summary => ({
          id: `area-${summary.module}`,
          label: "Local record detail",
          title: `${summary.module} · ${summary.records} saved ${summary.records === 1 ? "record" : "records"}`,
          source: `Source: ${summary.total} ${summary.unit === "minutes" ? "recorded minutes" : summary.total === 1 ? "entry" : "entries"} in ${summary.module}. This describes what was saved; it does not explain why it happened or what to do next.`,
          evidence:
            summary.records >= 3 && reviewActivity.length >= 6
              ? "descriptive evidence"
              : "early evidence",
          destination: sourceDestinations[summary.module],
        })),
      ]
    : [
        {
          id: "insight-empty",
          label: "Data availability",
          title: "No local activity record yet",
          source:
            "Source: no saved actions in this period. Analytics and Insights intentionally leave this empty instead of assuming a pattern.",
          evidence: "not available",
          destination: undefined,
        },
      ];

  return (
    <section
      className="journal-spread insights-spread glass-scope"
      aria-labelledby="insights-title"
    >
      <div className="spread-page insights-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">utilities · insights</p>
        <h2 id="insights-title">
          Observe a pattern,
          <br />
          <em>keep your agency.</em>
        </h2>
        <p className="page-intro">
          An insight begins with the records you chose to save. Each card names
          its source, its evidence level, and what it cannot conclude.
        </p>
      </div>
      <div className="spread-page insights-page">
        <header className="insights-evidence-ledger">
          <div>
            <span>evidence ledger</span>
            <b>
              {activitySummary.recordCount} saved actions ·{" "}
              {activitySummary.moduleSummaries.length} areas
            </b>
          </div>
          <small>
            {reviewActivity.length >= 6
              ? "There is enough local activity to describe repeated records, but not to claim cause."
              : "A repeated pattern needs a longer, user-chosen local record. No causal claim is shown here."}
          </small>
        </header>
        <section
          className="insights-review-controls"
          aria-label="Insights review controls"
        >
          <div>
            <span>Review period</span>
            <small>{periodLabel[period]}</small>
          </div>
          <div>
            {(["today", "7d", "30d", "all"] as AnalyticsPeriod[]).map(
              option => (
                <button
                  key={option}
                  type="button"
                  className={cn(period === option && "active")}
                  onClick={() => setPeriod(option)}
                >
                  {option === "7d"
                    ? "7 days"
                    : option === "30d"
                      ? "30 days"
                      : option === "all"
                        ? "All time"
                        : "Today"}
                </button>
              )
            )}
          </div>
        </section>
        <section
          className="insights-comparison"
          aria-labelledby="insights-comparison-title"
        >
          <div className="insights-comparison-heading">
            <span id="insights-comparison-title">
              Choose a local count comparison
            </span>
            <small>compares saved record counts only</small>
          </div>
          <div className="insights-comparison-selects">
            <label>
              First source
              <select
                value={firstSource}
                onChange={event => setFirstSource(event.target.value)}
              >
                {sourceOptions.map(source => (
                  <option key={source}>{source}</option>
                ))}
              </select>
            </label>
            <label>
              Second source
              <select
                value={secondSource}
                onChange={event => setSecondSource(event.target.value)}
              >
                {sourceOptions.map(source => (
                  <option key={source}>{source}</option>
                ))}
              </select>
            </label>
          </div>
          {sourceComparison.evidence === "descriptive" ? (
            <p>
              <b>
                {sourceComparison.direction === "first"
                  ? firstSource
                  : sourceComparison.direction === "second"
                    ? secondSource
                    : "The two sources"}{" "}
                has{" "}
                {sourceComparison.direction === "similar"
                  ? "a similar"
                  : "a higher"}{" "}
                saved-record count.
              </b>
              <span>
                {firstSource}: {sourceComparison.firstCount} · {secondSource}:{" "}
                {sourceComparison.secondCount} in{" "}
                {periodLabel[period].toLowerCase()}. This is a count difference,
                not a relationship, effect, or recommendation.
              </span>
            </p>
          ) : (
            <p>
              <b>Not enough local coverage for this comparison.</b>
              <span>
                {firstSource}: {sourceComparison.firstCount} · {secondSource}:{" "}
                {sourceComparison.secondCount}. Choose two different sources and
                record at least three entries in each within this review period.
              </span>
            </p>
          )}
        </section>
        <div className="insight-list">
          {insights.map(insight =>
            muted[insight.id] ? null : (
              <article key={insight.id}>
                <span>{insight.label}</span>
                <b>{insight.title}</b>
                <small>{insight.source}</small>
                <em>Evidence: {insight.evidence}</em>
                <div>
                  <button
                    type="button"
                    className={cn(saved[insight.id] && "saved")}
                    onClick={() =>
                      setSaved(current => ({
                        ...current,
                        [insight.id]: !current[insight.id],
                      }))
                    }
                  >
                    {saved[insight.id] ? "Kept" : "Keep"}
                  </button>
                  {insight.destination ? (
                    <button
                      type="button"
                      onClick={() => onOpenSource(insight.destination!)}
                    >
                      Open source
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      setMuted(current => ({ ...current, [insight.id]: true }))
                    }
                  >
                    Mute
                  </button>
                </div>
              </article>
            )
          )}
        </div>
        <WeeklyReview />
        <MonthlySummary />
        <section className="insight-method-note">
          <b>How to read this page</b>
          <span>
            It can summarise or describe repeated local records. It does not
            infer health effects, productivity quality, security status, or a
            reason behind an observation. Evidence labels are counts, nothing
            more: “descriptive” needs at least 6 saved actions in the period
            (and 3 in an area for that area), “early” needs 3, and below 3
            nothing is claimed. A comparison needs 3 in each source.
          </span>
        </section>
        {Object.values(muted).some(Boolean) ? (
          <button
            className="restore-insights"
            type="button"
            onClick={() => setMuted({})}
          >
            Restore muted insights
          </button>
        ) : null}
      </div>
    </section>
  );
}
