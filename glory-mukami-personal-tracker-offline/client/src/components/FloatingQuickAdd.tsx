/**
 * Search and quick-add from any page: two small buttons in the corner.
 * Quick-add writes to the record store only (tasks, water, meals), the same
 * records those pages read, so nothing is held anywhere special. An event is
 * handed to the Calendar's own form, which saves it like any page does.
 */
import { useEffect, useRef, useState } from "react";
import { EyeOff, Plus, Search, X } from "lucide-react";
import { lockNow } from "@/lib/appLock";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { openSearch, openView } from "@/lib/openView";
import { addTodayTask, logWater } from "@/lib/quickActions";
import { requestNewEvent } from "@/lib/calendarHandoff";

const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"] as const;

export function FloatingQuickAdd() {
  const journal = useRecordStore();
  const [open, setOpen] = useState(false);
  const [task, setTask] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const lastAdded = useRef<{ title: string; at: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  function addTask(e: React.FormEvent) {
    e.preventDefault();
    const title = task.trim();
    if (!title) return;
    // A double-tap or a quick repeat of Enter must not add the task twice.
    const now = Date.now();
    if (lastAdded.current && lastAdded.current.title === title && now - lastAdded.current.at < 1000) return;
    lastAdded.current = { title, at: now };
    addTodayTask(journal, title);
    toast(`${title} added to Today`, { action: { label: "Open Tasks", onClick: () => openView("tasks") } });
    setTask("");
  }

  function addWater() {
    logWater(journal, 250);
    toast("250 ml of water logged");
  }

  function addMeal(meal: (typeof MEALS)[number]) {
    journal.add({ scope: "meal", body: { meal, note: "", tags: [] }, undoLabel: `Logged ${meal.toLowerCase()}` });
    toast(`${meal} logged`, { action: { label: "Add details", onClick: () => openView("nutrition") } });
  }

  return (
    <div className="fqa" ref={panel}>
      {open && (
        <div className="fqa-panel" role="dialog" aria-label="Quick add">
          <form className="fqa-row" onSubmit={addTask}>
            <input ref={field} aria-label="New task for today" placeholder="A task for today" value={task} onChange={e => setTask(e.target.value)} />
            <button type="submit" className="fqa-btn is-primary">Add</button>
          </form>
          <form
            className="fqa-row"
            onSubmit={e => {
              e.preventDefault();
              // The Calendar opens its form with this name and the day it has selected.
              requestNewEvent({ title: eventTitle.trim() || undefined });
              setEventTitle("");
              setOpen(false);
            }}
          >
            <input aria-label="New calendar event" placeholder="An event" value={eventTitle} onChange={e => setEventTitle(e.target.value)} />
            <button type="submit" className="fqa-btn">Add to calendar</button>
          </form>
          <div className="fqa-row">
            <button type="button" className="fqa-btn" onClick={addWater}>+ 250 ml water</button>
          </div>
          <div className="fqa-row" aria-label="Log a meal">
            {MEALS.map(m => (
              <button key={m} type="button" className="fqa-btn" onClick={() => addMeal(m)}>{m}</button>
            ))}
          </div>
        </div>
      )}
      <div className="fqa-buttons">
        <button type="button" className="fqa-fab" aria-label="Hide the journal now" title="Hide now" onClick={() => { setOpen(false); lockNow(); }}>
          <EyeOff size={18} />
        </button>
        <button type="button" className="fqa-fab" aria-label="Search the journal" title="Search (Ctrl K)" onClick={() => { setOpen(false); openSearch(); }}>
          <Search size={18} />
        </button>
        <button type="button" className="fqa-fab is-primary" aria-label={open ? "Close quick add" : "Quick add"} aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open ? <X size={18} /> : <Plus size={18} />}
        </button>
      </div>
    </div>
  );
}
