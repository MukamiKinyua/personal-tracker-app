/**
 * Ticking and moving checklist items, written into the record they came
 * from, the same way that record's own page writes it.
 *
 * Page data is opened with the same saving hook the pages use
 * (useMongoJournalScope), so a change made here is kept on this device at
 * once, synced when possible, versioned against other devices, and is what
 * the page shows next time it opens. A change is refused until that page's
 * data has loaded, so an empty copy can never be saved over real data.
 *
 * Habits are not opened here: the dashboard already holds the Habits page's
 * data, and two copies of one page in the same screen would fight. The
 * dashboard passes its own habit toggle in instead.
 */
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { useMongoJournalScope } from "@/hooks/useMongoJournalScope";
import { EXTRAS_CHANGED_EVENT } from "@/lib/extraReminders";
import { prefixOf, type ChecklistItem } from "@/lib/dayChecklist";

type Obj = Record<string, unknown>;
const list = (value: unknown): Obj[] => (Array.isArray(value) ? (value as Obj[]) : []);
const text = (value: unknown, fallback = "") => (typeof value === "string" && value.trim() ? value.trim() : fallback);
/** The same id the calendar gave the record: its id, else its title (or label). */
const idOf = (entry: Obj, fallbackField = "title") => text(entry.id, text(entry[fallbackField]));

type EditResult = "ok" | "not-loaded" | "not-found";

function useScopeEditor(scope: string) {
  const [payload, setPayload] = useState<Obj>({});
  const latest = useRef<Obj>({});
  const loaded = useRef(false);
  const hydrate = useCallback((next: Partial<Obj>) => {
    loaded.current = true;
    latest.current = { ...latest.current, ...next };
    setPayload(latest.current);
  }, []);
  useMongoJournalScope({ scope, payload, hydrate });
  /** Applies a change to the latest copy now; null from `change` means "not found". */
  const edit = useCallback(
    (change: (current: Obj) => Obj | null): EditResult => {
      if (!loaded.current) return "not-loaded";
      const next = change(latest.current);
      if (!next) return "not-found";
      latest.current = next;
      setPayload(next);
      // Tell the calendar (and so the checklist) once the save has settled.
      window.setTimeout(() => window.dispatchEvent(new CustomEvent(EXTRAS_CHANGED_EVENT, { detail: scope })), 900);
      return "ok";
    },
    [scope]
  );
  return { payload, edit, latest };
}

/** Responsibilities repeat: the next due date after one is done. Same rule as the page. */
export function nextDueFrom(cadence: string, from: string): string {
  const date = new Date(`${from}T12:00:00`);
  if (cadence === "Monthly") date.setMonth(date.getMonth() + 1);
  else if (cadence === "Seasonally") date.setMonth(date.getMonth() + 3);
  else date.setDate(date.getDate() + ({ Daily: 1, Weekly: 7, Monthly: 30, Seasonally: 91 }[cadence] ?? 7));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Keeps the time part of a due value when its day changes. */
export function withDay(value: unknown, day: string): string {
  const rest = typeof value === "string" ? value.slice(10) : "";
  return /^[T ]\d{2}:\d{2}/.test(rest) ? `${day}${rest}` : day;
}

export function useChecklistActions({ toggleHabit, today }: { toggleHabit: (habitId: string, day: string, done: boolean) => void; today: string }) {
  const journal = useRecordStore();
  const assignments = useScopeEditor("assignments");
  const exams = useScopeEditor("exams");
  const courses = useScopeEditor("courses");
  const time = useScopeEditor("time");
  const responsibilities = useScopeEditor("responsibilities");
  const hobbyLog = useScopeEditor("hobbies-extras");
  const learning = useScopeEditor("learning");
  const workout = useScopeEditor("workout-studio");

  const notLoaded = () => toast("That page is still loading. Try again in a moment.");

  /** Applies `change` to one entry of a list in a page's data; returns false if not found. */
  const editEntry = (
    editor: ReturnType<typeof useScopeEditor>,
    listKey: string,
    id: string,
    change: (entry: Obj) => Obj,
    fallbackField = "title"
  ) => {
    const result = editor.edit(current => {
      const entries = list(current[listKey]);
      if (!entries.some(entry => idOf(entry, fallbackField) === id)) return null;
      return { ...current, [listKey]: entries.map(entry => (idOf(entry, fallbackField) === id ? change(entry) : entry)) };
    });
    if (result === "not-loaded") notLoaded();
    return result === "ok";
  };

  const complete = useCallback(
    (item: ChecklistItem, done: boolean): boolean => {
      const prefix = prefixOf(item.key);
      const rest = item.key.slice(prefix.length + 1);
      const label = done ? `Done: ${item.title}` : `Reopened ${item.title}`;
      switch (prefix) {
        case "task": {
          const record = journal.inScope("task").find(r => r.id === rest);
          if (!record) return false;
          journal.edit(rest, { ...record.body, done, completedAt: done ? new Date().toISOString() : undefined }, label);
          return true;
        }
        case "plan": {
          const record = journal.inScope("plan").find(r => r.id === rest);
          if (!record) return false;
          journal.edit(rest, { ...record.body, done }, label);
          return true;
        }
        case "habit": {
          const habitId = rest.slice(0, rest.lastIndexOf(":"));
          toggleHabit(habitId, item.day, done);
          return true;
        }
        case "assignment":
          return withUndo(editEntry(assignments, "assignments", rest, e => ({ ...e, completed: done })), label, () => complete(item, !done));
        case "exam":
          return withUndo(editEntry(exams, "exams", rest, e => ({ ...e, completed: done })), label, () => complete(item, !done));
        case "exam-check": {
          const [examId, checkId] = splitTwo(rest);
          return withUndo(
            editEntry(exams, "exams", examId, e => ({
              ...e,
              checkpoints: list(e.checkpoints).map(c => (idOf(c, "label") === checkId ? { ...c, done } : c)),
            })),
            label,
            () => complete(item, !done)
          );
        }
        case "course-ms":
        case "course-work": {
          const [courseId, partId] = splitTwo(rest);
          const key = prefix === "course-ms" ? "milestones" : "work";
          return withUndo(
            editEntry(courses, "courses", courseId, c => ({
              ...c,
              [key]: list(c[key]).map(p => (idOf(p, "label") === partId ? { ...p, done } : p)),
            })),
            label,
            () => complete(item, !done)
          );
        }
        case "time-block":
          return withUndo(editEntry(time, "blocks", rest, b => ({ ...b, done })), label, () => complete(item, !done));
        case "resp": {
          // Done means "done this time": recorded, and the next one scheduled.
          if (!done) return false;
          const before = list(responsibilities.latest.current.responsibilities).find(e => idOf(e) === rest) ?? null;
          const nextDue = before ? nextDueFrom(text(before.cadence, "Weekly"), today) : "";
          const result = responsibilities.edit(current => {
            const entries = list(current.responsibilities);
            const entry = entries.find(e => idOf(e) === rest);
            if (!entry) return null;
            return {
              ...current,
              responsibilities: entries.map(e => (e === entry ? { ...e, done: false, lastDone: today, nextDue } : e)),
              history: [{ title: text(entry.title), date: today }, ...list(current.history)].slice(0, 200),
            };
          });
          if (result !== "ok") {
            if (result === "not-loaded") notLoaded();
            return false;
          }
          toast(`“${item.title}” done · next by ${nextDue}`, {
            action: {
              label: "Undo",
              onClick: () =>
                responsibilities.edit(current => {
                  if (!before) return null;
                  const history = list(current.history);
                  const at = history.findIndex(h => text(h.title) === text((before as Obj).title) && h.date === today);
                  return {
                    ...current,
                    responsibilities: list(current.responsibilities).map(e => (idOf(e) === rest ? (before as Obj) : e)),
                    history: at >= 0 ? [...history.slice(0, at), ...history.slice(at + 1)] : history,
                  };
                }),
            },
          });
          return true;
        }
        case "hobby": {
          // Practised that day: a practice entry, as the Hobbies page saves one.
          const hobbyId = rest.slice(0, rest.lastIndexOf(":"));
          const result = hobbyLog.edit(current => {
            const practice = list(current.practice);
            if (done) return { ...current, practice: [{ id: `${Date.now()}-practice`, hobbyId, date: item.day, minutes: 30 }, ...practice] };
            return { ...current, practice: practice.filter(p => !(text(p.hobbyId) === hobbyId && p.date === item.day)) };
          });
          if (result === "not-loaded") notLoaded();
          return withUndo(result === "ok", label, () => complete(item, !done));
        }
        case "skill": {
          const skillId = rest.slice(0, rest.lastIndexOf(":"));
          return withUndo(
            editEntry(learning, "skills", skillId, sk => ({
              ...sk,
              logs: done ? [{ date: item.day, minutes: 20, note: "" }, ...list(sk.logs)] : list(sk.logs).filter(l => l.date !== item.day),
            })),
            label,
            () => complete(item, !done)
          );
        }
        default:
          return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [journal, toggleHabit, today, assignments.edit, exams.edit, courses.edit, time.edit, responsibilities.edit, hobbyLog.edit, learning.edit]
  );

  /** Moves a dated record to another day (tasks: between Today and Later). */
  const move = useCallback(
    (item: ChecklistItem, toDay: string | "later" | "today") => {
      const prefix = prefixOf(item.key);
      const rest = item.key.slice(prefix.length + 1);
      const label = toDay === "later" ? `Moved ${item.title} to later` : `Moved ${item.title} to ${toDay}`;
      switch (prefix) {
        case "task": {
          const record = journal.inScope("task").find(r => r.id === rest);
          if (!record) return false;
          const body = record.body as Obj;
          const toLater = toDay !== "today";
          const due = body.due === "Today" || body.due === "Later" ? (toLater ? "Later" : "Today") : body.due;
          journal.edit(rest, { ...body, when: toLater ? "later" : "today", due }, label);
          return true;
        }
        case "assignment": {
          const prior = list(assignments.latest.current.assignments).find(e => idOf(e) === rest)?.due;
          return withUndo(editEntry(assignments, "assignments", rest, e => ({ ...e, due: withDay(e.due, toDay) })), label, () =>
            editEntry(assignments, "assignments", rest, e => ({ ...e, due: prior }))
          );
        }
        case "exam-check": {
          const [examId, checkId] = splitTwo(rest);
          const prior = list(list(exams.latest.current.exams).find(e => idOf(e) === examId)?.checkpoints).find(c => idOf(c, "label") === checkId)?.date;
          return withUndo(
            editEntry(exams, "exams", examId, e => ({
              ...e,
              checkpoints: list(e.checkpoints).map(c => {
                if (idOf(c, "label") !== checkId) return c;
                return { ...c, date: withDay(c.date, toDay) };
              }),
            })),
            label,
            () =>
              editEntry(exams, "exams", examId, e => ({
                ...e,
                checkpoints: list(e.checkpoints).map(c => (idOf(c, "label") === checkId ? { ...c, date: prior } : c)),
              }))
          );
        }
        case "time-block": {
          const prior = list(time.latest.current.blocks).find(e => idOf(e) === rest)?.date;
          return withUndo(editEntry(time, "blocks", rest, b => ({ ...b, date: toDay })), label, () =>
            editEntry(time, "blocks", rest, b => ({ ...b, date: prior }))
          );
        }
        case "resp": {
          const prior = list(responsibilities.latest.current.responsibilities).find(e => idOf(e) === rest)?.nextDue;
          return withUndo(editEntry(responsibilities, "responsibilities", rest, r => ({ ...r, nextDue: toDay })), label, () =>
            editEntry(responsibilities, "responsibilities", rest, r => ({ ...r, nextDue: prior }))
          );
        }
        default:
          return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [journal, assignments.edit, exams.edit, time.edit, responsibilities.edit]
  );

  /* ---------- The small checklists inside each item's drop-down ---------- */

  /** A task's subtask, ticked as the Tasks page ticks it. */
  const toggleSubtask = (taskId: string, index: number) => {
    const record = journal.inScope("task").find(r => r.id === taskId);
    if (!record) return false;
    const body = record.body as Obj;
    const subtasks = list(body.subtasks).map((st, i) => (i === index ? { ...st, done: !st.done } : st));
    journal.edit(taskId, { ...body, subtasks }, `Updated ${text(body.title, "task")}`);
    return true;
  };

  const toggleCheckpoint = (examId: string, checkId: string, done: boolean) =>
    editEntry(exams, "exams", examId, e => ({ ...e, checkpoints: list(e.checkpoints).map(c => (idOf(c, "label") === checkId ? { ...c, done } : c)) }));

  /** A workout move, ticked as Workout Studio ticks it (cleared there when a session is saved). */
  const toggleWorkoutMove = (exerciseId: string, done: boolean) => {
    const result = workout.edit(current => {
      const completed = { ...((current.completed as Obj) ?? {}) };
      const completedAt = { ...((current.completedAt as Obj) ?? {}) };
      if (done) {
        completed[exerciseId] = true;
        completedAt[exerciseId] = Date.now();
      } else {
        delete completed[exerciseId];
        delete completedAt[exerciseId];
      }
      return { ...current, completed, completedAt };
    });
    if (result === "not-loaded") notLoaded();
    return result === "ok";
  };

  /** When something is logged for a day: now for today, midday for an earlier day. */
  const momentOn = (day: string) => (day === today ? new Date() : new Date(`${day}T12:00:00`)).toISOString();

  const addWater = (day: string, ml = 250) => journal.add({ scope: "water", body: { amountMl: ml }, period: { start: momentOn(day) }, undoLabel: `Added ${ml} ml` });
  const removeWater = (day: string) => {
    const last = journal.onDay("water", day).slice().sort((a, b) => b.period.start.localeCompare(a.period.start))[0];
    if (last) journal.remove(last.id, "Removed a glass");
  };
  const toggleMeal = (day: string, meal: string) => {
    const logged = journal.onDay("meal", day).filter(r => text((r.body as Obj).meal) === meal);
    if (logged.length) logged.forEach(r => journal.remove(r.id, `Removed ${meal.toLowerCase()}`));
    else journal.add({ scope: "meal", body: { meal, note: "", tags: [] }, period: { start: momentOn(day) }, undoLabel: `Logged ${meal.toLowerCase()}` });
  };

  return { complete, move, toggleSubtask, toggleCheckpoint, toggleWorkoutMove, addWater, removeWater, toggleMeal, workoutPayload: workout.payload,
    /** Each page's data as this screen holds it, ahead of the calendar's refresh. */
    live: { assignments: assignments.payload, exams: exams.payload, courses: courses.payload, time: time.payload, responsibilities: responsibilities.payload, "hobbies-extras": hobbyLog.payload, learning: learning.payload, "workout-studio": workout.payload } as Record<string, Obj>,
  };
}

function splitTwo(value: string): [string, string] {
  const at = value.indexOf(":");
  return at < 0 ? [value, ""] : [value.slice(0, at), value.slice(at + 1)];
}

function withUndo(ok: boolean, label: string, undo: () => unknown): boolean {
  if (ok) toast(label, { action: { label: "Undo", onClick: () => void undo() } });
  return ok;
}
