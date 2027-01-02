// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useEffect, useRef, useState } from "react";
import { MeasuredActivityCard } from "@/components/MeasuredHealth";
import { CircleCheck, Play, TimerReset } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WorkoutStudio } from "@/components/WorkoutStudio";
import { localCalendarDay } from "@/lib/core/datetime";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { pixelsCellKey } from "../../lib/pixelsTracker";
import { BicycleKicksMotionDemo } from "../../components/BicycleKicksMotionDemo";
import { JackKnivesMotionDemo } from "../../components/JackKnivesMotionDemo";
import { RussianTwistsMotionDemo } from "../../components/RussianTwistsMotionDemo";
import { BicycleCrunchesMotionDemo } from "../../components/BicycleCrunchesMotionDemo";
import { LegRaisesMotionDemo } from "../../components/LegRaisesMotionDemo";
import { SingleLegCrunchMotionDemo } from "../../components/SingleLegCrunchMotionDemo";
import { ScissorKicksMotionDemo } from "../../components/ScissorKicksMotionDemo";
import { GluteDonkeyKicksMotionDemo } from "../../components/GluteDonkeyKicksMotionDemo";
import { WorkoutVideoDemo } from "../../components/WorkoutVideoDemo";
import { YogaPoseArtworkDemo } from "../../components/YogaPoseArtworkDemo";
import { detailedDemoPlaybackState, detailedWorkoutDemoAssets, isDetailedWorkoutDemo } from "../../lib/workoutDemoCatalog";
import { workoutCompletedCount, workoutRoutineById, workoutRoutines, type WorkoutMotion, type WorkoutRoutine } from "../../lib/workoutStudio";
import { JournalActions, PixelsTrackerContext } from "./shared";


function WorkoutMotionLoop({
  motion,
  paused,
  label,
}: {
  motion: WorkoutMotion;
  paused: boolean;
  label: string;
}) {
  return (
    <div
      className={cn(
        "workout-motion-demo",
        `motion-${motion}`,
        paused && "is-paused"
      )}
      role="img"
      aria-label={`${label} animated movement preview`}
    >
      <span className="motion-surface" />
      <span className="motion-head" />
      <span className="motion-torso" />
      <span className="motion-arm motion-arm-left" />
      <span className="motion-arm motion-arm-right" />
      <span className="motion-leg motion-leg-left" />
      <span className="motion-leg motion-leg-right" />
      <span className="motion-path" aria-hidden="true" />
    </div>
  );
}


function BasicCrunchesMotionDemo({
  paused,
  onTogglePause,
  onReplay,
}: {
  paused: boolean;
  onTogglePause: () => void;
  onReplay: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPreference = () => setPrefersReducedMotion(mediaQuery.matches);
    syncPreference();
    mediaQuery.addEventListener("change", syncPreference);
    return () => mediaQuery.removeEventListener("change", syncPreference);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused || prefersReducedMotion) {
      video.pause();
      return;
    }
    void video.play().catch(() => undefined);
  }, [paused, prefersReducedMotion]);

  const replay = () => {
    const video = videoRef.current;
    if (!video || prefersReducedMotion) return;
    video.currentTime = 0;
    onReplay();
    void video.play().catch(() => undefined);
  };

  const status = prefersReducedMotion
    ? "Reduced motion is on — the tabletop start position is shown."
    : paused
      ? "Demonstration paused."
      : "Demonstration playing.";

  return (
    <figure
      className="basic-crunches-demo"
      aria-label="Basic Crunches detailed character demonstration"
    >
      <div className="basic-crunches-media">
        <video
          ref={videoRef}
          className="basic-crunches-video"
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          poster={detailedWorkoutDemoAssets.basicCrunchesStill}
          aria-describedby="basic-crunches-form-cue"
        >
          <source
            src={detailedWorkoutDemoAssets.basicCrunchesVideo}
            type="video/mp4"
          />
        </video>
        <img
          className="basic-crunches-still"
          src={detailedWorkoutDemoAssets.basicCrunchesStill}
          alt="Basic Crunches tabletop start position: knees and hips at right angles, shins parallel to the floor, hands light at the sides of the head."
        />
      </div>
      <figcaption>
        <span className="basic-crunches-label">Detailed demo</span>
        <p id="basic-crunches-form-cue">
          Tabletop legs at 90° · controlled curl · full return
        </p>
        <p className="basic-crunches-status" aria-live="polite">
          {status}
        </p>
        {!prefersReducedMotion && (
          <div className="basic-crunches-controls">
            <button type="button" onClick={onTogglePause} aria-pressed={paused}>
              {paused ? "Play" : "Pause"}
            </button>
            <button type="button" onClick={replay}>
              Replay
            </button>
          </div>
        )}
      </figcaption>
    </figure>
  );
}


export function WorkoutPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  const pixelStore = useContext(PixelsTrackerContext);
  const [started, setStarted] = useState(false);
  const [routineId, setRoutineId] = useState<WorkoutRoutine["id"]>("core");
  const [completed, setCompleted] = useState<Record<string, boolean>>({});
  const [completedAt, setCompletedAt] = useState<Record<string, number>>({});
  const [rest, setRest] = useState(45);
  const [effort, setEffort] = useState("Moderate");
  const [note, setNote] = useState("");
  type WorkoutSessionNote = {
    at: string;
    routineId: WorkoutRoutine["id"];
    effort: string;
    note: string;
    completedCount: number;
  };
  const [sessionNotes, setSessionNotes] = useState<WorkoutSessionNote[]>([]);
  // One snapshot behind, so saving a session (which clears the ticks) or
  // removing a logged session can be taken back.
  const [lastStudio, setLastStudio] = useState<{
    completed: Record<string, boolean>;
    completedAt: Record<string, number>;
    sessionNotes: WorkoutSessionNote[];
  } | null>(null);
  const [motionPaused, setMotionPaused] = useState(false);
  const routine = workoutRoutineById(routineId);
  const completedCount = workoutCompletedCount(completed, routine);
  useMongoJournalScope({
    scope: "workout-studio",
    payload: { completed, completedAt, routineId, effort, sessionNotes, rest },
    hydrate: payload => {
      if (
        typeof payload.rest === "number" &&
        Number.isInteger(payload.rest) &&
        payload.rest >= 15
      )
        setRest(payload.rest);
      if (payload.completed && typeof payload.completed === "object")
        setCompleted(payload.completed as Record<string, boolean>);
      if (payload.completedAt && typeof payload.completedAt === "object")
        setCompletedAt(payload.completedAt as Record<string, number>);
      if (
        typeof payload.routineId === "string" &&
        workoutRoutines.some(item => item.id === payload.routineId)
      )
        setRoutineId(payload.routineId as WorkoutRoutine["id"]);
      if (typeof payload.effort === "string") setEffort(payload.effort);
      if (Array.isArray(payload.sessionNotes))
        setSessionNotes(payload.sessionNotes as WorkoutSessionNote[]);
    },
  });

  function saveSessionNote() {
    const trimmed = note.trim();
    if (completedCount === 0 && !trimmed) {
      toast("Mark a move complete or add a note before saving a session");
      return;
    }
    setLastStudio({ completed, completedAt, sessionNotes });
    setSessionNotes(current =>
      [
        {
          at: new Date().toISOString(),
          routineId,
          effort,
          note: trimmed,
          completedCount,
        },
        ...current,
      ].slice(0, 30)
    );
    // The ticks belong to the session just logged; a fresh routine starts
    // blank rather than opening already "5/5 complete" tomorrow.
    setCompleted({});
    setCompletedAt({});
    setStarted(false);
    setNote("");
    const monthIndex = new Date().getMonth();
    const day = new Date().getDate();
    // "Session logged" is the automatic mark; a Strength/Mobility/Rest key the
    // user set by hand for today is left alone.
    const existing =
      pixelStore?.records.movement?.[pixelsCellKey(monthIndex, day)];
    if (!existing) pixelStore?.set("movement", monthIndex, day, "#06b6d4");
    toast(
      `${trimmed ? "Session note saved" : "Session logged"} · ${completedCount} move${completedCount === 1 ? "" : "s"} · ticks cleared for next time`
    );
  }

  function removeSessionNote(entry: WorkoutSessionNote) {
    setLastStudio({ completed, completedAt, sessionNotes });
    setSessionNotes(current => current.filter(item => item.at !== entry.at));
    toast("Session removed — Undo last brings it back");
  }

  function undoStudio() {
    if (!lastStudio) return;
    setCompleted(lastStudio.completed);
    setCompletedAt(lastStudio.completedAt);
    setSessionNotes(lastStudio.sessionNotes);
    setLastStudio(null);
    toast("Workout Studio restored");
  }

  const formatCompletedAt = (timestamp: number) => {
    const at = new Date(timestamp);
    const sameDay = localCalendarDay(at) === localCalendarDay(new Date());
    return sameDay
      ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : at.toLocaleString([], {
          day: "numeric",
          month: "short",
          hour: "numeric",
          minute: "2-digit",
        });
  };

  function toggleExerciseComplete(exerciseId: string, exerciseName: string) {
    const willComplete = !completed[exerciseId];
    setCompleted(current => ({ ...current, [exerciseId]: willComplete }));
    setCompletedAt(current => {
      if (!willComplete) {
        const next = { ...current };
        delete next[exerciseId];
        return next;
      }
      return { ...current, [exerciseId]: Date.now() };
    });
    toast(
      willComplete
        ? `${exerciseName} marked complete`
        : `${exerciseName} completion undone`
    );
  }
  return (
    <section
      className="journal-spread workout-spread glass-scope"
      aria-labelledby="workout-title"
    >
      <div className="spread-page workout-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <div className="editorial-contrast-panel">
          <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">fitness · workout studio</p>
          <h2 id="workout-title">
            Move with
            <br />
            <em>intention</em>
          </h2>
          <p className="page-intro">
            Original instructional motion previews for the routines you
            selected. Choose one sequence, move at a pace you control, and stop
            if a movement feels painful.
          </p>
          <div className="workout-stat">
            <TimerReset size={18} />
            <span>
              <b>
                {completedCount}/{routine.exercises.length} moves marked
                complete
              </b>
              <small>{routine.label} · local session record</small>
            </span>
          </div>
          <Button
            className="ink-button"
            type="button"
            onClick={() => setStarted(value => !value)}
          >
            <Play size={15} fill="currentColor" />{" "}
            {started ? "Stop session" : "Begin selected routine"}
          </Button>
          {started ? (
            <small className="workout-session-state" aria-live="polite">
              Session in progress · tick moves as you finish them, then save
              below.
            </small>
          ) : null}
        </div>
      </div>
      <div className="spread-page exercise-list workout-library-page">
        <div
          className="workout-routine-tabs"
          role="tablist"
          aria-label="Workout categories"
        >
          {workoutRoutines.map(item => (
            <button
              type="button"
              role="tab"
              aria-selected={routineId === item.id}
              key={item.id}
              className={cn(routineId === item.id && "active")}
              onClick={() => {
                setRoutineId(item.id);
                setMotionPaused(false);
              }}
            >
              {item.label}
              <small>{item.exercises.length} moves</small>
            </button>
          ))}
        </div>
        <div className="workout-guidance">
          <div>
            <span>{routine.eyebrow}</span>
            <b>{routine.warmup}</b>
          </div>
          <div>
            <span>Rest between sets</span>
            <div className="rest-control">
              <button
                type="button"
                onClick={() => setRest(value => Math.max(15, value - 15))}
                aria-label="Reduce rest by 15 seconds"
              >
                −
              </button>
              <b>{rest}s</b>
              <button
                type="button"
                onClick={() => setRest(value => value + 15)}
                aria-label="Increase rest by 15 seconds"
              >
                +
              </button>
            </div>
          </div>
        </div>
        <div className="exercise-list-heading">
          <span>{routine.label}</span>
          <span>
            {completedCount} of {routine.exercises.length} complete
          </span>
        </div>
        <div className="motion-library-controls">
          <span>
            Workout Studio motion · {motionPaused ? "paused" : "playing"}
          </span>
          <button
            type="button"
            onClick={() => setMotionPaused(value => !value)}
          >
            {motionPaused ? "Play motion" : "Pause motion"}
          </button>
          <small>
            A few exercises have a short looping demo with a form cue; the
            rest use a simplified illustration.
          </small>
        </div>
        <div className="workout-exercise-grid">
          {routine.exercises.map(exercise => {
            const isDetailed = isDetailedWorkoutDemo(exercise.id);
            return (
              <article
                className={cn(
                  "exercise-card detailed studio-exercise-card",
                  isDetailed && "is-detailed-demo",
                  completed[exercise.id] && "is-complete"
                )}
                key={exercise.id}
              >
                {exercise.id === "donkey-kicks" ? (
                  <GluteDonkeyKicksMotionDemo
                    variant="donkey-kicks"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "donkey-kick-pulses" ? (
                  <GluteDonkeyKicksMotionDemo
                    variant="donkey-kick-pulses"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "fire-hydrants" ? (
                  <WorkoutVideoDemo
                    label="Fire Hydrants"
                    videoUrl={detailedWorkoutDemoAssets.fireHydrantsVideo}
                    posterUrl={detailedWorkoutDemoAssets.fireHydrantsStill}
                    alt="Fire Hydrants demonstration from a quadruped position, lifting one bent knee out to the side while keeping the torso steady."
                    formCue="Hands under shoulders · knee stays bent · lift to a comfortable side range · lower with control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "fire-hydrant-pulses" ? (
                  <WorkoutVideoDemo
                    label="Fire Hydrant Pulses"
                    videoUrl={detailedWorkoutDemoAssets.fireHydrantPulsesVideo}
                    posterUrl={detailedWorkoutDemoAssets.fireHydrantPulsesStill}
                    alt="Fire Hydrant Pulses demonstration from a quadruped position, making short pulses at the top of a bent-knee side lift."
                    formCue="Hands under shoulders · hold your chosen high point · small controlled pulses · no twisting"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "side-lying-big-circles" ? (
                  <WorkoutVideoDemo
                    label="Side-Lying Big Circles"
                    videoUrl={
                      detailedWorkoutDemoAssets.sideLyingBigCirclesVideo
                    }
                    posterUrl={
                      detailedWorkoutDemoAssets.sideLyingBigCirclesStill
                    }
                    alt="Side-Lying Big Circles demonstration, lying on the side and tracing a large slow circle with the top leg."
                    formCue="Keep hips stacked · trace a large, slow circle · move at a pace you control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "side-lying-small-circles" ? (
                  <WorkoutVideoDemo
                    label="Side-Lying Small Circles"
                    videoUrl={
                      detailedWorkoutDemoAssets.sideLyingSmallCirclesVideo
                    }
                    posterUrl={
                      detailedWorkoutDemoAssets.sideLyingSmallCirclesStill
                    }
                    alt="Side-Lying Small Circles demonstration, lying on the side and tracing a small controlled circle with the top leg."
                    formCue="Keep hips stacked · trace a small, controlled circle · keep the motion steady"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "toe-taps" ? (
                  <WorkoutVideoDemo
                    label="Toe Taps"
                    videoUrl={detailedWorkoutDemoAssets.toeTapsVideo}
                    posterUrl={detailedWorkoutDemoAssets.toeTapsStill}
                    alt="Toe Taps demonstration from a tabletop-legs position, tapping one toe down to the mat at a time and returning to tabletop."
                    formCue="Keep the low back neutral · tap one toe down at a time · return to tabletop with control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "butterfly-kicks" ? (
                  <WorkoutVideoDemo
                    label="Butterfly Kicks"
                    videoUrl={detailedWorkoutDemoAssets.butterflyKicksVideo}
                    posterUrl={detailedWorkoutDemoAssets.butterflyKicksStill}
                    alt="Butterfly Kicks demonstration lying on the back, using short quick up-and-down leg motions close to the floor."
                    formCue="Keep the legs long and close to the floor · small quick kicks · move at a pace you control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "basic-crunches" ? (
                  <BasicCrunchesMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "bicycle-kicks" ? (
                  <BicycleKicksMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "jack-knives" ? (
                  <JackKnivesMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "russian-twists" ? (
                  <RussianTwistsMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "bicycle-crunches" ? (
                  <BicycleCrunchesMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "leg-raises" ? (
                  <LegRaisesMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "single-leg-crunch" ? (
                  <SingleLegCrunchMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "scissor-kicks" ? (
                  <ScissorKicksMotionDemo
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "bicep-curl" ? (
                  <WorkoutVideoDemo
                    label="Bicep Curl"
                    videoUrl={detailedWorkoutDemoAssets.bicepCurlVideo}
                    posterUrl={detailedWorkoutDemoAssets.bicepCurlStill}
                    alt="Bicep Curl demonstration with elbows close to the sides and controlled dumbbell curl."
                    formCue="Keep elbows close · curl without swinging · lower slowly"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "hammer-curl" ? (
                  <WorkoutVideoDemo
                    label="Hammer Curl"
                    videoUrl={detailedWorkoutDemoAssets.hammerCurlVideo}
                    posterUrl={detailedWorkoutDemoAssets.hammerCurlStill}
                    alt="Hammer Curl demonstration with neutral palms, close elbows, and controlled dumbbell curl."
                    formCue="Keep palms facing each other · elbows close · control the return"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "concentration-curl" ? (
                  <WorkoutVideoDemo
                    label="Concentration Curl"
                    videoUrl={detailedWorkoutDemoAssets.concentrationCurlVideo}
                    posterUrl={detailedWorkoutDemoAssets.concentrationCurlStill}
                    alt="Concentration Curl demonstration seated with the upper arm braced against the inner thigh."
                    formCue="Brace the upper arm on the inner thigh · curl with control · lower slowly"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "drag-curl" ? (
                  <WorkoutVideoDemo
                    label="Drag Curl"
                    videoUrl={detailedWorkoutDemoAssets.dragCurlVideo}
                    posterUrl={detailedWorkoutDemoAssets.dragCurlStill}
                    alt="Drag Curl demonstration lifting dumbbells upward close to the body with the elbows drawing gently back."
                    formCue="Keep weights close · let elbows travel gently back · lower with control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "zottman-curl" ? (
                  <WorkoutVideoDemo
                    label="Zottman Curl"
                    videoUrl={detailedWorkoutDemoAssets.zottmanCurlVideo}
                    posterUrl={detailedWorkoutDemoAssets.zottmanCurlStill}
                    alt="Zottman Curl demonstration curling with palms up, rotating the hands at the top, and lowering with palms turned down."
                    formCue="Curl with palms up · rotate palms down at the top · lower under control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "tricep-kickback" ? (
                  <WorkoutVideoDemo
                    label="Tricep Kickback"
                    videoUrl={detailedWorkoutDemoAssets.tricepKickbackVideo}
                    posterUrl={detailedWorkoutDemoAssets.tricepKickbackStill}
                    alt="Tricep Kickback demonstration hinged forward with elbows high and arms extending backward."
                    formCue="Hinge with a long back · keep upper arms still · extend without swinging"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "overhead-extension" ? (
                  <WorkoutVideoDemo
                    label="Overhead Extension"
                    videoUrl={detailedWorkoutDemoAssets.overheadExtensionVideo}
                    posterUrl={detailedWorkoutDemoAssets.overheadExtensionStill}
                    alt="Overhead Extension demonstration lowering and raising a weight behind the head with elbows comfortably close."
                    formCue="Keep elbows comfortably in · lower behind the head · extend without arching"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "skull-crusher" ? (
                  <WorkoutVideoDemo
                    label="Skull Crusher"
                    videoUrl={detailedWorkoutDemoAssets.skullCrusherVideo}
                    posterUrl={detailedWorkoutDemoAssets.skullCrusherStill}
                    alt="Skull Crusher demonstration lying back and bending only at the elbows to lower the weights with control."
                    formCue="Keep upper arms steady · bend only at the elbows · lower slowly"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "dumbbell-row" ? (
                  <WorkoutVideoDemo
                    label="Dumbbell Row"
                    videoUrl={detailedWorkoutDemoAssets.dumbbellRowVideo}
                    posterUrl={detailedWorkoutDemoAssets.dumbbellRowStill}
                    alt="Dumbbell Row demonstration hinged forward with a long back and the weight pulled toward the hip."
                    formCue="Keep a long back · pull toward the hip · lower without twisting"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "close-grip-press" ? (
                  <WorkoutVideoDemo
                    label="Close-Grip Press"
                    videoUrl={detailedWorkoutDemoAssets.closeGripPressVideo}
                    posterUrl={detailedWorkoutDemoAssets.closeGripPressStill}
                    alt="Close-Grip Press demonstration pressing weights with elbows kept close to the body."
                    formCue="Keep weights close · elbows in · press through a comfortable range"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "reverse-fly" ? (
                  <WorkoutVideoDemo
                    label="Reverse Fly"
                    videoUrl={detailedWorkoutDemoAssets.reverseFlyVideo}
                    posterUrl={detailedWorkoutDemoAssets.reverseFlyStill}
                    alt="Reverse Fly demonstration hinged forward and opening the weights wide with controlled shoulders."
                    formCue="Hinge forward · open wide without shrugging · lower slowly"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "lateral-raise" ? (
                  <WorkoutVideoDemo
                    label="Lateral Raise"
                    videoUrl={detailedWorkoutDemoAssets.lateralRaiseVideo}
                    posterUrl={detailedWorkoutDemoAssets.lateralRaiseStill}
                    alt="Lateral Raise demonstration lifting the weights out to a comfortable shoulder height and lowering with control."
                    formCue="Raise to a comfortable height · keep shoulders relaxed · lower slowly"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "front-raise" ? (
                  <WorkoutVideoDemo
                    label="Front Raise"
                    videoUrl={detailedWorkoutDemoAssets.frontRaiseVideo}
                    posterUrl={detailedWorkoutDemoAssets.frontRaiseStill}
                    alt="Front Raise demonstration lifting dumbbells forward through a controlled shoulder range from the camera perspective."
                    formCue="Lift forward to a comfortable height · keep the shoulders relaxed · lower slowly"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "shoulder-press" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Shoulder Press"
                    videoUrl={detailedWorkoutDemoAssets.shoulderPressVideo}
                    posterUrl={detailedWorkoutDemoAssets.shoulderPressStill}
                    alt="Shoulder Press demonstration starting at shoulder level and pressing the weights overhead through a comfortable range."
                    formCue="Start at shoulder level · press smoothly · avoid locking out forcefully"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "arnold-press" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Arnold Press"
                    videoUrl={detailedWorkoutDemoAssets.arnoldPressVideo}
                    posterUrl={detailedWorkoutDemoAssets.arnoldPressStill}
                    alt="Arnold Press demonstration starting with palms facing in at shoulder height, rotating outward while pressing overhead."
                    formCue="Start palms-in at shoulder height · rotate out while pressing · lower with control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "wrist-curl" ? (
                  <WorkoutVideoDemo
                    label="Wrist Curl"
                    videoUrl={detailedWorkoutDemoAssets.wristCurlVideo}
                    posterUrl={detailedWorkoutDemoAssets.wristCurlStill}
                    alt="Seated Wrist Curl demonstration with the forearms supported and the dumbbells moved through the wrists only."
                    formCue="Rest forearms on thighs · move only through the wrists · lower under control"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "band-upper-back-pull" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Resistance-Band Upper-Back Pull"
                    videoUrl={detailedWorkoutDemoAssets.bandUpperBackPullVideo}
                    posterUrl={detailedWorkoutDemoAssets.bandUpperBackPullStill}
                    alt="Resistance-band upper-back pull demonstration viewed from behind, drawing the band down with controlled shoulders and upper-back engagement."
                    formCue="Use a secure band setup · pull with the upper back · keep shoulders controlled"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "dumbbell-lat-pull" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Dumbbell Lat Pull"
                    videoUrl={detailedWorkoutDemoAssets.dumbbellLatPullVideo}
                    posterUrl={detailedWorkoutDemoAssets.dumbbellLatPullStill}
                    alt="Dumbbell Lat Pull demonstration viewed from behind, using dumbbells through a controlled lat-focused pulling path toward the sides."
                    formCue="Keep ribs steady · pull dumbbells down and back · control the return through the shoulders"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "behind-back-band-pull-apart" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Behind-the-Back Band Pull-Apart"
                    videoUrl={
                      detailedWorkoutDemoAssets.behindBackBandPullApartVideo
                    }
                    posterUrl={
                      detailedWorkoutDemoAssets.behindBackBandPullApartStill
                    }
                    alt="Behind-the-back resistance-band pull-apart demonstration viewed from behind, drawing the hands apart horizontally with a stable upright posture."
                    formCue="Stand tall · pull the band ends apart behind the back · keep shoulders relaxed"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "standing-band-pull-apart" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Standing Band Pull-Apart"
                    videoUrl={
                      detailedWorkoutDemoAssets.standingBandPullApartVideo
                    }
                    posterUrl={
                      detailedWorkoutDemoAssets.standingBandPullApartStill
                    }
                    alt="Standing resistance-band pull-apart demonstration from the back, drawing the hands outward from in front of the body to engage the upper back and rear shoulders."
                    formCue="Hold at shoulder height · pull hands apart across the upper back · return without shrugging"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "behind-neck-band-lat-pulldown" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Behind-the-Neck Band Lat Pulldown"
                    videoUrl={
                      detailedWorkoutDemoAssets.behindNeckBandLatPulldownVideo
                    }
                    posterUrl={
                      detailedWorkoutDemoAssets.behindNeckBandLatPulldownStill
                    }
                    alt="Standing behind-the-neck resistance-band lat pulldown demonstration from the back, driving the elbows down and back toward the sides."
                    formCue="Keep spine neutral · draw elbows down and back · use a comfortable range behind the neck"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "dumbbell-round-the-world" ? (
                  <WorkoutVideoDemo
                    className="back-video-demo"
                    label="Dumbbell Round the World"
                    videoUrl={
                      detailedWorkoutDemoAssets.dumbbellRoundTheWorldVideo
                    }
                    posterUrl={
                      detailedWorkoutDemoAssets.dumbbellRoundTheWorldStill
                    }
                    alt="Dumbbell Round the World demonstration, tracing a slow wide circle around the head with a light dumbbell while keeping the shoulders steady."
                    formCue="Use a light weight · trace a slow, wide circle · keep shoulders steady throughout"
                    paused={motionPaused}
                    onTogglePause={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "toggle")
                      )
                    }
                    onReplay={() =>
                      setMotionPaused(value =>
                        detailedDemoPlaybackState(value, "replay")
                      )
                    }
                  />
                ) : exercise.id === "garland-pose" ? (
                  <YogaPoseArtworkDemo
                    className="garland-pose-demo"
                    label="Garland Pose"
                    imageUrl={detailedWorkoutDemoAssets.garlandPoseStill}
                    alt="Garland Pose artwork: a person in a supported wide squat with palms together at the chest."
                    formCue="Wide supported squat · palms together · keep the range comfortable"
                  />
                ) : exercise.id === "seated-figure-four-one" ? (
                  <YogaPoseArtworkDemo
                    className="seated-figure-four-demo"
                    label="Seated Figure 4 Variation"
                    imageUrl={detailedWorkoutDemoAssets.seatedFigureFourStill}
                    alt="Seated Figure 4 Variation artwork: a seated figure-four hip-opening position on a mat."
                    formCue="Sit tall · cross one ankle over the opposite thigh · breathe without forcing the hip"
                  />
                ) : exercise.id === "seated-figure-four-two" ? (
                  <YogaPoseArtworkDemo
                    className="seated-figure-four-fold-demo"
                    label="Seated Figure 4 Variation · Fold"
                    imageUrl={
                      detailedWorkoutDemoAssets.seatedFigureFourFoldStill
                    }
                    alt="Seated Figure 4 Variation fold artwork: a seated figure-four position with the torso folded gently over the crossed leg."
                    formCue="Support the seat · fold only within a comfortable range · breathe slowly"
                  />
                ) : exercise.id === "twisted-pigeon" ? (
                  <YogaPoseArtworkDemo
                    className="twisted-pigeon-demo"
                    label="Twisted Pigeon Pose"
                    imageUrl={detailedWorkoutDemoAssets.twistedPigeonStill}
                    alt="Twisted Pigeon Pose artwork: a seated figure with one leg folded in front, the other extended back, and the torso gently rotated."
                    formCue="Support the hips · rotate gently through the torso · avoid forcing the twist"
                  />
                ) : exercise.id === "bow-pose" ? (
                  <YogaPoseArtworkDemo
                    className="bow-pose-demo"
                    label="Bow Pose"
                    imageUrl={detailedWorkoutDemoAssets.bowPoseStill}
                    alt="Bow Pose artwork: a figure lying on the front, holding the ankles while lifting the chest and thighs from the mat."
                    formCue="Hold the ankles · lift chest and thighs gently · keep the breath steady"
                  />
                ) : exercise.id === "lizard" ? (
                  <YogaPoseArtworkDemo
                    className="lizard-pose-demo"
                    label="Lizard Pose Variation"
                    imageUrl={detailedWorkoutDemoAssets.lizardPoseStill}
                    alt="Lizard Pose Variation artwork: a figure in a low lunge supported on the forearms with the back leg extended behind."
                    formCue="Support on the forearms · keep the front knee comfortable · breathe steadily"
                  />
                ) : exercise.id === "pigeon" ? (
                  <YogaPoseArtworkDemo
                    className="pigeon-pose-demo"
                    label="Pigeon Pose"
                    imageUrl={detailedWorkoutDemoAssets.pigeonPoseStill}
                    alt="Pigeon Pose artwork: a figure in a supported hip-opening lunge with the front leg folded and the back leg extended."
                    formCue="Square the hips gently · support the front side · never force the range"
                  />
                ) : exercise.id === "head-to-knee" ? (
                  <YogaPoseArtworkDemo
                    className="head-to-knee-demo"
                    label="Head to Knee"
                    imageUrl={detailedWorkoutDemoAssets.headToKneeStill}
                    alt="Head to Knee artwork: a seated figure folds toward one extended leg while the opposite leg remains comfortably bent."
                    formCue="Extend one leg · keep the opposite knee comfortable · fold only as far as the breath stays easy"
                  />
                ) : exercise.id === "quad-stretch" ? (
                  <YogaPoseArtworkDemo
                    className="quad-stretch-demo"
                    label="Quad Stretch"
                    imageUrl={detailedWorkoutDemoAssets.quadStretchStill}
                    alt="Quad Stretch artwork: an upright supported kneeling lunge with one rear heel drawn gently toward the glute."
                    formCue="Keep the torso tall · draw one heel toward the glute · keep the front knee stacked over the ankle"
                  />
                ) : exercise.id === "frog-legs" ? (
                  <YogaPoseArtworkDemo
                    className="frog-legs-demo"
                    label="Frog Legs Pose"
                    imageUrl={detailedWorkoutDemoAssets.frogLegsStill}
                    alt="Frog Legs Pose artwork: a prone figure with both knees opened wide, shins bent backward, and heels turned inward toward the glutes."
                    formCue="Open the knees wide · turn both heels inward toward the glutes · keep the pelvis and chest comfortable"
                  />
                ) : exercise.id === "lotus-upward-dog" ? (
                  <YogaPoseArtworkDemo
                    className="lotus-upward-dog-demo"
                    label="Lotus in Upward Dog"
                    imageUrl={detailedWorkoutDemoAssets.lotusUpwardDogStill}
                    alt="Lotus in Upward Dog artwork: a prone figure lifts the chest gently with the legs extended behind and the feet resting comfortably."
                    formCue="Press through the hands · lift the chest gently · keep the backbend comfortable"
                  />
                ) : exercise.id === "happy-baby" ? (
                  <YogaPoseArtworkDemo
                    className="happy-baby-demo"
                    label="Happy Baby Pose"
                    imageUrl={detailedWorkoutDemoAssets.happyBabyStill}
                    alt="Happy Baby Pose artwork: a figure lies on the back with knees bent wide, legs lifted, and hands holding the feet."
                    formCue="Keep the low back comfortable · hold the feet gently · stay within a relaxed range"
                  />
                ) : exercise.id === "butterfly-pose" ? (
                  <YogaPoseArtworkDemo
                    className="butterfly-pose-demo"
                    label="Butterfly Pose"
                    imageUrl={detailedWorkoutDemoAssets.butterflyPoseStill}
                    alt="Butterfly Pose artwork: a seated figure folds forward with the soles of the feet together and knees opening outward."
                    formCue="Let the knees open naturally · keep the soles together · make the forward fold optional"
                  />
                ) : (
                  <WorkoutMotionLoop
                    motion={exercise.motion}
                    paused={motionPaused}
                    label={exercise.name}
                  />
                )}
                <div className="studio-exercise-copy">
                  <span>{exercise.target}</span>
                  <h3>{exercise.name}</h3>
                  <p>{exercise.cue}</p>
                  <button
                    type="button"
                    className="workout-complete-toggle"
                    onClick={() =>
                      toggleExerciseComplete(exercise.id, exercise.name)
                    }
                    aria-pressed={Boolean(completed[exercise.id])}
                  >
                    {completed[exercise.id] ? <CircleCheck size={15} /> : null}
                    {completed[exercise.id]
                      ? "Marked complete"
                      : "Mark complete"}
                  </button>
                  {completed[exercise.id] && completedAt[exercise.id] && (
                    <small className="workout-complete-timestamp">
                      Completed {formatCompletedAt(completedAt[exercise.id])}
                    </small>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <WorkoutStudio />
        <div className="workout-log">
          <div>
            <span>Cool down</span>
            <b>{routine.cooldown} Stop if movement feels painful.</b>
          </div>
          <label>
            Difficulty
            <select
              value={effort}
              onChange={event => setEffort(event.target.value)}
            >
              <option>Easy</option>
              <option>Moderate</option>
              <option>Challenging</option>
            </select>
          </label>
          <label>
            Session note
            <input
              value={note}
              onChange={event => setNote(event.target.value)}
              placeholder="Energy, form, or a small win"
            />
          </label>
          <button type="button" onClick={saveSessionNote}>
            Save session {note.trim() ? "note" : "log"}
          </button>
          {lastStudio ? (
            <button type="button" className="local-undo" onClick={undoStudio}>
              Undo last
            </button>
          ) : null}
          {sessionNotes.length > 0 && (
            <div className="workout-session-notes">
              <span>
                Recent sessions · {sessionNotes.length} kept
              </span>
              {sessionNotes.slice(0, 3).map(entry => (
                <article key={entry.at}>
                  <b>
                    {new Date(entry.at).toLocaleString([], {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}{" "}
                    · {workoutRoutineById(entry.routineId).label} ·{" "}
                    {entry.effort}
                  </b>
                  <small>
                    {entry.completedCount} move
                    {entry.completedCount === 1 ? "" : "s"} complete
                    {entry.note ? ` · ${entry.note}` : ""}
                  </small>
                  <button
                    type="button"
                    onClick={() => removeSessionNote(entry)}
                    aria-label={`Remove session from ${new Date(entry.at).toLocaleString()}`}
                  >
                    Remove
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
        <MeasuredActivityCard />
      </div>
    </section>
  );
}
