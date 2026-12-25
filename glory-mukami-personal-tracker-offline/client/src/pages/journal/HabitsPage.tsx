// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useEffect, useState } from "react";
import { Plus, TimerReset } from "lucide-react";
import { computeStreak, isDueOn, type HabitDayState, type Schedule as HabitSchedule } from "@/lib/core/streaks";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { habitWeekSummary, setHabitDayState, type HabitDailyState, type HabitRecord } from "../../lib/habitTracker";
import { avoidanceMilestone, elapsedAvoidanceSeconds, formatAvoidanceDuration, resetAvoidanceHabit, type AvoidanceHabit } from "../../lib/avoidanceTracker";
import { JournalActions, PixelsGrid, PixelsTrackerContext } from "./shared";
import { HabitsExtras } from "./HabitsExtras";


export function HabitsPage({
  onContents,
  onCover,
  onRecordHabit,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecordHabit: (label: string) => void;
}) {
  const pixelStore = useContext(PixelsTrackerContext);
  const today = sleepDateInputValue(new Date());
  type Habit = {
    id: string;
    name: string;
    schedule: string;
    /** Weekdays (0 = Sunday) for day-based schedules. */
    days?: number[];
    minimum: string;
    cue: string;
    archived: boolean;
  };
  const [habits, setHabits] = useState<Habit[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dayBasedSchedules = new Set(["Selected days", "3 times a week"]);
  function habitSchedule(habit: Habit): HabitSchedule {
    switch (habit.schedule) {
      case "Weekdays":
        return { kind: "days", days: [1, 2, 3, 4, 5] };
      case "Weekends":
        return { kind: "days", days: [0, 6] };
      case "Selected days":
      case "3 times a week":
        return habit.days && habit.days.length > 0
          ? { kind: "days", days: habit.days }
          : { kind: "daily" };
      default:
        return { kind: "daily" };
    }
  }
  function describeSchedule(habit: Habit) {
    if (dayBasedSchedules.has(habit.schedule) && habit.days?.length) {
      return [...habit.days]
        .sort()
        .map(day => weekdayNames[day])
        .join(", ");
    }
    if (dayBasedSchedules.has(habit.schedule)) {
      return `${habit.schedule} · no days chosen yet, so every day counts`;
    }
    return habit.schedule;
  }
  const [states, setStates] = useState<Record<string, HabitDailyState>>({});
  const [records, setRecords] = useState<HabitRecord[]>([]);
  const [avoidanceHabits, setAvoidanceHabits] = useState<AvoidanceHabit[]>([]);
  const [avoidanceName, setAvoidanceName] = useState("");
  const [avoidanceReason, setAvoidanceReason] = useState("");
  const [avoidanceNotes, setAvoidanceNotes] = useState<Record<string, string>>(
    {}
  );
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);
  const [editingId, setEditingId] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<{
    name: string;
    schedule: string;
    days: number[];
    minimum: string;
    cue: string;
  }>({
    name: "",
    schedule: "Every day",
    days: [],
    minimum: "",
    cue: "",
  });
  useMongoJournalScope({
    scope: "habits",
    payload: { habits, states, records, avoidanceHabits },
    hydrate: payload => {
      if (Array.isArray(payload.habits))
        setHabits(payload.habits as typeof habits);
      if (payload.states && typeof payload.states === "object")
        setStates(payload.states as Record<string, HabitDailyState>);
      if (Array.isArray(payload.records))
        setRecords(payload.records as HabitRecord[]);
      if (Array.isArray(payload.avoidanceHabits))
        setAvoidanceHabits(payload.avoidanceHabits as AvoidanceHabit[]);
    },
  });
  const activeHabits = habits.filter(habit => !habit.archived);
  const pausedHabits = habits.filter(habit => habit.archived);
  const activeAvoidanceHabits = avoidanceHabits.filter(
    habit => !habit.archived
  );
  const weekly = habitWeekSummary(records);
  const statusOptions: Array<{
    value: HabitDailyState;
    label: string;
    color: string;
    glyph: string;
    meaning: string;
  }> = [
    {
      value: "complete",
      label: "Complete",
      color: "#e75e93",
      glyph: "●",
      meaning: "Did it — the full version or the smallest one. Counts toward the streak.",
    },
    {
      value: "partial",
      label: "Partial",
      color: "#e3a83a",
      glyph: "◐",
      meaning: "Did some of it. Also counts toward the streak.",
    },
    {
      value: "rest",
      label: "Planned rest",
      color: "#3c9aa1",
      glyph: "○",
      meaning: "Chose in advance not to today. Neither adds to nor breaks the streak.",
    },
    {
      value: "skipped",
      label: "Skipped",
      color: "#8b7b82",
      glyph: "—",
      meaning: "Didn't happen, no plan. Neither adds to nor breaks the streak either — the only thing that breaks a streak is a scheduled day left blank.",
    },
  ];
  const [showStateKey, setShowStateKey] = useState(false);
  // Today's state comes from the dated records, never from a per-habit map
  // that would carry yesterday's "Complete today" into tomorrow.
  function stateToday(habitId: string): HabitDailyState | undefined {
    return records.find(
      record => record.habitId === habitId && record.date === today
    )?.state;
  }
  /**
   * The streak for one habit.
   *
   * Delegated to the shared engine rather than counted here, because the rule
   * is subtler than "how many complete days in a row". A planned rest and a
   * skip are deliberate choices and must not break a streak — the earlier
   * version broke on anything that was not `complete`, which punished the user
   * for using the rest option the page itself offers.
   */
  function calculateStreak(habit: Habit) {
    const dayStates: Record<string, HabitDayState> = {};
    for (const record of records) {
      if (record.habitId === habit.id) {
        dayStates[record.date] = record.state as HabitDayState;
      }
    }

    const schedule = habitSchedule(habit);
    const result = computeStreak({ states: dayStates, today, schedule });
    const loggedToday = Boolean(stateToday(habit.id));
    const dueToday = isDueOn(schedule, today);

    return {
      streak: result.current,
      dueToday,
      // Only a nudge, never a failure: today is still the user's to log.
      inDanger: result.current > 0 && dueToday && !loggedToday,
    };
  }

  function selectState(habitId: string, state: HabitDailyState) {
    const current = stateToday(habitId);
    // Tapping the chosen state again clears today, so a mis-tap is one tap
    // to undo rather than a choice between four wrong answers.
    if (current === state) {
      setRecords(records =>
        records.filter(
          record => !(record.habitId === habitId && record.date === today)
        )
      );
      setStates(map => {
        const next = { ...map };
        delete next[habitId];
        return next;
      });
      toast("Today cleared for this habit");
      return;
    }
    setStates(map => ({ ...map, [habitId]: state }));
    setRecords(records => setHabitDayState(records, habitId, today, state));
    const monthIndex = new Date().getMonth();
    const day = new Date().getDate();
    const status = statusOptions.find(option => option.value === state)!;
    pixelStore?.set("habits", monthIndex, day, status.color);
    if (state === "complete")
      onRecordHabit(
        habits.find(habit => habit.id === habitId)?.name || "Habit"
      );
  }
  function moveHabit(habitId: string, delta: -1 | 1) {
    setHabits(current => {
      const order = current.filter(habit => !habit.archived);
      const index = order.findIndex(habit => habit.id === habitId);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= order.length) return current;
      const reordered = [...order];
      [reordered[index], reordered[target]] = [
        reordered[target]!,
        reordered[index]!,
      ];
      return [...reordered, ...current.filter(habit => habit.archived)];
    });
  }
  function setArchived(habitId: string, archived: boolean) {
    setHabits(current =>
      current.map(item => (item.id === habitId ? { ...item, archived } : item))
    );
    toast(archived ? "Habit paused — find it under Paused habits" : "Habit resumed");
  }
  function deleteHabit(habitId: string) {
    setHabits(current => current.filter(item => item.id !== habitId));
    setRecords(current => current.filter(record => record.habitId !== habitId));
    setConfirmDeleteId(null);
    toast("Habit and its history deleted");
  }
  function addAvoidanceHabit(event: React.FormEvent) {
    event.preventDefault();
    const name = avoidanceName.trim();
    if (!name) return;
    const startedAt = Date.now();
    setAvoidanceHabits(current => [
      ...current,
      {
        id: `${startedAt}-avoidance`,
        name,
        reason: avoidanceReason.trim(),
        startedAt,
        history: [
          { id: `${startedAt}-avoidance-${startedAt}`, resetAt: startedAt },
        ],
        archived: false,
      },
    ]);
    setAvoidanceName("");
    setAvoidanceReason("");
  }
  function resetAvoidance(habitId: string) {
    const resetAt = Date.now();
    setAvoidanceHabits(current =>
      current.map(habit =>
        habit.id === habitId
          ? resetAvoidanceHabit(habit, resetAt, avoidanceNotes[habitId] || "")
          : habit
      )
    );
    setAvoidanceNotes(current => {
      const next = { ...current };
      delete next[habitId];
      return next;
    });
  }
  function beginEdit(habit?: Habit) {
    setDraft(
      habit
        ? {
            name: habit.name,
            schedule: habit.schedule,
            days: habit.days ?? [],
            minimum: habit.minimum,
            cue: habit.cue,
          }
        : { name: "", schedule: "Every day", days: [], minimum: "", cue: "" }
    );
    setEditingId(habit?.id || "new");
  }
  function saveHabit(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) return;
    const fields = {
      name: draft.name.trim(),
      schedule: draft.schedule,
      days: dayBasedSchedules.has(draft.schedule)
        ? [...draft.days].sort()
        : undefined,
      minimum: draft.minimum.trim() || "One small version",
      cue: draft.cue.trim(),
    };
    if (editingId === "new")
      setHabits(current => [
        ...current,
        { id: `${Date.now()}-habit`, ...fields, archived: false },
      ]);
    else if (editingId)
      setHabits(current =>
        current.map(habit =>
          habit.id === editingId ? { ...habit, ...fields } : habit
        )
      );
    setEditingId(null);
    toast(editingId === "new" ? "Habit added" : "Habit updated");
  }
  return (
    <section
      className="journal-spread habits-spread glass-scope"
      aria-labelledby="habits-title"
    >
      <div className="spread-page habits-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">mind · habits</p>
        <h2 id="habits-title">
          Small rituals,
          <br />
          <em>real momentum.</em>
        </h2>
        <p className="page-intro">
          Track what you return to—not as pressure, but as proof that care can
          be built one ordinary day at a time.
        </p>
        <button
          type="button"
          className="ink-button"
          onClick={() => setEditingId("new")}
        >
          <Plus size={15} /> Add habit
        </button>
      </div>
      <div className="spread-page habits-page">
        <section
          className="avoidance-tracker"
          aria-labelledby="avoidance-title"
        >
          <div className="avoidance-heading">
            <div>
              <span className="page-kicker">private reset space</span>
              <h3 id="avoidance-title">Things I’m choosing to avoid</h3>
              <p>
                Each timer starts from its own saved moment and keeps counting
                while you are away.
              </p>
            </div>
            <TimerReset size={18} aria-hidden="true" />
          </div>
          <form className="avoidance-add" onSubmit={addAvoidanceHabit}>
            <input
              value={avoidanceName}
              onChange={event => setAvoidanceName(event.target.value)}
              placeholder="What would you like to avoid?"
              aria-label="Avoided habit name"
            />
            <input
              value={avoidanceReason}
              onChange={event => setAvoidanceReason(event.target.value)}
              placeholder="Why it matters (optional)"
              aria-label="Reason for avoiding this habit"
            />
            <button type="submit">
              <Plus size={14} /> Add timer
            </button>
          </form>
          {activeAvoidanceHabits.length ? (
            <div
              className="avoidance-list"
              aria-label={`${activeAvoidanceHabits.length} independent avoided-habit timers`}
            >
              {activeAvoidanceHabits.map(habit => {
                const seconds = elapsedAvoidanceSeconds(habit.startedAt, now);
                return (
                  <article className="avoidance-card" key={habit.id}>
                    <div className="avoidance-card-top">
                      <div>
                        <b>{habit.name}</b>
                        {habit.reason ? <small>{habit.reason}</small> : null}
                      </div>
                      <span className="avoidance-milestone">
                        {avoidanceMilestone(seconds)}
                      </span>
                    </div>
                    <strong
                      aria-label={`${habit.name}: ${formatAvoidanceDuration(seconds)}`}
                    >
                      {formatAvoidanceDuration(seconds)}
                    </strong>
                    <small className="avoidance-started">
                      Counting since{" "}
                      {new Date(habit.startedAt).toLocaleString()}
                    </small>
                    <div className="avoidance-card-actions">
                      <input
                        value={avoidanceNotes[habit.id] || ""}
                        onChange={event =>
                          setAvoidanceNotes(current => ({
                            ...current,
                            [habit.id]: event.target.value,
                          }))
                        }
                        placeholder="Optional reset note"
                        aria-label={`Reset note for ${habit.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => resetAvoidance(habit.id)}
                      >
                        Reset timer
                      </button>
                    </div>
                    {habit.history.length > 1 ? (
                      <small className="avoidance-history">
                        {habit.history.length - 1} previous reset
                        {habit.history.length === 2 ? "" : "s"} saved privately.
                      </small>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="avoidance-empty">
              Add one thing when you are ready. There is no judgment here—only a
              clear starting point.
            </p>
          )}
        </section>
        <section className="habit-today">
          <div>
            <span>Today’s rhythm</span>
            <b>
              {new Date().toLocaleDateString(undefined, {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}
            </b>
          </div>
          <small>Choose the most honest version of each habit today.</small>
          <button
            type="button"
            className="habit-key-toggle"
            onClick={() => setShowStateKey(value => !value)}
            aria-expanded={showStateKey}
          >
            {showStateKey ? "Hide" : "What do the four states mean?"}
          </button>
          {showStateKey && (
            <dl className="habit-state-key">
              {statusOptions.map(option => (
                <div key={option.value}>
                  <dt>
                    <i style={{ background: option.color }} aria-hidden="true" />
                    <span aria-hidden="true">{option.glyph}</span> {option.label}
                  </dt>
                  <dd>{option.meaning}</dd>
                </div>
              ))}
              <div>
                <dt>Not scheduled</dt>
                <dd>
                  A day your schedule doesn’t include. Leaving it blank never
                  breaks a streak. You can still log it if you did it anyway.
                </dd>
              </div>
            </dl>
          )}
        </section>
        <section className="habit-list">
          {activeHabits.length === 0 ? (
            <p className="habit-empty">
              No habits yet. Add one gentle habit below — one is easier to keep
              than five.
            </p>
          ) : null}
          {activeHabits.map((habit, index) => {
            const { streak, inDanger, dueToday } = calculateStreak(habit);
            const current = stateToday(habit.id);
            const currentOption = statusOptions.find(
              option => option.value === current
            );
            return (
              <article
                className={cn("habit-card", !dueToday && "is-off-day")}
                key={habit.id}
              >
                <div className="habit-card-heading">
                  <div>
                    <b>
                      {habit.name}
                      {streak > 0 && (
                        <span
                          className={cn(
                            "streak-badge",
                            inDanger && "in-danger"
                          )}
                          title={
                            inDanger
                              ? "Scheduled today and not logged yet"
                              : undefined
                          }
                        >
                          {streak}-day streak
                          {inDanger ? " · today still open" : ""}
                        </span>
                      )}
                    </b>
                    <small>
                      {describeSchedule(habit)} · smallest version:{" "}
                      {habit.minimum}
                    </small>
                    {habit.cue ? <em>Best cue: {habit.cue}</em> : null}
                  </div>
                  <div className="habit-card-tools">
                    <button
                      type="button"
                      onClick={() => moveHabit(habit.id, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${habit.name} up`}
                      title="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveHabit(habit.id, 1)}
                      disabled={index === activeHabits.length - 1}
                      aria-label={`Move ${habit.name} down`}
                      title="Move down"
                    >
                      ↓
                    </button>
                    <button type="button" onClick={() => beginEdit(habit)}>
                      Edit
                    </button>
                  </div>
                </div>
                <div
                  className="habit-states"
                  role="group"
                  aria-label={`Today's state for ${habit.name}`}
                >
                  {statusOptions.map(option => (
                    <button
                      type="button"
                      key={option.value}
                      className={cn(
                        current === option.value && "active",
                        option.value
                      )}
                      onClick={() => selectState(habit.id, option.value)}
                      aria-pressed={current === option.value}
                      title={option.meaning}
                    >
                      <i style={{ background: option.color }} aria-hidden="true">
                        {option.glyph}
                      </i>
                      {current === option.value ? "✓ " : ""}
                      {option.label}
                    </button>
                  ))}
                </div>
                <div className="habit-card-foot">
                  <span>
                    {currentOption
                      ? `${currentOption.label} today · tap again to clear`
                      : dueToday
                        ? "Not logged today"
                        : "Not scheduled today — log it only if you did it"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setArchived(habit.id, true)}
                  >
                    Pause habit
                  </button>
                </div>
              </article>
            );
          })}
          {pausedHabits.length > 0 && (
            <section className="habit-paused" aria-labelledby="habit-paused-title">
              <div>
                <span id="habit-paused-title">Paused habits</span>
                <b>{pausedHabits.length}</b>
              </div>
              <small>
                Paused habits keep their history and stay out of today’s
                rhythm. Resume whenever you like, or delete for good.
              </small>
              {pausedHabits.map(habit => (
                <article key={habit.id}>
                  <b>{habit.name}</b>
                  <small>{describeSchedule(habit)}</small>
                  <div>
                    <button
                      type="button"
                      onClick={() => setArchived(habit.id, false)}
                    >
                      Resume
                    </button>
                    {confirmDeleteId === habit.id ? (
                      <>
                        <button
                          type="button"
                          className="is-danger"
                          onClick={() => deleteHabit(habit.id)}
                        >
                          Delete for good
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(habit.id)}
                      >
                        Delete…
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
          )}
        </section>
        {editingId ? (
          <form className="habit-editor" onSubmit={saveHabit}>
            <div>
              <span>{editingId === "new" ? "Add a habit" : "Edit habit"}</span>
              <button type="button" onClick={() => setEditingId(null)}>
                Close
              </button>
            </div>
            <input
              value={draft.name}
              onChange={event =>
                setDraft(current => ({ ...current, name: event.target.value }))
              }
              placeholder="Habit name"
              autoFocus
            />
            <select
              value={draft.schedule}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  schedule: event.target.value,
                }))
              }
            >
              <option>Every day</option>
              <option>Weekdays</option>
              <option>Weekends</option>
              <option>3 times a week</option>
              <option>Selected days</option>
            </select>
            {dayBasedSchedules.has(draft.schedule) && (
              <div
                className="habit-day-picker"
                role="group"
                aria-label="Which days"
              >
                {weekdayNames.map((name, day) => (
                  <button
                    type="button"
                    key={name}
                    className={cn(draft.days.includes(day) && "active")}
                    aria-pressed={draft.days.includes(day)}
                    onClick={() =>
                      setDraft(current => ({
                        ...current,
                        days: current.days.includes(day)
                          ? current.days.filter(value => value !== day)
                          : [...current.days, day],
                      }))
                    }
                  >
                    {draft.days.includes(day) ? "✓ " : ""}
                    {name}
                  </button>
                ))}
                <small>
                  {draft.days.length === 0
                    ? "Pick the days this habit is due. Until you do, every day counts."
                    : `Due ${[...draft.days]
                        .sort()
                        .map(day => weekdayNames[day])
                        .join(", ")} — other days never break the streak.`}
                </small>
              </div>
            )}
            <input
              value={draft.minimum}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  minimum: event.target.value,
                }))
              }
              placeholder="Smallest version, e.g. one page"
            />
            <input
              value={draft.cue}
              onChange={event =>
                setDraft(current => ({ ...current, cue: event.target.value }))
              }
              placeholder="Optional cue, e.g. after breakfast"
            />
            <button type="submit">Save habit</button>
          </form>
        ) : (
          <button
            type="button"
            className="habit-add"
            onClick={() => beginEdit()}
          >
            <Plus size={15} /> Add a gentle habit
          </button>
        )}
        <HabitsExtras
          habits={habits}
          records={records}
          today={today}
          isDue={(habitId, day) => {
            const habit = habits.find(h => h.id === habitId);
            return habit ? isDueOn(habitSchedule(habit), day) : true;
          }}
        />
        <section className="habit-weekly">
          <div>
            <span>This week, factually</span>
            <b>{records.length} local records</b>
          </div>
          <p>
            {weekly.complete} complete · {weekly.partial} partial ·{" "}
            {weekly.rest} planned rest · {weekly.skipped} skipped
          </p>
          <small>
            Planned rest and skipped days are part of the rhythm, not a broken
            streak. Only a scheduled day left blank breaks one.
          </small>
        </section>
        <section className="habit-year">
          <div>
            <span>Year in habits</span>
            <b>Overall rhythm</b>
          </div>
          <PixelsGrid tracker="habits" />
        </section>
      </div>
    </section>
  );
}
