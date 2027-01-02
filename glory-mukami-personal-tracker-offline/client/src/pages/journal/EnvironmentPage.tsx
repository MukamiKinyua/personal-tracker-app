// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Flower2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { JournalActions } from "./shared";
import { RoomLists, RoomsLastCleaned } from "./EnvironmentExtras";


export function EnvironmentPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type CareItem = {
    id?: string;
    title: string;
    area: string;
    recurring: boolean;
    supply: string;
    done: boolean;
    lastDone?: string;
  };
  type CareMoment = { title: string; date: string; recurring: boolean };
  const [items, setItems] = useState<CareItem[]>([]);
  const [lastItems, setLastItems] = useState<CareItem[] | null>(null);
  const [history, setHistory] = useState<CareMoment[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const today = sleepDateInputValue(new Date());
  const formatDay = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
        })
      : value;
  const [draft, setDraft] = useState<CareItem>({
    title: "",
    area: "Workspace",
    recurring: false,
    supply: "",
    done: false,
  });
  useMongoJournalScope({
    scope: "environment",
    payload: { items, history },
    hydrate: payload => {
      if (Array.isArray(payload.items))
        setItems(
          (payload.items as CareItem[]).map((item, index) => ({
            ...item,
            // Items saved before ids existed get a stable one on load.
            id: item.id ?? `care-${index}-${item.title}`,
          }))
        );
      if (Array.isArray(payload.history))
        setHistory(payload.history as CareMoment[]);
    },
  });
  function addItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const trimmedTitle = draft.title.trim();
    if (editingId) {
      setItems(current =>
        current.map(entry =>
          entry.id === editingId
            ? { ...entry, ...draft, id: editingId, title: trimmedTitle }
            : entry
        )
      );
      toast(`Saved changes to “${trimmedTitle}”`);
      setEditingId(null);
    } else {
      setItems(current => [
        ...current,
        { ...draft, id: `care-${Date.now()}`, title: trimmedTitle },
      ]);
      toast(`Added “${trimmedTitle}”`);
    }
    setDraft({
      title: "",
      area: "Workspace",
      recurring: false,
      supply: "",
      done: false,
    });
  }
  function editItem(item: CareItem) {
    setEditingId(item.id ?? null);
    setDraft({
      title: item.title,
      area: item.area,
      recurring: item.recurring,
      supply: item.supply,
      done: item.done,
    });
  }
  function cancelEdit() {
    setEditingId(null);
    setDraft({
      title: "",
      area: "Workspace",
      recurring: false,
      supply: "",
      done: false,
    });
  }
  function toggleItem(item: CareItem) {
    if (item.recurring) {
      // A repeating task is never done for good: completing it records a
      // moment and leaves it ready for next time.
      setHistory(current =>
        [
          { title: item.title, date: today, recurring: true },
          ...current,
        ].slice(0, 200)
      );
      setItems(current =>
        current.map(entry =>
          entry.id === item.id
            ? { ...entry, done: false, lastDone: today }
            : entry
        )
      );
      toast(`“${item.title}” done today — it stays on the list`);
      return;
    }
    if (!item.done) {
      setHistory(current =>
        [
          { title: item.title, date: today, recurring: false },
          ...current,
        ].slice(0, 200)
      );
      toast(`“${item.title}” marked done`);
    } else {
      toast(`“${item.title}” reopened`);
    }
    setItems(current =>
      current.map(entry =>
        entry.id === item.id ? { ...entry, done: !entry.done } : entry
      )
    );
  }
  function removeItem(item: CareItem) {
    if (editingId === item.id) cancelEdit();
    setLastItems(items);
    setItems(current => current.filter(entry => entry.id !== item.id));
    toast(`Removed “${item.title}”`);
  }
  const upkeep = items.filter(item => !item.done || item.recurring);
  const completedOnce = items.filter(item => item.done && !item.recurring);
  return (
    <section
      className="journal-spread environment-spread glass-scope"
      aria-labelledby="environment-title"
    >
      <div className="spread-page environment-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · environment</p>
        <h2 id="environment-title">
          Care for the
          <br />
          <em>space that holds you.</em>
        </h2>
        <p className="page-intro">
          A gentle home-care list for clearing a desk, remembering a supply, or
          keeping a recurring task from becoming invisible.
        </p>
        <div className="environment-status">
          <Flower2 size={16} />
          <span>{history.length} care moments recorded</span>
        </div>
      </div>
      <div className="spread-page environment-page">
        <RoomsLastCleaned items={items} history={history} />
        <RoomLists />
        <form className="environment-form" onSubmit={addItem}>
          <label>
            Care task
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Clear my desk"
            />
          </label>
          <div>
            <label>
              Area
              <select
                value={draft.area}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    area: event.target.value,
                  }))
                }
              >
                <option>Workspace</option>
                <option>Bedroom</option>
                <option>Kitchen</option>
                <option>Laundry</option>
                <option>Home</option>
              </select>
            </label>
            <label>
              Supply note
              <input
                value={draft.supply}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    supply: event.target.value,
                  }))
                }
                placeholder="Optional"
              />
            </label>
          </div>
          <label className="recurring-care">
            <input
              type="checkbox"
              checked={draft.recurring}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  recurring: event.target.checked,
                }))
              }
            />
            <span>
              <b>Repeating upkeep</b>
              <small>Keep this task visible after completion.</small>
            </span>
          </label>
          <div className="career-form-actions">
            <Button type="submit" className="ink-button">
              <Plus size={15} />{" "}
              {editingId ? "Save changes" : "Add care task"}
            </Button>
            {editingId ? (
              <button type="button" className="local-undo" onClick={cancelEdit}>
                Cancel edit
              </button>
            ) : null}
          </div>
        </form>
        <div className="care-list">
          <div>
            <span>current upkeep</span>
            <b>
              {upkeep.length} visible
              {lastItems && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setItems(lastItems);
                    setLastItems(null);
                    toast("Removal undone");
                  }}
                >
                  Undo
                </button>
              )}
            </b>
          </div>
          {upkeep.length === 0 ? (
            <small>
              Start with one small task that would make your space feel lighter.
            </small>
          ) : (
            upkeep.map(item => (
              <article
                className={cn(
                  item.done && "done",
                  editingId === item.id && "is-editing"
                )}
                key={item.id}
              >
                <button
                  type="button"
                  onClick={() => toggleItem(item)}
                  aria-label={
                    item.recurring
                      ? `Mark ${item.title} done today`
                      : item.done
                        ? `Reopen ${item.title}`
                        : `Mark ${item.title} done`
                  }
                  aria-pressed={item.done}
                >
                  {item.done ? "✓" : ""}
                </button>
                <p>
                  <b>{item.title}</b>
                  <small>
                    {item.area}
                    {item.recurring
                      ? item.lastDone
                        ? ` · repeats · last done ${formatDay(item.lastDone)}`
                        : " · repeats · not done yet"
                      : ""}
                    {item.supply ? ` · Supply: ${item.supply}` : ""}
                  </small>
                </p>
                <span className="care-actions">
                  <button type="button" onClick={() => editItem(item)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="care-remove"
                    onClick={() => removeItem(item)}
                    aria-label={`Remove ${item.title}`}
                    title="Remove"
                  >
                    ×
                  </button>
                </span>
              </article>
            ))
          )}
          {completedOnce.length > 0 && (
            <details className="care-completed">
              <summary>
                {completedOnce.length} one-time task
                {completedOnce.length === 1 ? "" : "s"} completed
              </summary>
              {completedOnce.map(item => (
                <article className="done" key={item.id}>
                  <button
                    type="button"
                    onClick={() => toggleItem(item)}
                    aria-label={`Reopen ${item.title}`}
                  >
                    ✓
                  </button>
                  <p>
                    <b>{item.title}</b>
                    <small>{item.area} · tap ✓ to reopen</small>
                  </p>
                  <button
                    type="button"
                    className="care-remove"
                    onClick={() => removeItem(item)}
                    aria-label={`Remove ${item.title}`}
                  >
                    ×
                  </button>
                </article>
              ))}
            </details>
          )}
        </div>
        <div className="care-history">
          <div>
            <span>care history</span>
            <b>{history.length} moments</b>
          </div>
          {history.length === 0 ? (
            <small>
              Completed care moments will collect here with their date.
            </small>
          ) : (
            history.slice(0, 3).map((entry, index) => (
              <p key={`${entry.title}-${index}`}>
                <b>
                  {formatDay(entry.date)} · {entry.title}
                </b>
                <small>
                  {entry.recurring
                    ? "Recurring upkeep completed"
                    : "One-time care completed"}
                </small>
              </p>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
