// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { digitalSummary, type DigitalEntry } from "../../lib/digitalTracker";
import { JournalActions } from "./shared";


import { DigitalWeekChart } from "./DigitalExtras";
import { ScreenTimeCard } from "@/components/ScreenTimeCard";

export function DigitalLifePage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  const [goal, setGoal] = useState(120);
  const [boundary, setBoundary] = useState(true);
  const [boundaryTime, setBoundaryTime] = useState("21:30");
  const [boundaryEnd, setBoundaryEnd] = useState("06:30");
  const [boundarySkippedOn, setBoundarySkippedOn] = useState<string | null>(
    null
  );
  const [entries, setEntries] = useState<DigitalEntry[]>([]);
  const [lastEntries, setLastEntries] = useState<DigitalEntry[] | null>(null);
  const [draft, setDraft] = useState({
    minutes: "30",
    category: "Study",
    purpose: "Intentional",
    note: "",
    app: "",
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const minutesRef = useRef<HTMLInputElement>(null);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(interval);
  }, []);
  useMongoJournalScope({
    scope: "digital-life",
    payload: {
      goal,
      boundary,
      boundaryTime,
      boundaryEnd,
      boundarySkippedOn,
      entries,
    },
    hydrate: payload => {
      if (typeof payload.goal === "number") setGoal(payload.goal);
      if (typeof payload.boundary === "boolean") setBoundary(payload.boundary);
      if (typeof payload.boundaryTime === "string")
        setBoundaryTime(payload.boundaryTime);
      if (typeof payload.boundaryEnd === "string")
        setBoundaryEnd(payload.boundaryEnd);
      if (
        typeof payload.boundarySkippedOn === "string" ||
        payload.boundarySkippedOn === null
      )
        setBoundarySkippedOn(payload.boundarySkippedOn as string | null);
      if (Array.isArray(payload.entries))
        setEntries(payload.entries as DigitalEntry[]);
    },
  });
  const today = sleepDateInputValue(new Date());
  const summary = digitalSummary(entries, today);
  const progress = Math.min(
    100,
    Math.round((summary.todayMinutes / goal) * 100)
  );

  // The boundary is a window in local device time that may cross midnight
  // (21:30 → 06:30). "Tonight" is keyed by the date the window starts.
  const boundaryStatus = (() => {
    const now = new Date(clock);
    const toMinutes = (value: string) => {
      const [h, m] = value.split(":").map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    const start = toMinutes(boundaryTime);
    const end = toMinutes(boundaryEnd);
    const current = now.getHours() * 60 + now.getMinutes();
    const crossesMidnight = end <= start;
    const inside = crossesMidnight
      ? current >= start || current < end
      : current >= start && current < end;
    const windowDate = new Date(now);
    if (inside && crossesMidnight && current < end)
      windowDate.setDate(windowDate.getDate() - 1);
    const windowKey = sleepDateInputValue(windowDate);
    const skippedTonight = boundarySkippedOn === windowKey;
    const minutesUntil = inside
      ? 0
      : ((start - current + 24 * 60) % (24 * 60));
    const minutesIn = inside ? (current - start + 24 * 60) % (24 * 60) : 0;
    return { inside, skippedTonight, windowKey, minutesUntil, minutesIn };
  })();
  function formatHm(total: number) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h > 0 ? `${h} h ${m} min` : `${m} min`;
  }

  function resetDraft() {
    setDraft({
      minutes: "30",
      category: "Study",
      purpose: "Intentional",
      note: "",
      app: "",
    });
    setEditingId(null);
  }
  function saveEntry(event: React.FormEvent) {
    event.preventDefault();
    const minutes = Number(draft.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    const existing = editingId
      ? entries.find(item => item.id === editingId)
      : undefined;
    const entry: DigitalEntry = {
      id: editingId || `${Date.now()}-digital`,
      // An edit keeps the entry on its own day; it doesn't move it to today.
      date: existing?.date ?? today,
      minutes,
      category: draft.category,
      purpose: draft.purpose,
      note: draft.note.trim(),
      ...(draft.app.trim() ? { app: draft.app.trim() } : {}),
    };
    setEntries(current =>
      editingId
        ? current.map(item => (item.id === editingId ? entry : item))
        : [entry, ...current]
    );
    toast(
      editingId
        ? "Entry updated"
        : `${minutes} min of ${draft.category.toLowerCase()} saved`
    );
    resetDraft();
  }
  function removeEntry(entry: DigitalEntry) {
    setLastEntries(entries);
    setEntries(current => current.filter(item => item.id !== entry.id));
    toast(`Removed ${entry.minutes} min of ${entry.category.toLowerCase()}`);
  }
  function beginEdit(entry: DigitalEntry) {
    setDraft({
      minutes: String(entry.minutes),
      category: entry.category,
      purpose: entry.purpose,
      note: entry.note,
      app: entry.app ?? "",
    });
    setEditingId(entry.id);
  }
  return (
    <section
      className="journal-spread digital-life-spread glass-scope"
      aria-labelledby="digital-life-title"
    >
      <div className="spread-page digital-life-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">mind · digital life</p>
        <h2 id="digital-life-title">
          Use your attention
          <br />
          <em>on purpose.</em>
        </h2>
        <p className="page-intro">
          A private screen-time check-in that makes space for boundaries, focus,
          and the parts of life that do not live behind a screen.
        </p>
        <button
          type="button"
          className="ink-button"
          onClick={() => {
            resetDraft();
            minutesRef.current?.scrollIntoView({
              block: "center",
              behavior: "smooth",
            });
            minutesRef.current?.focus();
          }}
        >
          <Plus size={15} /> Log screen time
        </button>
      </div>
      <div className="spread-page digital-life-page">
        <section className="digital-today">
          <div>
            <span>Today’s digital time</span>
            <b>
              {summary.todayMinutes} <small>of {goal} min</small>
            </b>
            <strong>
              {summary.todayMinutes > goal
                ? `${summary.todayMinutes - goal} min above the chosen goal`
                : `${goal - summary.todayMinutes} min remaining within the chosen goal`}
            </strong>
          </div>
          <i>
            <span style={{ width: `${progress}%` }} />
          </i>
          <label>
            Daily goal <b>{goal} min</b>
            <input
              type="range"
              min="30"
              max="360"
              step="15"
              value={goal}
              onChange={event => setGoal(Number(event.target.value))}
            />
          </label>
        </section>
        <section className="digital-entry">
          <div className="digital-section-heading">
            <div>
              <span>Log time with context</span>
              <b>Entered by hand</b>
            </div>
            <small>
              Record what the time was for, not just the number. Today’s total
              is the sum of what you log here.
            </small>
          </div>
          <form onSubmit={saveEntry}>
            <div className="digital-quick-times">
              {[15, 30, 60].map(value => (
                <button
                  type="button"
                  key={value}
                  className={cn(draft.minutes === String(value) && "active")}
                  onClick={() =>
                    setDraft(current => ({
                      ...current,
                      minutes: String(value),
                    }))
                  }
                >
                  {value} min
                </button>
              ))}
            </div>
            <label>
              Minutes
              <input
                ref={minutesRef}
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={draft.minutes}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    minutes: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Category
              <select
                value={draft.category}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    category: event.target.value,
                  }))
                }
              >
                <option>Study</option>
                <option>Social</option>
                <option>Entertainment</option>
                <option>Communication</option>
                <option>Creative</option>
                <option>Other</option>
              </select>
            </label>
            <label>
              Purpose
              <select
                value={draft.purpose}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    purpose: event.target.value,
                  }))
                }
              >
                <option>Intentional</option>
                <option>Connection</option>
                <option>Rest</option>
                <option>Necessary</option>
                <option>Unplanned</option>
              </select>
            </label>
            <label>
              App or site
              <input
                value={draft.app}
                placeholder="Optional, e.g. YouTube"
                onChange={event =>
                  setDraft(current => ({ ...current, app: event.target.value }))
                }
              />
            </label>
            <label className="digital-entry-note">
              A little context{" "}
              <input
                value={draft.note}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    note: event.target.value,
                  }))
                }
                placeholder="Optional note"
              />
            </label>
            <button type="submit">
              {editingId ? "Update entry" : "Save time"}
            </button>
            {editingId ? (
              <button
                type="button"
                className="digital-cancel"
                onClick={resetDraft}
              >
                Cancel
              </button>
            ) : null}
          </form>
        </section>
        <section
          className={cn(
            "digital-boundary",
            boundary &&
              boundaryStatus.inside &&
              !boundaryStatus.skippedTonight &&
              "is-inside"
          )}
          aria-labelledby="digital-boundary-title"
        >
          <label>
            <input
              type="checkbox"
              checked={boundary}
              onChange={event => setBoundary(event.target.checked)}
            />
            <span>
              <b id="digital-boundary-title">Evening boundary</b>
              <small>
                A line you draw for yourself. This page only tells you where you
                stand against it — it never blocks or locks anything.
              </small>
            </span>
          </label>
          <div className="digital-boundary-times">
            <label>
              From
              <input
                type="time"
                value={boundaryTime}
                onChange={event => setBoundaryTime(event.target.value)}
                disabled={!boundary}
              />
            </label>
            <label>
              Until
              <input
                type="time"
                value={boundaryEnd}
                onChange={event => setBoundaryEnd(event.target.value)}
                disabled={!boundary}
              />
            </label>
          </div>
          <p className="digital-boundary-status" aria-live="polite">
            {!boundary
              ? "Off. Nothing is watched or shown."
              : boundaryStatus.skippedTonight
                ? `Skipped tonight — back on tomorrow at ${boundaryTime}.`
                : boundaryStatus.inside
                  ? `Inside your boundary · ${formatHm(boundaryStatus.minutesIn)} past ${boundaryTime}.`
                  : `${formatHm(boundaryStatus.minutesUntil)} until your ${boundaryTime} boundary.`}
          </p>
          {boundary && (
            <small className="digital-boundary-fine">
              Times are your device’s local clock; a window that ends before it
              starts runs overnight.
              {boundaryStatus.inside && !boundaryStatus.skippedTonight ? (
                <>
                  {" "}
                  <button
                    type="button"
                    className="digital-inline-link"
                    onClick={() => {
                      setBoundarySkippedOn(boundaryStatus.windowKey);
                      toast("Boundary skipped for tonight only");
                    }}
                  >
                    Skip tonight
                  </button>{" "}
                  if this evening is an exception — it comes back tomorrow on
                  its own.
                </>
              ) : boundaryStatus.skippedTonight ? (
                <>
                  {" "}
                  <button
                    type="button"
                    className="digital-inline-link"
                    onClick={() => setBoundarySkippedOn(null)}
                  >
                    Un-skip
                  </button>
                </>
              ) : null}
            </small>
          )}
        </section>
        <DigitalWeekChart entries={entries} goal={goal} />
        <ScreenTimeCard goalMinutes={goal} />
        <section className="digital-week">
          <div>
            <span>Last 7 days, factually</span>
            <b>{summary.weekMinutes} min logged</b>
          </div>
          {summary.topCategory ? (
            <p>
              <strong>{summary.topCategory}</strong> is the largest logged
              category in this seven-day view.
            </p>
          ) : (
            <p>
              Add a few local entries to see a simple category pattern here.
            </p>
          )}
        </section>
        <section className="digital-history">
          <div>
            <span>Recent digital activity</span>
            <b>{entries.length} saved</b>
            {lastEntries && (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEntries(lastEntries);
                  setLastEntries(null);
                }}
              >
                Undo remove
              </button>
            )}
          </div>
          {entries.length === 0 ? (
            <small>Your entries will appear here.</small>
          ) : (
            entries.slice(0, 5).map(entry => (
              <article
                key={entry.id}
                className={cn(editingId === entry.id && "is-editing")}
              >
                <div>
                  <b>
                    {entry.minutes} min · {entry.category} · {entry.purpose}
                    {entry.app ? ` · ${entry.app}` : ""}
                  </b>
                  <small>
                    {entry.date === today ? "Today" : entry.date}
                    {entry.note ? ` · ${entry.note}` : ""}
                  </small>
                </div>
                <div>
                  <button type="button" onClick={() => beginEdit(entry)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => removeEntry(entry)}
                    aria-label={`Remove ${entry.minutes} minutes of ${entry.category} on ${entry.date}`}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      </div>
    </section>
  );
}
