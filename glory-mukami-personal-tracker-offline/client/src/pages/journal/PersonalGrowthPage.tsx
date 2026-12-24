// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions } from "./shared";


export function PersonalGrowthPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type GrowthEntry = {
    id?: string;
    value: string;
    area: string;
    practice: string;
    reflection: string;
    nextStep: string;
    createdAt?: string;
    updatedAt?: string;
  };
  const [entries, setEntries] = useState<GrowthEntry[]>([]);
  const [lastEntries, setLastEntries] = useState<GrowthEntry[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const today = sleepDateInputValue(new Date());
  const growthEntryName = (entry: GrowthEntry) =>
    entry.value || entry.area || "growth note";
  const formatDay = (value?: string) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  function editGrowthEntry(entry: GrowthEntry) {
    setEditingId(entry.id ?? null);
    setDraft({
      value: entry.value,
      area: entry.area,
      practice: entry.practice,
      reflection: entry.reflection,
      nextStep: entry.nextStep,
    });
  }
  function removeGrowthEntry(entry: GrowthEntry) {
    setLastEntries(entries);
    setEntries(current => current.filter(item => item.id !== entry.id));
    if (editingId === entry.id) setEditingId(null);
    toast(`Removed “${growthEntryName(entry)}” — Undo remove brings it back`);
  }
  const [draft, setDraft] = useState<GrowthEntry>({
    value: "",
    area: "",
    practice: "",
    reflection: "",
    nextStep: "",
  });
  useMongoJournalScope({
    scope: "personal-growth",
    payload: { entries },
    hydrate: payload => {
      if (Array.isArray(payload.entries))
        setEntries(
          (payload.entries as GrowthEntry[]).map((entry, index) => ({
            ...entry,
            id: entry.id ?? `growth-${index}-${entry.value}`,
          }))
        );
    },
  });
  function addEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.value.trim() && !draft.area.trim()) return;
    const fields = { ...draft, value: draft.value.trim(), area: draft.area.trim() };
    if (editingId) {
      setEntries(current =>
        current.map(entry =>
          entry.id === editingId ? { ...entry, ...fields, updatedAt: today } : entry
        )
      );
      toast("Updated");
    } else {
      setEntries(current => [
        { ...fields, id: `growth-${Date.now()}`, createdAt: today },
        ...current,
      ]);
      toast(`“${fields.value || fields.area}” saved`);
    }
    setEditingId(null);
    setDraft({
      value: "",
      area: "",
      practice: "",
      reflection: "",
      nextStep: "",
    });
  }
  return (
    <section
      className="journal-spread growth-spread glass-scope"
      aria-labelledby="growth-title"
    >
      <div className="spread-page growth-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">goals & growth · personal growth</p>
        <h2 id="growth-title">
          Grow in a way
          <br />
          <em>that feels like you.</em>
        </h2>
        <p className="page-intro">
          Come back to the values you want to live by, notice a growth edge, and
          choose a practice or next step that meets you where you are.
        </p>
        <div className="growth-spark">
          <Sparkles size={15} />
          <span>{entries.length} growth notes held</span>
        </div>
      </div>
      <div className="spread-page growth-page">
        <form className="growth-form" onSubmit={addEntry}>
          <label>
            Value you want to live by
            <input
              value={draft.value}
              onChange={event =>
                setDraft(current => ({ ...current, value: event.target.value }))
              }
              placeholder="e.g. Courage, steadiness, generosity"
            />
          </label>
          <label>
            Growth area
            <input
              value={draft.area}
              onChange={event =>
                setDraft(current => ({ ...current, area: event.target.value }))
              }
              placeholder="What are you exploring or strengthening?"
            />
          </label>
          <label>
            Supportive practice
            <input
              value={draft.practice}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  practice: event.target.value,
                }))
              }
              placeholder="A small action that would help"
            />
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
              placeholder="What are you noticing?"
            />
          </label>
          <label>
            Gentle next step
            <input
              value={draft.nextStep}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  nextStep: event.target.value,
                }))
              }
              placeholder="Keep it small and possible"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Save growth note"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft({
                    value: "",
                    area: "",
                    practice: "",
                    reflection: "",
                    nextStep: "",
                  });
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="growth-list">
          <div>
            <span>becoming notebook</span>
            <b>
              {entries.length} notes
              {lastEntries && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setEntries(lastEntries);
                    setLastEntries(null);
                    toast("Growth notes restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {entries.length === 0 ? (
            <small>
              Start with a value or area of growth that you would like to meet
              with more curiosity.
            </small>
          ) : (
            entries.map(entry => (
              <article key={entry.id} className={cn(editingId === entry.id && "is-editing")}>
                <i>{(entry.value || entry.area).slice(0, 1)}</i>
                <p>
                  <b>{entry.value || "Growth note"}</b>
                  <small>{entry.area || "Area to be named"}</small>
                  <em>
                    Practice: {entry.practice || "Add a supportive practice"}
                  </em>
                  <em>
                    Reflection: {entry.reflection || "Add what you notice"}
                  </em>
                  <em>Next: {entry.nextStep || "Choose your next step"}</em>
                  <small className="career-stamp">
                    {formatDay(entry.updatedAt)
                      ? `Updated ${formatDay(entry.updatedAt)}`
                      : formatDay(entry.createdAt)
                        ? `Saved ${formatDay(entry.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button type="button" onClick={() => editGrowthEntry(entry)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeGrowthEntry(entry)}
                      aria-label={`Remove ${growthEntryName(entry)}`}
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
