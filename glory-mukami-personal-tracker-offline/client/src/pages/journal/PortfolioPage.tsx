// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions } from "./shared";


export function PortfolioPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type PortfolioProject = {
    id?: string;
    title: string;
    role: string;
    evidence: string;
    presentation: string;
    readiness: string;
    createdAt?: string;
    updatedAt?: string;
  };
  type PortfolioDraft = Pick<
    PortfolioProject,
    "title" | "role" | "evidence" | "presentation" | "readiness"
  >;
  const emptyPortfolioDraft: PortfolioDraft = {
    title: "",
    role: "",
    evidence: "",
    presentation: "",
    readiness: "Private draft",
  };
  const [projects, setProjects] = useState<PortfolioProject[]>([]);
  const [lastProjects, setLastProjects] = useState<PortfolioProject[] | null>(
    null
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PortfolioDraft>(emptyPortfolioDraft);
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
    scope: "portfolio",
    payload: { projects },
    hydrate: payload => {
      if (Array.isArray(payload.projects))
        setProjects(
          (payload.projects as PortfolioProject[]).map((project, index) => ({
            ...project,
            id: project.id ?? `portfolio-${index}-${project.title}`,
          }))
        );
    },
  });
  function addProject(event: React.FormEvent<HTMLFormElement>) {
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
        { ...fields, id: `portfolio-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.title}” added to the shelf`);
    }
    setDraft(emptyPortfolioDraft);
    setEditingId(null);
  }
  function editProject(project: PortfolioProject) {
    setEditingId(project.id ?? null);
    setDraft({
      title: project.title,
      role: project.role,
      evidence: project.evidence,
      presentation: project.presentation,
      readiness: project.readiness,
    });
  }
  function removeProject(project: PortfolioProject) {
    setLastProjects(projects);
    setProjects(current => current.filter(item => item.id !== project.id));
    if (editingId === project.id) {
      setEditingId(null);
      setDraft(emptyPortfolioDraft);
    }
    toast(`Removed “${project.title}”`);
  }
  return (
    <section
      className="journal-spread portfolio-spread glass-scope"
      aria-labelledby="portfolio-title"
    >
      <div className="spread-page portfolio-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · career · portfolio</p>
        <h2 id="portfolio-title">
          Let your work
          <br />
          <em>be easy to find.</em>
        </h2>
        <p className="page-intro">
          Keep project evidence, the role you played, and the presentation note
          that would help you share your work—without publishing anything from
          this journal.
        </p>
      </div>
      <div className="spread-page portfolio-page">
        <form className="portfolio-form" onSubmit={addProject}>
          <label>
            Project title
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Habit tracker case study"
            />
          </label>
          <label>
            Your role or contribution
            <input
              value={draft.role}
              onChange={event =>
                setDraft(current => ({ ...current, role: event.target.value }))
              }
              placeholder="What did you make, lead, or learn?"
            />
          </label>
          <label>
            Evidence or outcome
            <input
              value={draft.evidence}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  evidence: event.target.value,
                }))
              }
              placeholder="A result, artifact, or proof point"
            />
          </label>
          <label>
            Presentation note
            <input
              value={draft.presentation}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  presentation: event.target.value,
                }))
              }
              placeholder="What would help you explain it clearly?"
            />
          </label>
          <label>
            Visibility readiness
            <select
              value={draft.readiness}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  readiness: event.target.value,
                }))
              }
            >
              <option>Private draft</option>
              <option>Needs a revision</option>
              <option>Ready to share</option>
            </select>
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} />{" "}
              {editingId ? "Save changes" : "Save portfolio project"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyPortfolioDraft);
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="portfolio-list">
          <div>
            <span>portfolio shelf</span>
            <b>
              {projects.length} projects
              {lastProjects && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setProjects(lastProjects);
                    setLastProjects(null);
                    toast("Portfolio project restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {projects.length === 0 ? (
            <small>
              Start with a project that would be useful to see in one clear,
              proud place.
            </small>
          ) : (
            projects.map(project => (
              <article
                key={project.id}
                className={cn(editingId === project.id && "is-editing")}
              >
                <i aria-hidden="true">{project.title.slice(0, 1)}</i>
                <p>
                  <b>{project.title}</b>
                  <small>
                    {project.role || "Role to be described"} ·{" "}
                    {project.readiness}
                  </small>
                  <em>Evidence: {project.evidence || "Add an outcome"}</em>
                  <em>
                    Presentation:{" "}
                    {project.presentation || "Add a presentation note"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(project.updatedAt)
                      ? `Updated ${formatDay(project.updatedAt)}`
                      : formatDay(project.createdAt)
                        ? `Added ${formatDay(project.createdAt)}`
                        : "Added before dates were kept"}
                  </small>
                  <span className="career-actions">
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
            ))
          )}
        </div>
      </div>
    </section>
  );
}
