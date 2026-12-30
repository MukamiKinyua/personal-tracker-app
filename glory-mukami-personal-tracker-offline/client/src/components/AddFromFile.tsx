/**
 * Adds tasks, goals and projects from a file to this account. See
 * lib/importAdditions for the rules: nothing is replaced or removed.
 */
import { useAuth } from "@/_core/hooks/useAuth";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import {
  addGoals,
  addProjects,
  addToList,
  heldCopy,
  newTasks,
  parseAdditions,
  KINDS,
  type Additions,
  type ListKind,
} from "@/lib/importAdditions";
import { readMark, scopeKey, writeMark } from "@/lib/scopeSync";
import { sleepDateInputValue } from "@/lib/sleepTracker";
import { trpc } from "@/lib/trpc";
import { useRef, useState } from "react";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function AddFromFile() {
  const journal = useRecordStore();
  const auth = useAuth();
  const utils = trpc.useUtils();
  const save = trpc.journal.state.upsert.useMutation();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Additions>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function choose(file: File) {
    const parsed = parseAdditions(await file.text());
    setPending(parsed.ok ? parsed.additions : undefined);
    setMessage(parsed.ok ? "" : parsed.message);
    if (input.current) input.current.value = "";
  }

  async function addToPage(
    scope: "goals" | "projects" | ListKind,
    change: (held: Record<string, unknown> | undefined) => {
      added: number;
      payload: Record<string, unknown>;
    }
  ) {
    const owner = String(auth.user?.id ?? "guest");
    const key = scopeKey(scope, owner);
    const server = await utils.journal.state.get.fetch({ scope }, { staleTime: 0 });
    const { added, payload } = change(
      heldCopy(readMark(scope, owner), localStorage.getItem(key), server?.payload)
    );
    if (!added) return 0;
    const saved = await save.mutateAsync({ scope, payload });
    localStorage.setItem(key, JSON.stringify(payload));
    writeMark(scope, owner, null);
    if (saved) utils.journal.state.get.setData({ scope }, saved);
    return added;
  }

  async function addAll() {
    if (!pending) return;
    // Without the account's copy, saving could overwrite newer work elsewhere.
    if (!navigator.onLine) {
      setMessage("Connect to the internet, then try again.");
      return;
    }
    setBusy(true);
    setMessage("Adding…");
    try {
      const stamp = Date.now();
      const goals = pending.goals.length
        ? await addToPage("goals", held => addGoals(held, pending.goals, stamp))
        : 0;
      const projects = pending.projects.length
        ? await addToPage("projects", held =>
            addProjects(held, pending.projects, stamp, sleepDateInputValue(new Date()))
          )
        : 0;
      const today = sleepDateInputValue(new Date());
      let others = 0;
      for (const page of ["habits", "hobbies", "experiences", "purchases"] as const) {
        if (!pending[page].length) continue;
        others += await addToPage(page, held => addToList(page, held, pending[page], stamp, today));
      }
      const held = Object.values(journal.store.records)
        .filter(record => record.scope === "task" && !record.deletedAt)
        .map(record => (record.body as { title?: unknown }).title);
      const tasks = newTasks(held, pending.tasks);
      for (const body of tasks) {
        journal.add({ scope: "task", body, undoLabel: `Added ${body.title}` });
      }
      setPending(undefined);
      setMessage(
        `Added ${count(tasks.length, "task")}, ${count(goals, "goal")}, ${count(projects, "project")} and ${count(others, "other item")}. Anything already there was skipped.`
      );
    } catch {
      setMessage("That did not finish. Check your connection and try again; nothing will be added twice.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="settings-add">
        <button type="button" onClick={() => input.current?.click()}>
          Add from a file
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void choose(file);
          }}
        />
      </div>
      {pending ? (
        <div className="settings-restore">
          {KINDS.map(kind =>
            pending[kind].length ? (
              <p key={kind}>
                <b>{kind[0].toUpperCase() + kind.slice(1)}:</b>{" "}
                {pending[kind].map(item => item.title).join(" · ")}
              </p>
            ) : null
          )}
          <div className="settings-add">
            <button type="button" disabled={busy} onClick={() => void addAll()}>
              Add these
            </button>
            <button type="button" disabled={busy} onClick={() => setPending(undefined)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {message ? (
        <p className="settings-note" role="status">
          {message}
        </p>
      ) : null}
    </>
  );
}
