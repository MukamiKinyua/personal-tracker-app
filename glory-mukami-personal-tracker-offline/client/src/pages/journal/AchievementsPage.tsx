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


export function AchievementsPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Achievement = {
    id?: string;
    title: string;
    date: string;
    evidence: string;
    gratitude: string;
    meaning: string;
    createdAt?: string;
    updatedAt?: string;
  };
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [lastAchievements, setLastAchievements] = useState<Achievement[] | null>(null);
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
  function editAchievement(achievement: Achievement) {
    setEditingId(achievement.id ?? null);
    setDraft({
      title: achievement.title,
      date: achievement.date,
      evidence: achievement.evidence,
      gratitude: achievement.gratitude,
      meaning: achievement.meaning,
    });
  }
  function removeAchievement(achievement: Achievement) {
    setLastAchievements(achievements);
    setAchievements(current => current.filter(entry => entry.id !== achievement.id));
    if (editingId === achievement.id) setEditingId(null);
    toast(`Removed “${achievement.title}”`);
  }
  const [draft, setDraft] = useState<Achievement>({
    title: "",
    date: sleepDateInputValue(new Date()),
    evidence: "",
    gratitude: "",
    meaning: "",
  });
  useMongoJournalScope({
    scope: "achievements",
    payload: { achievements },
    hydrate: payload => {
      if (Array.isArray(payload.achievements))
        setAchievements(
          (payload.achievements as Achievement[]).map((entry, index) => ({
            ...entry,
            id: entry.id ?? `achievement-${index}-${entry.title}`,
          }))
        );
    },
  });
  function addAchievement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const fields = { ...draft, title: draft.title.trim() };
    if (editingId) {
      setAchievements(current =>
        current.map(entry =>
          entry.id === editingId ? { ...entry, ...fields, updatedAt: today } : entry
        )
      );
      toast("Updated");
    } else {
      setAchievements(current => [
        { ...fields, id: `achievement-${Date.now()}`, createdAt: today },
        ...current,
      ]);
      toast(`“${fields.title}” saved`);
    }
    setEditingId(null);
    setDraft({
      title: "",
      date: sleepDateInputValue(new Date()),
      evidence: "",
      gratitude: "",
      meaning: "",
    });
  }
  return (
    <section
      className="journal-spread achievements-spread glass-scope"
      aria-labelledby="achievements-title"
    >
      <div className="spread-page achievements-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">goals & growth · achievements</p>
        <h2 id="achievements-title">
          Let yourself
          <br />
          <em>notice the win.</em>
        </h2>
        <p className="page-intro">
          A place to record a milestone, the evidence you are proud of, and the
          meaning you want to carry forward—big or small.
        </p>
        <div className="achievement-spark">
          <Sparkles size={15} />
          <span>{achievements.length} moments celebrated</span>
        </div>
      </div>
      <div className="spread-page achievements-page">
        <form className="achievement-form" onSubmit={addAchievement}>
          <label>
            Achievement or milestone
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Submitted my first portfolio project"
            />
          </label>
          <label>
            Date
            <input
              type="date"
              value={draft.date}
              onChange={event =>
                setDraft(current => ({ ...current, date: event.target.value }))
              }
            />
          </label>
          <label>
            Evidence or detail
            <input
              value={draft.evidence}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  evidence: event.target.value,
                }))
              }
              placeholder="What makes this feel real?"
            />
          </label>
          <label>
            Gratitude
            <input
              value={draft.gratitude}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  gratitude: event.target.value,
                }))
              }
              placeholder="Who or what helped?"
            />
          </label>
          <label>
            Personal meaning
            <input
              value={draft.meaning}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  meaning: event.target.value,
                }))
              }
              placeholder="What does this teach you about yourself?"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Celebrate this moment"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft({
                    title: "",
                    date: sleepDateInputValue(new Date()),
                    evidence: "",
                    gratitude: "",
                    meaning: "",
                  });
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="achievement-list">
          <div>
            <span>celebration history</span>
            <b>
              {achievements.length} wins
              {lastAchievements && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setAchievements(lastAchievements);
                    setLastAchievements(null);
                    toast("Achievement restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {achievements.length === 0 ? (
            <small>
              Your wins are allowed to have a place here before you move on to
              the next thing.
            </small>
          ) : (
            achievements.map(achievement => (
              <article key={achievement.id} className={cn(editingId === achievement.id && "is-editing")}>
                <i>✦</i>
                <p>
                  <b>{achievement.title}</b>
                  <small>{achievement.date ? (<span className={cn("notebook-date", `is-${dateLabel(achievement.date)!.kind}`)}>{dateLabel(achievement.date)!.text}</span>) : "no date"}</small>
                  <em>
                    Evidence:{" "}
                    {achievement.evidence || "Add detail when you want"}
                  </em>
                  <em>
                    Gratitude: {achievement.gratitude || "Add a thank-you"}
                  </em>
                  <em>
                    Meaning: {achievement.meaning || "Add what this means"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(achievement.updatedAt)
                      ? `Updated ${formatDay(achievement.updatedAt)}`
                      : formatDay(achievement.createdAt)
                        ? `Saved ${formatDay(achievement.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button type="button" onClick={() => editAchievement(achievement)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAchievement(achievement)}
                      aria-label={`Remove ${achievement.title}`}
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
