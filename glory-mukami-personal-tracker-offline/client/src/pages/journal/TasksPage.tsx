// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/_core/hooks/useAuth";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { normalizePlanningTasks, taskPlanningSummary, taskSection, type PlanningTask } from "../../lib/taskTracker";
import { type InsightActivity, JournalActions } from "./shared";


import { TasksExtras } from "./TasksExtras";
export function TasksPage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
}) {
  /**
   * Tasks live in the shared store, so the page inherits undo, the offline
   * queue and sync — and the whole list becomes available to Today, the
   * calendar and the charts without any of them reaching into this page.
   *
   * The richer parts of a task (subtasks, next step, notes) ride along in the
   * record body, so nothing the page could do before is given up.
   */
  const journal = useRecordStore();

  const tasks: PlanningTask[] = normalizePlanningTasks(
    journal
      .inScope("task")
      .map(record => ({ ...(record.body as object), id: record.id }))
  );
  const [draft, setDraft] = useState({
    title: "",
    when: "today" as PlanningTask["when"],
    due: "Today",
    area: "Life admin",
    priority: "Medium" as PlanningTask["priority"],
    nextStep: "",
    note: "",
    subtasks: "",
  });
  const [section, setSection] = useState<"today" | "later" | "completed">(
    "today"
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = useState<
    PlanningTask["priority"] | "all"
  >("all");
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const auth = useAuth();
  const planningSummary = taskPlanningSummary(tasks);
  const sectionTasks = taskSection(tasks, section);
  const visibleTasks = sectionTasks.filter(task => {
    if (priorityFilter !== "all" && task.priority !== priorityFilter)
      return false;
    if (!query.trim()) return true;
    const haystack =
      `${task.title} ${task.area} ${task.nextStep} ${task.note} ${task.subtasks.map(item => item.label).join(" ")}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });
  const filtersActive = priorityFilter !== "all" || query.trim() !== "";
  const priorityGlyph: Record<PlanningTask["priority"], string> = {
    High: "!!!",
    Medium: "!!",
    Low: "!",
  };
  function deleteTask(task: PlanningTask) {
    journal.remove(task.id, `Deleted ${task.title}`);
    if (editingId === task.id) resetTaskDraft();
  }
  function deferTask(task: PlanningTask) {
    const toLater = task.when === "today";
    journal.edit(
      task.id,
      {
        ...task,
        when: toLater ? "later" : "today",
        due:
          task.due === "Today" || task.due === "Later"
            ? toLater
              ? "Later"
              : "Today"
            : task.due,
      },
      toLater ? `Moved ${task.title} to later` : `Moved ${task.title} to today`
    );
  }
  function completeAllShown() {
    const open = visibleTasks.filter(task => !task.done);
    for (const task of open) {
      journal.edit(
        task.id,
        { ...task, done: true, completedAt: new Date().toISOString() },
        `Completed ${task.title}`
      );
    }
    if (open.length) toast(`${open.length} task${open.length === 1 ? "" : "s"} completed — each one can be undone`);
  }
  function clearCompleted() {
    const done = tasks.filter(task => task.done);
    for (const task of done) journal.remove(task.id, `Deleted ${task.title}`);
    setConfirmClear(false);
    if (done.length) toast(`${done.length} completed task${done.length === 1 ? "" : "s"} deleted — each one can be undone`);
  }
  function resetTaskDraft() {
    setDraft({
      title: "",
      when: "today",
      due: "Today",
      area: "Life admin",
      priority: "Medium",
      nextStep: "",
      note: "",
      subtasks: "",
    });
    setEditingId(null);
  }
  function taskFromDraft(id: string): PlanningTask {
    return {
      id,
      title: draft.title.trim(),
      when: draft.when,
      due: draft.due.trim() || (draft.when === "today" ? "Today" : "Later"),
      area: draft.area.trim() || "Life admin",
      priority: draft.priority,
      nextStep: draft.nextStep.trim(),
      note: draft.note.trim(),
      done: false,
      subtasks: draft.subtasks
        .split(/\r?\n/)
        .map(label => label.trim())
        .filter(Boolean)
        .map((label, index) => ({
          id: `${id}-subtask-${index + 1}`,
          label,
          done: false,
        })),
    };
  }
  function addTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    // The record store issues the id, so a task created offline keeps the
    // same identity once it reaches the server.
    const { id: _drafted, ...body } = taskFromDraft("pending");

    journal.add({
      scope: "task",
      body,
      undoLabel: `Added ${body.title}`,
    });

    onRecord({
      module: "Tasks",
      amount: 1,
      label: `${body.title} created`,
    });
    resetTaskDraft();
  }
  function toggleTask(id: string) {
    const task = tasks.find(item => item.id === id);
    if (!task) return;
    journal.edit(
      id,
      {
        ...task,
        done: !task.done,
        // Stamped so "tasks completed" can be counted on the day it actually
        // happened. Cleared on reopening, because a completion date against an
        // open task is simply untrue.
        completedAt: task.done ? undefined : new Date().toISOString(),
      },
      task.done ? `Reopened ${task.title}` : `Completed ${task.title}`
    );
    onRecord({
      module: "Tasks",
      amount: 1,
      label: `${task.title} ${task.done ? "reopened" : "completed"}`,
    });
  }
  function beginTaskEdit(task: PlanningTask) {
    setEditingId(task.id);
    setDraft({
      title: task.title,
      when: task.when,
      due: task.due,
      area: task.area,
      priority: task.priority,
      nextStep: task.nextStep,
      note: task.note,
      subtasks: task.subtasks.map(item => item.label).join("\n"),
    });
  }
  function saveTaskEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingId || !draft.title.trim()) return;
    const previous = tasks.find(task => task.id === editingId);
    const replacement = taskFromDraft(editingId);
    if (!previous) return;
    replacement.done = previous.done;
    const { id: _unused, ...body } = replacement;
    journal.edit(editingId, body, `Updated ${previous.title}`);
    onRecord({
      module: "Tasks",
      amount: 1,
      label: `${previous.title} updated`,
    });
    resetTaskDraft();
  }
  function toggleSubtask(taskId: string, subtaskId: string) {
    const task = tasks.find(item => item.id === taskId);
    if (!task) return;

    journal.edit(
      taskId,
      {
        ...task,
        subtasks: task.subtasks.map(subtask =>
          subtask.id === subtaskId
            ? { ...subtask, done: !subtask.done }
            : subtask
        ),
      },
      "Subtask updated"
    );
  }
  return (
    <section
      className="journal-spread tasks-spread glass-scope"
      aria-labelledby="tasks-title"
    >
      <div className="spread-page tasks-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · tasks</p>
        <h2 id="tasks-title">
          Keep the next
          <br />
          <em>small thing clear.</em>
        </h2>
        <p className="page-intro">
          A practical task page for capturing what matters, seeing what is
          urgent, and completing things without carrying them all in your head.
        </p>
        <div className="tasks-summary">
          <span>
            {planningSummary.todayOpen + planningSummary.laterOpen} open tasks
          </span>
          <b>{planningSummary.timeBoundToday} time-bound today</b>
        </div>
      </div>
      <div className="spread-page tasks-page">
        <form
          className="task-capture task-capture-structured"
          onSubmit={editingId ? saveTaskEdit : addTask}
        >
          <label>
            Task
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="The next thing"
              required
            />
          </label>
          <div className="task-capture-grid">
            <label>
              Plan
              <select
                value={draft.when}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    when: event.target.value as PlanningTask["when"],
                    due:
                      event.target.value === "today"
                        ? current.due === "Later"
                          ? "Today"
                          : current.due
                        : current.due === "Today"
                          ? "Later"
                          : current.due,
                  }))
                }
              >
                <option value="today">Today</option>
                <option value="later">Later</option>
              </select>
            </label>
            <label>
              Due cue
              <input
                value={draft.due}
                onChange={event =>
                  setDraft(current => ({ ...current, due: event.target.value }))
                }
                placeholder="Today · 5:00 PM"
              />
            </label>
            <label>
              Area
              <input
                value={draft.area}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    area: event.target.value,
                  }))
                }
                placeholder="Study, home, life…"
              />
            </label>
            <label>
              Priority
              <select
                value={draft.priority}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    priority: event.target.value as PlanningTask["priority"],
                  }))
                }
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </label>
          </div>
          <label>
            Next action <small>Optional</small>
            <input
              value={draft.nextStep}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  nextStep: event.target.value,
                }))
              }
              placeholder="The smallest visible start"
            />
          </label>
          <label>
            Notes <small>Optional</small>
            <textarea
              value={draft.note}
              onChange={event =>
                setDraft(current => ({ ...current, note: event.target.value }))
              }
              placeholder="Context to keep nearby"
              rows={2}
            />
          </label>
          <label>
            Subtasks <small>One per line · optional</small>
            <textarea
              value={draft.subtasks}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  subtasks: event.target.value,
                }))
              }
              // A plain JSX attribute string never interprets `\n` as an
              // escape sequence — it rendered as the literal characters
              // backslash-n. Wrapping it in an expression makes it a real
              // JS string, where `\n` becomes an actual line break.
              placeholder={"Gather materials\nMake the first pass"}
              rows={2}
            />
          </label>
          <div className="task-capture-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Add task"}
            </Button>
            {editingId ? (
              <button type="button" onClick={resetTaskDraft}>
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div
          className="task-planning-tabs"
          role="tablist"
          aria-label="Task sections"
        >
          {(
            [
              ["today", `Today · ${planningSummary.todayOpen}`],
              ["later", `Later · ${planningSummary.laterOpen}`],
              ["completed", `Completed · ${planningSummary.completed}`],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              role="tab"
              aria-selected={section === value}
              className={cn(section === value && "active")}
              onClick={() => setSection(value)}
              key={value}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="task-filters" role="group" aria-label="Filter tasks">
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search title, area, notes…"
            aria-label="Search tasks"
          />
          <div className="task-priority-filter">
            {(["all", "High", "Medium", "Low"] as const).map(value => (
              <button
                type="button"
                key={value}
                className={cn(priorityFilter === value && "active")}
                aria-pressed={priorityFilter === value}
                onClick={() => setPriorityFilter(value)}
              >
                {value === "all" ? "All" : `${priorityGlyph[value]} ${value}`}
              </button>
            ))}
          </div>
          {filtersActive && (
            <button
              type="button"
              className="task-filter-clear"
              onClick={() => {
                setQuery("");
                setPriorityFilter("all");
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <TasksExtras />
        <div className="task-section-heading">
          <span>
            {section === "today"
              ? "Today’s focus"
              : section === "later"
                ? "Later, when it has room"
                : "Completed archive"}
          </span>
          <b>
            {filtersActive
              ? `${visibleTasks.length} of ${sectionTasks.length} shown`
              : section === "today"
                ? `${planningSummary.timeBoundToday} time-bound`
                : section === "later"
                  ? "No urgency added"
                  : `${planningSummary.completed} finished`}
          </b>
        </div>
        {visibleTasks.length > 1 && section !== "completed" && (
          <div className="task-bulk">
            <button type="button" onClick={completeAllShown}>
              Complete all {visibleTasks.length} shown
            </button>
          </div>
        )}
        {section === "completed" && sectionTasks.length > 0 && (
          <div className="task-bulk">
            {confirmClear ? (
              <>
                <span>
                  Delete all {sectionTasks.length} completed tasks? Each one
                  can still be undone right after.
                </span>
                <button type="button" className="is-danger" onClick={clearCompleted}>
                  Yes, delete them
                </button>
                <button type="button" onClick={() => setConfirmClear(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirmClear(true)}>
                Clear completed…
              </button>
            )}
          </div>
        )}
        <div className="task-list">
          {visibleTasks.length === 0 ? (
            <div className="task-empty">
              <b>
                {filtersActive
                  ? "Nothing matches those filters"
                  : section === "completed"
                    ? "Nothing completed yet"
                    : section === "today"
                      ? "Today is clear"
                      : "Nothing parked for later"}
              </b>
              <small>
                {filtersActive
                  ? "Try a different word, or clear the filters above."
                  : "Add a task above when something needs a place."}
              </small>
            </div>
          ) : (
            visibleTasks.map(task => {
              const completedSubtasks = task.subtasks.filter(
                item => item.done
              ).length;
              return (
                <article
                  className={cn(
                    "task-card",
                    task.done && "done",
                    editingId === task.id && "is-editing"
                  )}
                  key={task.id}
                >
                  <button
                    type="button"
                    className="task-complete-toggle"
                    aria-pressed={task.done}
                    aria-label={`${task.done ? "Reopen" : "Complete"} ${task.title}`}
                    onClick={() => toggleTask(task.id)}
                  >
                    {task.done ? "✓" : ""}
                  </button>
                  <div className="task-card-main">
                    <div className="task-card-heading">
                      <b>{task.title}</b>
                      <span className={`task-due task-due-${task.when}`}>
                        {task.due}
                      </span>
                    </div>
                    <small className="task-meta">
                      {task.area} ·{" "}
                      <span
                        className={`task-priority task-priority-${task.priority.toLowerCase()}`}
                      >
                        <span aria-hidden="true">
                          {priorityGlyph[task.priority]}
                        </span>{" "}
                        {task.priority} priority
                      </span>
                    </small>
                    {task.nextStep ? (
                      <p className="task-next-step">
                        <strong>Next:</strong> {task.nextStep}
                      </p>
                    ) : null}
                    {task.note ? (
                      <p className="task-note">{task.note}</p>
                    ) : null}
                    {task.subtasks.length ? (
                      <div className="task-subtasks">
                        <small>
                          {completedSubtasks}/{task.subtasks.length} subtasks
                        </small>
                        {task.subtasks.map(subtask => (
                          <button
                            type="button"
                            className={cn(subtask.done && "done")}
                            key={subtask.id}
                            onClick={() => toggleSubtask(task.id, subtask.id)}
                          >
                            <span>{subtask.done ? "✓" : ""}</span>
                            {subtask.label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="task-card-actions">
                    <button
                      type="button"
                      className="task-edit"
                      onClick={() => beginTaskEdit(task)}
                    >
                      Edit
                    </button>
                    {!task.done && (
                      <button
                        type="button"
                        onClick={() => deferTask(task)}
                        aria-label={
                          task.when === "today"
                            ? `Move ${task.title} to later`
                            : `Move ${task.title} to today`
                        }
                      >
                        {task.when === "today" ? "→ Later" : "→ Today"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="task-delete"
                      onClick={() => deleteTask(task)}
                      aria-label={`Delete ${task.title}`}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
        <div className="task-footnote">
          <Sparkles size={14} /> Start with the task that makes tomorrow easier.
        </div>
      </div>
    </section>
  );
}
