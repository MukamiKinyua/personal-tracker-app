// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions, useSeeMore } from "./shared";


export function ProjectsPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Project = {
    id?: string;
    title: string;
    status: string;
    milestone: string;
    evidence: string;
    closeout: string;
    createdAt?: string;
    updatedAt?: string;
  };
  type ProjectDraft = Pick<
    Project,
    "title" | "status" | "milestone" | "evidence" | "closeout"
  >;
  const emptyProjectDraft: ProjectDraft = {
    title: "",
    status: "Planning",
    milestone: "",
    evidence: "",
    closeout: "",
  };
  const [projects, setProjects] = useState<Project[]>([]);
  const [lastProjects, setLastProjects] = useState<Project[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProjectDraft>(emptyProjectDraft);
  const today = sleepDateInputValue(new Date());
  const formatDay = (value?: string) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  useMongoJournalScope({
    scope: "projects",
    payload: { projects },
    hydrate: payload => {
      if (Array.isArray(payload.projects))
        setProjects(
          (payload.projects as Project[]).map((project, index) => ({
            ...project,
            id: project.id ?? `project-${index}-${project.title}`,
          }))
        );
    },
  });
  function saveProject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const fields = { ...draft, title: draft.title.trim() };
    if (editingId) {
      setProjects(current =>
        current.map(project =>
          project.id === editingId
            ? { ...project, ...fields, updatedAt: today }
            : project
        )
      );
      toast("Project updated");
    } else {
      setProjects(current => [
        ...current,
        { ...fields, id: `project-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.title}” saved as ${fields.status.toLowerCase()}`);
    }
    setDraft(emptyProjectDraft);
    setEditingId(null);
  }
  function editProject(project: Project) {
    setEditingId(project.id ?? null);
    setDraft({
      title: project.title,
      status: project.status,
      milestone: project.milestone,
      evidence: project.evidence,
      closeout: project.closeout,
    });
  }
  const isComplete = (project: Project) =>
    /^(complete|completed|done)$/i.test(project.status.trim());
  const activeProjects = projects.filter(project => !isComplete(project));
  const completedProjects = projects.filter(isComplete);
  const activeList = useSeeMore(activeProjects);
  const completedList = useSeeMore(completedProjects);
  function setProjectStatus(project: Project, status: string) {
    setProjects(current =>
      current.map(item =>
        item.id === project.id ? { ...item, status, updatedAt: today } : item
      )
    );
    toast(
      status === "Complete"
        ? `“${project.title}” marked complete`
        : `“${project.title}” reopened`
    );
  }
  function removeProject(project: Project) {
    setLastProjects(projects);
    setProjects(current => current.filter(item => item.id !== project.id));
    if (editingId === project.id) {
      setEditingId(null);
      setDraft(emptyProjectDraft);
    }
    toast(`Removed “${project.title}”`);
  }
  function renderProject(project: Project, complete: boolean) {
    return (
      <article
        key={project.id}
        className={cn(editingId === project.id && "is-editing", complete && "is-complete")}
      >
        <i aria-hidden="true">{project.title.slice(0, 1)}</i>
        <p>
          <b>{project.title}</b>
          <small>
            {complete
              ? "Complete"
              : `${project.status} · Next: ${project.milestone || "Add a milestone"}`}
          </small>
          <em>Evidence: {project.evidence || "Add an artifact"}</em>
          <em>Close-out: {project.closeout || "Keep a note for later"}</em>
          <small className="career-stamp">
            {formatDay(project.updatedAt)
              ? `Updated ${formatDay(project.updatedAt)}`
              : formatDay(project.createdAt)
                ? `Saved ${formatDay(project.createdAt)}`
                : "Saved before dates were kept"}
          </small>
          <span className="career-actions">
            {complete ? (
              <button type="button" onClick={() => setProjectStatus(project, "In progress")}>
                Reopen
              </button>
            ) : (
              <button
                type="button"
                className="project-complete"
                onClick={() => setProjectStatus(project, "Complete")}
              >
                Mark complete
              </button>
            )}
            <button type="button" onClick={() => editProject(project)}>
              Edit
            </button>
            <button
              type="button"
              onClick={() => removeProject(project)}
              aria-label={`Remove ${project.title}`}
            >
              Remove
            </button>
          </span>
        </p>
      </article>
    );
  }
  return (
    <section
      className="journal-spread projects-spread glass-scope"
      aria-labelledby="projects-title"
    >
      <div className="spread-page projects-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · career · projects</p>
        <h2 id="projects-title">
          Make the work
          <br />
          <em>visible while it grows.</em>
        </h2>
        <p className="page-intro">
          Keep project direction, the next milestone, evidence of progress, and
          what you want to remember when a chapter closes.
        </p>
      </div>
      <div className="spread-page projects-page">
        <form className="projects-form" onSubmit={saveProject}>
          <label>
            Project title
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Illustrate a personal story"
            />
          </label>
          <label>
            Status
            <select
              value={draft.status}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  status: event.target.value,
                }))
              }
            >
              <option>Planning</option>
              <option>In progress</option>
              <option>Paused</option>
              <option>Complete</option>
            </select>
          </label>
          <label>
            Next milestone
            <input
              value={draft.milestone}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  milestone: event.target.value,
                }))
              }
              placeholder="One clear progress marker"
            />
          </label>
          <label>
            Evidence or artifact
            <input
              value={draft.evidence}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  evidence: event.target.value,
                }))
              }
              placeholder="Link title, note, or outcome"
            />
          </label>
          <label>
            Close-out reflection
            <input
              value={draft.closeout}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  closeout: event.target.value,
                }))
              }
              placeholder="What do you want to carry forward?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Save project"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyProjectDraft);
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="projects-list">
          <div>
            <span>project field notes</span>
            <b>
              {projects.length} items
              {lastProjects && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setProjects(lastProjects);
                    setLastProjects(null);
                    toast("Project restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {projects.length === 0 ? (
            <small>
              Start with one project that deserves a clear next milestone.
            </small>
          ) : (
            <>
              {activeProjects.length === 0 ? (
                <small>Nothing in progress. Every project here is complete.</small>
              ) : (
                activeList.visible.map(project => renderProject(project, false))
              )}
              {activeList.control}
              {completedProjects.length > 0 ? (
                <div className="projects-completed">
                  <div>
                    <span>completed</span>
                    <b>{completedProjects.length} done</b>
                  </div>
                  {completedList.visible.map(project => renderProject(project, true))}
                  {completedList.control}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
