// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useMemo, useState } from "react";
import { ArrowRight, Dumbbell } from "lucide-react";
import { localCalendarDay, shiftDayKey } from "@/lib/core/datetime";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { portraitDayAnchors, portraitDayRegion } from "../../lib/portraitScene";
import { pixelsCellKey } from "../../lib/pixelsTracker";
import { portraitMonthsForYear, toggleAnnualSlotFill } from "../../lib/journalState";
import { type InsightActivity, JournalActions, PixelsGrid, PixelsTrackerContext } from "./shared";
import "../../page-additions.css";


const colorKey = [
  { name: "Quiet Rest", value: "#42305f" },
  { name: "Gentle", value: "#1987b9" },
  { name: "Strong", value: "#d238a4" },
  { name: "Peak", value: "#f1b633" },
];


const portraitThemes = [
  { id: "undersea", label: "Undersea", note: "Mermaids & coral" },
  { id: "nocturne", label: "Nocturne", note: "Moonlit garden" },
  { id: "peacock", label: "Peacock", note: "Feathers & bloom" },
] as const;


const portraitMonthPositions = [
  [74, 132, -12],
  [224, 107, 6],
  [374, 140, 12],
  [112, 263, 9],
  [250, 244, -5],
  [390, 270, 7],
  [76, 405, -10],
  [224, 388, 4],
  [374, 410, -6],
  [118, 532, 5],
  [258, 525, -9],
  [394, 530, 9],
] as const;


export function AnnualPortraitPage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
}) {
  type PortraitTheme = (typeof portraitThemes)[number]["id"];
  type PortraitFills = Record<string, string>;
  const today = new Date();
  const [portraitYear, setPortraitYear] = useState(today.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(today.getMonth());
  const [selectedColor, setSelectedColor] = useState(colorKey[2].value);
  const [theme, setTheme] = useState<PortraitTheme>(() => {
    const requestedTheme = new URLSearchParams(window.location.search).get(
      "portraitTheme"
    );
    return portraitThemes.some(option => option.id === requestedTheme)
      ? (requestedTheme as PortraitTheme)
      : "undersea";
  });
  // Fills are kept per year so stepping the year shows that year's marks,
  // not the same twelve months again under a different heading.
  const [fillsByYear, setFillsByYear] = useState<Record<string, PortraitFills>>(
    {}
  );
  const [lastFillsByYear, setLastFillsByYear] = useState<Record<
    string,
    PortraitFills
  > | null>(null);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [startPoint, setStartPoint] = useState({ x: 0, y: 0 });
  const [startOffset, setStartOffset] = useState({ x: 0, y: 0 });
  const yearKey = String(portraitYear);
  const fills = fillsByYear[yearKey] ?? {};
  const portraitMonths = useMemo(
    () => portraitMonthsForYear(portraitYear),
    [portraitYear]
  );
  const [monthName, daysInMonth] = portraitMonths[selectedMonth];
  const filledCount = Object.keys(fills).length;
  const colorNameFor = (value: string) =>
    colorKey.find(color => color.value === value)?.name ?? "a retired colour";

  useMongoJournalScope({
    scope: "annual-portrait",
    payload: { fillsByYear, theme, selectedColor, portraitYear },
    hydrate: payload => {
      if (payload.fillsByYear && typeof payload.fillsByYear === "object")
        setFillsByYear(payload.fillsByYear as Record<string, PortraitFills>);
      if (
        typeof payload.theme === "string" &&
        portraitThemes.some(option => option.id === payload.theme)
      )
        setTheme(payload.theme as PortraitTheme);
      if (
        typeof payload.selectedColor === "string" &&
        colorKey.some(color => color.value === payload.selectedColor)
      )
        setSelectedColor(payload.selectedColor);
      if (
        typeof payload.portraitYear === "number" &&
        Number.isInteger(payload.portraitYear)
      )
        setPortraitYear(payload.portraitYear);
    },
  });

  function updateFill(year: number, monthIndex: number, day: number) {
    const key = `${monthIndex}-${day}`;
    const targetYear = String(year);
    const current = fillsByYear[targetYear] ?? {};
    const monthLabel = portraitMonthsForYear(year)[monthIndex]?.[0] ?? "Portrait";
    const wasFilled = Boolean(current[key]);
    setLastFillsByYear(fillsByYear);
    setFillsByYear(all => ({
      ...all,
      [targetYear]: toggleAnnualSlotFill(
        all[targetYear] ?? {},
        monthIndex,
        day,
        selectedColor
      ),
    }));
    onRecord({
      module: "Portrait",
      amount: 1,
      label: `${monthLabel} ${day} ${year} ${wasFilled ? "cleared" : `filled · ${colorNameFor(selectedColor)}`}`,
    });
    toast(
      wasFilled
        ? `${monthLabel} ${day} cleared`
        : `${monthLabel} ${day} filled · ${colorNameFor(selectedColor)}`
    );
  }

  function logToday() {
    const now = new Date();
    if (now.getFullYear() !== portraitYear) setPortraitYear(now.getFullYear());
    setSelectedMonth(now.getMonth());
    updateFill(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function clearYear() {
    if (filledCount === 0) {
      toast(`${portraitYear} is already blank`);
      return;
    }
    setLastFillsByYear(fillsByYear);
    setFillsByYear(all => {
      const { [yearKey]: _cleared, ...rest } = all;
      return rest;
    });
    toast(`${portraitYear} cleared — Undo last brings it back`);
  }

  function beginPan(event: React.PointerEvent<HTMLDivElement>) {
    setIsDragging(true);
    setStartPoint({ x: event.clientX, y: event.clientY });
    setStartOffset(offset);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function continuePan(event: React.PointerEvent<HTMLDivElement>) {
    if (!isDragging) return;
    setOffset({
      x: startOffset.x + (event.clientX - startPoint.x) / scale,
      y: startOffset.y + (event.clientY - startPoint.y) / scale,
    });
  }

  const todayLabel = today.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });

  return (
    <section
      className="journal-spread annual-portrait-spread glass-scope"
      aria-labelledby="portrait-title"
    >
      <div className="spread-page portrait-copy-page">
        <JournalActions onContents={onContents} onCover={onCover} />
        <div className="portrait-editorial-surface">
          <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">fitness · annual portrait</p>
          <h2 id="portrait-title">
            A year of
            <br />
            <em>movement</em>
          </h2>
          <p className="page-intro">
            All twelve months live inside one painted world. Pick a year,
            choose your movement colour, then fill or clear any dated slot.
            Marks are set by hand here and kept per year.
          </p>
          <div className="portrait-year-select">
            <span>Portrait year</span>
            <button
              type="button"
              onClick={() => setPortraitYear(year => year - 1)}
              aria-label="Previous portrait year"
            >
              −
            </button>
            <b>{portraitYear}</b>
            <button
              type="button"
              onClick={() => setPortraitYear(year => year + 1)}
              aria-label="Next portrait year"
            >
              +
            </button>
            <small aria-live="polite">
              {filledCount === 0
                ? "No days marked yet"
                : `${filledCount} day${filledCount === 1 ? "" : "s"} marked`}
            </small>
          </div>
          <div className="portrait-theme-selector" aria-label="Portrait theme">
            {portraitThemes.map(option => (
              <button
                key={option.id}
                type="button"
                onClick={() => setTheme(option.id)}
                className={cn(theme === option.id && "selected")}
                aria-pressed={theme === option.id}
              >
                <b>{option.label}</b>
                <small>{option.note}</small>
              </button>
            ))}
          </div>
          <div className="color-key" aria-label="Movement colour key">
            {colorKey.map(color => (
              <button
                type="button"
                key={color.value}
                onClick={() => setSelectedColor(color.value)}
                className={cn(selectedColor === color.value && "selected")}
                aria-pressed={selectedColor === color.value}
              >
                <i style={{ background: color.value }} />
                <span>{color.name}</span>
              </button>
            ))}
          </div>
          <div className="portrait-tools">
            <button type="button" onClick={clearYear}>
              Clear {portraitYear}
            </button>
            <button
              type="button"
              onClick={logToday}
              title={`Marks ${todayLabel} ${today.getFullYear()} with ${colorNameFor(selectedColor)}`}
            >
              Mark today ({todayLabel}) <ArrowRight size={14} />
            </button>
            {lastFillsByYear ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setFillsByYear(lastFillsByYear);
                  setLastFillsByYear(null);
                  toast("Portrait restored");
                }}
              >
                Undo last
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="spread-page annual-canvas-page">
        <PixelsGrid tracker="movement" />
        <FitnessOverview onRecord={onRecord} />
        <div className="canvas-toolbar">
          <span>
            {monthName} · {daysInMonth} days
          </span>
          <div>
            <button
              type="button"
              onClick={() => setScale(value => Math.max(0.75, value - 0.15))}
              aria-label="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setScale(value => Math.min(1.55, value + 0.15))}
              aria-label="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => {
                setScale(1);
                setOffset({ x: 0, y: 0 });
              }}
              aria-label="Reset portrait view"
            >
              Reset
            </button>
          </div>
        </div>
        <div className="annual-portrait-viewport">
          <div
            className={cn("annual-portrait-canvas", `theme-${theme}`)}
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            }}
            onPointerDown={beginPan}
            onPointerMove={continuePan}
            onPointerUp={() => setIsDragging(false)}
            onPointerCancel={() => setIsDragging(false)}
          >
            <div className="annual-canvas-title">
              <span>{portraitYear} movement story</span>
              <b>drag to explore</b>
            </div>
            <svg
              className="annual-scene-svg"
              viewBox="0 0 500 640"
              role="img"
              aria-label={`${portraitThemes.find(option => option.id === theme)?.label} annual movement portrait for ${portraitYear} with all twelve monthly daily regions`}
            >
              <PortraitSceneBackdrop theme={theme} />
              {portraitMonths.map(([name, dayCount], monthIndex) => (
                <AnnualMonthObject
                  key={name}
                  name={name}
                  dayCount={dayCount}
                  monthIndex={monthIndex}
                  theme={theme}
                  position={portraitMonthPositions[monthIndex]!}
                  isSelected={selectedMonth === monthIndex}
                  fills={fills}
                  colorNameFor={colorNameFor}
                  onSelect={() => setSelectedMonth(monthIndex)}
                  onFill={day => updateFill(portraitYear, monthIndex, day)}
                />
              ))}
            </svg>
          </div>
        </div>
        <div className="selected-month-detail">
          <div>
            <p>
              {monthName} {portraitYear} · {daysInMonth} exact daily regions
            </p>
            <b>Tap a coloured scene mark to fill or clear it</b>
            <small>
              Each small shell, bloom, or feather-mark represents one dated day;
              the selected colour fills that bounded illustration region.
            </small>
          </div>
        </div>
        <PortraitCompare fillsByYear={fillsByYear} currentYear={portraitYear} colorKey={colorKey} />
      </div>
    </section>
  );
}


function FitnessOverview({
  onRecord,
}: {
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
}) {
  type FitnessSession = {
    id: string;
    at: string;
    day: string;
    focus: string;
    minutes: number;
    note: string;
  };
  type RecoveryCheck = { value: string; day: string };
  const pixelStore = useContext(PixelsTrackerContext);
  const [focus, setFocus] = useState("Mobility");
  const [time, setTime] = useState("18 min");
  const [recoveryCheck, setRecoveryCheck] = useState<RecoveryCheck | null>(
    null
  );
  const [sessions, setSessions] = useState<FitnessSession[]>([]);
  const [lastSessions, setLastSessions] = useState<FitnessSession[] | null>(
    null
  );
  const [weeklyGoal, setWeeklyGoal] = useState(3);
  const [note, setNote] = useState("");
  const today = localCalendarDay(new Date());
  const weekStart = shiftDayKey(today, -6);

  useMongoJournalScope({
    scope: "fitness-overview",
    payload: { sessions, weeklyGoal, recoveryCheck, focus, time },
    hydrate: payload => {
      if (Array.isArray(payload.sessions))
        setSessions(
          (payload.sessions as FitnessSession[]).filter(
            session => session && typeof session.day === "string"
          )
        );
      if (
        typeof payload.weeklyGoal === "number" &&
        payload.weeklyGoal >= 1 &&
        payload.weeklyGoal <= 14
      )
        setWeeklyGoal(payload.weeklyGoal);
      if (
        payload.recoveryCheck &&
        typeof payload.recoveryCheck === "object" &&
        typeof (payload.recoveryCheck as RecoveryCheck).day === "string"
      )
        setRecoveryCheck(payload.recoveryCheck as RecoveryCheck);
      if (typeof payload.focus === "string") setFocus(payload.focus);
      if (typeof payload.time === "string") setTime(payload.time);
    },
  });

  // "Past 7 days" rather than a calendar week: it reads the same on a Monday
  // as on a Sunday, and never shows a zero just because the week rolled over.
  const recent = sessions.filter(
    session => session.day >= weekStart && session.day <= today
  );
  const minutes = recent.reduce((total, session) => total + session.minutes, 0);
  const workouts = recent.length;
  const recovery =
    recoveryCheck && recoveryCheck.day === today ? recoveryCheck.value : null;
  const recommendation =
    focus === "Strength"
      ? "Glute bridge + side plank foundation"
      : focus === "Core"
        ? "Bicycle crunches + side plank reach"
        : "Gentle mobility and lower-body flow";

  function logSession() {
    const addedMinutes = Number.parseInt(time, 10) || 15;
    const now = new Date();
    const trimmed = note.trim();
    setLastSessions(sessions);
    setSessions(current =>
      [
        {
          id: `fitness-${now.getTime()}`,
          at: now.toISOString(),
          day: localCalendarDay(now),
          focus,
          minutes: addedMinutes,
          note: trimmed,
        },
        ...current,
      ].slice(0, 200)
    );
    // Same automatic mark Workout Studio makes; a key set by hand today wins.
    const existing =
      pixelStore?.records.movement?.[
        pixelsCellKey(now.getMonth(), now.getDate())
      ];
    if (!existing)
      pixelStore?.set("movement", now.getMonth(), now.getDate(), "#06b6d4");
    onRecord({
      module: "Portrait",
      amount: 1,
      label: `${focus} session logged · ${addedMinutes} min${trimmed ? ` · ${trimmed}` : ""}`,
    });
    setNote("");
    toast(`${focus} session logged · ${addedMinutes} min`);
  }

  function removeSession(session: FitnessSession) {
    setLastSessions(sessions);
    setSessions(current => current.filter(item => item.id !== session.id));
    toast("Session removed — Undo last brings it back");
  }

  function setRecovery(value: string) {
    setRecoveryCheck(current =>
      current && current.day === today && current.value === value
        ? null
        : { value, day: today }
    );
  }

  const formatWhen = (session: FitnessSession) =>
    new Date(session.at).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });

  return (
    <section className="fitness-overview" aria-label="Fitness overview">
      <div className="fitness-overview-heading">
        <span>Fitness overview</span>
        <b>Past 7 days</b>
      </div>
      <div className="fitness-summary">
        <article>
          <b>{minutes}</b>
          <small>movement min</small>
        </article>
        <article>
          <b>{workouts}</b>
          <small>{workouts === 1 ? "session" : "sessions"}</small>
        </article>
        <article>
          <b>{recovery ?? "—"}</b>
          <small>{recovery ? "recovery today" : "recovery not checked"}</small>
        </article>
      </div>
      <div className="fitness-progress">
        <div className="fitness-goal-row">
          <span>Movement goal · 7 days</span>
          <div
            className="fitness-goal-stepper"
            role="group"
            aria-label="Set movement goal in sessions per 7 days"
          >
            <button
              type="button"
              onClick={() => setWeeklyGoal(value => Math.max(1, value - 1))}
              aria-label="Decrease goal"
              disabled={weeklyGoal <= 1}
            >
              −
            </button>
            <b>{weeklyGoal}</b>
            <button
              type="button"
              onClick={() => setWeeklyGoal(value => Math.min(14, value + 1))}
              aria-label="Increase goal"
              disabled={weeklyGoal >= 14}
            >
              +
            </button>
          </div>
        </div>
        <b>
          {workouts}/{weeklyGoal} sessions
        </b>
        <i>
          <em
            style={{
              width: `${Math.min(100, (workouts / weeklyGoal) * 100)}%`,
            }}
          />
        </i>
        <small>
          {workouts === 0
            ? "Nothing logged in the past 7 days yet."
            : workouts >= weeklyGoal
              ? "Movement goal reached for the past 7 days."
              : `${weeklyGoal - workouts} session${weeklyGoal - workouts === 1 ? "" : "s"} to go.`}
        </small>
      </div>
      <div className="fitness-plan">
        <label>
          Focus
          <select
            value={focus}
            onChange={event => setFocus(event.target.value)}
          >
            <option>Mobility</option>
            <option>Strength</option>
            <option>Core</option>
          </select>
        </label>
        <label>
          Time
          <select value={time} onChange={event => setTime(event.target.value)}>
            <option>10 min</option>
            <option>18 min</option>
            <option>30 min</option>
          </select>
        </label>
      </div>
      <div className="fitness-recovery">
        <span>How does recovery feel today?</span>
        <div>
          {["Low", "Steady", "Energised"].map(option => (
            <button
              type="button"
              key={option}
              onClick={() => setRecovery(option)}
              className={cn(recovery === option && "selected")}
              aria-pressed={recovery === option}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <div className="fitness-recommendation">
        <span>Today’s suggestion</span>
        <b>{recommendation}</b>
        <small>
          Start with 2 minutes of easy warm-up; choose a lower-impact option if
          you need one.
        </small>
      </div>
      <label className="fitness-note">
        Session note
        <input
          value={note}
          onChange={event => setNote(event.target.value)}
          placeholder="Energy, comfort, or a small win"
        />
      </label>
      <button type="button" className="fitness-log-button" onClick={logSession}>
        <Dumbbell size={15} /> Log this session
      </button>
      {recent.length > 0 ? (
        <ul className="fitness-session-list" aria-label="Sessions in the past 7 days">
          {recent.slice(0, 5).map(session => (
            <li key={session.id}>
              <div>
                <b>
                  {session.focus} · {session.minutes} min
                </b>
                <small>
                  {formatWhen(session)}
                  {session.note ? ` · ${session.note}` : ""}
                </small>
              </div>
              <button
                type="button"
                onClick={() => removeSession(session)}
                aria-label={`Remove ${session.focus} session from ${formatWhen(session)}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {lastSessions ? (
        <button
          type="button"
          className="local-undo"
          onClick={() => {
            setSessions(lastSessions);
            setLastSessions(null);
            toast("Sessions restored");
          }}
        >
          Undo last
        </button>
      ) : null}
    </section>
  );
}


function PortraitSceneBackdrop({
  theme,
}: {
  theme: (typeof portraitThemes)[number]["id"];
}) {
  if (theme === "undersea")
    return (
      <>
        <defs>
          <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#0f235d" />
            <stop offset=".58" stopColor="#116b91" />
            <stop offset="1" stopColor="#142451" />
          </linearGradient>
          <radialGradient id="shell" cx="45%" cy="35%">
            <stop stopColor="#f2c7df" />
            <stop offset=".65" stopColor="#c55d9c" />
            <stop offset="1" stopColor="#522852" />
          </radialGradient>
        </defs>
        <rect width="500" height="640" fill="url(#sea)" />
        <path
          d="M0 80 C100 40 150 122 255 78 S410 40 500 88V0H0Z"
          fill="#7ad2df"
          opacity=".2"
        />
        <path
          d="M0 530 C100 480 172 560 276 510 S405 492 500 540V640H0Z"
          fill="#1e436c"
        />
        <path
          d="M22 610 C58 515 32 500 70 433 M455 608 C428 532 472 492 430 435 M76 630 C126 566 102 535 143 472"
          fill="none"
          stroke="#f18cba"
          strokeWidth="8"
          opacity=".72"
        />
        <path
          d="M16 618 C46 540 72 555 90 480 M460 616 C440 552 398 562 384 489"
          fill="none"
          stroke="#e5b44f"
          strokeWidth="5"
          opacity=".75"
        />
        <circle cx="250" cy="565" r="42" fill="#e16aa7" opacity=".78" />
        <path
          d="M250 526 C226 491 218 448 232 409 M250 526 C273 490 287 449 270 406"
          fill="none"
          stroke="#f8d4e8"
          strokeWidth="6"
          strokeLinecap="round"
          opacity=".82"
        />
        <circle cx="250" cy="380" r="22" fill="#e6b2cd" opacity=".83" />
      </>
    );
  if (theme === "nocturne")
    return (
      <>
        <defs>
          <linearGradient id="night" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#17153d" />
            <stop offset=".55" stopColor="#3d286d" />
            <stop offset="1" stopColor="#201948" />
          </linearGradient>
          <radialGradient id="moon" cx="35%" cy="32%">
            <stop stopColor="#fff7bd" />
            <stop offset="1" stopColor="#d7ad5e" />
          </radialGradient>
        </defs>
        <rect width="500" height="640" fill="url(#night)" />
        <circle cx="375" cy="86" r="58" fill="url(#moon)" opacity=".96" />
        <g fill="#fff8c8" opacity=".85">
          <circle cx="44" cy="62" r="2" />
          <circle cx="124" cy="126" r="2" />
          <circle cx="198" cy="46" r="3" />
          <circle cx="288" cy="96" r="2" />
          <circle cx="452" cy="190" r="2" />
          <circle cx="55" cy="325" r="2" />
          <circle cx="447" cy="388" r="3" />
        </g>
        <path
          d="M0 570 C72 508 122 584 188 530 S314 560 394 516 S454 521 500 492V640H0Z"
          fill="#16113a"
        />
        <path
          d="M22 624 C45 531 98 550 122 456 M452 630 C428 548 383 566 356 462 M120 637 C150 575 198 544 228 464"
          fill="none"
          stroke="#8493dd"
          strokeWidth="5"
          opacity=".75"
        />
        <path
          d="M260 627 C254 545 282 501 315 456"
          fill="none"
          stroke="#d768b0"
          strokeWidth="6"
          opacity=".7"
        />
      </>
    );
  return (
    <>
      <defs>
        <linearGradient id="peacock-sky" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#143b67" />
          <stop offset=".58" stopColor="#275e79" />
          <stop offset="1" stopColor="#30205f" />
        </linearGradient>
        <radialGradient id="feather-eye">
          <stop stopColor="#f5d353" />
          <stop offset=".35" stopColor="#d05ea7" />
          <stop offset=".67" stopColor="#266ba1" />
          <stop offset="1" stopColor="#182c66" />
        </radialGradient>
      </defs>
      <rect width="500" height="640" fill="url(#peacock-sky)" />
      <path
        d="M250 620 C160 530 130 350 190 198 C228 102 273 96 315 191 C375 337 344 535 250 620Z"
        fill="#1a7d86"
        opacity=".86"
      />
      <path
        d="M250 612 C222 520 219 398 250 294 C281 398 278 520 250 612Z"
        fill="#23335d"
      />
      <circle cx="250" cy="262" r="49" fill="url(#feather-eye)" opacity=".96" />
      <path
        d="M14 601 C88 532 111 570 155 462 M486 601 C412 532 389 570 345 462 M27 424 C82 374 97 302 116 240 M474 424 C418 374 403 302 384 240"
        fill="none"
        stroke="#51c9bf"
        strokeWidth="10"
        opacity=".62"
      />
      <path
        d="M0 570 C94 536 162 602 251 564 S398 541 500 578V640H0Z"
        fill="#221943"
        opacity=".86"
      />
    </>
  );
}


function monthBodyPath(theme: (typeof portraitThemes)[number]["id"]) {
  if (theme === "undersea")
    return "M50 5 C88 7 96 31 94 59 C92 91 74 108 50 113 C26 108 8 91 6 59 C4 31 12 7 50 5Z";
  if (theme === "nocturne")
    return "M50 4 C64 23 83 15 93 35 C96 55 79 66 92 87 C75 99 65 95 50 112 C35 95 25 99 8 87 C21 66 4 55 7 35 C17 15 36 23 50 4Z";
  return "M50 3 C89 20 95 76 50 114 C5 76 11 20 50 3Z";
}


function AnnualMonthObject({
  name,
  dayCount,
  monthIndex,
  theme,
  position,
  isSelected,
  fills,
  colorNameFor,
  onSelect,
  onFill,
}: {
  name: string;
  dayCount: number;
  monthIndex: number;
  theme: (typeof portraitThemes)[number]["id"];
  position: readonly [number, number, number];
  isSelected: boolean;
  fills: Record<string, string>;
  colorNameFor: (value: string) => string;
  onSelect: () => void;
  onFill: (day: number) => void;
}) {
  const [x, y, rotation] = position;
  const anchors = portraitDayAnchors(theme);
  return (
    <g
      className={cn(
        "annual-month-illustration",
        `illustration-${theme}`,
        isSelected && "selected"
      )}
      transform={`translate(${x - 50} ${y - 58}) rotate(${rotation} 50 58)`}
      role="group"
      aria-label={`${name}, ${dayCount} daily regions`}
      onClick={onSelect}
    >
      <path className="month-body" d={monthBodyPath(theme)} />
      {theme === "undersea" && (
        <>
          {[20, 34, 50, 66, 80].map(xPosition => (
            <path
              key={xPosition}
              className="shell-ridge"
              d={`M50 9 Q${xPosition} 48 ${xPosition} 96`}
            />
          ))}
          <circle className="shell-pearl" cx="50" cy="21" r="6" />
        </>
      )}
      {theme === "nocturne" && (
        <>
          <circle className="bloom-core" cx="50" cy="58" r="13" />
          {[0, 72, 144, 216, 288].map(rotationAngle => (
            <path
              key={rotationAngle}
              className="bloom-vein"
              transform={`rotate(${rotationAngle} 50 58)`}
              d="M50 11 Q56 35 50 52"
            />
          ))}
        </>
      )}
      {theme === "peacock" && (
        <>
          <ellipse className="feather-eye" cx="50" cy="34" rx="17" ry="21" />
          <path className="feather-spine" d="M50 9 L50 105" />
        </>
      )}
      <text x="50" y="101" textAnchor="middle" className="month-label">
        {name.slice(0, 3)}
      </text>
      <g className="daily-region-group">
        {anchors.slice(0, dayCount).map((_, index) => {
          const day = index + 1;
          const region = portraitDayRegion(theme, monthIndex, day)!;
          return (
            <path
              key={region.key}
              d={region.path}
              fill={fills[region.key] || "rgba(255,255,255,.24)"}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation();
                onSelect();
                onFill(day);
              }}
              onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect();
                  onFill(day);
                }
              }}
              role="button"
              tabIndex={0}
              aria-label={`${name} ${day}, ${fills[region.key] ? `filled · ${colorNameFor(fills[region.key])}` : "unfilled"}`}
            />
          );
        })}
      </g>
    </g>
  );
}


/** Added: two portrait years side by side — filled days by colour and by month. */
function PortraitCompare({
  fillsByYear,
  currentYear,
  colorKey,
}: {
  fillsByYear: Record<string, Record<string, string>>;
  currentYear: number;
  colorKey: Array<{ name: string; value: string }>;
}) {
  const [left, setLeft] = useState(String(currentYear - 1));
  const [right, setRight] = useState(String(currentYear));
  const years = Array.from(new Set([...Object.keys(fillsByYear), String(currentYear), String(currentYear - 1)])).sort();
  const months = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  const summary = (year: string) => {
    const fills = fillsByYear[year] ?? {};
    const byMonth = Array.from({ length: 12 }, () => 0);
    for (const key of Object.keys(fills)) {
      const month = Number(key.split("-")[0]); // keys are "monthIndex-day", January = 0
      if (month >= 0 && month < 12) byMonth[month]++;
    }
    const byColour = colorKey.map(colour => ({ ...colour, count: Object.values(fills).filter(v => v === colour.value).length }));
    return { total: Object.keys(fills).length, byMonth, byColour };
  };
  const a = summary(left);
  const b = summary(right);
  const max = Math.max(1, ...a.byMonth, ...b.byMonth);
  const column = (year: string, setYear: (y: string) => void, data: ReturnType<typeof summary>) => (
    <div>
      <label>Year <select value={year} onChange={e => setYear(e.target.value)}>{years.map(y => <option key={y}>{y}</option>)}</select></label>
      <div className="px-big" style={{ marginTop: 6 }}>{data.total} <small style={{ fontSize: 12 }}>days filled</small></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 3, alignItems: "end", height: 60, marginTop: 8 }}>
        {data.byMonth.map((count, i) => (
          <span key={i} title={`${count} days`} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%", fontSize: 9, fontWeight: 700, color: "rgba(255,248,255,.6)" }}>
            <i style={{ width: "100%", height: `${Math.max(count ? 4 : 2, (count / max) * 40)}px`, borderRadius: "4px 4px 1px 1px", background: "#e0559f", opacity: count ? 1 : 0.25 }} />
            {months[i]}
          </span>
        ))}
      </div>
      <ul className="px-list" style={{ marginTop: 8 }}>
        {data.byColour.map(colour => (
          <li key={colour.value}><i style={{ width: 10, height: 10, borderRadius: 3, background: colour.value }} /><span>{colour.name}</span><small>{colour.count}</small></li>
        ))}
      </ul>
    </div>
  );
  return (
    <section className="px-card" aria-label="Compare two portrait years">
      <span className="px-title">Compare two years</span>
      <div className="px-grid2">
        {column(left, setLeft, a)}
        {column(right, setRight, b)}
      </div>
    </section>
  );
}
