// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { JournalActions } from "./shared";


import { InterviewPrep } from "./CareerExtras";
export function InternshipsPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Application = {
    id?: string;
    role: string;
    organization: string;
    deadline: string;
    material: string;
    followUp: string;
    status: string;
    reflection: string;
    createdAt?: string;
    updatedAt?: string;
  };
  type ApplicationDraft = Pick<
    Application,
    "role" | "organization" | "deadline" | "material" | "followUp" | "status" | "reflection"
  >;
  const emptyApplication: ApplicationDraft = {
    role: "",
    organization: "",
    deadline: "",
    material: "",
    followUp: "",
    status: "Considering",
    reflection: "",
  };
  const [applications, setApplications] = useState<Application[]>([]);
  const [lastApplications, setLastApplications] = useState<Application[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ApplicationDraft>(emptyApplication);
  const today = sleepDateInputValue(new Date());
  const formatDay = (value?: string) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  const closedStatuses = new Set(["Closed"]);
  function deadlineChip(application: Application) {
    if (!application.deadline) return null;
    const detail = assignmentDueDetail(application.deadline, today);
    if (closedStatuses.has(application.status) || application.status === "Applied" || application.status === "Interviewing")
      return { kind: "done", label: `deadline was ${detail.exact}` };
    const label =
      detail.kind === "overdue"
        ? `deadline passed · ${Math.abs(detail.daysAway ?? 0)} day${Math.abs(detail.daysAway ?? 0) === 1 ? "" : "s"} ago`
        : detail.kind === "today"
          ? "deadline today"
          : detail.kind === "tomorrow"
            ? "deadline tomorrow"
            : `${detail.daysAway} days to deadline · ${detail.exact}`;
    return { kind: detail.kind, label };
  }
  const sortedApplications = [...applications].sort((a, b) => {
    const aClosed = closedStatuses.has(a.status) ? 1 : 0;
    const bClosed = closedStatuses.has(b.status) ? 1 : 0;
    if (aClosed !== bClosed) return aClosed - bClosed;
    return (a.deadline || "9999").localeCompare(b.deadline || "9999");
  });
  useMongoJournalScope({
    scope: "internships",
    payload: { applications },
    hydrate: payload => {
      if (Array.isArray(payload.applications))
        setApplications(
          (payload.applications as Application[]).map((item, index) => ({
            ...item,
            id: item.id ?? `application-${index}-${item.role}`,
          }))
        );
    },
  });
  function saveApplication(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.role.trim() || !draft.organization.trim()) return;
    const fields = {
      ...draft,
      role: draft.role.trim(),
      organization: draft.organization.trim(),
    };
    if (editingId) {
      setApplications(current =>
        current.map(item =>
          item.id === editingId ? { ...item, ...fields, updatedAt: today } : item
        )
      );
      toast(`${fields.role} at ${fields.organization} · now ${fields.status.toLowerCase()}`);
    } else {
      setApplications(current => [
        ...current,
        { ...fields, id: `application-${Date.now()}`, createdAt: today },
      ]);
      toast(`${fields.role} at ${fields.organization} saved`);
    }
    setDraft(emptyApplication);
    setEditingId(null);
  }
  function editApplication(item: Application) {
    setEditingId(item.id ?? null);
    setDraft({
      role: item.role,
      organization: item.organization,
      deadline: item.deadline,
      material: item.material,
      followUp: item.followUp,
      status: item.status,
      reflection: item.reflection,
    });
  }
  function setStatus(item: Application, status: string) {
    setApplications(current =>
      current.map(entry =>
        entry.id === item.id ? { ...entry, status, updatedAt: today } : entry
      )
    );
    toast(`${item.role} · ${status.toLowerCase()}`);
  }
  function removeApplication(item: Application) {
    setLastApplications(applications);
    setApplications(current => current.filter(entry => entry.id !== item.id));
    if (editingId === item.id) {
      setEditingId(null);
      setDraft(emptyApplication);
    }
    toast(`Removed ${item.role} at ${item.organization}`);
  }
  const statusOrder = ["Considering", "Preparing", "Applied", "Interviewing", "Closed"];
  return (
    <section
      className="journal-spread internships-spread glass-scope"
      aria-labelledby="internships-title"
    >
      <div className="spread-page internships-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · career · internship applications</p>
        <h2 id="internships-title">
          Apply with
          <br />
          <em>room to reflect.</em>
        </h2>
        <p className="page-intro">
          Hold an opportunity, its deadline, your prepared materials, and the
          follow-up you want to make—without turning your search into a verdict
          on yourself.
        </p>
      </div>
      <div className="spread-page internships-page">
        <form className="internships-form" onSubmit={saveApplication}>
          <div>
            <label>
              Role
              <input
                value={draft.role}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    role: event.target.value,
                  }))
                }
                placeholder="e.g. Product design intern"
              />
            </label>
            <label>
              Organisation
              <input
                value={draft.organization}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    organization: event.target.value,
                  }))
                }
                placeholder="Where you are applying"
              />
            </label>
          </div>
          <label>
            Deadline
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
            Prepared material
            <input
              value={draft.material}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  material: event.target.value,
                }))
              }
              placeholder="CV version, portfolio, or note"
            />
          </label>
          <label>
            Follow-up
            <input
              value={draft.followUp}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  followUp: event.target.value,
                }))
              }
              placeholder="A respectful next action"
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
              <option>Considering</option>
              <option>Preparing</option>
              <option>Applied</option>
              <option>Interviewing</option>
              <option>Closed</option>
            </select>
          </label>
          <label>
            Reflection
            <input
              value={draft.reflection}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  reflection: event.target.value,
                }))
              }
              placeholder="What did you learn from this application?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} />{" "}
              {editingId ? "Save changes" : "Save application"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyApplication);
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <InterviewPrep applications={applications} />
        <div className="internships-list">
          <div>
            <span>application notes</span>
            <b>
              {applications.length} roles
              {applications.some(item => closedStatuses.has(item.status))
                ? ` · ${applications.filter(item => !closedStatuses.has(item.status)).length} open`
                : ""}
              {lastApplications && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setApplications(lastApplications);
                    setLastApplications(null);
                    toast("Application restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {applications.length === 0 ? (
            <small>
              Start with one opportunity that feels worth exploring at your own
              pace.
            </small>
          ) : (
            sortedApplications.map(application => {
              const chip = deadlineChip(application);
              const nextStatus =
                statusOrder[statusOrder.indexOf(application.status) + 1];
              return (
              <article
                key={application.id}
                className={cn(
                  editingId === application.id && "is-editing",
                  closedStatuses.has(application.status) && "is-closed",
                  chip && `is-${chip.kind}`
                )}
              >
                <i aria-hidden="true">{application.organization.slice(0, 1)}</i>
                <p>
                  <b>{application.role}</b>
                  <small>
                    {application.organization} · {application.status}
                    {chip ? (
                      <>
                        {" · "}
                        <span className={cn("internship-deadline", `is-${chip.kind}`)}>
                          {chip.label}
                        </span>
                      </>
                    ) : (
                      " · no deadline added"
                    )}
                  </small>
                  <em>
                    Materials:{" "}
                    {application.material || "Add what you are preparing"}
                  </em>
                  <em>
                    Follow-up: {application.followUp || "Add a next step"}
                  </em>
                  <em>
                    Reflection: {application.reflection || "Add a reflection"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(application.updatedAt)
                      ? `Updated ${formatDay(application.updatedAt)}`
                      : formatDay(application.createdAt)
                        ? `Saved ${formatDay(application.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    {nextStatus ? (
                      <button
                        type="button"
                        onClick={() => setStatus(application, nextStatus)}
                      >
                        → {nextStatus}
                      </button>
                    ) : null}
                    <button type="button" onClick={() => editApplication(application)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeApplication(application)}
                      aria-label={`Remove ${application.role} at ${application.organization}`}
                    >
                      Remove
                    </button>
                  </span>
                </p>
              </article>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
