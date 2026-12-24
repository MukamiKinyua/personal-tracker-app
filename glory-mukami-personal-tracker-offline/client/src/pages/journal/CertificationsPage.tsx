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


export function CertificationsPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Certification = {
    id?: string;
    name: string;
    status: string;
    date: string;
    evidence: string;
    renewal: string;
    reflection: string;
    createdAt?: string;
    updatedAt?: string;
  };
  type CertificationDraft = Pick<
    Certification,
    "name" | "status" | "date" | "evidence" | "renewal" | "reflection"
  >;
  const emptyCertDraft: CertificationDraft = {
    name: "",
    status: "Exploring",
    date: "",
    evidence: "",
    renewal: "",
    reflection: "",
  };
  const [certifications, setCertifications] = useState<Certification[]>([]);
  const [lastCerts, setLastCerts] = useState<Certification[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CertificationDraft>(emptyCertDraft);
  const today = sleepDateInputValue(new Date());
  const formatDay = (value?: string) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  function dateChip(certification: Certification) {
    if (!certification.date) return null;
    const detail = assignmentDueDetail(certification.date, today);
    const earned = certification.status === "Earned";
    const label = earned
      ? `earned ${detail.exact}`
      : detail.kind === "overdue"
        ? `date passed · ${Math.abs(detail.daysAway ?? 0)} day${Math.abs(detail.daysAway ?? 0) === 1 ? "" : "s"} ago`
        : detail.kind === "today"
          ? "today"
          : detail.kind === "tomorrow"
            ? "tomorrow"
            : `${detail.daysAway} days away · ${detail.exact}`;
    return { kind: earned ? "earned" : detail.kind, label };
  }
  useMongoJournalScope({
    scope: "certifications",
    payload: { certifications },
    hydrate: payload => {
      if (Array.isArray(payload.certifications))
        setCertifications(
          (payload.certifications as Certification[]).map((item, index) => ({
            ...item,
            id: item.id ?? `cert-${index}-${item.name}`,
          }))
        );
    },
  });
  function saveCertification(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.name.trim()) return;
    const fields = { ...draft, name: draft.name.trim() };
    if (editingId) {
      setCertifications(current =>
        current.map(item =>
          item.id === editingId ? { ...item, ...fields, updatedAt: today } : item
        )
      );
      toast("Certification updated");
    } else {
      setCertifications(current => [
        ...current,
        { ...fields, id: `cert-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.name}” saved · ${fields.status.toLowerCase()}`);
    }
    setDraft(emptyCertDraft);
    setEditingId(null);
  }
  function editCertification(item: Certification) {
    setEditingId(item.id ?? null);
    setDraft({
      name: item.name,
      status: item.status,
      date: item.date,
      evidence: item.evidence,
      renewal: item.renewal,
      reflection: item.reflection,
    });
  }
  function removeCertification(item: Certification) {
    setLastCerts(certifications);
    setCertifications(current => current.filter(entry => entry.id !== item.id));
    if (editingId === item.id) {
      setEditingId(null);
      setDraft(emptyCertDraft);
    }
    toast(`Removed “${item.name}”`);
  }
  return (
    <section
      className="journal-spread certifications-spread glass-scope"
      aria-labelledby="certifications-title"
    >
      <div className="spread-page certifications-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · career · certifications</p>
        <h2 id="certifications-title">
          Mark the learning
          <br />
          <em>you worked for.</em>
        </h2>
        <p className="page-intro">
          Track a credential’s preparation and evidence, plus any renewal date
          or lesson that helps you continue growing without storing the
          credential itself.
        </p>
      </div>
      <div className="spread-page certifications-page">
        <form className="certifications-form" onSubmit={saveCertification}>
          <label>
            Certification or credential
            <input
              value={draft.name}
              onChange={event =>
                setDraft(current => ({ ...current, name: event.target.value }))
              }
              placeholder="e.g. UX design foundations"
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
              <option>Exploring</option>
              <option>Preparing</option>
              <option>Earned</option>
              <option>Renewal due</option>
            </select>
          </label>
          <label>
            Exam, award, or target date
            <input
              type="date"
              value={draft.date}
              onChange={event =>
                setDraft(current => ({ ...current, date: event.target.value }))
              }
            />
          </label>
          <label>
            Evidence note
            <input
              value={draft.evidence}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  evidence: event.target.value,
                }))
              }
              placeholder="Course, score, badge, or outcome"
            />
          </label>
          <label>
            Renewal timing
            <input
              value={draft.renewal}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  renewal: event.target.value,
                }))
              }
              placeholder="Optional renewal month or reminder"
            />
          </label>
          <label>
            Growth note
            <input
              value={draft.reflection}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  reflection: event.target.value,
                }))
              }
              placeholder="What did this teach you?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} />{" "}
              {editingId ? "Save changes" : "Save certification"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyCertDraft);
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="certifications-list">
          <div>
            <span>credential notebook</span>
            <b>
              {certifications.length} items
              {lastCerts && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setCertifications(lastCerts);
                    setLastCerts(null);
                    toast("Certification restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {certifications.length === 0 ? (
            <small>
              Start with a credential you are curious to explore or already
              proud to have earned.
            </small>
          ) : (
            certifications.map(certification => (
              <article
                key={certification.id}
                className={cn(editingId === certification.id && "is-editing")}
              >
                <i aria-hidden="true">{certification.name.slice(0, 1)}</i>
                <p>
                  <b>{certification.name}</b>
                  <small>
                    {certification.status} ·{" "}
                    {dateChip(certification) ? (
                      <span
                        className={cn(
                          "certification-date",
                          `is-${dateChip(certification)!.kind}`
                        )}
                      >
                        {dateChip(certification)!.label}
                      </span>
                    ) : (
                      "date open"
                    )}
                  </small>
                  <em>
                    Evidence: {certification.evidence || "Add an evidence note"}
                  </em>
                  <em>
                    Renewal:{" "}
                    {certification.renewal || "No renewal timing added"}
                  </em>
                  <em>
                    Growth: {certification.reflection || "Add a growth note"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(certification.updatedAt)
                      ? `Updated ${formatDay(certification.updatedAt)}`
                      : formatDay(certification.createdAt)
                        ? `Saved ${formatDay(certification.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button
                      type="button"
                      onClick={() => editCertification(certification)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCertification(certification)}
                      aria-label={`Remove ${certification.name}`}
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
