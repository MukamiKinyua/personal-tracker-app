/**
 * Search and quick-add from any page: two small buttons in the corner.
 * Quick-add writes to the record store only (tasks, water, meals), the same
 * records those pages read, so nothing is held anywhere special.
 */
import { useEffect, useRef, useState } from "react";
import { EyeOff, Plus, Search, X } from "lucide-react";
import { lockNow } from "@/lib/appLock";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { openSearch, openView } from "@/lib/openView";

const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"] as const;

export function FloatingQuickAdd() {
  const journal = useRecordStore();
  const [open, setOpen] = useState(false);
  const [task, setTask] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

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
    journal.add({
      scope: "task",
      body: { title, when: "today", due: "Today", area: "Life admin", priority: "Medium", nextStep: "", note: "", done: false, subtasks: [] },
      undoLabel: `Added ${title}`,
    });
    toast(`${title} added to Today`, { action: { label: "Open Tasks", onClick: () => openView("tasks") } });
    setTask("");
  }

  function addWater() {
    journal.add({ scope: "water", body: { amountMl: 250 }, undoLabel: "Logged 250 ml" });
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
