// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { JournalCalendar } from "@/components/JournalCalendar";
import { DayPlanner } from "@/components/DayPlanner";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { formatClockSeconds, isTimerRun, localTimingSummary, timerSecondsAt, type LocalTimerRecord, type TimerRun } from "../../lib/timeTracker";
import { JournalActions } from "./shared";
import { useRecordStore } from "@/contexts/RecordStoreContext";

const BLOCK_CATEGORIES = ["Study", "Work", "Movement", "Rest", "Social", "Life admin"];


export function TimePage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (minutes: number, label: string) => void;
}) {
  type TimeBlock = {
    id: string;
    title: string;
    category: string;
    minutes: number;
    time: string;
    done: boolean;
    /** The day the block belongs to; blocks saved before this field
     * existed are treated as today's until moved or removed. */
    date?: string;
  };
  const today = sleepDateInputValue(new Date());
  const [blocks, setBlocks] = useState<TimeBlock[]>([]);
  const [lastBlocks, setLastBlocks] = useState<TimeBlock[] | null>(null);
  const [lastRecords, setLastRecords] = useState<LocalTimerRecord[] | null>(
    null
  );
  const todaysBlocks = blocks.filter(block => (block.date ?? today) === today);
  const earlierBlocks = blocks.filter(
    block => block.date !== undefined && block.date < today
  );
  const earlierOpen = earlierBlocks.filter(block => !block.done);
  function removeBlock(block: TimeBlock) {
    setLastBlocks(blocks);
    setBlocks(current => current.filter(item => item.id !== block.id));
    if (activeBlockId === block.id) setActiveBlockId(null);
    toast(`Removed block “${block.title}”`);
  }
  function toggleBlockDone(block: TimeBlock) {
    setBlocks(current =>
      current.map(item =>
        item.id === block.id ? { ...item, done: !item.done } : item
      )
    );
  }
  function carryEarlierForward() {
    setLastBlocks(blocks);
    setBlocks(current =>
      current.map(block =>
        block.date !== undefined && block.date < today && !block.done
          ? { ...block, date: today }
          : block
      )
    );
    toast(`${earlierOpen.length} open block${earlierOpen.length === 1 ? "" : "s"} moved to today`);
  }
  function clearEarlier() {
    setLastBlocks(blocks);
    setBlocks(current =>
      current.filter(block => !(block.date !== undefined && block.date < today))
    );
    toast(`${earlierBlocks.length} earlier block${earlierBlocks.length === 1 ? "" : "s"} removed`);
  }
  const [draft, setDraft] = useState({
    title: "",
    category: "Study",
    minutes: 60,
    time: "",
  });
  const [mode, setMode] = useState<"countdown" | "countup">("countdown");
  const [timingLabel, setTimingLabel] = useState("");
  const [timingCategory, setTimingCategory] = useState("Study");
  const [countdownMinutes, setCountdownMinutes] = useState(25);
  const [seconds, setSeconds] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [alarmEnabled, setAlarmEnabled] = useState(true);
  const [alarmMessage, setAlarmMessage] = useState<string | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >(() =>
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported"
  );
  const [records, setRecords] = useState<LocalTimerRecord[]>([]);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [persistedRun, setPersistedRun] = useState<TimerRun | null>(null);
  const timerRunRef = useRef<TimerRun | null>(null);
  useMongoJournalScope({
    scope: "time",
    payload: {
      blocks,
      records,
      mode,
      timingLabel,
      timingCategory,
      countdownMinutes,
      alarmEnabled,
      activeBlockId,
      timerRun: persistedRun,
    },
    hydrate: payload => {
      if (Array.isArray(payload.blocks))
        setBlocks(payload.blocks as TimeBlock[]);
      if (Array.isArray(payload.records))
        setRecords(payload.records as LocalTimerRecord[]);
      if (payload.mode === "countdown" || payload.mode === "countup")
        setMode(payload.mode);
      if (typeof payload.timingLabel === "string")
        setTimingLabel(payload.timingLabel);
      if (typeof payload.timingCategory === "string")
        setTimingCategory(payload.timingCategory);
      if (
        typeof payload.countdownMinutes === "number" &&
        payload.countdownMinutes > 0
      ) {
        setCountdownMinutes(payload.countdownMinutes);
        setSeconds(payload.countdownMinutes * 60);
      }
      if (typeof payload.alarmEnabled === "boolean")
        setAlarmEnabled(payload.alarmEnabled);
      if (
        typeof payload.activeBlockId === "string" ||
        payload.activeBlockId === null
      )
        setActiveBlockId(payload.activeBlockId);
      if (payload.timerRun === null || isTimerRun(payload.timerRun))
        setPersistedRun(payload.timerRun);
    },
  });
  const alarmContextRef = useRef<AudioContext | null>(null);
  const totalMinutes = blocks.reduce(
    (total, block) => total + block.minutes,
    0
  );
  const summary = localTimingSummary(records, today);
  const activeBlock = blocks.find(block => block.id === activeBlockId) || null;
  const displaySeconds = seconds;
  function playTimerAlarm() {
    if (!alarmEnabled) return;
    if (alarmContextRef.current) {
      try {
        const oscillator = alarmContextRef.current.createOscillator();
        const gain = alarmContextRef.current.createGain();
        oscillator.frequency.value = 740;
        gain.gain.setValueAtTime(0.08, alarmContextRef.current.currentTime);
        oscillator.connect(gain).connect(alarmContextRef.current.destination);
        oscillator.start();
        oscillator.stop(alarmContextRef.current.currentTime + 0.45);
      } catch {
        // The visible end state remains available if a browser blocks audio.
      }
    }
    if (
      notificationPermission === "granted" &&
      typeof Notification !== "undefined"
    ) {
      try {
        new Notification("Timer complete", {
          body:
            timingLabel.trim() ||
            activeBlock?.title ||
            "Your local countdown has ended.",
        });
      } catch {
        /* Notification delivery is browser-controlled. */
      }
    }
  }
  function completeCountdown() {
    timerRunRef.current = null;
    setPersistedRun(null);
    setRunning(false);
    setSeconds(0);
    setAlarmMessage("Countdown complete");
    playTimerAlarm();
  }
  useEffect(() => {
    if (!persistedRun || running) return;
    const restoredSeconds = timerSecondsAt(persistedRun, Date.now());
    if (persistedRun.mode === "countdown" && restoredSeconds === 0) {
      setSeconds(0);
      setPersistedRun(null);
      setAlarmMessage("Countdown complete while the page was closed");
      return;
    }
    timerRunRef.current = persistedRun;
    setSeconds(restoredSeconds);
    setRunning(true);
  }, [persistedRun, running]);
  useEffect(() => {
    if (!running || !timerRunRef.current) return;
    let cancelled = false;
    let timeout: number | undefined;
    const tick = () => {
      if (cancelled || !timerRunRef.current) return;
      const next = timerSecondsAt(timerRunRef.current, Date.now());
      setSeconds(next);
      if (timerRunRef.current.mode === "countdown" && next === 0) {
        completeCountdown();
        return;
      }
      timeout = window.setTimeout(tick, 250);
    };
    timeout = window.setTimeout(tick, 0);
    const onVisibilityChange = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      if (timeout !== undefined) window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [running, notificationPermission]);
  function addBlock(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const block: TimeBlock = {
      id: `${Date.now()}-block`,
      ...draft,
      title: draft.title.trim(),
      done: false,
      date: today,
    };
    setBlocks(current =>
      [...current, block].sort((first, second) =>
        first.time.localeCompare(second.time)
      )
    );
    setDraft({ title: "", category: "Study", minutes: 60, time: "" });
    toast(`Block added${block.time ? ` at ${block.time}` : ""} · ${block.minutes} min`);
  }
  /* Open tasks can be dragged (or tapped, on phones) onto the block
     planner to fill in a block from them. */
  const journal = useRecordStore();
  const openTasks = journal
    .inScope("task")
    .map(t => ({ id: t.id, ...(t.body as { title?: string; when?: string; area?: string; done?: boolean }) }))
    .filter(t => !t.done && t.title)
    .sort((a, b) => Number(b.when === "today") - Number(a.when === "today"))
    .slice(0, 12);
  const [dropOver, setDropOver] = useState(false);
  function planTaskAsBlock(taskId: string) {
    const task = openTasks.find(t => t.id === taskId);
    if (!task?.title) return;
    setDraft(current => ({
      ...current,
      title: task.title as string,
      category: task.area && BLOCK_CATEGORIES.includes(task.area) ? task.area : current.category,
    }));
    toast(`“${task.title}” is ready — pick a time and add the block`);
  }
  function chooseCountdown(value: number) {
    if (running) return;
    setMode("countdown");
    setCountdownMinutes(value);
    setSeconds(value * 60);
    setAlarmMessage(null);
  }
  function prepareAudio() {
    if (!alarmEnabled || alarmContextRef.current) return;
    try {
      const context = new AudioContext();
      void context.resume();
      alarmContextRef.current = context;
    } catch {
      /* A visible end state still records the completed countdown. */
    }
  }
  function beginTimer() {
    prepareAudio();
    setAlarmMessage(null);
    const run: TimerRun = {
      mode,
      baseSeconds: seconds,
      startedAt: Date.now(),
      targetSeconds: mode === "countdown" ? seconds : undefined,
    };
    timerRunRef.current = run;
    setPersistedRun(run);
    setRunning(true);
  }
  function pauseTimer() {
    if (timerRunRef.current)
      setSeconds(timerSecondsAt(timerRunRef.current, Date.now()));
    timerRunRef.current = null;
    setPersistedRun(null);
    setRunning(false);
  }
  function resetTimer() {
    timerRunRef.current = null;
    setPersistedRun(null);
    setRunning(false);
    setSeconds(mode === "countdown" ? countdownMinutes * 60 : 0);
    setAlarmMessage(null);
  }
  function requestBrowserNotifications() {
    if (typeof Notification === "undefined") return;
    void Notification.requestPermission().then(permission =>
      setNotificationPermission(permission)
    );
  }
  function beginBlockTimer(block: TimeBlock) {
    setActiveBlockId(block.id);
    setTimingLabel(block.title);
    setTimingCategory(block.category);
    chooseCountdown(block.minutes);
  }
  function saveTimingRecord() {
    const currentSeconds = timerRunRef.current
      ? timerSecondsAt(timerRunRef.current, Date.now())
      : seconds;
    const recordedSeconds =
      mode === "countdown"
        ? Math.max(1, countdownMinutes * 60 - currentSeconds)
        : currentSeconds;
    if (recordedSeconds <= 0) return;
    const label =
      timingLabel.trim() || activeBlock?.title || "Local timing session";
    setRecords(current => [
      {
        id: `${Date.now()}-time`,
        date: today,
        label,
        category: timingCategory,
        mode,
        seconds: recordedSeconds,
      },
      ...current,
    ]);
    onRecord(Math.max(1, Math.round(recordedSeconds / 60)), label);
    if (activeBlockId)
      setBlocks(current =>
        current.map(block =>
          block.id === activeBlockId ? { ...block, done: true } : block
        )
      );
    resetTimer();
    setActiveBlockId(null);
    setTimingLabel("");
  }
  return (
    <section
      className="journal-spread time-spread glass-scope"
      aria-labelledby="time-title"
    >
      <div className="spread-page time-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · time</p>
        <h2 id="time-title">
          Let the day
          <br />
          <em>have some air.</em>
        </h2>
        <p className="page-intro">
          Make room for study, care, work, movement, and unplanned time. A day
          can be shaped without being overfilled.
        </p>
        <div className="time-sundial">
          <span>
            {Math.floor(totalMinutes / 60)}
            <small>h</small>
          </span>
          <b>{totalMinutes % 60} min planned</b>
        </div>
      </div>
      <div className="spread-page time-clock-page">
        <JournalCalendar />
        <DayPlanner />
        <section className="time-clock">
          <div className="time-clock-heading">
            <div>
              <span>Local task clock</span>
              <b>
                {mode === "countdown"
                  ? "Choose a window"
                  : "Track elapsed time"}
              </b>
            </div>
            <small>
              Best effort while this browser tab can run, including when hidden.
              Closing the browser or device stops it.
            </small>
          </div>
          <div className="time-mode-switch">
            <button
              type="button"
              className={cn(mode === "countdown" && "active")}
              onClick={() => {
                if (!running) {
                  setMode("countdown");
                  setSeconds(countdownMinutes * 60);
                }
              }}
            >
              Countdown
            </button>
            <button
              type="button"
              className={cn(mode === "countup" && "active")}
              onClick={() => {
                if (!running) {
                  setMode("countup");
                  setSeconds(0);
                  setAlarmMessage(null);
                }
              }}
            >
              Count up
            </button>
          </div>
          <label className="time-clock-label">
            What are you timing?
            <input
              value={timingLabel}
              onChange={event => setTimingLabel(event.target.value)}
              placeholder="e.g. Revision notes or a small admin task"
            />
          </label>
          <div className="time-clock-controls">
            <label>
              Category
              <select
                value={timingCategory}
                onChange={event => setTimingCategory(event.target.value)}
              >
                <option>Study</option>
                <option>Work</option>
                <option>Movement</option>
                <option>Rest</option>
                <option>Social</option>
                <option>Life admin</option>
              </select>
            </label>
            {mode === "countdown" ? (
              <div className="time-presets">
                {[5, 15, 25, 45, 60].map(value => (
                  <button
                    key={value}
                    type="button"
                    className={cn(countdownMinutes === value && "active")}
                    onClick={() => chooseCountdown(value)}
                    disabled={running}
                  >
                    {value} min
                  </button>
                ))}
              </div>
            ) : (
              <label className="time-alarm-toggle">
                <input
                  type="checkbox"
                  checked={alarmEnabled}
                  onChange={event => setAlarmEnabled(event.target.checked)}
                />{" "}
                Sound when a countdown ends
              </label>
            )}
          </div>
          <div
            className={cn(
              "time-clock-face",
              running && "running",
              alarmMessage && "alarming"
            )}
          >
            <span>
              {alarmMessage ||
                (running
                  ? mode === "countdown"
                    ? "Countdown in progress"
                    : "Count-up in progress"
                  : "Ready when you are")}
            </span>
            <b>{formatClockSeconds(displaySeconds)}</b>
            <small>
              {mode === "countdown"
                ? `${countdownMinutes} min chosen`
                : "Elapsed local time"}
            </small>
          </div>
          <label className="time-alarm-toggle">
            <input
              type="checkbox"
              checked={alarmEnabled}
              onChange={event => setAlarmEnabled(event.target.checked)}
            />{" "}
            Page-active sound alarm when a countdown ends
          </label>
          {notificationPermission === "unsupported" ? (
            <small className="time-notification-note">
              This browser does not support notifications; the in-page
              completion state still appears.
            </small>
          ) : notificationPermission !== "granted" ? (
            <button
              type="button"
              className="time-notification-button"
              onClick={requestBrowserNotifications}
            >
              Allow browser reminder
            </button>
          ) : (
            <small className="time-notification-note">
              Browser reminder enabled for this device.
            </small>
          )}
          <div className="time-clock-actions">
            {running ? (
              <button type="button" onClick={pauseTimer}>
                Pause
              </button>
            ) : (
              <button type="button" onClick={beginTimer}>
                {seconds > 0 &&
                (mode === "countup" || seconds < countdownMinutes * 60)
                  ? "Resume"
                  : "Start"}
              </button>
            )}
            <button type="button" onClick={resetTimer}>
              Reset
            </button>
            <button
              type="button"
              className="time-save"
              onClick={saveTimingRecord}
              disabled={
                mode === "countup"
                  ? seconds === 0
                  : seconds === countdownMinutes * 60
              }
            >
              Save to local time log
            </button>
          </div>
          {alarmMessage ? (
            <div className="time-alarm-state">
              <b>Timer ended</b>
              <span>
                Dismiss it or save this local timing session. No alert is sent
                outside this open page.
              </span>
              <button type="button" onClick={() => setAlarmMessage(null)}>
                Dismiss
              </button>
            </div>
          ) : null}
        </section>
        <section
          className={cn("time-block-planner", dropOver && "is-drop-over")}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes("application/x-task-id")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
            setDropOver(true);
          }}
          onDragLeave={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOver(false);
          }}
          onDrop={event => {
            const id = event.dataTransfer.getData("application/x-task-id");
            setDropOver(false);
            if (!id) return;
            event.preventDefault();
            planTaskAsBlock(id);
          }}
        >
          <div className="time-section-heading">
            <div>
              <span>Plan a block</span>
              <b>Optional structure</b>
            </div>
            <small>A plan can become a timer when you are ready.</small>
          </div>
          {openTasks.length > 0 && (
            <div className="time-task-tray">
              <small>Drag a task here, or tap one, to plan a block for it</small>
              <div>
                {openTasks.map(task => (
                  <button
                    type="button"
                    key={task.id}
                    draggable
                    onDragStart={event => {
                      event.dataTransfer.setData("application/x-task-id", task.id);
                      event.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => planTaskAsBlock(task.id)}
                  >
                    {task.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          <form className="time-form" onSubmit={addBlock}>
            <label>
              Time block
              <input
                value={draft.title}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                placeholder="e.g. Review lecture notes"
              />
            </label>
            <div>
              <label>
                Start time
                <input
                  type="time"
                  value={draft.time}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      time: event.target.value,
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
                  <option>Work</option>
                  <option>Movement</option>
                  <option>Rest</option>
                  <option>Social</option>
                  <option>Life admin</option>
                </select>
              </label>
            </div>
            <label className="duration-control">
              Planned duration <b>{draft.minutes} min</b>
              <input
                type="range"
                min="15"
                max="240"
                step="15"
                value={draft.minutes}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    minutes: Number(event.target.value),
                  }))
                }
              />
            </label>
            <Button className="ink-button" type="submit">
              <Plus size={15} /> Add block
            </Button>
          </form>
        </section>
        <section className="time-facts">
          <div>
            <span>Time, factually</span>
            <b>{formatClockSeconds(summary.todaySeconds)} today</b>
          </div>
          <p>
            {summary.todaySessions
              ? `${summary.todaySessions} local session${summary.todaySessions === 1 ? "" : "s"} saved · ${formatClockSeconds(summary.countdownSeconds)} countdown · ${formatClockSeconds(summary.countupSeconds)} count-up.`
              : "Save a local timing session to see a factual picture of your day here."}
          </p>
        </section>
        <section className="time-ribbon">
          <div>
            <span>Today’s blocks</span>
            <b>
              {todaysBlocks.filter(block => !block.done).length} open
              {lastBlocks && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setBlocks(lastBlocks);
                    setLastBlocks(null);
                  }}
                >
                  Undo
                </button>
              )}
            </b>
          </div>
          {earlierBlocks.length > 0 && (
            <div className="time-earlier">
              <small>
                {earlierBlocks.length} block
                {earlierBlocks.length === 1 ? "" : "s"} from earlier days
                {earlierOpen.length ? ` (${earlierOpen.length} still open)` : ""}.
              </small>
              {earlierOpen.length > 0 && (
                <button type="button" onClick={carryEarlierForward}>
                  Bring open ones to today
                </button>
              )}
              <button type="button" onClick={clearEarlier}>
                Clear earlier
              </button>
            </div>
          )}
          {todaysBlocks.length === 0 ? (
            <small>
              Start with one block that would make your day feel more
              intentional.
            </small>
          ) : (
            todaysBlocks.map(block => (
              <article
                className={cn(
                  block.category.toLowerCase().replace(" ", "-"),
                  block.done && "done",
                  activeBlockId === block.id && "is-active"
                )}
                key={block.id}
              >
                <i>{block.time || "—"}</i>
                <p>
                  <b>{block.title}</b>
                  <small>
                    {block.category} · {block.minutes} minutes
                    {block.done ? " · done" : ""}
                  </small>
                </p>
                <div className="time-block-actions">
                  <button
                    type="button"
                    onClick={() => beginBlockTimer(block)}
                    disabled={running || block.done}
                  >
                    {block.done
                      ? "Saved"
                      : activeBlockId === block.id
                        ? "Ready"
                        : "Use timer"}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBlockDone(block)}
                    aria-label={
                      block.done
                        ? `Reopen ${block.title}`
                        : `Mark ${block.title} done without timing it`
                    }
                    title={
                      block.done
                        ? "Reopen"
                        : "Mark done without timing it"
                    }
                  >
                    {block.done ? "Reopen" : "✓"}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeBlock(block)}
                    aria-label={`Remove block ${block.title}`}
                    title="Remove"
                  >
                    ×
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
        <section className="time-history">
          <div>
            <span>Recent timing</span>
            <b>
              · {records.length} saved
              {lastRecords && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setRecords(lastRecords);
                    setLastRecords(null);
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {records.length === 0 ? (
            <small>
              Saved countdowns and count-up sessions remain on this page only.
            </small>
          ) : (
            records.slice(0, 5).map(record => (
              <article key={record.id}>
                <div>
                  <b>
                    {formatClockSeconds(record.seconds)} · {record.label}
                  </b>
                  <small>
                    {record.date === today ? "Today" : record.date} ·{" "}
                    {record.category} ·{" "}
                    {record.mode === "countdown" ? "Countdown" : "Count up"}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLastRecords(records);
                    setRecords(current =>
                      current.filter(item => item.id !== record.id)
                    );
                    toast(`Removed ${formatClockSeconds(record.seconds)} · ${record.label}`);
                  }}
                  aria-label={`Remove ${record.label}`}
                >
                  Remove
                </button>
              </article>
            ))
          )}
        </section>
      </div>
    </section>
  );
}
