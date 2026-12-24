// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { eligibleRecommendationSourceKeys } from "../../lib/recommendationTracker";
import { type InsightActivity, JournalActions, type View } from "./shared";


export function RecommendationsPage({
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
  const [enabled, setEnabled] = useState(true);
  const [state, setState] = useState<"shown" | "snoozed" | "dismissed">(
    "shown"
  );
  const [duration, setDuration] = useState("15 minutes");
  const [modules, setModules] = useState({
    productivity: true,
    habits: true,
    learning: false,
    study: false,
    goals: false,
    time: false,
  });
  const [showLessFrom, setShowLessFrom] = useState<Record<string, boolean>>({});
  const [snoozedUntil, setSnoozedUntil] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  useMongoJournalScope({
    scope: "recommendations",
    payload: { enabled, state, duration, modules, showLessFrom, snoozedUntil },
    hydrate: payload => {
      if (typeof payload.enabled === "boolean") setEnabled(payload.enabled);
      if (
        payload.state === "shown" ||
        payload.state === "snoozed" ||
        payload.state === "dismissed"
      )
        setState(payload.state);
      if (typeof payload.duration === "string") setDuration(payload.duration);
      if (payload.modules && typeof payload.modules === "object")
        setModules(payload.modules as typeof modules);
      if (payload.showLessFrom && typeof payload.showLessFrom === "object")
        setShowLessFrom(payload.showLessFrom as Record<string, boolean>);
      if (typeof payload.snoozedUntil === "number" || payload.snoozedUntil === null)
        setSnoozedUntil(payload.snoozedUntil as number | null);
    },
  });
  // "Not now" is a pause, not a dismissal: it comes back on its own.
  useEffect(() => {
    if (state !== "snoozed") return;
    if (snoozedUntil === null || snoozedUntil <= Date.now()) {
      setState("shown");
      setSnoozedUntil(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setState("shown");
      setSnoozedUntil(null);
    }, Math.min(snoozedUntil - Date.now(), 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [state, snoozedUntil]);
  const recommendationSources = [
    {
      key: "productivity",
      label: "Productivity",
      module: "Productivity",
      destination: "productivity" as View,
      title: `Try one ${duration.toLowerCase()} focus block when you are ready`,
      starter: "No recorded focus sessions yet.",
    },
    {
      key: "habits",
      label: "Habits",
      module: "Habits",
      destination: "habits" as View,
      title: "Choose one habit for its smallest version",
      starter: "No recorded habits yet.",
    },
    {
      key: "learning",
      label: "Learning",
      module: "Learning",
      destination: "learning" as View,
      title: "Give one skill a small practice moment",
      starter: "No saved practice session is available.",
    },
    {
      key: "study",
      label: "Study sessions",
      module: "Study Sessions",
      destination: "studySessions" as View,
      title: "Open one brief study session when ready",
      starter: "No completed study session is available.",
    },
    {
      key: "goals",
      label: "Goals",
      module: "Goals",
      destination: "goals" as View,
      title: "Name one smallest next action for a goal",
      starter: "No goal activity is available.",
    },
    {
      key: "time",
      label: "Time",
      module: "Time",
      destination: "time" as View,
      title: `Start a local ${duration.toLowerCase()} timer`,
      starter: "No completed timer is available.",
    },
  ] as const;
  const eligibleKeys = eligibleRecommendationSourceKeys(
    recommendationSources.map(source => source.key),
    modules,
    showLessFrom
  );
  const eligibleSources = recommendationSources.filter(source =>
    eligibleKeys.includes(source.key)
  );
  const primary = eligibleSources[0];
  const alternative = eligibleSources[1];
  const sourceCount = primary
    ? activity.filter(entry => entry.module === primary.module).length
    : 0;
  const rationale = primary
    ? sourceCount
      ? `${sourceCount} ${primary.label} ${sourceCount === 1 ? "record" : "records"} saved in your journal.`
      : primary.starter
    : "Choose at least one source to make a local optional prompt available.";
  const chooseFeedback = (message: string) => {
    setFeedback(message);
  };
  const showLess = () => {
    if (!primary) return;
    setShowLessFrom(current => ({ ...current, [primary.key]: true }));
    setFeedback(
      `Showing less from ${primary.label} until you restore it below.`
    );
    setState("shown");
  };
  return (
    <section
      className="journal-spread recommendations-spread glass-scope"
      aria-labelledby="recommendations-title"
    >
      <div className="spread-page recommendations-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">utilities · recommendations</p>
        <h2 id="recommendations-title">
          A next step,
          <br />
          <em>never an order.</em>
        </h2>
        <p className="page-intro">
          Recommendations are optional prompts informed only by the local
          sources you choose. You can adjust, pause, dismiss, show less from a
          source, or turn them off at any time.
        </p>
      </div>
      <div className="spread-page recommendations-page">
        <div className="recommendation-header">
          <div>
            <span>Optional recommendations</span>
            <small>saved with your journal</small>
          </div>
          <button
            type="button"
            className={cn(enabled && "on")}
            onClick={() => {
              setEnabled(current => !current);
              setState("shown");
            }}
          >
            {enabled ? "On" : "Off"}
          </button>
        </div>
        <section className="recommendation-source-panel">
          <div>
            <span>Included sources</span>
            <small>Only checked sources can make a prompt available.</small>
          </div>
          <div className="recommendation-module-pills">
            {recommendationSources.map(source => (
              <label key={source.key}>
                <input
                  type="checkbox"
                  disabled={!enabled}
                  checked={modules[source.key]}
                  onChange={() =>
                    setModules(current => ({
                      ...current,
                      [source.key]: !current[source.key],
                    }))
                  }
                />
                <span>{source.label}</span>
              </label>
            ))}
          </div>
          {Object.values(showLessFrom).some(Boolean) ? (
            <button
              type="button"
              className="restore-sources"
              onClick={() => {
                setShowLessFrom({});
                setFeedback(
                  "All selected sources are available again."
                );
              }}
            >
              Restore muted sources
            </button>
          ) : null}
        </section>
        {enabled && state === "shown" && primary ? (
          <>
            <article className="recommendation-card">
              <span>Optional next step · {primary.label}</span>
              <b>{primary.title}</b>
              <small>
                Why this appears: {rationale} This is an optional prompt, not an
                assessment or instruction.
              </small>
              {primary.key === "productivity" || primary.key === "time" ? (
                <label>
                  Adjust focus size
                  <select
                    value={duration}
                    onChange={event => setDuration(event.target.value)}
                  >
                    <option>10 minutes</option>
                    <option>15 minutes</option>
                    <option>25 minutes</option>
                  </select>
                </label>
              ) : null}
              <div className="recommendation-actions">
                <button
                  type="button"
                  className="recommendation-open"
                  onClick={() => onOpenSource(primary.destination)}
                >
                  Open {primary.label}
                  <ArrowRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    chooseFeedback(
                      `Marked helpful. ${primary.label} stays available.`
                    )
                  }
                >
                  Helpful
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setState("snoozed");
                    setSnoozedUntil(Date.now() + 24 * 60 * 60 * 1000);
                  }}
                >
                  Not now
                </button>
                <button type="button" onClick={showLess}>
                  Show less
                </button>
                <button type="button" onClick={() => setState("dismissed")}>
                  Dismiss
                </button>
              </div>
            </article>
            {alternative ? (
              <article className="recommendation-alternative">
                <span>One alternative · {alternative.label}</span>
                <b>{alternative.title}</b>
                <small>
                  {activity.filter(entry => entry.module === alternative.module)
                    .length
                    ? `${activity.filter(entry => entry.module === alternative.module).length} ${alternative.label} record${activity.filter(entry => entry.module === alternative.module).length === 1 ? "" : "s"} saved in your journal.`
                    : alternative.starter}
                </small>
                <button
                  type="button"
                  onClick={() => onOpenSource(alternative.destination)}
                >
                  Open alternative <ArrowRight size={13} />
                </button>
              </article>
            ) : null}
          </>
        ) : enabled && state === "shown" ? (
          <div className="recommendation-return">
            <b>No source is currently included.</b>
            <small>
              {Object.values(showLessFrom).some(Boolean)
                ? "Every ticked source is muted with “Show less”. Restore one below, or tick another."
                : "Choose one or more sources above. Recommendations never fill this space with a generic score or hidden data."}
            </small>
          </div>
        ) : enabled ? (
          <div className="recommendation-return">
            <b>
              {state === "snoozed"
                ? `Paused${snoozedUntil ? ` until ${new Date(snoozedUntil).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}`
                : "Recommendation dismissed"}
            </b>
            <small>
              {state === "snoozed"
                ? "It comes back on its own then, or sooner if you ask."
                : "It stays dismissed until you show it again."}
            </small>
            <button
              type="button"
              onClick={() => {
                setState("shown");
                setSnoozedUntil(null);
              }}
            >
              Show again
            </button>
          </div>
        ) : (
          <div className="recommendation-return">
            <b>Recommendations are off</b>
            <small>
              No optional next steps will appear until you switch them on.
            </small>
          </div>
        )}
        {feedback && enabled && state === "shown" ? (
          <p className="recommendation-feedback">{feedback}</p>
        ) : null}
        {Object.entries(showLessFrom).some(([, muted]) => muted) ? (
          <div className="recommendation-muted">
            <span>Showing less from</span>
            {recommendationSources
              .filter(source => showLessFrom[source.key])
              .map(source => (
                <button
                  type="button"
                  key={source.key}
                  onClick={() => {
                    setShowLessFrom(current => ({ ...current, [source.key]: false }));
                    setFeedback(`${source.label} restored.`);
                  }}
                  aria-label={`Restore ${source.label}`}
                >
                  {source.label} · restore
                </button>
              ))}
          </div>
        ) : null}
        <section className="recommendation-boundary">
          <b>How these prompts work</b>
          <span>
            They use only the sources you include and entries you explicitly
            saved in your journal. They do not inspect devices,
            accounts, health data, or background activity, and they do not
            predict what will work for you.
          </span>
        </section>
      </div>
    </section>
  );
}
