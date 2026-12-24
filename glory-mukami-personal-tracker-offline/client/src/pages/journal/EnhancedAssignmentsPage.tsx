// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePublishUpcoming } from "@/hooks/usePublishUpcoming";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail, assignmentWorkload, sortAssignments, sortAssignmentsByDue, type AssignmentSort, type AssignmentPlan } from "../../lib/assignmentTracker";
import { type InsightActivity, JournalActions } from "./shared";


export function EnhancedAssignmentsPage({
  onContents,
  onCover,
  onRecord,
  onFocus,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
  onFocus: () => void;
}) {
  const today = sleepDateInputValue(new Date());
  const [sortBy, setSortBy] = useState<AssignmentSort>("due");
  const emptyDraft = {
    title: "",
    subject: "",
    due: "",
    priority: "Medium" as AssignmentPlan["priority"],
    nextAction: "",
    startBy: "",
    effortMinutes: "45",
    notes: "",
    subtasks: [] as AssignmentPlan["subtasks"],
  };
  const [assignments, setAssignments] = useState<AssignmentPlan[]>([]);
  // Open assignments with a due date become notifications (see lib/upcoming).
  usePublishUpcoming(
    "assignment",
    assignments
      .filter(item => !item.completed && item.due)
      .map(item => ({
        id: item.id,
        source: "assignment" as const,
        title: item.title,
        date: item.due,
      }))
  );
  const [draft, setDraft] = useState(emptyDraft);
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [showPlanning, setShowPlanning] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const [lastAssignments, setLastAssignments] = useState<
    AssignmentPlan[] | null
  >(null);
  function cloneAssignments(items: AssignmentPlan[]) {
    return items.map(item => ({
      ...item,
      subtasks: item.subtasks.map(subtask => ({ ...subtask })),
    }));
  }
  function rememberAssignments() {
    setLastAssignments(cloneAssignments(assignments));
  }
  function undoLastAssignmentChange() {
    if (!lastAssignments) return;
    setAssignments(cloneAssignments(lastAssignments));
    setLastAssignments(null);
  }
  useMongoJournalScope({
    scope: "assignments",
    payload: { assignments },
    hydrate: payload => {
      if (Array.isArray(payload.assignments))
        setAssignments(payload.assignments as AssignmentPlan[]);
    },
  });
  const workload = assignmentWorkload(assignments, today);
  const activeAssignments = sortAssignments(
    assignments.filter(item => !item.completed),
    sortBy
  );
  const completedAssignments = sortAssignmentsByDue(
    assignments.filter(item => item.completed)
  );
  const overdueCount = activeAssignments.filter(
    item => assignmentDueDetail(item.due, today).kind === "overdue"
  ).length;
  const undatedCount = activeAssignments.filter(item => !item.due).length;
  function resetComposer() {
    setDraft(emptyDraft);
    setSubtaskDraft("");
    setFormOpen(false);
    setShowPlanning(false);
    setEditingId(null);
  }
  function addDraftSubtask() {
    const label = subtaskDraft.trim();
    if (!label) return;
    setDraft(current => ({
      ...current,
      subtasks: [
        ...current.subtasks,
        { id: `${Date.now()}-${label}`, label, done: false },
      ],
    }));
    setSubtaskDraft("");
  }
  function saveAssignment(event: React.FormEvent) {
    event.preventDefault();
    // A due date is optional: some work has no deadline yet, and forcing a
    // made-up one produces a false "Due today" later.
    if (!draft.title.trim() || !draft.subject.trim() || !draft.nextAction.trim())
      return;
    const plan: AssignmentPlan = {
      id: editingId || `${Date.now()}-assignment`,
      title: draft.title.trim(),
      subject: draft.subject.trim(),
      notes: draft.notes.trim(),
      due: draft.due,
      priority: draft.priority,
      nextAction: draft.nextAction.trim(),
      startBy: draft.startBy,
      effortMinutes: Math.max(0, Number(draft.effortMinutes) || 0),
      subtasks: draft.subtasks,
      completed: editingId
        ? assignments.find(item => item.id === editingId)?.completed || false
        : false,
    };
    rememberAssignments();
    setAssignments(current =>
      editingId
        ? current.map(item => (item.id === editingId ? plan : item))
        : [...current, plan]
    );
    onRecord({
      module: "Assignments",
      amount: 1,
      label: `${plan.title} ${editingId ? "updated" : "created"}`,
    });
    resetComposer();
  }
  function beginEdit(assignment: AssignmentPlan) {
    setDraft({
      title: assignment.title,
      subject: assignment.subject,
      due: assignment.due,
      priority: assignment.priority,
      nextAction: assignment.nextAction,
      startBy: assignment.startBy,
      effortMinutes: String(assignment.effortMinutes),
      notes: assignment.notes,
      subtasks: assignment.subtasks,
    });
    setEditingId(assignment.id);
    setFormOpen(true);
    setShowPlanning(true);
  }
  function toggleSubtask(assignmentId: string, subtaskId: string) {
    rememberAssignments();
    setAssignments(current =>
      current.map(item =>
        item.id === assignmentId
          ? {
              ...item,
              subtasks: item.subtasks.map(subtask =>
                subtask.id === subtaskId
                  ? { ...subtask, done: !subtask.done }
                  : subtask
              ),
            }
          : item
      )
    );
  }
  function toggleComplete(assignmentId: string) {
    const assignment = assignments.find(item => item.id === assignmentId);
    rememberAssignments();
    setAssignments(current =>
      current.map(item =>
        item.id === assignmentId
          ? { ...item, completed: !item.completed }
          : item
      )
    );
    onRecord({
      module: "Assignments",
      amount: 1,
      label: `${assignment?.title || "Assignment"} ${assignment?.completed ? "reopened" : "completed"}`,
    });
  }
  function assignmentCard(assignment: AssignmentPlan) {
    const completeCount = assignment.subtasks.filter(item => item.done).length;
    const due = assignmentDueDetail(assignment.due, today);
    const priorityGlyph = { High: "!!!", Medium: "!!", Low: "!" }[
      assignment.priority
    ];
    return (
      <article
        className={cn(
          "assignment-plan-card",
          assignment.completed && "completed",
          !assignment.completed && `is-${due.kind}`
        )}
        key={assignment.id}
      >
        <div className="assignment-card-top">
          <div>
            <span
              className={cn(
                "assignment-due",
                assignment.completed ? "is-completed" : `is-${due.kind}`
              )}
              title={due.exact}
            >
              {assignment.completed ? "Completed" : due.label}
            </span>
            <b>{assignment.title}</b>
            <small>
              {assignment.subject} ·{" "}
              {assignment.due ? (
                <time dateTime={assignment.due}>{due.exact}</time>
              ) : (
                "no due date"
              )}
            </small>
          </div>
          <span
            className={cn(
              "assignment-priority",
              assignment.priority.toLowerCase()
            )}
            aria-label={`${assignment.priority} priority`}
            title={`${assignment.priority} priority`}
          >
            <span aria-hidden="true">{priorityGlyph}</span> {assignment.priority}
          </span>
        </div>
        <p>
          <strong>Next:</strong> {assignment.nextAction}
        </p>
        {assignment.notes ? (
          <small className="assignment-note">{assignment.notes}</small>
        ) : null}
        <div className="assignment-progress">
          <span>
            {completeCount} of {assignment.subtasks.length} steps done
          </span>
          <i>
            <b
              style={{
                width: `${assignment.subtasks.length ? (completeCount / assignment.subtasks.length) * 100 : 0}%`,
              }}
            />
          </i>
        </div>
        {assignment.subtasks.length ? (
          <div className="assignment-subtasks">
            {assignment.subtasks.map(subtask => (
              <button
                type="button"
                key={subtask.id}
                className={cn(subtask.done && "done")}
                onClick={() => toggleSubtask(assignment.id, subtask.id)}
              >
                {subtask.done ? "✓" : ""}
                <span>{subtask.label}</span>
              </button>
            ))}
          </div>
        ) : null}
        <div className="assignment-plan-meta">
          <span>
            {assignment.effortMinutes
              ? `${assignment.effortMinutes} min planned`
              : "No effort set"}
          </span>
          <span>
            {assignment.startBy
              ? `Start by ${assignment.startBy}`
              : "Choose a start date"}
          </span>
        </div>
        <div className="assignment-card-actions">
          <button type="button" onClick={() => beginEdit(assignment)}>
            Edit
          </button>
          <button type="button" onClick={() => toggleComplete(assignment.id)}>
            {assignment.completed ? "Reopen" : "Complete"}
          </button>
          {!assignment.completed ? (
            <button
              type="button"
              className="assignment-focus"
              onClick={onFocus}
            >
              Focus on next step
            </button>
          ) : null}
        </div>
      </article>
    );
  }
  return (
    <section
      className="journal-spread assignment-spread glass-scope"
      aria-labelledby="assignment-title"
    >
      <div className="spread-page assignment-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">education · assignments</p>
        <h2 id="assignment-title">
          Make space for
          <br />
          <em>what matters.</em>
        </h2>
        <p className="page-intro">
          Deadlines stay visible, but never louder than they need to be.
        </p>
        <div className="assignment-quote">
          “One focused start changes the whole afternoon.”
        </div>
      </div>
      <div className="spread-page assignments-workflow">
        <section className="assignment-overview">
          <div>
            <span>Due next</span>
            <b>
              {activeAssignments.length} open assignment
              {activeAssignments.length === 1 ? "" : "s"}
            </b>
          </div>
          <p>
            {workload.dueThisWeek} due in the next 7 days ·{" "}
            {workload.effortMinutes} planned minutes
            {overdueCount > 0
              ? ` · ${overdueCount} past due`
              : ""}
            {undatedCount > 0
              ? ` · ${undatedCount} without a date`
              : ""}
          </p>
          <label className="assignment-sort">
            Sort by
            <select
              value={sortBy}
              onChange={event =>
                setSortBy(event.target.value as AssignmentSort)
              }
            >
              <option value="due">Due date (soonest first)</option>
              <option value="priority">Priority (High first)</option>
              <option value="course">Course (A–Z)</option>
            </select>
          </label>
          <span className="assignment-overview-actions">
            {lastAssignments ? (
              <button
                type="button"
                className="local-undo"
                onClick={undoLastAssignmentChange}
              >
                Undo last change
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                resetComposer();
                setFormOpen(true);
              }}
            >
              New assignment
            </button>
          </span>
        </section>
        {formOpen ? (
          <form className="assignment-composer" onSubmit={saveAssignment}>
            <div className="assignment-composer-heading">
              <span>
                {editingId ? "Edit assignment" : "Plan an assignment"}
              </span>
              <button type="button" onClick={resetComposer}>
                Close
              </button>
            </div>
            <div className="assignment-core-fields">
              <label>
                Assignment
                <input
                  required
                  value={draft.title}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                  placeholder="Assignment title"
                />
              </label>
              <label>
                Course
                <input
                  required
                  value={draft.subject}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      subject: event.target.value,
                    }))
                  }
                  placeholder="Course or subject"
                />
              </label>
              <label>
                Due date & time <small>optional · your local time</small>
                <input
                  type="datetime-local"
                  value={draft.due}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      due: event.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Next action
                <input
                  required
                  value={draft.nextAction}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      nextAction: event.target.value,
                    }))
                  }
                  placeholder="Smallest useful step"
                />
              </label>
            </div>
            <button
              type="button"
              className="assignment-planning-toggle"
              onClick={() => setShowPlanning(current => !current)}
            >
              {showPlanning ? "Hide planning details" : "Add planning details"}
            </button>
            {showPlanning ? (
              <div className="assignment-planning-fields">
                <label>
                  Priority
                  <select
                    value={draft.priority}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        priority: event.target
                          .value as AssignmentPlan["priority"],
                      }))
                    }
                  >
                    <option>High</option>
                    <option>Medium</option>
                    <option>Low</option>
                  </select>
                </label>
                <label>
                  Estimated minutes
                  <input
                    type="number"
                    min="0"
                    step="15"
                    value={draft.effortMinutes}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        effortMinutes: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Start by
                  <input
                    type="date"
                    value={draft.startBy}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        startBy: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Definition / notes
                  <textarea
                    value={draft.notes}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        notes: event.target.value,
                      }))
                    }
                    placeholder="What would a good finished version look like?"
                  />
                </label>
                <div className="assignment-draft-subtasks">
                  <label>
                    Break it into steps
                    <input
                      value={subtaskDraft}
                      onChange={event => setSubtaskDraft(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addDraftSubtask();
                        }
                      }}
                      placeholder="Add a step"
                    />
                  </label>
                  <button type="button" onClick={addDraftSubtask}>
                    Add step
                  </button>
                  {draft.subtasks.map(subtask => (
                    <button
                      type="button"
                      key={subtask.id}
                      className="draft-step"
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          subtasks: current.subtasks.filter(
                            item => item.id !== subtask.id
                          ),
                        }))
                      }
                    >
                      {subtask.label} <X size={12} />
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="assignment-composer-actions">
              <button type="button" onClick={resetComposer}>
                Cancel
              </button>
              <Button type="submit" className="ink-button">
                Save assignment
              </Button>
            </div>
          </form>
        ) : null}
        <section className="assignment-active-list">
          {activeAssignments.length === 0 ? (
            <small>
              There are no open local assignments. Add one when a deadline needs
              a place to live.
            </small>
          ) : (
            activeAssignments.map(assignmentCard)
          )}
        </section>
        <section className="assignment-archive">
          <div>
            <span>Completed archive</span>
            <button
              type="button"
              onClick={() => setShowCompleted(current => !current)}
            >
              {showCompleted
                ? "Hide completed"
                : `${completedAssignments.length} completed`}
            </button>
          </div>
          {showCompleted ? (
            completedAssignments.length ? (
              completedAssignments.map(assignmentCard)
            ) : (
              <small>
                Completed assignments will gather here and can be reopened if
                needed.
              </small>
            )
          ) : null}
        </section>
      </div>
    </section>
  );
}
