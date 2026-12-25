// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { cn } from "@/lib/utils";
import { formatSleepDuration, sleepDateInputValue, sleepDurationBand, sleepDurationCheck, sleepDurationHours, sleepNightStart } from "../../lib/sleepTracker";
import { type InsightActivity, JournalActions, PixelsGrid, PixelsTrackerContext } from "./shared";
import { useExtraScope } from "../../hooks/useExtraScope";
import "../../page-additions.css";

const WAKE_FEELINGS = ["Groggy", "Okay", "Fresh"];
const toMinutes = (time: string) => { const [h, m] = time.split(":").map(Number); return (h || 0) * 60 + (m || 0); };
/** Bedtime against the goal, in minutes; late is positive. Wraps at midnight. */
const bedtimeOffset = (bedtime: string, goal: string) => { let d = toMinutes(bedtime) - toMinutes(goal); if (d > 720) d -= 1440; if (d < -720) d += 1440; return d; };


export function SleepPage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
}) {
  // The intro button used to call a setter this component never had. The
  // form is always visible, so the useful thing it can do is put the caret
  // in the first field.
  const bedtimeInputRef = useRef<HTMLInputElement>(null);
  const pixelStore = useContext(PixelsTrackerContext);
  const [bedtime, setBedtime] = useState("23:15");
  const [wakeTime, setWakeTime] = useState("07:10");
  const [wakeDate, setWakeDate] = useState(() =>
    sleepDateInputValue(new Date())
  );
  const [hoursOverride, setHoursOverride] = useState("");
  const [quality, setQuality] = useState("Restful");
  const [windDown, setWindDown] = useState(true);
  const [note, setNote] = useState("");
  // Added: how you woke up, a bedtime goal, and naps kept apart from nights.
  const [wakeFeeling, setWakeFeeling] = useState("");
  const [extras, setExtras] = useExtraScope<{ bedtimeGoal: string; naps: Array<{ id: string; date: string; minutes: number; note: string }> }>("sleep-extras", { bedtimeGoal: "23:00", naps: [] });
  const [napMinutes, setNapMinutes] = useState("20");
  const [napNote, setNapNote] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  /**
   * Each night is a record in the shared store. That gives the page undo, the
   * offline queue and sync for free, and — because a night has a real start
   * and end — it also gives the calendar and the timeline something to show.
   */
  const journal = useRecordStore();

  const logs = journal
    .inScope("sleep")
    .slice()
    .sort((a, b) => b.period.start.localeCompare(a.period.start))
    .map(record => ({
      id: record.id,
      date: new Date(record.period.start).toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
      wakeDate:
        typeof record.body.wakeDate === "string"
          ? record.body.wakeDate
          : sleepDateInputValue(
              new Date(record.period.end ?? record.period.start)
            ),
      bedtime: String(record.body.bedtime ?? ""),
      wakeTime: String(record.body.wakeTime ?? ""),
      hours: Number(record.body.hours) || 0,
      quality: String(record.body.quality ?? ""),
      windDown: Boolean(record.body.windDown),
      note: String(record.body.note ?? ""),
      wakeFeeling: typeof record.body.wakeFeeling === "string" ? record.body.wakeFeeling : "",
    }));
  const qualityOptions = ["Restless", "Light", "Restful", "Deep"];
  const computedHours = sleepDurationHours(bedtime, wakeTime);
  const overrideValue = Number(hoursOverride);
  const hours =
    hoursOverride.trim() !== "" && Number.isFinite(overrideValue)
      ? Math.min(24, Math.max(0, overrideValue))
      : computedHours;
  const durationCheck = sleepDurationCheck(bedtime, wakeTime, computedHours);
  const canSave = durationCheck.kind !== "missing" && hours > 0;
  const todayValue = sleepDateInputValue(new Date());
  // No fallback to the current draft form: that used to make an unsaved,
  // untouched bedtime/wake-time selection read as a confident "Last night"
  // summary before anything was ever logged.
  const lastNight = logs[0] ?? null;

  function resetForm() {
    setEditingId(null);
    setNote("");
    setWakeFeeling("");
    setHoursOverride("");
    setWakeDate(todayValue);
  }

  function saveSleep() {
    if (!canSave) return;
    // Bedtime and wake time become a real period, so a night that crosses
    // midnight is one record spanning two days rather than two half-nights.
    const body = {
      bedtime,
      wakeTime,
      wakeDate,
      hours,
      quality,
      windDown,
      note,
      ...(wakeFeeling ? { wakeFeeling } : {}),
    };

    const start = sleepNightStart(wakeDate, bedtime, wakeTime);
    const end = new Date(start.getTime() + hours * 3_600_000);
    const period = { start: start.toISOString(), end: end.toISOString() };

    if (editingId) {
      journal.edit(editingId, body, "Sleep updated", period);
    } else {
      journal.add({
        scope: "sleep",
        body,
        period,
        undoLabel: `Saved ${formatSleepDuration(hours)} of sleep`,
      });
    }

    // The year grid files a night under the morning it ended — the date the
    // user chose, not whatever day they happen to be typing on.
    const [year, month, day] = wakeDate.split("-").map(Number);
    if (year && month && day) {
      pixelStore?.set("sleep", month - 1, day, sleepDurationBand(hours).color);
    }
    if (!editingId) {
      onRecord({
        module: "Sleep",
        amount: hours,
        label: `${formatSleepDuration(hours)} · ${quality} sleep log`,
      });
    }
    resetForm();
  }
  function editSleepLog(log: (typeof logs)[number]) {
    setEditingId(log.id);
    setBedtime(log.bedtime);
    setWakeFeeling(log.wakeFeeling);
    setWakeTime(log.wakeTime);
    setWakeDate(log.wakeDate);
    setQuality(log.quality);
    setWindDown(log.windDown);
    setNote(log.note);
    // Surface a stored total that differs from the clock arithmetic, so the
    // user sees the correction they made rather than losing it on save.
    const clockHours = sleepDurationHours(log.bedtime, log.wakeTime);
    setHoursOverride(
      Math.abs(clockHours - log.hours) > 0.01 ? String(log.hours) : ""
    );
    bedtimeInputRef.current?.focus();
  }
  return (
    <section
      className="journal-spread sleep-spread glass-scope"
      aria-labelledby="sleep-title"
    >
      <div className="spread-page sleep-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">body · sleep</p>
        <h2 id="sleep-title">
          Let rest be
          <br />
          <em>part of the plan.</em>
        </h2>
        <p className="page-intro">
          Notice your evenings, record your rest, and recognise the routines
          that help you wake with more ease.
        </p>
        <button
          type="button"
          className="ink-button"
          onClick={() => bedtimeInputRef.current?.focus()}
        >
          <Plus size={15} /> Log sleep
        </button>
      </div>
      <div className="spread-page sleep-page">
        <section className="sleep-summary">
          <span>Last night</span>
          {lastNight ? (
            <>
              <b>{formatSleepDuration(lastNight.hours)}</b>
              <small>
                {lastNight.quality} rest ·{" "}
                {sleepDurationBand(lastNight.hours).label}
              </small>
            </>
          ) : (
            <>
              <b>—</b>
              <small>Nothing logged yet.</small>
            </>
          )}
        </section>
        <section className="sleep-capture">
          <label className="sleep-date-field">
            Morning of
            <input
              type="date"
              value={wakeDate}
              max={todayValue}
              onChange={event => setWakeDate(event.target.value)}
              aria-describedby="sleep-date-help"
            />
            <small id="sleep-date-help">
              The day you woke up. Change it to log or correct an earlier
              night; a bedtime after the wake time counts as the night before.
            </small>
          </label>
          <div className="sleep-time-fields">
            <label>
              Bedtime
              <input
                type="time"
                ref={bedtimeInputRef}
                value={bedtime}
                onChange={event => setBedtime(event.target.value)}
              />
            </label>
            <label>
              Wake time
              <input
                type="time"
                value={wakeTime}
                onChange={event => setWakeTime(event.target.value)}
              />
            </label>
          </div>
          <p className="sleep-duration">
            <span>
              {hoursOverride.trim() ? "Corrected rest" : "Calculated rest"}
            </span>
            <b>{formatSleepDuration(hours)}</b>
          </p>
          <small className="sleep-duration-help">
            Wake time minus bedtime by the clock, crossing midnight when it
            needs to. On a clock-change night this can be an hour out — correct
            it here if so.
          </small>
          {durationCheck.kind !== "ok" && (
            <small
              className={cn(
                "sleep-duration-check",
                durationCheck.kind === "implausible" && "is-warning"
              )}
              role="status"
            >
              {durationCheck.message}
            </small>
          )}
          <label className="sleep-hours-override">
            Correct the total
            <span>
              <input
                type="number"
                min="0"
                max="24"
                step="0.25"
                inputMode="decimal"
                value={hoursOverride}
                onChange={event => setHoursOverride(event.target.value)}
                placeholder={computedHours.toFixed(2)}
                aria-label="Hours slept, if the calculated total is wrong"
              />
              <small>hours</small>
              {hoursOverride.trim() !== "" && (
                <button type="button" onClick={() => setHoursOverride("")}>
                  Use calculated
                </button>
              )}
            </span>
          </label>
          <div className="sleep-quality">
            <span>How did it feel?</span>
            <div>
              {qualityOptions.map(option => (
                <button
                  type="button"
                  key={option}
                  className={cn(quality === option && "active")}
                  onClick={() => setQuality(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          <label className="wind-down-toggle">
            <input
              type="checkbox"
              checked={windDown}
              onChange={event => setWindDown(event.target.checked)}
            />
            <span>
              <b>Wind-down routine</b>
              <small>
                {windDown ? "Protected before sleep" : "Skipped last night"}
              </small>
            </span>
          </label>
          <label className="sleep-note">
            A little context{" "}
            <input
              value={note}
              onChange={event => setNote(event.target.value)}
              placeholder="Optional note, e.g. late study session"
            />
          </label>
          <div className="px-card" role="group" aria-label="How did you wake up?">
            <span className="px-title">How did you wake up? (optional)</span>
            <div className="px-row">
              {WAKE_FEELINGS.map(feeling => (
                <button type="button" key={feeling} className={cn("px-chip", wakeFeeling === feeling && "is-on")} aria-pressed={wakeFeeling === feeling} onClick={() => setWakeFeeling(current => (current === feeling ? "" : feeling))}>{feeling}</button>
              ))}
            </div>
          </div>
          <div className="tracker-action-row">
            <Button
              type="button"
              className="ink-button"
              onClick={saveSleep}
              disabled={!canSave}
            >
              {editingId
                ? "Save edited log"
                : wakeDate === todayValue
                  ? "Save last night"
                  : "Save this night"}
            </Button>
            {editingId ? (
              <button type="button" className="local-undo" onClick={resetForm}>
                Cancel edit
              </button>
            ) : null}
            {/* Undo now comes from the store's toast after every save, so a
                page-local copy of the previous list would be a second,
                competing history. */}
          </div>
        </section>
        <section className="sleep-history">
          <div>
            <span>Recent rest</span>
            <b>{logs.length} saved</b>
          </div>
          {logs.length > 7 && (
            <small className="sleep-history-hint">
              Showing the last 7. To fix an older night, set its date in
              “Morning of” above and save — it replaces nothing, so remove the
              old entry if there is one.
            </small>
          )}
          {logs.length === 0 ? (
            <small>Your private sleep rhythm will appear here.</small>
          ) : (
            logs.slice(0, 7).map(log => (
              <article key={log.id}>
                <div>
                  <b>
                    {log.date} · {formatSleepDuration(log.hours)} ·{" "}
                    {log.quality}
                    {log.wakeFeeling ? ` · woke ${log.wakeFeeling.toLowerCase()}` : ""}
                  </b>
                  <small>
                    {log.bedtime}–{log.wakeTime} ·{" "}
                    {log.windDown
                      ? "Wind-down protected"
                      : "No wind-down logged"}
                    {log.note ? ` · ${log.note}` : ""}
                  </small>
                </div>
                <div className="sleep-log-actions">
                  <button type="button" onClick={() => editSleepLog(log)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      journal.remove(log.id, `Removed sleep from ${log.date}`)
                    }
                    aria-label={`Remove sleep log from ${log.date}`}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
        <section className="px-card" aria-label="Bedtime goal">
          <span className="px-title">Bedtime goal</span>
          <div className="px-row">
            <label>Aim to be in bed by <input type="time" value={extras.bedtimeGoal} onChange={e => { const value = e.target.value; setExtras(current => ({ ...current, bedtimeGoal: value })); }} /></label>
          </div>
          {logs.length ? (
            <ul className="px-list" style={{ marginTop: 10 }}>
              {logs.slice(0, 7).map(log => {
                const off = bedtimeOffset(log.bedtime, extras.bedtimeGoal);
                return (
                  <li key={log.id}>
                    <span>{log.date} · in bed {log.bedtime}</span>
                    <small>{Math.abs(off) <= 15 ? "on time" : off > 0 ? `${off} min later` : `${-off} min earlier`}</small>
                  </li>
                );
              })}
            </ul>
          ) : <p style={{ marginTop: 8 }}>Save a night to see how close you got.</p>}
          {logs.length ? (
            <p style={{ marginTop: 8 }}>
              {logs.slice(0, 7).filter(log => Math.abs(bedtimeOffset(log.bedtime, extras.bedtimeGoal)) <= 15).length} of the last {Math.min(7, logs.length)} nights within 15 minutes of your goal.
            </p>
          ) : null}
        </section>
        <section className="px-card" aria-label="Naps">
          <span className="px-title">Naps</span>
          <p>Kept separate, so a nap never changes a night’s hours.</p>
          <form onSubmit={event => {
            event.preventDefault();
            const minutes = Math.round(Number(napMinutes));
            if (!(minutes > 0)) return;
            setExtras(current => ({ ...current, naps: [{ id: `${Date.now()}`, date: sleepDateInputValue(new Date()), minutes, note: napNote.trim() }, ...current.naps] }));
            setNapNote("");
          }}>
            <input type="number" min="1" aria-label="Nap length in minutes" style={{ maxWidth: 110 }} value={napMinutes} onChange={e => setNapMinutes(e.target.value)} />
            <input aria-label="Nap note" placeholder="Optional note" value={napNote} onChange={e => setNapNote(e.target.value)} />
            <button type="submit" className="px-btn">Add nap</button>
          </form>
          {extras.naps.length ? (
            <ul className="px-list" style={{ marginTop: 10 }}>
              {extras.naps.slice(0, 7).map(nap => (
                <li key={nap.id}>
                  <span>{new Date(`${nap.date}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} · {nap.minutes} min{nap.note ? ` · ${nap.note}` : ""}</span>
                  <button type="button" className="px-btn is-quiet" aria-label="Remove nap" onClick={() => setExtras(current => ({ ...current, naps: current.naps.filter(item => item.id !== nap.id) }))}>Remove</button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
        <section className="sleep-pattern">
          <div>
            <span>Year in rest</span>
            <b>Filled by hours slept</b>
          </div>
          <PixelsGrid tracker="sleep" />
        </section>
      </div>
    </section>
  );
}
