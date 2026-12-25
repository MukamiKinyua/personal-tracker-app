// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions } from "./shared";


import { HobbyExtras } from "./HobbyExperienceExtras";
export function HobbiesPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Hobby = {
    id?: string;
    title: string;
    project: string;
    rhythm: string;
    supplies: string;
    inspiration: string;
    reflection: string;
    createdAt?: string;
    updatedAt?: string;
  };
  const [hobbies, setHobbies] = useState<Hobby[]>([]);
  const [lastHobbys, setLastHobbys] = useState<Hobby[] | null>(null);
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
  function editHobby(hobby: Hobby) {
    setEditingId(hobby.id ?? null);
    setDraft({
      title: hobby.title,
      project: hobby.project,
      rhythm: hobby.rhythm,
      supplies: hobby.supplies,
      inspiration: hobby.inspiration,
      reflection: hobby.reflection,
    });
  }
  function removeHobby(hobby: Hobby) {
    setLastHobbys(hobbies);
    setHobbies(current => current.filter(entry => entry.id !== hobby.id));
    if (editingId === hobby.id) setEditingId(null);
    toast(`Removed “${hobby.title}”`);
  }
  const [draft, setDraft] = useState<Hobby>({
    title: "",
    project: "",
    rhythm: "When I have time",
    supplies: "",
    inspiration: "",
    reflection: "",
  });
  useMongoJournalScope({
    scope: "hobbies",
    payload: { hobbies },
    hydrate: payload => {
      if (Array.isArray(payload.hobbies))
        setHobbies(
          (payload.hobbies as Hobby[]).map((entry, index) => ({
            ...entry,
            id: entry.id ?? `hobby-${index}-${entry.title}`,
          }))
        );
    },
  });
  function addHobby(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const fields = { ...draft, title: draft.title.trim() };
    if (editingId) {
      setHobbies(current =>
        current.map(entry =>
          entry.id === editingId ? { ...entry, ...fields, updatedAt: today } : entry
        )
      );
      toast("Updated");
    } else {
      setHobbies(current => [
        ...current,
        { ...fields, id: `hobby-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.title}” saved`);
    }
    setEditingId(null);
    setDraft({
      title: "",
      project: "",
      rhythm: "When I have time",
      supplies: "",
      inspiration: "",
      reflection: "",
    });
  }
  return (
    <section
      className="journal-spread hobbies-spread glass-scope"
      aria-labelledby="hobbies-title"
    >
      <div className="spread-page hobbies-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">goals & growth · hobbies</p>
        <h2 id="hobbies-title">
          Make space for
          <br />
          <em>what lights you up.</em>
        </h2>
        <p className="page-intro">
          Hold a hobby without turning it into another demand. Keep a project,
          supplies, and a small spark of inspiration where you can find them.
        </p>
        <div className="hobby-spark">
          <Sparkles size={15} />
          <span>{hobbies.length} creative spaces held</span>
        </div>
      </div>
      <div className="spread-page hobbies-page">
        <form className="hobby-form" onSubmit={addHobby}>
          <label>
            Hobby or interest
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Painting, baking, or film photography"
            />
          </label>
          <label>
            Current project
            <input
              value={draft.project}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  project: event.target.value,
                }))
              }
              placeholder="What would be fun to make or explore?"
            />
          </label>
          <div>
            <label>
              Practice rhythm
              <select
                value={draft.rhythm}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    rhythm: event.target.value,
                  }))
                }
              >
                <option>When I have time</option>
                <option>Weekly</option>
                <option>Twice a month</option>
                <option>Daily, lightly</option>
              </select>
            </label>
            <label>
              Supplies or setup
              <input
                value={draft.supplies}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    supplies: event.target.value,
                  }))
                }
                placeholder="Optional"
              />
            </label>
          </div>
          <label>
            Inspiration
            <input
              value={draft.inspiration}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  inspiration: event.target.value,
                }))
              }
              placeholder="A prompt, artist, place, or idea"
            />
          </label>
          <label>
            Small reflection
            <input
              value={draft.reflection}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  reflection: event.target.value,
                }))
              }
              placeholder="How did this feel or what do you want to try?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Save hobby space"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft({
                    title: "",
                    project: "",
                    rhythm: "When I have time",
                    supplies: "",
                    inspiration: "",
                    reflection: "",
                  });
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <HobbyExtras hobbies={hobbies} />
        <div className="hobby-list">
          <div>
            <span>creative notebook</span>
            <b>
              {hobbies.length} interests
              {lastHobbys && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setHobbies(lastHobbys);
                    setLastHobbys(null);
                    toast("Hobby restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {hobbies.length === 0 ? (
            <small>
              Start with the interest that would feel good to return to, even
              briefly.
            </small>
          ) : (
            hobbies.map(hobby => (
              <article key={hobby.id} className={cn(editingId === hobby.id && "is-editing")}>
                <i>{hobby.title.slice(0, 1)}</i>
                <p>
                  <b>{hobby.title}</b>
                  <small>
                    {hobby.project || "Project to be chosen"} · {hobby.rhythm}
                  </small>
                  <em>Supplies: {hobby.supplies || "Noted when useful"}</em>
                  <em>Inspiration: {hobby.inspiration || "Add a spark"}</em>
                  <em>Reflection: {hobby.reflection || "Add a small note"}</em>
                  <small className="career-stamp">
                    {formatDay(hobby.updatedAt)
                      ? `Updated ${formatDay(hobby.updatedAt)}`
                      : formatDay(hobby.createdAt)
                        ? `Saved ${formatDay(hobby.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button type="button" onClick={() => editHobby(hobby)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeHobby(hobby)}
                      aria-label={`Remove ${hobby.title}`}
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
