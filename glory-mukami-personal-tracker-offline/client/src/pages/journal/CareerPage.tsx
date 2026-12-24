// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions } from "./shared";


export function CareerPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type CareerEntry = {
    id?: string;
    direction: string;
    milestone: string;
    evidence: string;
    application: string;
    reflection: string;
    createdAt?: string;
    updatedAt?: string;
  };
  type CareerDraft = Pick<
    CareerEntry,
    "direction" | "milestone" | "evidence" | "application" | "reflection"
  >;
  const emptyCareerDraft: CareerDraft = {
    direction: "",
    milestone: "",
    evidence: "",
    application: "",
    reflection: "",
  };
  const [entries, setEntries] = useState<CareerEntry[]>([]);
  const [lastEntries, setLastEntries] = useState<CareerEntry[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CareerDraft>(emptyCareerDraft);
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
    scope: "career",
    payload: { entries },
    hydrate: payload => {
      if (Array.isArray(payload.entries))
        setEntries(
          (payload.entries as CareerEntry[]).map((entry, index) => ({
            ...entry,
            id: entry.id ?? `career-${index}-${entry.direction}`,
          }))
        );
    },
  });
  function addEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.direction.trim()) return;
    const fields = { ...draft, direction: draft.direction.trim() };
    if (editingId) {
      setEntries(current =>
        current.map(entry =>
          entry.id === editingId
            ? { ...entry, ...fields, updatedAt: today }
            : entry
        )
      );
      toast("Direction updated");
    } else {
      setEntries(current => [
        ...current,
        { ...fields, id: `career-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.direction}” saved`);
    }
    setDraft(emptyCareerDraft);
    setEditingId(null);
  }
  function editEntry(entry: CareerEntry) {
    setEditingId(entry.id ?? null);
    setDraft({
      direction: entry.direction,
      milestone: entry.milestone,
      evidence: entry.evidence,
      application: entry.application,
      reflection: entry.reflection,
    });
  }
  function removeEntry(entry: CareerEntry) {
    setLastEntries(entries);
    setEntries(current => current.filter(item => item.id !== entry.id));
    if (editingId === entry.id) {
      setEditingId(null);
      setDraft(emptyCareerDraft);
    }
    toast(`Removed “${entry.direction}”`);
  }
  return (
    <section
      className="journal-spread career-spread glass-scope"
      aria-labelledby="career-title"
    >
      <div className="spread-page career-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · career goals</p>
        <h2 id="career-title">
          Build a direction
          <br />
          <em>you can recognise.</em>
        </h2>
        <p className="page-intro">
          Collect the work you want to move toward, small evidence of your
          skills, and applications or conversations worth following through on.
        </p>
      </div>
      <div className="spread-page career-page">
        <form className="career-form" onSubmit={addEntry}>
          <label>
            Role or direction
            <input
              value={draft.direction}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  direction: event.target.value,
                }))
              }
              placeholder="e.g. Junior product designer"
            />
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
              placeholder="e.g. Refresh case study"
            />
          </label>
          <label>
            Portfolio evidence or proof of work
            <input
              value={draft.evidence}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  evidence: event.target.value,
                }))
              }
              placeholder="A project, course, or result to keep visible"
            />
          </label>
          <label>
            Application or follow-through
            <input
              value={draft.application}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  application: event.target.value,
                }))
              }
              placeholder="e.g. Apply, reach out, or prepare CV"
            />
          </label>
          <label>
            Reflective progress note
            <input
              value={draft.reflection}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  reflection: event.target.value,
                }))
              }
              placeholder="What did you learn or move forward?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} />{" "}
              {editingId ? "Save changes" : "Save career direction"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft(emptyCareerDraft);
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="career-list">
          <div>
            <span>career notebook</span>
            <b>
              {entries.length} directions
              {lastEntries && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setEntries(lastEntries);
                    setLastEntries(null);
                    toast("Career direction restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {entries.length === 0 ? (
            <small>
              Start with a direction that deserves a little more space in your
              week.
            </small>
          ) : (
            entries.map(entry => (
              <article
                key={entry.id}
                className={cn(editingId === entry.id && "is-editing")}
              >
                <i aria-hidden="true">{entry.direction.slice(0, 1)}</i>
                <p>
                  <b>{entry.direction}</b>
                  <small>
                    Milestone: {entry.milestone || "Choose a next milestone"}
                  </small>
                  <em>Evidence: {entry.evidence || "Add evidence"}</em>
                  <em>
                    Follow-through: {entry.application || "Choose one action"}
                  </em>
                  <em>
                    Reflection: {entry.reflection || "Add a progress note"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(entry.updatedAt)
                      ? `Updated ${formatDay(entry.updatedAt)}`
                      : formatDay(entry.createdAt)
                        ? `Saved ${formatDay(entry.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button type="button" onClick={() => editEntry(entry)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeEntry(entry)}
                      aria-label={`Remove ${entry.direction}`}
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
