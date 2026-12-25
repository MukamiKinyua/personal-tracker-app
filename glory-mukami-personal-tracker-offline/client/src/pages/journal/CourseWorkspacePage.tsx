// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { nextAcademicItem, standingDetail, type CourseAssessment, type CourseMilestone, type CourseWork } from "../../lib/academicTracker";
import { JournalActions } from "./shared";
import { Flashcards, GradePlanner, TermCalendar } from "./StudiesExtras";


export function CourseWorkspacePage({
  onContents,
  onCover,
  onFocus,
  onAssignments,
}: {
  onContents: () => void;
  onCover: () => void;
  onFocus: () => void;
  onAssignments: () => void;
}) {
  type Material = { id: string; type: string; label: string; done: boolean };
  type CoursePlan = {
    id: string;
    title: string;
    code: string;
    target: string;
    focus: string;
    weeklyGoal: number;
    termEnd: string;
    milestones: CourseMilestone[];
    materials: Material[];
    assessments: CourseAssessment[];
    work: CourseWork[];
    archived: boolean;
  };
  const emptyDraft = {
    title: "",
    code: "",
    target: "",
    focus: "",
    weeklyGoal: "90",
    termEnd: "",
    milestones: [] as CourseMilestone[],
    materials: [] as Material[],
    assessments: [] as CourseAssessment[],
    work: [] as CourseWork[],
  };
  const [courses, setCourses] = useState<CoursePlan[]>([]);
  const [draft, setDraft] = useState(emptyDraft);
  const [formOpen, setFormOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [milestoneDraft, setMilestoneDraft] = useState({ label: "", due: "" });
  useMongoJournalScope({
    scope: "courses",
    payload: { courses },
    hydrate: payload => {
      if (Array.isArray(payload.courses))
        setCourses(payload.courses as CoursePlan[]);
    },
  });
  const [materialDraft, setMaterialDraft] = useState({
    label: "",
    type: "Notes",
  });
  const [workDraft, setWorkDraft] = useState({ label: "", due: "" });
  const [assessmentDraft, setAssessmentDraft] = useState({
    name: "",
    weight: "20",
    score: "",
  });
  const active = courses.filter(course => !course.archived);
  const archived = courses.filter(course => course.archived);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const today = sleepDateInputValue(new Date());
  function dueChip(due: string) {
    if (!due) return null;
    const detail = assignmentDueDetail(due, today);
    return (
      <small
        className={cn("course-due", `is-${detail.kind}`)}
        title={detail.exact}
      >
        {detail.label}
      </small>
    );
  }
  function resetComposer() {
    setDraft(emptyDraft);
    setEditingId(null);
    setDetailsOpen(false);
    setFormOpen(false);
  }
  function setArchived(id: string, value: boolean) {
    updateCourse(id, current => ({ ...current, archived: value }));
    toast(value ? "Course archived — find it under Archived courses" : "Course restored");
  }
  function deleteCourse(id: string) {
    setCourses(current => current.filter(course => course.id !== id));
    setConfirmDeleteId(null);
    toast("Course and everything inside it deleted");
  }
  function updateDraftList<
    Key extends "milestones" | "materials" | "work" | "assessments",
  >(key: Key, item: CoursePlan[Key][number]) {
    setDraft(current => ({ ...current, [key]: [...current[key], item] }));
  }
  function saveCourse(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.focus.trim()) return;
    const next: CoursePlan = {
      id: editingId || `${Date.now()}-course`,
      title: draft.title.trim(),
      code: draft.code.trim(),
      target: draft.target.trim(),
      focus: draft.focus.trim(),
      weeklyGoal: Math.max(0, Number(draft.weeklyGoal) || 0),
      termEnd: draft.termEnd,
      milestones: draft.milestones,
      materials: draft.materials,
      assessments: draft.assessments,
      work: draft.work,
      archived: editingId
        ? courses.find(item => item.id === editingId)?.archived || false
        : false,
    };
    setCourses(current =>
      editingId
        ? current.map(item => (item.id === editingId ? next : item))
        : [...current, next]
    );
    resetComposer();
  }
  function beginEdit(course: CoursePlan) {
    setDraft({
      title: course.title,
      code: course.code,
      target: course.target,
      focus: course.focus,
      weeklyGoal: String(course.weeklyGoal),
      termEnd: course.termEnd,
      milestones: course.milestones,
      materials: course.materials,
      assessments: course.assessments,
      work: course.work,
    });
    setEditingId(course.id);
    setDetailsOpen(true);
    setFormOpen(true);
  }
  function updateCourse(
    id: string,
    updater: (course: CoursePlan) => CoursePlan
  ) {
    setCourses(current =>
      current.map(course => (course.id === id ? updater(course) : course))
    );
  }
  function courseCard(course: CoursePlan) {
    const standing = standingDetail(course.assessments);
    const nextItem = nextAcademicItem([...course.milestones, ...course.work]);
    const milestoneDone = course.milestones.filter(item => item.done).length;
    const termEnd = course.termEnd
      ? assignmentDueDetail(course.termEnd, today)
      : null;
    return (
      <article className="course-work-card" key={course.id}>
        <div className="course-work-top">
          <div>
            <span>{course.code || "Course"}</span>
            <b>{course.title}</b>
            <small>
              {course.target || "Set a course outcome whenever you are ready."}
              {termEnd
                ? ` · term ${termEnd.kind === "overdue" ? "ended" : "ends"} ${termEnd.exact}${termEnd.daysAway !== null && termEnd.daysAway >= 0 ? ` (${termEnd.daysAway === 0 ? "today" : `${termEnd.daysAway} days`})` : ""}`
                : ""}
            </small>
          </div>
          {standing.standing !== null ? (
            <em
              title={`${standing.gradedCount} of ${standing.totalCount} weighted assessments have a score; ${standing.gradedWeight} of ${standing.totalWeight} weight points are graded`}
            >
              {standing.standing}% so far
              <small>
                across {standing.gradedWeight}
                {standing.totalWeight ? ` of ${standing.totalWeight}` : ""}{" "}
                weight graded
              </small>
            </em>
          ) : (
            <em>
              {course.weeklyGoal} min weekly goal
              {standing.totalCount > 0 ? (
                <small>no scores yet</small>
              ) : null}
            </em>
          )}
        </div>
        <p>
          <strong>Current focus:</strong> {course.focus}
        </p>
        <div className="course-next-item">
          <span>Next academic item</span>
          <b>
            {nextItem ? nextItem.label : "Add a milestone or course-work item"}
            {nextItem ? dueChip(nextItem.due) : null}
          </b>
        </div>
        {course.work.length ? (
          <div className="course-work-items">
            <span>Course-linked work</span>
            {course.work.map(item => (
              <button
                type="button"
                key={item.id}
                className={cn(item.done && "done")}
                onClick={() =>
                  updateCourse(course.id, current => ({
                    ...current,
                    work: current.work.map(entry =>
                      entry.id === item.id
                        ? { ...entry, done: !entry.done }
                        : entry
                    ),
                  }))
                }
              >
                {item.done ? "✓" : ""}
                <b>{item.label}</b>
                {item.done ? (
                  <small>done</small>
                ) : item.due ? (
                  dueChip(item.due)
                ) : (
                  <small>No due date</small>
                )}
              </button>
            ))}
          </div>
        ) : null}
        {course.milestones.length ? (
          <div className="course-milestones">
            <span>
              {milestoneDone} of {course.milestones.length} milestones complete
            </span>
            {course.milestones.map(item => (
              <button
                type="button"
                key={item.id}
                className={cn(item.done && "done")}
                onClick={() =>
                  updateCourse(course.id, current => ({
                    ...current,
                    milestones: current.milestones.map(entry =>
                      entry.id === item.id
                        ? { ...entry, done: !entry.done }
                        : entry
                    ),
                  }))
                }
              >
                {item.done ? "✓" : ""}
                {item.label}
                {!item.done && item.due ? dueChip(item.due) : null}
              </button>
            ))}
          </div>
        ) : null}
        {course.materials.length ? (
          <div className="course-materials">
            <span>Materials</span>
            {course.materials.map(item => (
              <button
                type="button"
                key={item.id}
                className={cn(item.done && "done")}
                onClick={() =>
                  updateCourse(course.id, current => ({
                    ...current,
                    materials: current.materials.map(entry =>
                      entry.id === item.id
                        ? { ...entry, done: !entry.done }
                        : entry
                    ),
                  }))
                }
              >
                {item.done ? "✓" : ""}
                {item.type} · {item.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="course-card-actions">
          <button type="button" onClick={() => beginEdit(course)}>
            Edit
          </button>
          <button type="button" onClick={onAssignments}>
            Open assignments
          </button>
          <button type="button" onClick={onFocus}>
            Start focus session
          </button>
          <button type="button" onClick={() => setArchived(course.id, true)}>
            Archive
          </button>
        </div>
      </article>
    );
  }
  return (
    <section
      className="journal-spread courses-spread glass-scope"
      aria-labelledby="courses-title"
    >
      <div className="spread-page courses-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · education · courses</p>
        <h2 id="courses-title">
          Make each
          <br />
          <em>course feel held.</em>
        </h2>
        <p className="page-intro">
          Keep subjects, materials, and the outcome you are working toward in
          one calm semester view.
        </p>
        <div className="semester-swatch">
          <span>semester page</span>
          <b>{active.length} active courses</b>
        </div>
      </div>
      <div className="spread-page courses-workspace">
        <section className="course-dashboard">
          <div>
            <span>Semester work</span>
            <b>
              {active.length} active course{active.length === 1 ? "" : "s"}
            </b>
          </div>
          <p>
            {active.reduce((total, course) => total + course.weeklyGoal, 0)}{" "}
            planned weekly minutes across local courses
          </p>
          <button
            type="button"
            onClick={() => {
              resetComposer();
              setFormOpen(true);
            }}
          >
            Add course
          </button>
        </section>
        {formOpen ? (
          <form className="course-composer" onSubmit={saveCourse}>
            <div>
              <span>{editingId ? "Edit course" : "Add a course"}</span>
              <button type="button" onClick={resetComposer}>
                Close
              </button>
            </div>
            <label>
              Course name
              <input
                required
                value={draft.title}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                placeholder="e.g. Database Systems"
              />
            </label>
            <label>
              Current focus
              <input
                required
                value={draft.focus}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    focus: event.target.value,
                  }))
                }
                placeholder="What needs attention this week?"
              />
            </label>
            <div className="course-composer-core">
              <label>
                Weekly study goal
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={draft.weeklyGoal}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      weeklyGoal: event.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Term ends
                <input
                  type="date"
                  value={draft.termEnd}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      termEnd: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <button
              type="button"
              className="course-details-toggle"
              onClick={() => setDetailsOpen(current => !current)}
            >
              {detailsOpen ? "Hide course details" : "Add course details"}
            </button>
            {detailsOpen ? (
              <div className="course-details">
                <label>
                  Course code
                  <input
                    value={draft.code}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        code: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  Course outcome
                  <input
                    value={draft.target}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        target: event.target.value,
                      }))
                    }
                    placeholder="What are you working toward?"
                  />
                </label>
                <div className="course-detail-list">
                  <label>
                    Course-linked work
                    <input
                      value={workDraft.label}
                      onChange={event =>
                        setWorkDraft(current => ({
                          ...current,
                          label: event.target.value,
                        }))
                      }
                      placeholder="Assignment or project"
                    />
                  </label>
                  <input
                    type="date"
                    value={workDraft.due}
                    onChange={event =>
                      setWorkDraft(current => ({
                        ...current,
                        due: event.target.value,
                      }))
                    }
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!workDraft.label.trim()) return;
                      updateDraftList("work", {
                        id: `${Date.now()}-work`,
                        label: workDraft.label.trim(),
                        due: workDraft.due,
                        done: false,
                      });
                      setWorkDraft({ label: "", due: "" });
                    }}
                  >
                    Add work
                  </button>
                  {draft.work.map(item => (
                    <button
                      type="button"
                      className="course-chip"
                      key={item.id}
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          work: current.work.filter(
                            entry => entry.id !== item.id
                          ),
                        }))
                      }
                    >
                      {item.label} <X size={12} />
                    </button>
                  ))}
                </div>
                <div className="course-detail-list">
                  <label>
                    Milestone
                    <input
                      value={milestoneDraft.label}
                      onChange={event =>
                        setMilestoneDraft(current => ({
                          ...current,
                          label: event.target.value,
                        }))
                      }
                      placeholder="Checkable milestone"
                    />
                  </label>
                  <input
                    type="date"
                    value={milestoneDraft.due}
                    onChange={event =>
                      setMilestoneDraft(current => ({
                        ...current,
                        due: event.target.value,
                      }))
                    }
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!milestoneDraft.label.trim()) return;
                      updateDraftList("milestones", {
                        id: `${Date.now()}-milestone`,
                        label: milestoneDraft.label.trim(),
                        due: milestoneDraft.due,
                        done: false,
                      });
                      setMilestoneDraft({ label: "", due: "" });
                    }}
                  >
                    Add milestone
                  </button>
                  {draft.milestones.map(item => (
                    <button
                      type="button"
                      className="course-chip"
                      key={item.id}
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          milestones: current.milestones.filter(
                            entry => entry.id !== item.id
                          ),
                        }))
                      }
                    >
                      {item.label} <X size={12} />
                    </button>
                  ))}
                </div>
                <div className="course-detail-list">
                  <label>
                    Material
                    <input
                      value={materialDraft.label}
                      onChange={event =>
                        setMaterialDraft(current => ({
                          ...current,
                          label: event.target.value,
                        }))
                      }
                      placeholder="Title or reference"
                    />
                  </label>
                  <select
                    value={materialDraft.type}
                    onChange={event =>
                      setMaterialDraft(current => ({
                        ...current,
                        type: event.target.value,
                      }))
                    }
                  >
                    <option>Notes</option>
                    <option>Reading</option>
                    <option>Slides</option>
                    <option>Textbook</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!materialDraft.label.trim()) return;
                      updateDraftList("materials", {
                        id: `${Date.now()}-material`,
                        label: materialDraft.label.trim(),
                        type: materialDraft.type,
                        done: false,
                      });
                      setMaterialDraft({ label: "", type: "Notes" });
                    }}
                  >
                    Add material
                  </button>
                  {draft.materials.map(item => (
                    <button
                      type="button"
                      className="course-chip"
                      key={item.id}
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          materials: current.materials.filter(
                            entry => entry.id !== item.id
                          ),
                        }))
                      }
                    >
                      {item.label} <X size={12} />
                    </button>
                  ))}
                </div>
                <div className="course-detail-list">
                  <label>
                    Assessment
                    <input
                      value={assessmentDraft.name}
                      onChange={event =>
                        setAssessmentDraft(current => ({
                          ...current,
                          name: event.target.value,
                        }))
                      }
                      placeholder="Quiz, essay, exam"
                    />
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={assessmentDraft.weight}
                    onChange={event =>
                      setAssessmentDraft(current => ({
                        ...current,
                        weight: event.target.value,
                      }))
                    }
                    aria-label="Assessment weight"
                  />
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={assessmentDraft.score}
                    onChange={event =>
                      setAssessmentDraft(current => ({
                        ...current,
                        score: event.target.value,
                      }))
                    }
                    aria-label="Assessment score"
                    placeholder="Score"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!assessmentDraft.name.trim()) return;
                      updateDraftList("assessments", {
                        id: `${Date.now()}-assessment`,
                        name: assessmentDraft.name.trim(),
                        weight: Math.max(
                          0,
                          Number(assessmentDraft.weight) || 0
                        ),
                        score:
                          assessmentDraft.score === ""
                            ? null
                            : Math.max(0, Number(assessmentDraft.score) || 0),
                      });
                      setAssessmentDraft({ name: "", weight: "20", score: "" });
                    }}
                  >
                    Add assessment
                  </button>
                  {draft.assessments.map(item => (
                    <button
                      type="button"
                      className="course-chip"
                      key={item.id}
                      onClick={() =>
                        setDraft(current => ({
                          ...current,
                          assessments: current.assessments.filter(
                            entry => entry.id !== item.id
                          ),
                        }))
                      }
                    >
                      {item.name} <X size={12} />
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <button type="submit">Save course</button>
          </form>
        ) : null}
        <GradePlanner courses={courses} />
        <TermCalendar courses={courses} />
        <Flashcards />
        <section className="course-active-list">
          {active.length ? (
            active.map(courseCard)
          ) : (
            <small>
              Start with the course that needs a clearer home this term.
            </small>
          )}
        </section>
        {archived.length > 0 && (
          <section
            className="course-archived"
            aria-labelledby="course-archived-title"
          >
            <div>
              <span id="course-archived-title">Archived courses</span>
              <b>{archived.length}</b>
            </div>
            <small>
              Archived courses keep their materials, milestones and scores.
              Restore any time, or delete for good.
            </small>
            {archived.map(course => (
              <article key={course.id}>
                <b>
                  {course.code ? `${course.code} · ` : ""}
                  {course.title}
                </b>
                <small>
                  {course.assessments.length} assessment
                  {course.assessments.length === 1 ? "" : "s"} ·{" "}
                  {course.milestones.length} milestone
                  {course.milestones.length === 1 ? "" : "s"}
                </small>
                <div>
                  <button
                    type="button"
                    onClick={() => setArchived(course.id, false)}
                  >
                    Restore
                  </button>
                  {confirmDeleteId === course.id ? (
                    <>
                      <button
                        type="button"
                        className="is-danger"
                        onClick={() => deleteCourse(course.id)}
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
                      onClick={() => setConfirmDeleteId(course.id)}
                    >
                      Delete…
                    </button>
                  )}
                </div>
              </article>
            ))}
          </section>
        )}
      </div>
    </section>
  );
}
