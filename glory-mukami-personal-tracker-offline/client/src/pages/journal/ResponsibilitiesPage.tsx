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


export function ResponsibilitiesPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Responsibility = {
    id?: string;
    title: string;
    owner: string;
    cadence: string;
    reminder: string;
    done: boolean;
    lastDone?: string;
    nextDue?: string;
  };
  const [responsibilities, setResponsibilities] = useState<Responsibility[]>(
    []
  );
  const [lastList, setLastList] = useState<Responsibility[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [history, setHistory] = useState<
    Array<{ title: string; date: string }>
  >([]);
  const today = sleepDateInputValue(new Date());
  const cadenceDays: Record<string, number> = {
    Daily: 1,
    Weekly: 7,
    Monthly: 30,
    Seasonally: 91,
  };
  function nextDueFrom(cadence: string, from: string) {
    const date = new Date(`${from}T12:00:00`);
    if (cadence === "Monthly") date.setMonth(date.getMonth() + 1);
    else if (cadence === "Seasonally") date.setMonth(date.getMonth() + 3);
    else date.setDate(date.getDate() + (cadenceDays[cadence] ?? 7));
    return sleepDateInputValue(date);
  }
  function formatDay(value: string) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
        })
      : value;
  }
  function dueState(item: Responsibility) {
    if (!item.nextDue) return null;
    const detail = assignmentDueDetail(item.nextDue, today);
    return {
      kind: detail.kind,
      label:
        detail.kind === "overdue"
          ? `due again · ${Math.abs(detail.daysAway ?? 0)} day${Math.abs(detail.daysAway ?? 0) === 1 ? "" : "s"} ago`
          : detail.kind === "today"
            ? "due again today"
            : detail.kind === "tomorrow"
              ? "due again tomorrow"
              : `due again ${formatDay(item.nextDue)}`,
    };
  }
  const [draft, setDraft] = useState<Responsibility>({
    title: "",
    owner: "Me",
    cadence: "Weekly",
    reminder: "Day before",
    done: false,
  });
  useMongoJournalScope({
    scope: "responsibilities",
    payload: { responsibilities, history },
    hydrate: payload => {
      if (Array.isArray(payload.responsibilities))
        setResponsibilities(
          (payload.responsibilities as Responsibility[]).map((item, index) => ({
            ...item,
            id: item.id ?? `resp-${index}-${item.title}`,
          }))
        );
      if (Array.isArray(payload.history))
        setHistory(payload.history as Array<{ title: string; date: string }>);
    },
  });
  function addResponsibility(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const trimmedTitle = draft.title.trim();
    if (editingId) {
      setResponsibilities(current =>
        current.map(entry =>
          entry.id === editingId
            ? { ...entry, ...draft, id: editingId, title: trimmedTitle }
            : entry
        )
      );
      toast(`Saved changes to “${trimmedTitle}”`);
      setEditingId(null);
    } else {
      setResponsibilities(current => [
        ...current,
        { ...draft, id: `resp-${Date.now()}`, title: trimmedTitle },
      ]);
      toast(`Added “${trimmedTitle}” · ${draft.cadence.toLowerCase()}`);
    }
    setDraft({
      title: "",
      owner: "Me",
      cadence: "Weekly",
      reminder: "Day before",
      done: false,
    });
  }
  function editResponsibility(item: Responsibility) {
    setEditingId(item.id ?? null);
    setDraft({
      title: item.title,
      owner: item.owner,
      cadence: item.cadence,
      reminder: item.reminder,
      done: item.done,
      lastDone: item.lastDone,
      nextDue: item.nextDue,
    });
  }
  function cancelResponsibilityEdit() {
    setEditingId(null);
    setDraft({
      title: "",
      owner: "Me",
      cadence: "Weekly",
      reminder: "Day before",
      done: false,
    });
  }
  function completeResponsibility(item: Responsibility) {
    // Every responsibility repeats, so "done" means "done this time":
    // record the moment, schedule the next one, stay on the list.
    const nextDue = nextDueFrom(item.cadence, today);
    setHistory(current =>
      [{ title: item.title, date: today }, ...current].slice(0, 200)
    );
    setResponsibilities(current =>
      current.map(entry =>
        entry.id === item.id
          ? { ...entry, done: false, lastDone: today, nextDue }
          : entry
      )
    );
    toast(`“${item.title}” done · next by ${formatDay(nextDue)}`);
  }
  function removeResponsibility(item: Responsibility) {
    if (editingId === item.id) cancelResponsibilityEdit();
    setLastList(responsibilities);
    setResponsibilities(current =>
      current.filter(entry => entry.id !== item.id)
    );
    toast(`Removed “${item.title}”`);
  }
  return (
    <section
      className="journal-spread responsibilities-spread glass-scope"
      aria-labelledby="responsibilities-title"
    >
      <div className="spread-page responsibilities-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · responsibilities</p>
        <h2 id="responsibilities-title">
          Let repetition
          <br />
          <em>feel manageable.</em>
        </h2>
        <p className="page-intro">
          Keep recurring obligations distinct from one-off tasks. Name who owns
          it and how often it comes around; each time you tick one off, the
          next date is set from the cadence.
        </p>
        <div className="responsibility-quote">
          <Sparkles size={15} />
          <span>{history.length} follow-through moments recorded</span>
        </div>
      </div>
      <div className="spread-page responsibilities-page">
        <form className="responsibility-form" onSubmit={addResponsibility}>
          <label>
            Responsibility
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Review household supplies"
            />
          </label>
          <div>
            <label>
              Owned by
              <input
                value={draft.owner}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    owner: event.target.value,
                  }))
                }
                placeholder="Me or shared"
              />
            </label>
            <label>
              Repeats
              <select
                value={draft.cadence}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    cadence: event.target.value,
                  }))
                }
              >
                <option>Daily</option>
                <option>Weekly</option>
                <option>Monthly</option>
                <option>Seasonally</option>
              </select>
            </label>
          </div>
          <label>
            Reminder preference{" "}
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
              <option>Day before</option>
              <option>Morning of</option>
              <option>At due time</option>
              <option>No reminder</option>
            </select>
          </label>
          <div className="career-form-actions">
            <Button className="ink-button" type="submit">
              <Plus size={15} />{" "}
              {editingId ? "Save changes" : "Add responsibility"}
            </Button>
            {editingId ? (
              <button
                type="button"
                className="local-undo"
                onClick={cancelResponsibilityEdit}
              >
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="responsibility-list">
          <div>
            <span>current responsibilities</span>
            <b>
              {responsibilities.length} listed
              {lastList && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setResponsibilities(lastList);
                    setLastList(null);
                    toast("Removal undone");
                  }}
                >
                  Undo
                </button>
              )}
            </b>
          </div>
          {responsibilities.length === 0 ? (
            <small>
              Start with one repeating obligation that deserves a steadier home.
            </small>
          ) : (
            responsibilities.map(item => {
              const due = dueState(item);
              return (
                <article
                  className={cn(
                    due && `is-${due.kind}`,
                    editingId === item.id && "is-editing"
                  )}
                  key={item.id}
                >
                  <button
                    type="button"
                    onClick={() => completeResponsibility(item)}
                    aria-label={`Mark ${item.title} done for now`}
                    title="Done this time"
                  >
                    {""}
                  </button>
                  <p>
                    <b>{item.title}</b>
                    <small>
                      {item.owner} · {item.cadence} · {item.reminder}
                      {item.lastDone ? ` · last done ${formatDay(item.lastDone)}` : ""}
                    </small>
                    {due ? (
                      <small className={cn("responsibility-due", `is-${due.kind}`)}>
                        {due.label}
                      </small>
                    ) : (
                      <small className="responsibility-due">not done yet</small>
                    )}
                  </p>
                  <span className="care-actions">
                    <button type="button" onClick={() => editResponsibility(item)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="responsibility-remove"
                      onClick={() => removeResponsibility(item)}
                      aria-label={`Remove ${item.title}`}
                      title="Remove"
                    >
                      ×
                    </button>
                  </span>
                </article>
              );
            })
          )}
        </div>
        <div className="responsibility-history">
          <div>
            <span>completion history</span>
            <b>{history.length} recorded</b>
          </div>
          {history.length === 0 ? (
            <small>
              When you complete a responsibility, it will stay here as a dated
              record.
            </small>
          ) : (
            history.slice(0, 3).map((item, index) => (
              <p key={`${item.title}-${index}`}>
                {formatDay(item.date)} · {item.title}
              </p>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
