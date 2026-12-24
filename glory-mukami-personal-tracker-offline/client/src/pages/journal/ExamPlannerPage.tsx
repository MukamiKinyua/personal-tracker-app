// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { weeklyRevisionMinutes, type ExamCheckpoint, type RevisionLog } from "../../lib/academicTracker";
import { JournalActions } from "./shared";


export function ExamPlannerPage({
  onContents,
  onCover,
  onFocus,
}: {
  onContents: () => void;
  onCover: () => void;
  onFocus: () => void;
}) {
  type Topic = {
    id: string;
    label: string;
    status: "Needs practice" | "Revising" | "Confident";
  };
  type ExamPlan = {
    id: string;
    title: string;
    date: string;
    focus: string;
    readiness: number;
    topics: Topic[];
    checkpoints: ExamCheckpoint[];
    logs: RevisionLog[];
    reflection: string;
    completed: boolean;
  };
  const today = sleepDateInputValue(new Date());
  const emptyDraft = {
    title: "",
    date: "",
    focus: "",
    readiness: "3",
    topics: [] as Topic[],
    checkpoints: [] as ExamCheckpoint[],
  };
  const [exams, setExams] = useState<ExamPlan[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const readinessWords: Record<number, string> = {
    1: "Not started",
    2: "Early days",
    3: "Getting there",
    4: "Nearly ready",
    5: "Ready",
  };
  const topicCycle =
    "Tap to cycle: Needs practice → Revising → Confident → Needs practice";
  function examWhen(date: string) {
    const detail = assignmentDueDetail(date, today);
    const label =
      detail.kind === "overdue"
        ? `Was ${Math.abs(detail.daysAway ?? 0)} day${Math.abs(detail.daysAway ?? 0) === 1 ? "" : "s"} ago`
        : detail.kind === "today"
          ? "Today"
          : detail.kind === "tomorrow"
            ? "Tomorrow"
            : detail.kind === "none"
              ? "No date"
              : `${detail.daysAway} days to go`;
    return { ...detail, label };
  }
  const [draft, setDraft] = useState(emptyDraft);
  const [topicDraft, setTopicDraft] = useState("");
  const [checkpointDraft, setCheckpointDraft] = useState({
    label: "",
    date: "",
    minutes: "30",
  });
  const [openComposer, setOpenComposer] = useState(false);
  const [planningOpen, setPlanningOpen] = useState(false);
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const [logDraft, setLogDraft] = useState({
    minutes: "30",
    method: "Practice questions",
    note: "",
  });
  const [reflectionOpen, setReflectionOpen] = useState<string | null>(null);
  const [reflectionDraft, setReflectionDraft] = useState("");
  const [showArchive, setShowArchive] = useState(false);
  useMongoJournalScope({
    scope: "exams",
    payload: { exams },
    hydrate: payload => {
      if (Array.isArray(payload.exams)) setExams(payload.exams as ExamPlan[]);
    },
  });
  const active = [...exams]
    .filter(item => !item.completed)
    .sort((first, second) => first.date.localeCompare(second.date));
  const completed = exams.filter(item => item.completed);
  const revisionMinutes = weeklyRevisionMinutes(
    exams.flatMap(exam => exam.logs),
    today
  );
  function resetComposer() {
    setDraft(emptyDraft);
    setTopicDraft("");
    setCheckpointDraft({ label: "", date: "", minutes: "30" });
    setOpenComposer(false);
    setPlanningOpen(false);
    setEditingId(null);
  }
  function beginEditExam(exam: ExamPlan) {
    setDraft({
      title: exam.title,
      date: exam.date,
      focus: exam.focus,
      readiness: String(exam.readiness),
      topics: exam.topics,
      checkpoints: exam.checkpoints,
    });
    setEditingId(exam.id);
    setOpenComposer(true);
    setPlanningOpen(true);
  }
  function deleteExam(id: string) {
    setExams(current => current.filter(exam => exam.id !== id));
    setConfirmDeleteId(null);
    if (editingId === id) resetComposer();
    toast("Exam and its revision log deleted");
  }
  function addTopic() {
    const label = topicDraft.trim();
    if (!label) return;
    setDraft(current => ({
      ...current,
      topics: [
        ...current.topics,
        { id: `${Date.now()}-${label}`, label, status: "Needs practice" },
      ],
    }));
    setTopicDraft("");
  }
  function addCheckpoint() {
    const label = checkpointDraft.label.trim();
    if (!label) return;
    setDraft(current => ({
      ...current,
      checkpoints: [
        ...current.checkpoints,
        {
          id: `${Date.now()}-${label}`,
          label,
          date: checkpointDraft.date,
          done: false,
          minutes: Math.max(0, Number(checkpointDraft.minutes) || 0),
        },
      ],
    }));
    setCheckpointDraft({ label: "", date: "", minutes: "30" });
  }
  function saveExam(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.date || !draft.focus.trim()) return;
    const fields = {
      title: draft.title.trim(),
      date: draft.date,
      focus: draft.focus.trim(),
      readiness: Number(draft.readiness),
      topics: draft.topics,
      checkpoints: draft.checkpoints,
    };
    if (editingId) {
      // Logs, reflection and completion belong to the exam's history and
      // are not part of the form; an edit leaves them untouched.
      setExams(current =>
        current.map(exam =>
          exam.id === editingId ? { ...exam, ...fields } : exam
        )
      );
      toast("Exam updated");
    } else {
      setExams(current => [
        ...current,
        {
          id: `${Date.now()}-exam`,
          ...fields,
          logs: [],
          reflection: "",
          completed: false,
        },
      ]);
      toast(`${fields.title} added · ${examWhen(fields.date).label}`);
    }
    resetComposer();
  }
  function updateExam(id: string, updater: (exam: ExamPlan) => ExamPlan) {
    setExams(current =>
      current.map(exam => (exam.id === id ? updater(exam) : exam))
    );
  }
  function saveLog(examId: string) {
    const minutes = Number(logDraft.minutes);
    if (!minutes || minutes < 1) return;
    updateExam(examId, exam => ({
      ...exam,
      logs: [
        {
          id: `${Date.now()}-revision`,
          date: today,
          minutes,
          method: logDraft.method,
          note: logDraft.note.trim(),
        },
        ...exam.logs,
      ],
    }));
    setLogDraft({ minutes: "30", method: "Practice questions", note: "" });
    setLogOpen(null);
  }
  function examCard(exam: ExamPlan) {
    const completeCheckpoints = exam.checkpoints.filter(
      item => item.done
    ).length;
    const weekMinutes = weeklyRevisionMinutes(exam.logs, today);
    const when = examWhen(exam.date);
    const confident = exam.topics.filter(
      topic => topic.status === "Confident"
    ).length;
    return (
      <article
        className={cn(
          "exam-plan-card",
          exam.completed && "completed",
          !exam.completed && `is-${when.kind}`,
          editingId === exam.id && "is-editing"
        )}
        key={exam.id}
      >
        <div className="exam-plan-top">
          <div>
            <span
              className={cn("exam-when", !exam.completed && `is-${when.kind}`)}
              title={when.exact}
            >
              {exam.completed ? "✓ Completed" : when.label}
            </span>
            <b>{exam.title}</b>
            <small>
              <time dateTime={exam.date}>{when.exact}</time> · readiness{" "}
              {exam.readiness}/5
              {readinessWords[exam.readiness]
                ? ` (${readinessWords[exam.readiness].toLowerCase()})`
                : ""}
              {exam.topics.length
                ? ` · ${confident} of ${exam.topics.length} topics confident`
                : ""}
            </small>
          </div>
          <div className="exam-plan-top-actions">
            <button type="button" onClick={() => beginEditExam(exam)}>
              Edit
            </button>
            <button
              type="button"
              onClick={() =>
                updateExam(exam.id, item => ({
                  ...item,
                  completed: !item.completed,
                }))
              }
            >
              {exam.completed ? "Reopen" : "Complete"}
            </button>
          </div>
        </div>
        <p>
          <strong>Today’s revision focus:</strong> {exam.focus}
        </p>
        <div className="exam-revision-summary">
          <span>
            {completeCheckpoints} of {exam.checkpoints.length} checkpoints
            complete
          </span>
          <span>{weekMinutes} min studied this week</span>
        </div>
        {exam.checkpoints.length ? (
          <div className="exam-checkpoints">
            {exam.checkpoints.map(checkpoint => (
              <button
                type="button"
                key={checkpoint.id}
                className={cn(checkpoint.done && "done")}
                onClick={() =>
                  updateExam(exam.id, item => ({
                    ...item,
                    checkpoints: item.checkpoints.map(entry =>
                      entry.id === checkpoint.id
                        ? { ...entry, done: !entry.done }
                        : entry
                    ),
                  }))
                }
              >
                {checkpoint.done ? "✓" : ""}
                <span>
                  {checkpoint.label}
                  {checkpoint.date
                    ? ` · ${checkpoint.done ? "done" : examWhen(checkpoint.date).label.toLowerCase()} (${examWhen(checkpoint.date).exact})`
                    : ""}
                  {checkpoint.minutes ? ` · ${checkpoint.minutes} min` : ""}
                </span>
              </button>
            ))}
          </div>
        ) : null}
        {exam.topics.length ? (
          <div className="exam-topics">
            <span>Topic readiness</span>
            {exam.topics.map(topic => (
              <button
                type="button"
                key={topic.id}
                className={topic.status.toLowerCase().replaceAll(" ", "-")}
                title={topicCycle}
                aria-label={`${topic.label}: ${topic.status}. ${topicCycle}`}
                onClick={() =>
                  updateExam(exam.id, item => ({
                    ...item,
                    topics: item.topics.map(entry =>
                      entry.id === topic.id
                        ? {
                            ...entry,
                            status:
                              entry.status === "Needs practice"
                                ? "Revising"
                                : entry.status === "Revising"
                                  ? "Confident"
                                  : "Needs practice",
                          }
                        : entry
                    ),
                  }))
                }
              >
                {topic.label} · {topic.status}
              </button>
            ))}
          </div>
        ) : null}
        <div className="exam-card-actions">
          <button type="button" onClick={onFocus}>
            Start focus session
          </button>
          <button
            type="button"
            onClick={() => setLogOpen(logOpen === exam.id ? null : exam.id)}
          >
            Log revision
          </button>
          <button
            type="button"
            onClick={() => {
              setReflectionOpen(reflectionOpen === exam.id ? null : exam.id);
              setReflectionDraft(exam.reflection);
            }}
          >
            Post-exam reflection
          </button>
          {confirmDeleteId === exam.id ? (
            <>
              <button
                type="button"
                className="is-danger"
                onClick={() => deleteExam(exam.id)}
              >
                Delete for good
              </button>
              <button type="button" onClick={() => setConfirmDeleteId(null)}>
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              className="exam-delete"
              onClick={() => setConfirmDeleteId(exam.id)}
            >
              Delete…
            </button>
          )}
        </div>
        {logOpen === exam.id ? (
          <div className="revision-log-form">
            <input
              type="number"
              min="1"
              value={logDraft.minutes}
              onChange={event =>
                setLogDraft(current => ({
                  ...current,
                  minutes: event.target.value,
                }))
              }
              aria-label="Revision minutes"
            />
            <select
              value={logDraft.method}
              onChange={event =>
                setLogDraft(current => ({
                  ...current,
                  method: event.target.value,
                }))
              }
            >
              <option>Practice questions</option>
              <option>Active recall</option>
              <option>Mock exam</option>
              <option>Review notes</option>
            </select>
            <input
              value={logDraft.note}
              onChange={event =>
                setLogDraft(current => ({
                  ...current,
                  note: event.target.value,
                }))
              }
              placeholder="Optional note"
            />
            <button type="button" onClick={() => saveLog(exam.id)}>
              Save local revision
            </button>
          </div>
        ) : null}
        {reflectionOpen === exam.id ? (
          <div className="exam-reflection">
            <textarea
              value={reflectionDraft}
              onChange={event => setReflectionDraft(event.target.value)}
              placeholder="What helped, surprised you, or is worth remembering?"
            />
            <button
              type="button"
              onClick={() => {
                updateExam(exam.id, item => ({
                  ...item,
                  reflection: reflectionDraft.trim(),
                }));
                setReflectionOpen(null);
              }}
            >
              Save reflection
            </button>
          </div>
        ) : exam.reflection ? (
          <p className="saved-exam-reflection">Reflection: {exam.reflection}</p>
        ) : null}
      </article>
    );
  }
  return (
    <section
      className="journal-spread exams-spread glass-scope"
      aria-labelledby="exams-title"
    >
      <div className="spread-page exams-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · education · exams</p>
        <h2 id="exams-title">
          Prepare with
          <br />
          <em>a little more ease.</em>
        </h2>
        <p className="page-intro">
          Collect the exam dates that matter, choose one focused preparation
          step, and leave space to reflect after the work is done.
        </p>
        <div className="exam-mantra">
          Readiness can grow one session at a time.
        </div>
      </div>
      <div className="spread-page exams-workspace">
        <section className="exam-dashboard">
          <div>
            <span>Next exam</span>
            <b>
              {active[0]
                ? `${active[0].title} · ${examWhen(active[0].date).label} · ${examWhen(active[0].date).exact}`
                : "No exam added yet"}
            </b>
          </div>
          <p>{revisionMinutes} local revision minutes in the last 7 days</p>
          <button
            type="button"
            onClick={() => {
              resetComposer();
              setOpenComposer(true);
            }}
          >
            Add exam
          </button>
        </section>
        {openComposer ? (
          <form className="exam-composer" onSubmit={saveExam}>
            <div>
              <span>{editingId ? "Edit exam" : "Plan an exam"}</span>
              <button type="button" onClick={resetComposer}>
                Close
              </button>
            </div>
            <label>
              Exam or assessment
              <input
                required
                value={draft.title}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                placeholder="e.g. Data Structures midterm"
              />
            </label>
            <label>
              Date
              <input
                required
                type="date"
                value={draft.date}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    date: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Today’s revision focus
              <input
                required
                value={draft.focus}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    focus: event.target.value,
                  }))
                }
                placeholder="e.g. Practice tree problems"
              />
            </label>
            <label>
              Readiness today{" "}
              <input
                type="range"
                min="1"
                max="5"
                value={draft.readiness}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    readiness: event.target.value,
                  }))
                }
              />
              <b>{draft.readiness}/5</b>
            </label>
            <button
              type="button"
              className="exam-planning-toggle"
              onClick={() => setPlanningOpen(current => !current)}
            >
              {planningOpen
                ? "Hide preparation details"
                : "Add topics and checkpoints"}
            </button>
            {planningOpen ? (
              <div className="exam-planning">
                <div>
                  <label>
                    Topic
                    <label>
                      <input
                        value={topicDraft}
                        onChange={event => setTopicDraft(event.target.value)}
                        placeholder="Topic to revise"
                      />
                    </label>
                  </label>
                  <button type="button" onClick={addTopic}>
                    Add topic
                  </button>
                  {draft.topics.map(topic => (
                    <button
                      type="button"
                      className="planning-chip"
                      key={topic.id}
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          topics: current.topics.filter(
                            item => item.id !== topic.id
                          ),
                        }))
                      }
                    >
                      {topic.label} <X size={12} />
                    </button>
                  ))}
                </div>
                <div>
                  <label>
                    Checkpoint
                    <input
                      value={checkpointDraft.label}
                      onChange={event =>
                        setCheckpointDraft(current => ({
                          ...current,
                          label: event.target.value,
                        }))
                      }
                      placeholder="Revision checkpoint"
                    />
                  </label>
                  <input
                    type="date"
                    value={checkpointDraft.date}
                    onChange={event =>
                      setCheckpointDraft(current => ({
                        ...current,
                        date: event.target.value,
                      }))
                    }
                  />
                  <input
                    type="number"
                    min="0"
                    step="15"
                    value={checkpointDraft.minutes}
                    onChange={event =>
                      setCheckpointDraft(current => ({
                        ...current,
                        minutes: event.target.value,
                      }))
                    }
                    aria-label="Checkpoint minutes"
                  />
                  <button type="button" onClick={addCheckpoint}>
                    Add checkpoint
                  </button>
                  {draft.checkpoints.map(checkpoint => (
                    <button
                      type="button"
                      className="planning-chip"
                      key={checkpoint.id}
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          checkpoints: current.checkpoints.filter(
                            item => item.id !== checkpoint.id
                          ),
                        }))
                      }
                    >
                      {checkpoint.label} <X size={12} />
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <button type="submit">
              {editingId ? "Save changes" : "Save exam"}
            </button>
          </form>
        ) : null}
        <section className="exam-active-list">
          {active.length ? (
            active.map(examCard)
          ) : (
            <small>Add an exam to create a calm, local revision plan.</small>
          )}
        </section>
        <section className="exam-archive">
          <div>
            <span>Completed exams</span>
            <button
              type="button"
              onClick={() => setShowArchive(current => !current)}
            >
              {showArchive ? "Hide archive" : `${completed.length} complete`}
            </button>
          </div>
          {showArchive ? (
            completed.length ? (
              completed.map(examCard)
            ) : (
              <small>Completed exams and reflections will gather here.</small>
            )
          ) : null}
        </section>
      </div>
    </section>
  );
}
