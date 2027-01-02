// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { addCycleContextTag, toggleCycleContextTag } from "../../lib/cycleContext";
import { estimateCycle } from "../../lib/journalState";
import { JournalActions } from "./shared";
import { useExtraScope } from "../../hooks/useExtraScope";
import "../../page-additions.css";


export function CyclePage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type CycleEntry = {
    id: string;
    start: string;
    end: string;
    flow: string;
    symptoms: string;
  };
  type CycleContextEntry = {
    id: string;
    date: string;
    symptoms: string[];
    tags: string[];
    note: string;
  };
  const [entries, setEntries] = useState<CycleEntry[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const [draft, setDraft] = useState({
    start: "",
    end: "",
    flow: "Moderate",
    symptoms: "",
  });
  const [contextDate, setContextDate] = useState(() =>
    sleepDateInputValue(new Date())
  );
  const [contextSymptoms, setContextSymptoms] = useState<string[]>([]);
  const [contextTags, setContextTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState("");
  const [contextNote, setContextNote] = useState("");
  const [contextEntries, setContextEntries] = useState<CycleContextEntry[]>([]);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const auth = useAuth();
  useMongoJournalScope({
    scope: "cycle",
    payload: { entries, contextEntries },
    hydrate: payload => {
      if (Array.isArray(payload.entries))
        setEntries(payload.entries as CycleEntry[]);
      if (Array.isArray(payload.contextEntries))
        setContextEntries(payload.contextEntries as CycleContextEntry[]);
    },
  });
  function removeEntry(id: string) {
    setEntries(current => current.filter(entry => entry.id !== id));
    toast("Cycle entry deleted");
  }
  function removeContext(id: string) {
    setContextEntries(current => current.filter(entry => entry.id !== id));
    toast("Daily context deleted");
  }
  function deleteAll() {
    setEntries([]);
    setContextEntries([]);
    setConfirmDeleteAll(false);
    toast("All cycle data deleted from this journal");
  }
  function downloadCycleData() {
    const payload = {
      exportedAt: new Date().toISOString(),
      cycles: entries,
      dailyContext: contextEntries,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cycle-tracker-export.json";
    anchor.click();
    URL.revokeObjectURL(url);
    toast("Cycle data downloaded");
  }
  const symptomOptions = [
    "Cramps",
    "Tenderness",
    "Low energy",
    "Headache",
    "Bloating",
  ];
  function saveEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.start) return;
    setEntries(current => [{ id: `${Date.now()}`, ...draft }, ...current]);
    setDraft({ start: "", end: "", flow: "Moderate", symptoms: "" });
    setLogOpen(false);
  }
  function saveContext() {
    if (!contextSymptoms.length && !contextTags.length && !contextNote.trim())
      return;
    setContextEntries(current => [
      {
        id: `${Date.now()}`,
        date: contextDate,
        symptoms: contextSymptoms,
        tags: contextTags,
        note: contextNote.trim(),
      },
      ...current,
    ]);
    setContextSymptoms([]);
    setContextTags([]);
    setCustomTag("");
    setContextNote("");
  }
  const estimate = estimateCycle(entries);
  // Added: a monthly symptom pattern and an opt-in heads-up.
  const [extras, setExtras] = useExtraScope<{ headsUp: boolean; daysBefore: number }>("cycle-extras", { headsUp: false, daysBefore: 3 });
  const daysUntilNext = estimate?.estimatedNextPeriod
    ? Math.round((new Date(`${estimate.estimatedNextPeriod}T12:00:00`).getTime() - new Date(`${sleepDateInputValue(new Date())}T12:00:00`).getTime()) / 86_400_000)
    : null;
  const patternMonths = Array.from({ length: 3 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const inMonth = contextEntries.filter(entry => entry.date.startsWith(key));
    const counts = symptomOptions.map(symptom => ({ symptom, count: inMonth.filter(entry => entry.symptoms.includes(symptom)).length }));
    return { label: d.toLocaleDateString([], { month: "long" }), counts, days: inMonth.length };
  });
  return (
    <section
      className="journal-spread cycle-spread glass-scope"
      aria-labelledby="cycle-title"
    >
      <div className="spread-page cycle-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">body · period &amp; cycle tracker</p>
        <h2 id="cycle-title">
          In rhythm with
          <br />
          <em>yourself.</em>
        </h2>
        <p className="page-intro">
          A private, gentle view of your cycle—shown as an estimate based on
          your recent entries. Regular, irregular, long, short, or paused: this
          page keeps whatever pattern you have, and only ever averages what you
          log.
        </p>
        <button
          type="button"
          className="ink-button cycle-log-button"
          onClick={() => setLogOpen(current => !current)}
          aria-expanded={logOpen}
        >
          <Plus size={15} /> Log cycle entry
        </button>
      </div>
      <div className="spread-page cycle-ring-page">
        <div className="cycle-ring">
          <div className="cycle-ring-inner">
            <span>today</span>
            <b>{estimate?.phase || "Cycle estimate"}</b>
            <small>estimated phase</small>
          </div>
        </div>
        <div className="cycle-facts">
          <span>
            <b>Day {estimate?.cycleDay || "—"}</b> of your current cycle
          </span>
          <span>
            <b>{estimate?.estimatedNextPeriod || "—"}</b> estimated next period
          </span>
          <span>
            <b>{entries.length}</b> private recorded cycles
          </span>
        </div>
        <p className="estimate-note">
          {estimate
            ? `${estimate.wording} It assumes about ${estimate.averageCycle} days between starts${
                estimate.cyclesUsed > 0
                  ? `, averaged from ${estimate.cyclesUsed} recorded ${estimate.cyclesUsed === 1 ? "interval" : "intervals"}`
                  : " until a second start is logged"
              }. Bodies don’t run on schedules — treat it as a guess, not a rule.`
            : "Add a period entry to begin your private estimate."}
        </p>
        <section className="cycle-daily-context">
          <div className="cycle-context-heading">
            <span>Daily context</span>
            <b>Private · optional</b>
          </div>
          <label className="cycle-context-date">
            Date
            <input
              type="date"
              value={contextDate}
              onChange={event => setContextDate(event.target.value)}
            />
          </label>
          <div className="cycle-context-choice">
            <span>What showed up?</span>
            <div>
              {symptomOptions.map(symptom => (
                <button
                  type="button"
                  key={symptom}
                  className={cn(contextSymptoms.includes(symptom) && "active")}
                  onClick={() =>
                    setContextSymptoms(current =>
                      toggleCycleContextTag(current, symptom)
                    )
                  }
                >
                  {symptom}
                </button>
              ))}
            </div>
          </div>
          <div className="cycle-context-choice">
            <span>Personal tags</span>
            <div>
              {contextTags.map(tag => (
                <button
                  type="button"
                  key={tag}
                  className="active"
                  onClick={() =>
                    setContextTags(current =>
                      toggleCycleContextTag(current, tag)
                    )
                  }
                >
                  {tag} ×
                </button>
              ))}
            </div>
            <div className="cycle-custom-tag">
              <input
                value={customTag}
                onChange={event => setCustomTag(event.target.value)}
                aria-label="Add a personal tag"
                placeholder="Add a personal tag"
              />
              <button
                type="button"
                onClick={() => {
                  setContextTags(current =>
                    addCycleContextTag(current, customTag)
                  );
                  setCustomTag("");
                }}
              >
                Add tag
              </button>
            </div>
          </div>
          <label className="cycle-context-note">
            A little context
            <textarea
              value={contextNote}
              onChange={event => setContextNote(event.target.value)}
              placeholder="Optional private note"
            />
          </label>
          <Button type="button" className="ink-button" onClick={saveContext}>
            Save daily context
          </Button>
          {contextEntries.length > 0 && (
            <div className="cycle-context-history">
              <span>Recent context</span>
              {contextEntries.slice(0, 3).map(entry => (
                <article key={entry.id}>
                  <div>
                    <b>{entry.date}</b>
                    <small>
                      {[...entry.symptoms, ...entry.tags].join(" · ") ||
                        "Private note"}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="cycle-remove"
                    onClick={() => removeContext(entry.id)}
                    aria-label={`Delete daily context from ${entry.date}`}
                  >
                    Delete
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
        {logOpen && (
          <form className="cycle-log-form" onSubmit={saveEntry}>
            <label>
              Period start
              <input
                required
                type="date"
                value={draft.start}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    start: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Period end
              <input
                type="date"
                value={draft.end}
                onChange={event =>
                  setDraft(current => ({ ...current, end: event.target.value }))
                }
              />
            </label>
            <label>
              Flow
              <select
                value={draft.flow}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    flow: event.target.value,
                  }))
                }
              >
                <option>Light</option>
                <option>Moderate</option>
                <option>Heavy</option>
              </select>
            </label>
            <label>
              Symptoms
              <textarea
                value={draft.symptoms}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    symptoms: event.target.value,
                  }))
                }
                placeholder="Optional notes"
              />
            </label>
            <div>
              <button type="button" onClick={() => setLogOpen(false)}>
                Cancel
              </button>
              <Button type="submit" className="ink-button">
                Save private entry
              </Button>
            </div>
          </form>
        )}
        <CycleCalendar
          entries={entries}
          predictedStart={estimate?.estimatedNextPeriod}
          predictedLength={estimate?.averagePeriodLength}
        />
        <section className="px-card" aria-label="Heads-up before your period">
          <span className="px-title">Heads-up</span>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, color: "#fff" }}>
            <input type="checkbox" checked={extras.headsUp} onChange={e => { const on = e.target.checked; setExtras(current => ({ ...current, headsUp: on })); }} />
            Remind me on this page
            <select aria-label="Days before" value={extras.daysBefore} onChange={e => { const n = Number(e.target.value); setExtras(current => ({ ...current, daysBefore: n })); }}>
              {[1, 2, 3, 5, 7].map(n => <option key={n} value={n}>{n} day{n === 1 ? "" : "s"} before</option>)}
            </select>
          </label>
          {extras.headsUp ? (
            <p style={{ marginTop: 8 }}>
              {daysUntilNext === null
                ? "Add a period entry first, so there's an estimate to count down to."
                : daysUntilNext >= 0 && daysUntilNext <= extras.daysBefore
                  ? `Your next period is estimated ${daysUntilNext === 0 ? "today" : `in ${daysUntilNext} day${daysUntilNext === 1 ? "" : "s"}`}. It's an estimate, not a certainty.`
                  : daysUntilNext > extras.daysBefore
                    ? `Nothing yet — the heads-up shows here ${extras.daysBefore} day${extras.daysBefore === 1 ? "" : "s"} before the estimate.`
                    : "The estimated date has passed; log a start when it comes."}
            </p>
          ) : <p style={{ marginTop: 8 }}>Off. Private by default — nothing leaves this page.</p>}
        </section>
        <section className="px-card" aria-label="Symptom pattern by month">
          <span className="px-title">Symptom pattern by month</span>
          {patternMonths.every(month => month.days === 0) ? (
            <p>Tag symptoms in Daily context above and a month-by-month pattern appears here.</p>
          ) : (
            <div className="px-grid2">
              {patternMonths.map(month => (
                <div key={month.label}>
                  <b style={{ fontSize: 12.5 }}>{month.label}</b> <small>· {month.days} day{month.days === 1 ? "" : "s"} noted</small>
                  <ul className="px-list" style={{ marginTop: 6 }}>
                    {month.counts.filter(c => c.count > 0).map(c => <li key={c.symptom}><span>{c.symptom}</span><small>{c.count}×</small></li>)}
                    {month.counts.every(c => c.count === 0) ? <li><span>No symptoms tagged</span></li> : null}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
        <div className="cycle-history">
          <div>
            <span>recent cycle history</span>
            <b>{entries.length} entries</b>
          </div>
          {entries.length === 0 ? (
            <p className="cycle-empty">
              No cycles recorded yet. Add a start date above and this history
              fills in as you go.
            </p>
          ) : null}
          {entries.map(entry => (
            <article key={entry.id}>
              <i />
              <p>
                <b>
                  {entry.start} {entry.end && `— ${entry.end}`}
                </b>
                <small>
                  {entry.flow} flow · {entry.symptoms || "No symptoms recorded"}
                </small>
              </p>
              <button
                type="button"
                className="cycle-remove"
                onClick={() => removeEntry(entry.id)}
                aria-label={`Delete cycle entry starting ${entry.start}`}
              >
                Delete
              </button>
            </article>
          ))}
          {(entries.length > 0 || contextEntries.length > 0) && (
            <div className="cycle-delete-all">
              {confirmDeleteAll ? (
                <>
                  <span>
                    Delete every cycle entry and daily context on this page?
                    This can’t be undone.
                  </span>
                  <button type="button" onClick={deleteAll}>
                    Yes, delete all
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(false)}
                  >
                    Keep it
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(true)}
                >
                  Delete all cycle data
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}


function CycleCalendar({
  entries,
  predictedStart,
  predictedLength = 5,
}: {
  entries: Array<{ start: string; end: string }>;
  predictedStart?: string;
  predictedLength?: number;
}) {
  const today = new Date();
  const [month, setMonth] = useState(today.getMonth());
  const [year, setYear] = useState(today.getFullYear());
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startsOn = new Date(year, month, 1).getDay();
  const isThisMonth =
    today.getFullYear() === year && today.getMonth() === month;

  function collectDays(start: string, end: string) {
    const days = new Set<number>();
    const from = new Date(`${start}T12:00:00`);
    const to = new Date(`${end}T12:00:00`);
    for (let day = new Date(from); day <= to; day.setDate(day.getDate() + 1)) {
      if (day.getFullYear() === year && day.getMonth() === month)
        days.add(day.getDate());
    }
    return days;
  }
  const loggedDays = new Set<number>();
  entries.forEach(entry => {
    collectDays(entry.start, entry.end || entry.start).forEach(day =>
      loggedDays.add(day)
    );
  });
  let predictedDays = new Set<number>();
  if (predictedStart) {
    const end = new Date(`${predictedStart}T12:00:00`);
    end.setDate(end.getDate() + Math.max(1, predictedLength) - 1);
    predictedDays = collectDays(predictedStart, sleepDateInputValue(end));
    // A logged day is fact; a prediction never overrides it.
    loggedDays.forEach(day => predictedDays.delete(day));
  }

  const monthLabel = new Date(year, month, 1).toLocaleString("en", {
    month: "long",
    year: "numeric",
  });
  const monthName = new Date(year, month, 1).toLocaleString("en", {
    month: "long",
  });
  function moveMonth(delta: number) {
    const next = new Date(year, month + delta, 1);
    setMonth(next.getMonth());
    setYear(next.getFullYear());
  }
  return (
    <div
      className="cycle-calendar"
      role="group"
      aria-label="Private period calendar"
    >
      <div className="cycle-calendar-heading">
        <button
          type="button"
          onClick={() => moveMonth(-1)}
          aria-label="Previous month"
        >
          ←
        </button>
        <b aria-live="polite">{monthLabel}</b>
        <button
          type="button"
          onClick={() => moveMonth(1)}
          aria-label="Next month"
        >
          →
        </button>
      </div>
      {!isThisMonth && (
        <button
          type="button"
          className="cycle-calendar-today"
          onClick={() => {
            setMonth(today.getMonth());
            setYear(today.getFullYear());
          }}
        >
          Back to this month
        </button>
      )}
      <div className="calendar-weekdays" aria-hidden="true">
        {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
          <span key={`${day}-${index}`}>{day}</span>
        ))}
      </div>
      <div className="calendar-days">
        {Array.from({ length: startsOn }, (_, index) => (
          <i key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, index) => index + 1).map(
          day => {
            const isToday = isThisMonth && today.getDate() === day;
            const state = loggedDays.has(day)
              ? "logged"
              : predictedDays.has(day)
                ? "predicted"
                : "none";
            const label = [
              `${monthName} ${day}`,
              isToday ? "today" : null,
              state === "logged"
                ? "logged period day"
                : state === "predicted"
                  ? "predicted period day"
                  : null,
            ]
              .filter(Boolean)
              .join(", ");
            return (
              <span
                key={day}
                className={cn(
                  state === "logged" && "is-period",
                  state === "predicted" && "is-predicted",
                  isToday && "is-today"
                )}
                aria-label={label}
                title={label}
                aria-current={isToday ? "date" : undefined}
              >
                {day}
              </span>
            );
          }
        )}
      </div>
      <div className="cycle-calendar-key">
        <small>
          <i className="key-logged" /> Logged
        </small>
        <small>
          <i className="key-predicted" /> Predicted
        </small>
        <small>
          <i className="key-today" /> Today
        </small>
      </div>
    </div>
  );
}
