// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useState } from "react";
import { InsightsPanel } from "@/components/InsightsPanel";
import { ReviewPanel } from "@/components/ReviewPanel";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { periodLabel } from "../../lib/financeTracker";
import { activityCoverage, analyticsCsv, descriptiveActivityTrend, filterAnalyticsActivityByPeriod, localActivitySummary, localPixelSummary, periodDays, type AnalyticsPeriod } from "../../lib/analyticsTracker";
import { type InsightActivity, JournalActions, PixelsTrackerContext, type View } from "./shared";


export function AnalyticsPage({
  activity,
  onContents,
  onCover,
  onOpenSource,
}: {
  activity: InsightActivity[];
  onContents: () => void;
  onCover: () => void;
  onOpenSource: (destination: View) => void;
}) {
  const pixelStore = useContext(PixelsTrackerContext);
  const [period, setPeriod] = useState<AnalyticsPeriod>("7d");
  useMongoJournalScope({
    scope: "analytics",
    payload: { period },
    hydrate: payload => {
      if (
        payload.period === "today" ||
        payload.period === "7d" ||
        payload.period === "30d" ||
        payload.period === "all"
      )
        setPeriod(payload.period);
    },
  });
  const [areaFilter, setAreaFilter] = useState<string>("all");
  const periodActivity = filterAnalyticsActivityByPeriod(activity, period);
  const areasInPeriod = Array.from(
    new Set(periodActivity.map(record => record.module))
  ).sort();
  const filteredActivity =
    areaFilter === "all"
      ? periodActivity
      : periodActivity.filter(record => record.module === areaFilter);
  const activitySummary = localActivitySummary(filteredActivity);
  const pixelsSummary = localPixelSummary(pixelStore?.records ?? {});
  const comparisonWindow = periodDays(period) ?? 7;
  const trend = descriptiveActivityTrend(
    areaFilter === "all"
      ? activity
      : activity.filter(record => record.module === areaFilter),
    new Date(),
    comparisonWindow
  );
  const coverage = activityCoverage(filteredActivity, period);
  const periodLabel: Record<AnalyticsPeriod, string> = {
    today: "Today",
    "7d": "Last 7 days",
    "30d": "Last 30 days",
    all: "All time",
  };
  const windowLabel =
    comparisonWindow === 1
      ? "day"
      : comparisonWindow === 7
        ? "7 days"
        : "30 days";
  function formatSavedAt(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString([], {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  function downloadCsv() {
    const csv = analyticsCsv(filteredActivity);
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" })
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `analytics-${period}${areaFilter === "all" ? "" : `-${areaFilter.toLowerCase().replace(/\s+/g, "-")}`}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast(`${filteredActivity.length} record${filteredActivity.length === 1 ? "" : "s"} exported`);
  }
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
  const isTimedModule = (module: string) =>
    ["Productivity", "Learning", "Study Sessions", "Time"].includes(module);

  return (
    <section
      className="journal-spread analytics-spread glass-scope"
      aria-labelledby="analytics-title"
    >
      <div className="spread-page analytics-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">utilities · analytics</p>
        <h2 id="analytics-title">
          Read what you
          <br />
          <em>actually recorded.</em>
        </h2>
        <p className="page-intro">
          A private reading room for the local actions you explicitly save.
          Review windows, sources, and low-data limits stay visible so a count
          never pretends to be more than it is.
        </p>
      </div>
      <div className="spread-page analytics-page">
        <InsightsPanel />
        <ReviewPanel />
        <header className="analytics-page-heading">
          <span>your local record</span>
          <b>Quiet facts, kept in context</b>
          <small>
            This page reads the actions you explicitly saved in connected
            workspaces and the shared annual Pixels marks. It does not inspect
            accounts, devices, or any external service.
          </small>
          <small className="analytics-method">
            Counts update the moment you save — nothing is batched or
            scheduled. Periods are whole calendar days on your device’s clock;
            “Last 7 days” includes today. Each saved action counts once, on
            the day it was recorded for.
          </small>
        </header>
        <section
          className="analytics-periods"
          aria-label="Analytics review period"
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
        {areasInPeriod.length > 1 && (
          <section className="analytics-area-filter" aria-label="Filter by area">
            <span>Area</span>
            <div>
              <button
                type="button"
                className={cn(areaFilter === "all" && "active")}
                aria-pressed={areaFilter === "all"}
                onClick={() => setAreaFilter("all")}
              >
                All
              </button>
              {areasInPeriod.map(area => (
                <button
                  type="button"
                  key={area}
                  className={cn(areaFilter === area && "active")}
                  aria-pressed={areaFilter === area}
                  onClick={() => setAreaFilter(area)}
                >
                  {area}
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="analytics-ledger" aria-label="Local analytics overview">
          <article>
            <span>recorded moments</span>
            <b>
              {activitySummary.recordCount === 0
                ? "—"
                : activitySummary.recordCount}
            </b>
            <small>
              {activitySummary.recordCount === 0
                ? `nothing saved ${periodLabel[period].toLowerCase()} — not a zero, an absence`
                : `${periodLabel[period].toLowerCase()} · saved actions`}
            </small>
          </article>
          <article>
            <span>days with a record</span>
            <b>
              {coverage
                ? `${coverage.daysWithRecords} / ${coverage.daysInPeriod}`
                : "—"}
            </b>
            <small>
              {coverage
                ? coverage.daysWithRecords === coverage.daysInPeriod
                  ? "every day in the period has something saved"
                  : `${coverage.daysInPeriod - coverage.daysWithRecords} day${coverage.daysInPeriod - coverage.daysWithRecords === 1 ? "" : "s"} with nothing written down — unknown, not empty`
                : "not counted for all time"}
            </small>
          </article>
          <article>
            <span>timed practice</span>
            <b>
              {activitySummary.trackedMinutes === 0
                ? "—"
                : activitySummary.trackedMinutes}
            </b>
            <small>
              minutes from linked focus, study, learning, and time logs
            </small>
          </article>
          <article>
            <span>year marks</span>
            <b>{pixelsSummary.markedDays}</b>
            <small>
              all recorded annual marks · {pixelsSummary.activeTrackers} active{" "}
              {pixelsSummary.activeTrackers === 1 ? "tracker" : "trackers"}
            </small>
          </article>
        </div>
        <section
          className="analytics-trend"
          aria-labelledby="analytics-comparison"
        >
          <div className="analytics-section-heading">
            <span id="analytics-comparison">
              {period === "all"
                ? "7-day record comparison"
                : `${windowLabel} vs the ${windowLabel} before`}
            </span>
            <small>
              descriptive count only
              {areaFilter !== "all" ? ` · ${areaFilter}` : ""}
            </small>
          </div>
          {trend.evidence === "descriptive" ? (
            <p>
              <b>
                {trend.direction === "more"
                  ? "More"
                  : trend.direction === "fewer"
                    ? "Fewer"
                    : "A similar number of"}{" "}
                saved actions
              </b>
              <span>
                {trend.currentCount} in the most recent {windowLabel} compared
                with {trend.previousCount} in the {windowLabel} before that
                {trend.previousCount > 0
                  ? ` (${trend.currentCount > trend.previousCount ? "+" : ""}${trend.currentCount - trend.previousCount})`
                  : ""}
                . This does not explain why the count changed.
              </span>
            </p>
          ) : (
            <p>
              <b>Not enough history for a comparison.</b>
              <span>
                {trend.currentCount} recent and {trend.previousCount}{" "}
                prior-period records are available. A descriptive comparison
                needs at least three in each {windowLabel} window.
              </span>
            </p>
          )}
        </section>
        <section
          className="analytics-section"
          aria-labelledby="analytics-by-module"
        >
          <div className="analytics-section-heading">
            <span id="analytics-by-module">by journal area</span>
            <small>open a source to review its local record</small>
          </div>
          {activitySummary.moduleSummaries.length ? (
            <div className="analytics-module-list">
              {activitySummary.moduleSummaries.map(summary => {
                const destination =
                  sourceDestinations[
                    summary.module as InsightActivity["module"]
                  ];
                return (
                  <article key={summary.module}>
                    <div>
                      <b>{summary.module}</b>
                      <small>
                        {summary.records}{" "}
                        {summary.records === 1 ? "record" : "records"}
                      </small>
                    </div>
                    <strong>
                      {summary.total}{" "}
                      {summary.unit === "minutes"
                        ? "min"
                        : summary.total === 1
                          ? "entry"
                          : "entries"}
                    </strong>
                    {destination ? (
                      <button
                        type="button"
                        onClick={() => onOpenSource(destination)}
                      >
                        Open
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="analytics-empty">
              <b>No saved actions in this review period.</b>
              <small>
                Choose another period, or finish a linked local action to begin
                this record. Analytics never fills a gap with assumed activity.
              </small>
            </div>
          )}
        </section>
        <section
          className="analytics-section analytics-source-ledger"
          aria-labelledby="analytics-sources"
        >
          <div className="analytics-section-heading">
            <span id="analytics-sources">connected sources</span>
            <small>what this page can and cannot read</small>
          </div>
          <article>
            <b>Connected saved actions</b>
            <small>
              Productivity, Habits, Learning, Reflections, Wellbeing, Sleep,
              Nutrition, Portraits, Tasks, Assignments, Study Sessions, Goals,
              Time, and Finances contribute only when an action is explicitly
              saved.
            </small>
          </article>
          <article>
            <b>Connected annual marks</b>
            <small>
              Movement, mood, water, nourishment, sleep, habit, focus, and
              learning Pixels are counted as an all-time annual record.
            </small>
          </article>
          <article className="is-unavailable">
            <b>Not connected to Analytics yet</b>
            <small>
              Documents, Security, Digital Life, Courses, Exams, Period & Cycle,
              and other private workspaces remain outside this reading room
              until a future local source is deliberately added.
            </small>
          </article>
        </section>
        <section
          className="analytics-section"
          aria-labelledby="analytics-recent"
        >
          <div className="analytics-section-heading">
            <span id="analytics-recent">recent local activity</span>
            <small>
              latest three in this review period ·{" "}
              <button
                type="button"
                className="analytics-export"
                onClick={downloadCsv}
                disabled={filteredActivity.length === 0}
              >
                export {filteredActivity.length} as CSV
              </button>
            </small>
          </div>
          {activitySummary.recent.length ? (
            <div className="analytics-recent-list">
              {activitySummary.recent.map(record => {
                const destination = sourceDestinations[record.module];
                return (
                  <article key={record.id}>
                    <i aria-hidden="true">{record.module.slice(0, 1)}</i>
                    <div>
                      <b>{record.label}</b>
                      <small>
                        {record.module} ·{" "}
                        <time dateTime={record.createdAt}>
                          {formatSavedAt(record.createdAt)}
                        </time>
                      </small>
                    </div>
                    <strong>
                      {isTimedModule(record.module)
                        ? `${record.amount} min`
                        : `${record.amount} ${record.amount === 1 ? "entry" : "entries"}`}
                    </strong>
                    {destination ? (
                      <button
                        type="button"
                        onClick={() => onOpenSource(destination)}
                      >
                        Open
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="analytics-empty compact">
              <b>Nothing saved in this review period.</b>
              <small>
                Your record will appear after you explicitly save an activity in
                a connected workspace.
              </small>
            </div>
          )}
        </section>
        <p className="analytics-boundary">
          These are descriptive local counts, not an assessment of you.
          Analytics offers no score, automated recommendation, causal
          explanation, health conclusion, productivity judgement, or security
          claim.
        </p>
      </div>
    </section>
  );
}
