// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { focusSummary, type FocusSession } from "../../lib/productivityTracker";
import { JournalActions, PixelsGrid, PixelsTrackerContext, useSeeMore } from "./shared";


export function ProductivityPage({
  onContents,
  onCover,
  onRecordSession,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecordSession: (minutes: number, label: string) => void;
}) {
  const taskInputRef = useRef<HTMLInputElement>(null);
  const pixelStore = useContext(PixelsTrackerContext);
  const [minutes, setMinutes] = useState(25);
  // Empty, not an example sentence: these used to hold real text as their
  // starting *value* rather than as a placeholder, so the field was never
  // actually empty and one click of "Add" with no typing created a task the
  // user never wrote.
  const [taskDraft, setTaskDraft] = useState("");
  const [stepDraft, setStepDraft] = useState("");
  const [tasks, setTasks] = useState<
    { id: string; label: string; nextStep: string; done: boolean }[]
  >([]);
  const [activeTaskId, setActiveTaskId] = useState("");
  /**
   * The running session is a wall-clock end time, not a decrementing
   * counter. Background tabs throttle intervals to once a minute or worse,
   * so a counter drifts; a timestamp is right whenever the tab wakes up.
   * `pausedRemaining` holds the seconds left while paused.
   */
  type FocusRun = {
    endsAt: number;
    pausedRemaining: number | null;
    plannedMinutes: number;
    startedAt: number;
  };
  const [run, setRun] = useState<FocusRun | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [lastSessions, setLastSessions] = useState<FocusSession[] | null>(null);
  const [lastOutcome, setLastOutcome] = useState<
    FocusSession["outcome"] | null
  >(null);
  const [notifyAtEnd, setNotifyAtEnd] = useState(false);
  const notificationsSupported =
    typeof window !== "undefined" && "Notification" in window;
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >(() =>
    notificationsSupported ? Notification.permission : "unsupported"
  );
  useMongoJournalScope({
    scope: "productivity",
    payload: { tasks, activeTaskId, sessions, run, notifyAtEnd },
    hydrate: payload => {
      if (Array.isArray(payload.tasks)) setTasks(payload.tasks as typeof tasks);
      if (typeof payload.activeTaskId === "string")
        setActiveTaskId(payload.activeTaskId);
      if (Array.isArray(payload.sessions))
        setSessions(payload.sessions as FocusSession[]);
      if (payload.run && typeof payload.run === "object")
        setRun(payload.run as FocusRun);
      if (typeof payload.notifyAtEnd === "boolean")
        setNotifyAtEnd(payload.notifyAtEnd);
    },
  });
  const today = sleepDateInputValue(new Date());
  const activeTask = tasks.find(task => task.id === activeTaskId) || tasks[0];
  const summary = focusSummary(sessions, today);
  const todaySummary = focusSummary(
    sessions.filter(session => session.date === today),
    today
  );
  const isFocusing = run !== null;
  const isPaused = run?.pausedRemaining !== null && run?.pausedRemaining !== undefined;
  const secondsLeft = run
    ? isPaused
      ? run.pausedRemaining!
      : Math.max(0, Math.round((run.endsAt - tick) / 1000))
    : minutes * 60;
  const elapsedSeconds = run ? run.plannedMinutes * 60 - secondsLeft : 0;
  const timerState: "idle" | "running" | "paused" | "done" = !run
    ? lastOutcome
      ? "done"
      : "idle"
    : isPaused
      ? "paused"
      : "running";

  // Tick once a second while running; re-sync the moment the tab is visible
  // again, since the interval may not have fired while it was hidden.
  useEffect(() => {
    if (!run || isPaused) return;
    const interval = window.setInterval(() => setTick(Date.now()), 1000);
    const onVisible = () => setTick(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    setTick(Date.now());
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [run, isPaused]);
  useEffect(() => {
    if (run && !isPaused && secondsLeft === 0) {
      if (notifyAtEnd && notificationPermission === "granted") {
        try {
          new Notification("Focus session finished", {
            body: activeTask
              ? `${run.plannedMinutes} min on “${activeTask.label}”. Come back to choose what happens next.`
              : `${run.plannedMinutes} min of focus.`,
            tag: "focus-session-end",
          });
        } catch {
          // A notification that can't be shown is not worth breaking the save.
        }
      }
      finishSession("continued");
    }
  }, [secondsLeft, run, isPaused]);
  useEffect(() => {
    if (!run) {
      document.title = "Glory Mukami's Personal Tracker";
      return;
    }
    document.title = `${isPaused ? "⏸" : "●"} ${formatSeconds(secondsLeft)} · focus`;
    return () => {
      document.title = "Glory Mukami's Personal Tracker";
    };
  }, [run, isPaused, secondsLeft]);

  function formatSeconds(total: number) {
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }
  function startSession() {
    const now = Date.now();
    setLastOutcome(null);
    setRun({
      startedAt: now,
      endsAt: now + minutes * 60_000,
      pausedRemaining: null,
      plannedMinutes: minutes,
    });
  }
  function pauseSession() {
    if (!run || isPaused) return;
    setRun({ ...run, pausedRemaining: secondsLeft });
  }
  function resumeSession() {
    if (!run || !isPaused) return;
    setRun({
      ...run,
      endsAt: Date.now() + run.pausedRemaining! * 1000,
      pausedRemaining: null,
    });
  }
  function cancelSession() {
    setRun(null);
    setLastOutcome(null);
    toast("Session discarded — nothing was saved");
  }
  async function toggleNotifications() {
    if (!notificationsSupported) return;
    if (notifyAtEnd) {
      setNotifyAtEnd(false);
      return;
    }
    let permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = "denied";
      }
    }
    setNotificationPermission(permission);
    setNotifyAtEnd(permission === "granted");
    if (permission === "denied")
      toast("Notifications are blocked for this site in your browser settings");
  }
  function addTask(event: React.FormEvent) {
    event.preventDefault();
    if (!taskDraft.trim()) return;
    const id = `${Date.now()}-task`;
    setTasks(current => [
      ...current,
      {
        id,
        label: taskDraft.trim(),
        nextStep: stepDraft.trim() || "Choose the next small step",
        done: false,
      },
    ]);
    setActiveTaskId(id);
    setTaskDraft("");
    setStepDraft("");
  }
  function finishSession(outcome: FocusSession["outcome"]) {
    if (!activeTask || !run) return;
    // What actually happened, not what was planned: a session ended at
    // minute 3 of 25 is a 3-minute session.
    const actualMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
    const session: FocusSession = {
      id: `${Date.now()}-focus`,
      date: today,
      minutes: actualMinutes,
      taskId: activeTask.id,
      taskLabel: activeTask.label,
      nextStep: activeTask.nextStep,
      outcome,
    };
    setSessions(current => [session, ...current]);
    onRecordSession(actualMinutes, activeTask.label);
    const now = new Date();
    pixelStore?.set(
      "focus",
      now.getMonth(),
      now.getDate(),
      outcome === "completed"
        ? "#5b63b9"
        : outcome === "continued"
          ? "#d64496"
          : "#e9b640"
    );
    if (outcome === "completed")
      setTasks(current =>
        current.map(task =>
          task.id === activeTask.id ? { ...task, done: true } : task
        )
      );
    setLastOutcome(outcome);
    setRun(null);
  }
  const sessionList = useSeeMore(sessions);
  return (
    <section
      className="journal-spread productivity-spread glass-scope"
      aria-labelledby="productivity-title"
    >
      <div className="spread-page productivity-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">mind · productivity</p>
        <h2 id="productivity-title">
          Make room for
          <br />
          <em>deep attention.</em>
        </h2>
        <p className="page-intro">
          A quieter way to plan work: choose one meaningful next step, protect a
          little time, and return when you are ready.
        </p>
        <button
          type="button"
          className="ink-button"
          onClick={() => taskInputRef.current?.focus()}
        >
          <Plus size={15} /> Add task
        </button>
      </div>
      <div className="spread-page productivity-page">
        <section className="focus-plan">
          <div className="focus-plan-heading">
            <div>
              <span>Today’s focus</span>
              <b>
                {tasks.filter(task => !task.done).length} open task
                {tasks.filter(task => !task.done).length === 1 ? "" : "s"}
              </b>
            </div>
            <small>Choose one task, then protect a small block of time.</small>
          </div>
          <div className="focus-task-list">
            {tasks.length === 0 ? (
              <p className="task-empty">
                No tasks yet. Add one below and it will appear here.
              </p>
            ) : null}
            {tasks.map(task => (
              <button
                type="button"
                className={cn(
                  activeTaskId === task.id && "active",
                  task.done && "done"
                )}
                key={task.id}
                onClick={() => setActiveTaskId(task.id)}
              >
                <span>{task.done ? "✓" : ""}</span>
                <div>
                  <b>{task.label}</b>
                  <small>Next: {task.nextStep}</small>
                </div>
              </button>
            ))}
          </div>
          <form className="focus-task-form" onSubmit={addTask}>
            <input
              ref={taskInputRef}
              value={taskDraft}
              onChange={event => setTaskDraft(event.target.value)}
              aria-label="Task"
              placeholder="Add a local task"
            />
            <input
              value={stepDraft}
              onChange={event => setStepDraft(event.target.value)}
              aria-label="Smallest next step"
              placeholder="Smallest next step"
            />
            <button type="submit">Add</button>
          </form>
        </section>
        <section className="focus-session">
          <div className="focus-session-heading">
            <div>
              <span>Now focusing</span>
              <b>{activeTask?.label || "Choose a task"}</b>
            </div>
            <small>{activeTask?.nextStep || "Add a small next step"}</small>
          </div>
          <div className="duration-picker">
            <span>Focus duration</span>
            <div>
              {[15, 25, 45, 60].map(value => (
                <button
                  key={value}
                  type="button"
                  className={cn(minutes === value && "active")}
                  onClick={() => setMinutes(value)}
                  disabled={isFocusing}
                >
                  {value} min
                </button>
              ))}
            </div>
          </div>
          <div
            className={cn(
              "focus-clock",
              timerState === "running" && "running",
              timerState === "paused" && "paused"
            )}
            role="timer"
            aria-live={timerState === "running" ? "off" : "polite"}
            aria-label={
              timerState === "running"
                ? `Focus running, ${formatSeconds(secondsLeft)} remaining`
                : timerState === "paused"
                  ? `Focus paused with ${formatSeconds(secondsLeft)} remaining`
                  : `Timer not started, ${minutes} minutes chosen`
            }
          >
            <span className={cn("focus-state-pill", timerState)}>
              {timerState === "running"
                ? "● Running"
                : timerState === "paused"
                  ? "⏸ Paused"
                  : timerState === "done"
                    ? "✓ Saved"
                    : "○ Not started"}
            </span>
            <b>{formatSeconds(secondsLeft)}</b>
            <small>
              {timerState === "running" && run
                ? `remaining · ends ${new Date(run.endsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                : timerState === "paused"
                  ? "remaining · paused"
                  : `${minutes} min chosen · nothing running`}
            </small>
          </div>
          {isFocusing ? (
            <>
              <div className="focus-run-controls">
                {isPaused ? (
                  <button type="button" onClick={resumeSession}>
                    Resume
                  </button>
                ) : (
                  <button type="button" onClick={pauseSession}>
                    Pause
                  </button>
                )}
                <button
                  type="button"
                  className="focus-cancel"
                  onClick={cancelSession}
                >
                  Discard — don’t save
                </button>
              </div>
              <div className="focus-outcomes">
                <Button
                  type="button"
                  className="ink-button"
                  onClick={() => finishSession("completed")}
                >
                  Task finished
                </Button>
                <button type="button" onClick={() => finishSession("continued")}>
                  Stop · continue later
                </button>
                <button type="button" onClick={() => finishSession("next-step")}>
                  Stop · choose next step
                </button>
              </div>
              <small className="focus-run-hint">
                Ending early saves the minutes you actually spent (
                {Math.max(1, Math.round(elapsedSeconds / 60))} so far), not the
                {" "}{run?.plannedMinutes} planned.
              </small>
            </>
          ) : (
            <Button
              type="button"
              className="ink-button"
              onClick={startSession}
              disabled={!activeTask}
            >
              {activeTask
                ? `Start ${minutes} min on “${activeTask.label}”`
                : "Add a task to start"}
            </Button>
          )}
          <label className="focus-notify">
            <input
              type="checkbox"
              checked={notifyAtEnd && notificationPermission === "granted"}
              onChange={toggleNotifications}
              disabled={!notificationsSupported}
            />
            <span>
              <b>Notify me when the session ends</b>
              <small>
                {!notificationsSupported
                  ? "This browser doesn’t support notifications — the tab title counts down instead."
                  : notificationPermission === "denied"
                    ? "Blocked in your browser’s site settings. The tab title still counts down."
                    : notifyAtEnd && notificationPermission === "granted"
                      ? "On. A system notification fires when the timer reaches zero, even if this tab is in the background."
                      : "Off. Turning it on asks your browser for permission once. The tab title counts down either way."}
              </small>
            </span>
          </label>
          {lastOutcome ? (
            <p className="focus-complete-note">
              Session saved ·{" "}
              {lastOutcome === "completed"
                ? "task marked complete"
                : lastOutcome === "continued"
                  ? "ready to continue later"
                  : "next step can be chosen when you return"}
              .
            </p>
          ) : null}
        </section>
        <section className="focus-summary">
          <div>
            <span>Focus, factually</span>
            <b>This week</b>
          </div>
          <p>
            <strong>Today:</strong> {todaySummary.sessions} session
            {todaySummary.sessions === 1 ? "" : "s"} · {todaySummary.minutes}{" "}
            minutes <span /> <strong>Week:</strong> {summary.sessions} sessions
            · {summary.minutes} minutes · {summary.completed} task
            {summary.completed === 1 ? "" : "s"} finished
          </p>
        </section>
        <section className="focus-year">
          <div>
            <span>Year in focus</span>
            <b>Long-term practice</b>
          </div>
          <PixelsGrid tracker="focus" />
        </section>
        <section className="focus-history">
          <div>
            <span>Recent focus sessions</span>
            <b>{sessions.length} saved</b>
            {lastSessions && (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setSessions(lastSessions);
                  setLastSessions(null);
                }}
              >
                Undo remove
              </button>
            )}
          </div>
          {sessions.length === 0 ? (
            <small>Your sessions will gather here.</small>
          ) : (
            sessionList.visible.map(session => (
              <article key={session.id}>
                <div>
                  <b>
                    {session.date === today ? "Today" : session.date} ·{" "}
                    {session.minutes} min · {session.taskLabel}
                  </b>
                  <small>
                    {session.nextStep} ·{" "}
                    {session.outcome === "completed"
                      ? "Task finished"
                      : session.outcome === "continued"
                        ? "Continue later"
                        : "Next step chosen"}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLastSessions(sessions);
                    setSessions(current =>
                      current.filter(item => item.id !== session.id)
                    );
                  }}
                  aria-label={`Remove ${session.minutes} minute session on ${session.taskLabel}`}
                >
                  Remove
                </button>
              </article>
            ))
          )}
          {sessionList.control}
        </section>
      </div>
    </section>
  );
}
