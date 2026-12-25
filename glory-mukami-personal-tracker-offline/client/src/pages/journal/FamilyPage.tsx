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


import { PeopleExtras } from "./PeopleExtras";
export function FamilyPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type FamilyPlan = {
    id?: string;
    label: string;
    plan: string;
    date: string;
    care: string;
    followThrough: string;
    reminder: string;
    createdAt?: string;
    updatedAt?: string;
  };
  const [plans, setPlans] = useState<FamilyPlan[]>([]);
  const [lastFamilyPlans, setLastFamilyPlans] = useState<FamilyPlan[] | null>(null);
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
  function editFamilyPlan(plan: FamilyPlan) {
    setEditingId(plan.id ?? null);
    setDraft({
      label: plan.label,
      plan: plan.plan,
      date: plan.date,
      care: plan.care,
      followThrough: plan.followThrough,
      reminder: plan.reminder,
    });
  }
  function removeFamilyPlan(plan: FamilyPlan) {
    setLastFamilyPlans(plans);
    setPlans(current => current.filter(entry => entry.id !== plan.id));
    if (editingId === plan.id) setEditingId(null);
    toast(`Removed “${plan.label}”`);
  }
  const [draft, setDraft] = useState<FamilyPlan>({
    label: "",
    plan: "",
    date: "",
    care: "",
    followThrough: "",
    reminder: "No reminder",
  });
  useMongoJournalScope({
    scope: "family",
    payload: { plans },
    hydrate: payload => {
      if (Array.isArray(payload.plans)) setPlans(
          (payload.plans as FamilyPlan[]).map((entry, index) => ({
            ...entry,
            id: entry.id ?? `family-${index}-${entry.label}`,
          }))
        );
    },
  });
  function addPlan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.label.trim() || !draft.plan.trim()) return;
    const fields = { ...draft, label: draft.label.trim(), plan: draft.plan.trim() };
    if (editingId) {
      setPlans(current =>
        current.map(entry =>
          entry.id === editingId ? { ...entry, ...fields, updatedAt: today } : entry
        )
      );
      toast("Updated");
    } else {
      setPlans(current => [
        ...current,
        { ...fields, id: `family-${Date.now()}`, createdAt: today },
      ]);
      toast(`“${fields.label}” saved`);
    }
    setEditingId(null);
    setDraft({
      label: "",
      plan: "",
      date: "",
      care: "",
      followThrough: "",
      reminder: "No reminder",
    });
  }
  return (
    <section
      className="journal-spread family-spread glass-scope"
      aria-labelledby="family-title"
    >
      <div className="spread-page family-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · family</p>
        <h2 id="family-title">
          Keep shared care
          <br />
          <em>within reach.</em>
        </h2>
        <p className="page-intro">
          A private place for important dates, small ways to show care, and
          shared plans. Use names, initials, or only the detail you feel
          comfortable holding here.
        </p>
      </div>
      <div className="spread-page family-page">
        <form className="family-form" onSubmit={addPlan}>
          <label>
            Person or family label
            <input
              value={draft.label}
              onChange={event =>
                setDraft(current => ({ ...current, label: event.target.value }))
              }
              placeholder="Name, initials, or a private label"
            />
          </label>
          <label>
            Plan or important date
            <input
              value={draft.plan}
              onChange={event =>
                setDraft(current => ({ ...current, plan: event.target.value }))
              }
              placeholder="e.g. Sunday call or birthday dinner"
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
              Optional reminder{" "}
              <small>a note to yourself — this page doesn’t send reminders</small>
              <select
                value={draft.reminder}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    reminder: event.target.value,
                  }))
                }
              >
                <option>No reminder</option>
                <option>Week before</option>
                <option>Day before</option>
                <option>Morning of</option>
              </select>
            </label>
          </div>
          <label>
            Care note
            <input
              value={draft.care}
              onChange={event =>
                setDraft(current => ({ ...current, care: event.target.value }))
              }
              placeholder="What might feel supportive or meaningful?"
            />
          </label>
          <label>
            Follow-through
            <input
              value={draft.followThrough}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  followThrough: event.target.value,
                }))
              }
              placeholder="A small next action"
            />
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} /> {editingId ? "Save changes" : "Save family note"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEditingId(null);
                  setDraft({
                    label: "",
                    plan: "",
                    date: "",
                    care: "",
                    followThrough: "",
                    reminder: "No reminder",
                  });
                }}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <PeopleExtras side="family" plans={plans.map(p => ({ who: p.label, date: p.date }))} />
        <div className="family-list">
          <div>
            <span>family notebook</span>
            <b>
              {plans.length} notes
              {lastFamilyPlans && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setPlans(lastFamilyPlans);
                    setLastFamilyPlans(null);
                    toast("Family plan restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {plans.length === 0 ? (
            <small>
              Start with a person, date, or shared plan you would like to hold
              with care.
            </small>
          ) : (
            plans.map(plan => (
              <article key={plan.id} className={cn(editingId === plan.id && "is-editing")}>
                <i>{plan.label.slice(0, 1)}</i>
                <p>
                  <b>{plan.label}</b>
                  <small>
                    {plan.plan}
                    {plan.date ? (
                      <>
                        {" · "}
                        <span className={cn("notebook-date", `is-${dateLabel(plan.date)!.kind}`)}>
                          {dateLabel(plan.date)!.text}
                        </span>
                      </>
                    ) : null}{" "}
                    · {plan.reminder}
                  </small>
                  <em>Care: {plan.care || "Add a care note if helpful"}</em>
                  <em>
                    Next:{" "}
                    {plan.followThrough || "Choose a small follow-through"}
                  </em>
                  <small className="career-stamp">
                    {formatDay(plan.updatedAt)
                      ? `Updated ${formatDay(plan.updatedAt)}`
                      : formatDay(plan.createdAt)
                        ? `Saved ${formatDay(plan.createdAt)}`
                        : "Saved before dates were kept"}
                  </small>
                  <span className="career-actions">
                    <button type="button" onClick={() => editFamilyPlan(plan)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFamilyPlan(plan)}
                      aria-label={`Remove ${plan.label}`}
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
