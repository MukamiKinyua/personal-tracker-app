// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { JournalActions } from "./shared";


import { ExperienceExtras } from "./HobbyExperienceExtras";
export function ExperiencesPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Experience = {
    id?: string;
    title: string;
    date: string;
    detail: string;
    anticipation: string;
    memory: string;
    reflection: string;
    createdAt?: string;
    updatedAt?: string;
  };
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [lastExperiences, setLastExperiences] = useState<Experience[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const today = sleepDateInputValue(new Date());
  const formatDay = (value?: string) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  function dateLabel(value: string) {
    if (!value) return null;
    const detail = assignmentDueDetail(value, today);
    const days = detail.daysAway ?? 0;
    const abs = Math.abs(days);
    const rel =
      detail.kind === "today"
        ? "today"
        : detail.kind === "tomorrow"
          ? "tomorrow"
          : days < 0
            ? `${abs} day${abs === 1 ? "" : "s"} ago`
            : `in ${days} days`;
    return { text: `${detail.exact} · ${rel}`, kind: detail.kind };
  }
  function editExperience(experience: Experience) {
    setEditingId(experience.id ?? null);
    setDraft({
      title: experience.title,
      date: experience.date,
      detail: experience.detail,
      anticipation: experience.anticipation,
      memory: experience.memory,
      reflection: experience.reflection,
    });
  }
  function removeExperience(experience: Experience) {
    setLastExperiences(experiences);
    setExperiences(current => current.filter(entry => entry.id !== experience.id));
    if (editingId === experience.id) setEditingId(null);
    toast(`Removed “${experience.title}”`);
  }
  const [draft, setDraft] = useState<Experience>({
    title: "",
    date: "",
    detail: "",
    anticipation: "",
    memory: "",
    reflection: "",
  });
  useMongoJournalScope({
    scope: "experiences",
    payload: { experiences },
    hydrate: payload => {
      if (Array.isArray(payload.experiences))
        setExperiences(
          (payload.experiences as Experience[]).map((entry, index) => ({
            ...entry,
            id: entry.id ?? `experience-${index}-${entry.title}`,
          }))
        );
    },
  });
  function addExperience(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const fields = { ...draft, title: draft.title.trim() };
    if (editingId) {
      setExperiences(current =>
        current.map(entry =>
          entry.id === editingId ? { ...entry, ...fields, updatedAt: today } : entry
        )
      );
      toast("Updated");
    } else {
      setExperiences(current => [
        ...current,
        { ...fields, id: `experience-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.title}” saved`);
    }
    setEditingId(null);
    setDraft({
      title: "",
      date: "",
      detail: "",
      anticipation: "",
      memory: "",
      reflection: "",
    });
  }
  return (
    <section
      className="journal-spread experiences-spread glass-scope"
      aria-labelledby="experiences-title"
    >
      <div className="spread-page experiences-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">goals & growth · experiences</p>
        <h2 id="experiences-title">
          Collect the moments
          <br />
          <em>that open you up.</em>
        </h2>
        <p className="page-intro">
          Keep an experience as a plan, a memory, or both. Add only the
          practical detail and meaning you would like to return to later.
        </p>
        <div className="experience-spark">
          <Sparkles size={15} />
          <span>{experiences.length} moments held</span>
        </div>
      </div>
      <div className="spread-page experiences-page">
        <form className="experience-form" onSubmit={addExperience}>
          <label>
            Experience or plan
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Visit a new art exhibition"
            />
          </label>
          <div>
            <label>
              Date
              <input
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
              Practical detail
              <input
                value={draft.detail}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    detail: event.target.value,
                  }))
                }
                placeholder="Place, booking, or packing note"
              />
            </label>
          </div>
          <label>
            Anticipation
            <input
              value={draft.anticipation}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  anticipation: event.target.value,
                }))
              }
              placeholder="What are you looking forward to?"
            />
          </label>
          <label>
            Memory
            <input
              value={draft.memory}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  memory: event.target.value,
                }))
              }
              placeholder="A moment, detail, or photo reminder"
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
              placeholder="What did this give you?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Save experience"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft({
                    title: "",
                    date: "",
                    detail: "",
                    anticipation: "",
                    memory: "",
                    reflection: "",
                  });
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <ExperienceExtras experiences={experiences} />
        <div className="experience-list">
          <div>
            <span>memory map</span>
            <b>
              {experiences.length} moments
              {lastExperiences && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setExperiences(lastExperiences);
                    setLastExperiences(null);
                    toast("Experience restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {experiences.length === 0 ? (
            <small>
              Start with an experience you want to look forward to or remember
              with a little more care.
            </small>
          ) : (
            experiences.map(experience => (
              <article key={experience.id} className={cn(editingId === experience.id && "is-editing")}>
                <i>{experience.title.slice(0, 1)}</i>
                <p>
                  <b>{experience.title}</b>
                  <small>
                    {experience.date ? (<span className={cn("notebook-date", `is-${dateLabel(experience.date)!.kind}`)}>{dateLabel(experience.date)!.text}</span>) : "Date open"} ·{" "}
                    {experience.detail || "Detail to be added"}
                  </small>
                  <em>
                    Looking forward to:{" "}
                    {experience.anticipation || "Add a small anticipation"}
                  </em>
                  <em>Memory: {experience.memory || "Add a moment"}</em>
                  <em>
                    Reflection: {experience.reflection || "Add a reflection"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(experience.updatedAt)
                      ? `Updated ${formatDay(experience.updatedAt)}`
                      : formatDay(experience.createdAt)
                        ? `Saved ${formatDay(experience.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button type="button" onClick={() => editExperience(experience)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeExperience(experience)}
                      aria-label={`Remove ${experience.title}`}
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
