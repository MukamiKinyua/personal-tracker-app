// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus, Target, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { factualGoalProgress, goalStateSummary, reviewGoals, type GoalMilestoneRecord, type GoalState } from "../../lib/goalTracker";
import { JournalActions } from "./shared";


import { GoalsExtras } from "./GoalsExtras";
export function GoalsWorkspacePage({
  onContents,
  onCover,
  onTasks,
  onLearning,
  onStudy,
  onTime,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onTasks: () => void;
  onLearning: () => void;
  onStudy: () => void;
  onTime: () => void;
  onRecord: (label: string) => void;
}) {
  type GoalType =
    | "intention"
    | "milestone-project"
    | "practice-goal"
    | "measurable-target";
  type GoalRecord = {
    id: string;
    title: string;
    type: GoalType;
    category: string;
    deadline: string;
    nextAction: string;
    nextActionDone: boolean;
    why: string;
    obstacle: string;
    state: GoalState;
    manualProgress: number;
    milestones: GoalMilestoneRecord[];
    reviewNote: string;
  };
  const newDraft = () => ({
    title: "",
    type: "intention" as GoalType,
    category: "Growth",
    deadline: "",
    nextAction: "",
    why: "",
    obstacle: "",
  });
  const [goals, setGoals] = useState<GoalRecord[]>([]);
  const [draft, setDraft] = useState(newDraft);
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [draftMilestones, setDraftMilestones] = useState<GoalMilestoneRecord[]>(
    []
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [currentGoalId, setCurrentGoalId] = useState<string | null>(null);
  const [lastGoals, setLastGoals] = useState<GoalRecord[] | null>(null);
  const goalsToday = sleepDateInputValue(new Date());
  function deadlineDetail(goal: GoalRecord) {
    if (!goal.deadline) return null;
    const detail = assignmentDueDetail(goal.deadline, goalsToday);
    const settled = goal.state === "completed" || goal.state === "archived";
    return {
      kind: settled ? "settled" : detail.kind,
      exact: detail.exact,
      label: settled
        ? detail.exact
        : detail.kind === "overdue"
          ? `${detail.exact} · ${Math.abs(detail.daysAway ?? 0)} day${Math.abs(detail.daysAway ?? 0) === 1 ? "" : "s"} past`
          : detail.kind === "today"
            ? `${detail.exact} · today`
            : detail.kind === "tomorrow"
              ? `${detail.exact} · tomorrow`
              : `${detail.exact} · ${detail.daysAway} days`,
    };
  }
  function setGoalState(goal: GoalRecord, state: GoalState, word: string) {
    updateGoal(goal.id, item => ({ ...item, state }));
    toast(`“${goal.title}” ${word}`);
  }
  function removeGoal(goal: GoalRecord) {
    setLastGoals(goals);
    setGoals(items => items.filter(item => item.id !== goal.id));
    if (editingId === goal.id) resetEditor();
    toast(`Removed “${goal.title}”`);
  }
  useMongoJournalScope({
    scope: "goals",
    payload: { goals, currentGoalId },
    hydrate: payload => {
      if (Array.isArray(payload.goals)) setGoals(payload.goals as GoalRecord[]);
      if (
        typeof payload.currentGoalId === "string" ||
        payload.currentGoalId === null
      )
        setCurrentGoalId(payload.currentGoalId);
    },
  });
  const activeGoals = goals.filter(goal => goal.state === "active");
  const currentGoal =
    activeGoals.find(goal => goal.id === currentGoalId) ??
    activeGoals[0] ??
    null;
  const otherActiveGoals = activeGoals.filter(
    goal => goal.id !== currentGoal?.id
  );
  const reviewItems = reviewGoals(goals);
  const summary = goalStateSummary(goals);
  const typeLabel: Record<GoalType, string> = {
    intention: "Intention",
    "milestone-project": "Milestone project",
    "practice-goal": "Practice goal",
    "measurable-target": "Measurable target",
  };

  function addDraftMilestone() {
    const title = milestoneTitle.trim();
    if (!title) return;
    setDraftMilestones(current => [
      ...current,
      { id: `milestone-${Date.now()}-${current.length}`, title, done: false },
    ]);
    setMilestoneTitle("");
  }

  function resetEditor() {
    setDraft(newDraft());
    setDraftMilestones([]);
    setMilestoneTitle("");
    setEditingId(null);
  }

  function saveGoal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    if (editingId) {
      setGoals(current =>
        current.map(goal =>
          goal.id === editingId
            ? {
                ...goal,
                ...draft,
                title: draft.title.trim(),
                milestones: draftMilestones,
              }
            : goal
        )
      );
    } else {
      const id = `goal-${Date.now()}`;
      setGoals(current => [
        ...current,
        {
          ...draft,
          id,
          title: draft.title.trim(),
          state: "active",
          manualProgress: 0,
          nextActionDone: false,
          milestones: draftMilestones,
          reviewNote: "",
        },
      ]);
      setCurrentGoalId(current => current ?? id);
      onRecord(draft.title.trim());
    }
    resetEditor();
  }

  function beginEditing(goal: GoalRecord) {
    setEditingId(goal.id);
    setDraft({
      title: goal.title,
      type: goal.type,
      category: goal.category,
      deadline: goal.deadline,
      nextAction: goal.nextAction,
      why: goal.why,
      obstacle: goal.obstacle,
    });
    setDraftMilestones(goal.milestones);
    setMilestoneTitle("");
  }

  function updateGoal(id: string, update: (goal: GoalRecord) => GoalRecord) {
    setGoals(current =>
      current.map(goal => (goal.id === id ? update(goal) : goal))
    );
  }

  function renderGoalCard(goal: GoalRecord, current = false) {
    const progress = factualGoalProgress(goal.milestones, goal.manualProgress);
    const completedMilestones = goal.milestones.filter(
      milestone => milestone.done
    ).length;
    return (
      <article
        className={cn(
          "goal-workspace-card",
          current && "is-current",
          goal.state !== "active" && `is-${goal.state}`
        )}
        key={goal.id}
      >
        <div className="goal-card-title">
          <div>
            <span>
              {typeLabel[goal.type]} · {goal.category}
            </span>
            <b>{goal.title}</b>
          </div>
          <button type="button" onClick={() => beginEditing(goal)}>
            Edit
          </button>
        </div>
        <p className="goal-card-why">
          {goal.why || "Why this matters can be added whenever you are ready."}
        </p>
        {goal.deadline && deadlineDetail(goal) ? (
          <small className={cn("goal-date", `is-${deadlineDetail(goal)!.kind}`)}>
            Review or target date ·{" "}
            <time dateTime={goal.deadline}>{deadlineDetail(goal)!.label}</time>
          </small>
        ) : (
          <small className="goal-date">
            No date set · this can remain an open intention.
          </small>
        )}
        {goal.nextAction ? (
          <button
            type="button"
            className={cn("goal-next-action", goal.nextActionDone && "done")}
            onClick={() =>
              updateGoal(goal.id, item => ({
                ...item,
                nextActionDone: !item.nextActionDone,
              }))
            }
          >
            {goal.nextActionDone
              ? "✓ Next action noted as done"
              : `○ Do next · ${goal.nextAction}`}
          </button>
        ) : (
          <small className="goal-next-action empty">
            Add a small next action when you are ready.
          </small>
        )}
        {goal.milestones.length ? (
          <div className="goal-milestone-list">
            <div>
              <span>Milestones</span>
              <b>
                {completedMilestones} of {goal.milestones.length} complete
              </b>
            </div>
            {goal.milestones.map(milestone => (
              <label key={milestone.id}>
                <input
                  type="checkbox"
                  checked={milestone.done}
                  onChange={() =>
                    updateGoal(goal.id, item => ({
                      ...item,
                      milestones: item.milestones.map(entry =>
                        entry.id === milestone.id
                          ? { ...entry, done: !entry.done }
                          : entry
                      ),
                    }))
                  }
                />
                <span>{milestone.title}</span>
              </label>
            ))}
          </div>
        ) : (
          <label className="goal-manual-progress">
            Your own progress estimate <b>{progress}%</b>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={goal.manualProgress}
              onChange={event =>
                updateGoal(goal.id, item => ({
                  ...item,
                  manualProgress: Number(event.target.value),
                }))
              }
            />
          </label>
        )}
        {goal.obstacle ? (
          <small className="goal-obstacle">
            Possible obstacle · {goal.obstacle}
          </small>
        ) : null}
        <div className="goal-card-actions">
          {goal.state === "active" ? (
            <>
              <button type="button" onClick={() => setCurrentGoalId(goal.id)}>
                {current ? "Current focus" : "Make current"}
              </button>
              <button
                type="button"
                onClick={() =>
                  updateGoal(goal.id, item => ({ ...item, state: "paused" }))
                }
              >
                Pause
              </button>
              <button
                type="button"
                onClick={() => setGoalState(goal, "completed", "marked complete")}
              >
                Complete
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setGoalState(goal, "active", "is active again")}
              >
                Continue
              </button>
              <button
                type="button"
                onClick={() =>
                  // "find it under review" used to read as if someone else
                  // were reviewing the goal — there is no such process here.
                  // The section it actually moves to is named below.
                  setGoalState(
                    goal,
                    "archived",
                    "archived — find it under Review and archive"
                  )
                }
              >
                Archive
              </button>
            </>
          )}
          <button
            type="button"
            className="remove"
            onClick={() => removeGoal(goal)}
            aria-label={`Remove ${goal.title}`}
          >
            Remove
          </button>
        </div>
        {goal.state !== "active" ? (
          <div className="goal-review-note">
            <input
              aria-label={`Review note for ${goal.title}`}
              value={goal.reviewNote}
              onChange={event =>
                updateGoal(goal.id, item => ({
                  ...item,
                  reviewNote: event.target.value,
                }))
              }
              placeholder="Brief review note: what changed?"
            />
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <section
      className="journal-spread goals-spread goals-workspace-spread glass-scope"
      aria-labelledby="goals-title"
    >
      <div className="spread-page goals-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">goals & growth · goals</p>
        <h2 id="goals-title">
          Let the future
          <br />
          <em>meet your next step.</em>
        </h2>
        <p className="page-intro">
          A goal is not a score. Name what matters, notice what makes it hard,
          and choose a next action gentle enough to begin.
        </p>
        <div className="goal-spark">
          <Target size={17} />
          <span>
            {summary.active} active intention{summary.active === 1 ? "" : "s"} ·{" "}
            {summary.completed} complete
            {lastGoals && (
              <button
                type="button"
                className="local-undo goal-undo"
                onClick={() => {
                  setGoals(lastGoals);
                  setLastGoals(null);
                  toast("Goal restored");
                }}
              >
                Undo remove
              </button>
            )}
          </span>
        </div>
      </div>
      <div className="spread-page goals-workspace-page">
        <section className="goal-capture">
          <div className="goal-section-heading">
            <div>
              <span>What matters now</span>
              <b>
                {editingId
                  ? "Refine this goal"
                  : "Start with one clear intention"}
              </b>
            </div>
            <small>
              Dates and measures are optional unless they help this goal.
            </small>
          </div>
          <form onSubmit={saveGoal}>
            <label>
              Goal in your own words
              <input
                value={draft.title}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                placeholder="e.g. Build a portfolio I feel good about"
              />
            </label>
            <div className="goal-form-pair">
              <label>
                Goal shape
                <select
                  value={draft.type}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      type: event.target.value as GoalType,
                    }))
                  }
                >
                  <option value="intention">Intention</option>
                  <option value="milestone-project">Milestone project</option>
                  <option value="practice-goal">Practice goal</option>
                  <option value="measurable-target">Measurable target</option>
                </select>
              </label>
              <label>
                Area
                <select
                  value={draft.category}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      category: event.target.value,
                    }))
                  }
                >
                  <option>Growth</option>
                  <option>Learning</option>
                  <option>Health</option>
                  <option>Career</option>
                  <option>Home</option>
                  <option>Relationships</option>
                </select>
              </label>
            </div>
            <div className="goal-form-pair">
              <label>
                Target or review date <small>Optional</small>
                <input
                  type="date"
                  value={draft.deadline}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      deadline: event.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Smallest next action
                <input
                  value={draft.nextAction}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      nextAction: event.target.value,
                    }))
                  }
                  placeholder="A beginning that feels possible"
                />
              </label>
            </div>
            <label>
              Why does this matter?
              <input
                value={draft.why}
                onChange={event =>
                  setDraft(current => ({ ...current, why: event.target.value }))
                }
                placeholder="A short note to your future self"
              />
            </label>
            <label>
              Possible obstacle <small>Optional</small>
              <input
                value={draft.obstacle}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    obstacle: event.target.value,
                  }))
                }
                placeholder="What might make this harder?"
              />
            </label>
            <div className="goal-draft-milestones">
              <div>
                <span>
                  Milestones <small>Optional</small>
                </span>
                <div>
                  <input
                    value={milestoneTitle}
                    onChange={event => setMilestoneTitle(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addDraftMilestone();
                      }
                    }}
                    aria-label="Add a marker along the way"
                    placeholder="Add a marker along the way"
                  />
                  <button type="button" onClick={addDraftMilestone} aria-label="Add marker">
                    <Plus size={14} />
                  </button>
                </div>
              </div>
              {draftMilestones.length ? (
                <div className="goal-draft-tags">
                  {draftMilestones.map(milestone => (
                    <button
                      type="button"
                      key={milestone.id}
                      onClick={() =>
                        setDraftMilestones(current =>
                          current.filter(item => item.id !== milestone.id)
                        )
                      }
                    >
                      {milestone.title} <X size={12} />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="goal-form-actions">
              <Button className="ink-button" type="submit">
                <Plus size={15} /> {editingId ? "Save changes" : "Save goal"}
              </Button>
              {editingId ? (
                <button type="button" onClick={resetEditor}>
                  Cancel edit
                </button>
              ) : null}
            </div>
          </form>
        </section>
        <section className="goal-current-focus">
          <div className="goal-section-heading">
            <div>
              <span>Current focus</span>
              <b>
                {currentGoal
                  ? "One place to return to"
                  : "Choose a goal when one is ready"}
              </b>
            </div>
            <small>
              Progress is a record of your check-ins and completed milestones,
              not a prediction.
            </small>
          </div>
          {currentGoal ? (
            renderGoalCard(currentGoal, true)
          ) : (
            <div className="goal-empty">
              <b>No current focus yet</b>
              <span>
                Save one goal, then make it your current focus when it is
                useful.
              </span>
            </div>
          )}
          <div className="goal-handoffs">
            <span>Open a related local workspace</span>
            <div>
              <button type="button" onClick={onTasks}>
                Tasks
              </button>
              <button type="button" onClick={onLearning}>
                Learning
              </button>
              <button type="button" onClick={onStudy}>
                Study sessions
              </button>
              <button type="button" onClick={onTime}>
                Time
              </button>
            </div>
          </div>
        </section>
        <GoalsExtras goals={goals} />
        <section className="goal-garden-workspace">
          <div className="goal-section-heading">
            <div>
              <span>Growing goals</span>
              <b>{otherActiveGoals.length} other active</b>
            </div>
            <small>Each card holds only what you created here.</small>
          </div>
          {otherActiveGoals.length ? (
            otherActiveGoals.map(goal => renderGoalCard(goal))
          ) : (
            <div className="goal-empty">
              <b>
                {goals.length
                  ? "No other active goals"
                  : "Your intention garden is clear"}
              </b>
              <span>
                {goals.length
                  ? "Keep one current focus, or save another goal when it matters."
                  : "Start with one thing that would make the next season feel more like yours."}
              </span>
            </div>
          )}
        </section>
        <section className="goal-review-shelf">
          <div className="goal-section-heading">
            <div>
              <span>Review and archive</span>
              <b>{reviewItems.length} to revisit</b>
            </div>
            <small>
              Pause, complete, revise, or archive without treating a change of
              plan as failure.
            </small>
          </div>
          {reviewItems.length ? (
            reviewItems.map(goal => renderGoalCard(goal))
          ) : (
            <div className="goal-empty">
              <b>No paused or completed goals yet</b>
              <span>
                When a goal changes shape, its review note can stay here
                locally.
              </span>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
