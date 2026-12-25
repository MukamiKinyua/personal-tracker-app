// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { formatStudyTimer, studyTimeSummary, type StudySessionRecord } from "../../lib/studyTracker";
import { SessionQuickPicks } from "./StudiesExtras";
import { JournalActions } from "./shared";


export function StudyWorkbenchPage({
  onContents,
  onCover,
  onCourses,
  onAssignments,
  onExams,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onCourses: () => void;
  onAssignments: () => void;
  onExams: () => void;
  onRecord: (minutes: number, label: string) => void;
}) {
  const today = sleepDateInputValue(new Date());
  const [topic, setTopic] = useState("");
  const [contextType, setContextType] = useState("Course");
  const [contextName, setContextName] = useState("");
  const [method, setMethod] = useState("Active recall");
  const [nextStep, setNextStep] = useState("");
  const [interruption, setInterruption] = useState("");
  const [duration, setDuration] = useState(25);
  /**
   * A running focus block or break is a wall-clock end time, so the clock is
   * right whenever a throttled background tab wakes up, and it survives a
   * reload. `pausedRemaining` holds the seconds left while paused.
   */
  type StudyRun = {
    mode: "focus" | "break";
    endsAt: number;
    pausedRemaining: number | null;
    plannedSeconds: number;
    topic: string;
  };
  const [run, setRun] = useState<StudyRun | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  const [awaitingOutcome, setAwaitingOutcome] = useState(false);
  const [sessions, setSessions] = useState<StudySessionRecord[]>([]);
  const [lastSessions, setLastSessions] = useState<StudySessionRecord[] | null>(
    null
  );
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    outcome: "Finished",
    nextStep: "",
  });
  useMongoJournalScope({
    scope: "study-sessions",
    payload: { sessions, run, awaitingOutcome },
    hydrate: payload => {
      if (Array.isArray(payload.sessions))
        setSessions(payload.sessions as StudySessionRecord[]);
      if (payload.run && typeof payload.run === "object") {
        const stored = payload.run as StudyRun;
        setRun(stored);
        if (stored.topic) setTopic(current => current || stored.topic);
      }
      if (typeof payload.awaitingOutcome === "boolean")
        setAwaitingOutcome(payload.awaitingOutcome);
    },
  });
  const summary = studyTimeSummary(sessions, today);
  const allMinutes = sessions.reduce(
    (total, session) => total + session.minutes,
    0
  );
  const isPaused = run !== null && run.pausedRemaining !== null;
  const isRunning = run !== null && !isPaused;
  const isBreak = run?.mode === "break";
  const remainingSeconds = run
    ? isPaused
      ? run.pausedRemaining!
      : Math.max(0, Math.round((run.endsAt - tick) / 1000))
    : duration * 60;
  const elapsedSeconds = run ? run.plannedSeconds - remainingSeconds : 0;
  const hasStarted = run !== null && run.mode === "focus";

  useEffect(() => {
    if (!isRunning) return;
    const interval = window.setInterval(() => setTick(Date.now()), 1000);
    const onVisible = () => setTick(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    setTick(Date.now());
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isRunning]);
  useEffect(() => {
    if (!isRunning || remainingSeconds !== 0) return;
    if (run?.mode === "break") {
      setRun(null);
      toast("Break over — ready when you are");
    } else {
      // Keep the finished run so the outcome step can read its length.
      setRun(current => (current ? { ...current, pausedRemaining: 0 } : null));
      setAwaitingOutcome(true);
    }
  }, [isRunning, remainingSeconds, run?.mode]);
  useEffect(() => {
    if (!run || awaitingOutcome) {
      document.title = "Glory Mukami's Personal Tracker";
      return;
    }
    document.title = `${isPaused ? "⏸" : run.mode === "break" ? "◐" : "●"} ${formatStudyTimer(remainingSeconds)} · study`;
    return () => {
      document.title = "Glory Mukami's Personal Tracker";
    };
  }, [run, isPaused, remainingSeconds, awaitingOutcome]);

  function selectDuration(value: number) {
    setDuration(value);
  }
  function startSession() {
    if (!topic.trim()) return;
    const now = Date.now();
    setAwaitingOutcome(false);
    setRun({
      mode: "focus",
      endsAt: now + duration * 60_000,
      pausedRemaining: null,
      plannedSeconds: duration * 60,
      topic: topic.trim(),
    });
  }
  function pauseRun() {
    if (!run || isPaused) return;
    setRun({ ...run, pausedRemaining: remainingSeconds });
  }
  function resumeRun() {
    if (!run || !isPaused) return;
    // Resume continues from where it paused — it never restarts the block.
    setRun({
      ...run,
      endsAt: Date.now() + run.pausedRemaining! * 1000,
      pausedRemaining: null,
    });
  }
  function discardRun() {
    setRun(null);
    setAwaitingOutcome(false);
    toast("Session discarded — nothing was saved");
  }
  function saveOutcome(outcome: string) {
    const completedMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
    const record: StudySessionRecord = {
      id: `${Date.now()}-study`,
      date: today,
      minutes: completedMinutes,
      topic: topic.trim() || "Study session",
      contextType,
      contextName: contextName.trim(),
      method,
      outcome,
      nextStep: nextStep.trim(),
      interruption: interruption.trim(),
    };
    setSessions(current => [record, ...current]);
    onRecord(completedMinutes, record.topic);
    setRun(null);
    setAwaitingOutcome(false);
    setTopic("");
    setContextName("");
    setNextStep("");
    setInterruption("");
    toast(`${completedMinutes} min on ${record.topic} saved · ${outcome}`);
  }
  function beginBreak() {
    setAwaitingOutcome(false);
    setRun({
      mode: "break",
      endsAt: Date.now() + 5 * 60_000,
      pausedRemaining: null,
      plannedSeconds: 5 * 60,
      topic: "",
    });
  }
  function removeSession(session: StudySessionRecord) {
    setLastSessions(sessions);
    setSessions(current => current.filter(item => item.id !== session.id));
    toast(`Removed ${session.minutes} min on ${session.topic}`);
  }
  function saveEdit(id: string) {
    setSessions(current =>
      current.map(session =>
        session.id === id
          ? {
              ...session,
              outcome: editDraft.outcome,
              nextStep: editDraft.nextStep.trim(),
            }
          : session
      )
    );
    setEditId(null);
  }
  return (
    <section
      className="journal-spread study-spread glass-scope"
      aria-labelledby="study-title"
    >
      <div className="spread-page study-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · education · study sessions</p>
        <h2 id="study-title">
          Give focus
          <br />
          <em>one clear shape.</em>
        </h2>
        <p className="page-intro">
          Plan one intention, choose a small window, and notice distractions
          without turning them into a failure.
        </p>
        <div className="study-orbit">
          <span>{allMinutes}</span>
          <small>minutes held</small>
        </div>
      </div>
      <div className="spread-page study-workbench">
        <SessionQuickPicks
          onPick={(type, name) => {
            setContextType(type);
            setContextName(name);
            setTopic(current => current || name);
          }}
        />
        <section className="study-context">
          <div>
            <span>What are you studying?</span>
            <b>Local academic focus</b>
          </div>
          <input
            value={topic}
            onChange={event => setTopic(event.target.value)}
            aria-label="Topic or study intention"
            placeholder="Topic or study intention"
          />
          <div className="study-context-fields">
            <label>
              Connected to
              <select
                value={contextType}
                onChange={event => setContextType(event.target.value)}
              >
                <option>Course</option>
                <option>Assignment</option>
                <option>Exam</option>
                <option>Independent study</option>
              </select>
            </label>
            <label>
              Course, assignment, or exam
              <input
                value={contextName}
                onChange={event => setContextName(event.target.value)}
                placeholder="Optional context"
              />
            </label>
            <label>
              Method
              <select
                value={method}
                onChange={event => setMethod(event.target.value)}
              >
                <option>Active recall</option>
                <option>Practice questions</option>
                <option>Reading</option>
                <option>Mock exam</option>
                <option>Review notes</option>
              </select>
            </label>
          </div>
          <label className="study-next-step">
            Next smallest action
            <input
              value={nextStep}
              onChange={event => setNextStep(event.target.value)}
              placeholder="e.g. Answer questions 1–5"
            />
          </label>
        </section>
        <section
          className={cn(
            "study-timer",
            isBreak && "break-mode",
            isPaused && !awaitingOutcome && "paused-mode"
          )}
          role="timer"
          aria-label={
            awaitingOutcome
              ? "Session finished, choose an outcome"
              : isBreak
                ? `Break, ${formatStudyTimer(remainingSeconds)} left`
                : isRunning
                  ? `Focus running, ${formatStudyTimer(remainingSeconds)} left`
                  : isPaused
                    ? `Focus paused, ${formatStudyTimer(remainingSeconds)} left`
                    : `Not started, ${duration} minutes chosen`
          }
        >
          <div className="study-timer-top">
            <div>
              <span className={cn("study-state", isRunning && "running")}>
                {awaitingOutcome
                  ? "✓ Session finished"
                  : isBreak
                    ? isPaused
                      ? "⏸ Break paused"
                      : "◐ Break running"
                    : isRunning
                      ? "● Focus running"
                      : isPaused
                        ? "⏸ Focus paused"
                        : "○ Not started"}
              </span>
              <b>{formatStudyTimer(remainingSeconds)}</b>
              <small>
                {awaitingOutcome && run
                  ? `${Math.max(1, Math.round(elapsedSeconds / 60))} min will be saved`
                  : isBreak
                    ? "A short pause is part of the work."
                    : run && isRunning
                      ? `ends ${new Date(run.endsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · ${run.topic}`
                      : run && isPaused
                        ? `paused · ${run.topic}`
                        : `${duration} minute session`}
              </small>
            </div>
            <div className="study-lengths">
              {[15, 25, 45, 60].map(value => (
                <button
                  type="button"
                  key={value}
                  className={cn(duration === value && "active")}
                  onClick={() => selectDuration(value)}
                  disabled={run !== null}
                  aria-pressed={duration === value}
                >
                  {value} min
                </button>
              ))}
            </div>
          </div>
          {awaitingOutcome ? (
            <div className="study-outcomes">
              <span>How should this session be held?</span>
              <button type="button" onClick={() => saveOutcome("Finished")}>
                Finished
              </button>
              <button
                type="button"
                onClick={() => saveOutcome("Continue later")}
              >
                Continue later
              </button>
              <button
                type="button"
                onClick={() => saveOutcome("Choose next step")}
              >
                Choose next step
              </button>
              <button
                type="button"
                className="study-discard"
                onClick={discardRun}
              >
                Discard — don’t save
              </button>
            </div>
          ) : (
            <div className="study-timer-actions">
              {isRunning ? (
                <button type="button" onClick={pauseRun}>
                  Pause
                </button>
              ) : isPaused ? (
                <button type="button" onClick={resumeRun}>
                  {isBreak ? "Resume break" : "Resume focus"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startSession}
                  disabled={!topic.trim()}
                >
                  {topic.trim()
                    ? `Start ${duration} min on “${topic.trim()}”`
                    : "Name a topic to start"}
                </button>
              )}
              {hasStarted ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setRun(current =>
                        current
                          ? { ...current, pausedRemaining: remainingSeconds }
                          : null
                      );
                      setAwaitingOutcome(true);
                    }}
                  >
                    End session
                  </button>
                  <button
                    type="button"
                    className="study-discard"
                    onClick={discardRun}
                  >
                    Discard
                  </button>
                </>
              ) : null}
              {!run ? (
                <button
                  type="button"
                  className="study-break"
                  onClick={beginBreak}
                >
                  Take 5 min break
                </button>
              ) : isBreak ? (
                <button
                  type="button"
                  className="study-discard"
                  onClick={discardRun}
                >
                  End break
                </button>
              ) : null}
            </div>
          )}
        </section>
        <section className="study-session-note">
          <label>
            If something pulled you away{" "}
            <small>optional, simply notice it</small>
            <input
              value={interruption}
              onChange={event => setInterruption(event.target.value)}
              placeholder="e.g. Notifications, tiredness, an errand"
            />
          </label>
        </section>
        <section className="study-summary">
          <div>
            <span>Study time, factually</span>
            <b>
              {summary.todayMinutes} min today · {summary.weekMinutes} min this
              week
            </b>
          </div>
          <p>
            {summary.dominantContext
              ? `${summary.dominantContext} is the largest local study context in this seven-day view.`
              : "Finish a local session to see a factual study pattern here."}
          </p>
          <div>
            <button type="button" onClick={onCourses}>
              Courses
            </button>
            <button type="button" onClick={onAssignments}>
              Assignments
            </button>
            <button type="button" onClick={onExams}>
              Exams
            </button>
          </div>
        </section>
        <section className="study-history-workbench">
          <div>
            <span>Recent study sessions</span>
            <b>· {sessions.length} saved</b>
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
            <small>
              Your completed sessions will build a kinder local record of your
              effort here.
            </small>
          ) : (
            sessions.slice(0, 6).map(session => (
              <article key={session.id}>
                <div>
                  <b>
                    {session.minutes} min · {session.topic}
                  </b>
                  <small>
                    {session.date} · {session.contextType}
                    {session.contextName
                      ? `: ${session.contextName}`
                      : ""} · {session.method} · {session.outcome}
                  </small>
                  {session.nextStep ? <em>Next: {session.nextStep}</em> : null}
                  {session.interruption ? (
                    <em>Noticed: {session.interruption}</em>
                  ) : null}
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditId(session.id);
                      setEditDraft({
                        outcome: session.outcome,
                        nextStep: session.nextStep,
                      });
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSession(session)}
                    aria-label={`Remove ${session.minutes} minute session on ${session.topic}`}
                  >
                    Remove
                  </button>
                </div>
                {editId === session.id ? (
                  <div className="study-edit">
                    <select
                      value={editDraft.outcome}
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          outcome: event.target.value,
                        }))
                      }
                    >
                      <option>Finished</option>
                      <option>Continue later</option>
                      <option>Choose next step</option>
                    </select>
                    <input
                      value={editDraft.nextStep}
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          nextStep: event.target.value,
                        }))
                      }
                      placeholder="Next step"
                    />
                    <button type="button" onClick={() => saveEdit(session.id)}>
                      Save
                    </button>
                  </div>
                ) : null}
              </article>
            ))
          )}
        </section>
      </div>
    </section>
  );
}
