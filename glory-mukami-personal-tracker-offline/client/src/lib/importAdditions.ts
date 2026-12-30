/**
 * "Add from a file": appends tasks, goals and projects to what is already
 * held. Nothing is replaced or removed, and a title that is already there is
 * skipped, so adding the same file twice changes nothing.
 */
import type { PlanningTask } from "./taskTracker";

export type Addition = {
  title: string;
  nextStep?: string;
  note?: string;
  why?: string;
  milestone?: string;
};

export type Additions = {
  tasks: Addition[];
  goals: Addition[];
  projects: Addition[];
};

export type ParsedAdditions =
  | { ok: true; additions: Additions }
  | { ok: false; message: string };

type Held = { title?: unknown };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const sameAs = (title: unknown) => text(title).replace(/\s+/g, " ").toLowerCase();

function entries(value: unknown): Addition[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    const source = (item ?? {}) as Record<string, unknown>;
    const title = text(source.title);
    if (!title) return [];
    const entry: Addition = { title };
    for (const key of ["nextStep", "note", "why", "milestone"] as const) {
      if (text(source[key])) entry[key] = text(source[key]);
    }
    return [entry];
  });
}

export function parseAdditions(contents: string): ParsedAdditions {
  let raw: Record<string, unknown>;
  try {
    raw = (JSON.parse(contents) ?? {}) as Record<string, unknown>;
  } catch {
    return { ok: false, message: "This file is not valid JSON." };
  }
  if (raw.kind !== "tracker-additions") {
    return { ok: false, message: "This is not a file of things to add." };
  }
  const additions = {
    tasks: entries(raw.tasks),
    goals: entries(raw.goals),
    projects: entries(raw.projects),
  };
  if (!additions.tasks.length && !additions.goals.length && !additions.projects.length) {
    return { ok: false, message: "There is nothing to add in this file." };
  }
  return { ok: true, additions };
}

function unseen(heldTitles: unknown[], incoming: Addition[]): Addition[] {
  const seen = new Set(heldTitles.map(sameAs));
  return incoming.filter(item => {
    const key = sameAs(item.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function newTasks(heldTitles: unknown[], incoming: Addition[]): Omit<PlanningTask, "id">[] {
  return unseen(heldTitles, incoming).map(item => ({
    title: item.title,
    when: "later",
    due: "Later",
    area: "Personal",
    priority: "Medium",
    nextStep: item.nextStep ?? "",
    note: item.note ?? "",
    done: false,
    subtasks: [],
  }));
}

export function addGoals(
  held: Record<string, unknown> | undefined,
  incoming: Addition[],
  stamp: number
) {
  const goals = Array.isArray(held?.goals) ? (held.goals as (Held & { id?: string })[]) : [];
  const added = unseen(goals.map(goal => goal.title), incoming).map((item, index) => ({
    id: `goal-${stamp}-${index}`,
    title: item.title,
    type: "intention",
    category: "Growth",
    deadline: "",
    nextAction: item.nextStep ?? "",
    nextActionDone: false,
    why: item.why ?? "",
    obstacle: "",
    state: "active",
    manualProgress: 0,
    milestones: [],
    reviewNote: "",
  }));
  return {
    added: added.length,
    payload: {
      goals: [...goals, ...added],
      currentGoalId: (held?.currentGoalId as string | null | undefined) ?? added[0]?.id ?? null,
    },
  };
}

export function addProjects(
  held: Record<string, unknown> | undefined,
  incoming: Addition[],
  stamp: number,
  today: string
) {
  const projects = Array.isArray(held?.projects) ? (held.projects as Held[]) : [];
  const added = unseen(projects.map(project => project.title), incoming).map((item, index) => ({
    id: `project-${stamp}-${index}`,
    title: item.title,
    status: "Planning",
    milestone: item.milestone ?? "",
    evidence: "",
    closeout: "",
    createdAt: today,
  }));
  return { added: added.length, payload: { projects: [...projects, ...added] } };
}

/**
 * The copy of a page to add to. Edits made on this device that the account has
 * not received yet must not be lost; otherwise the account's copy is newest.
 */
export function heldCopy(
  mark: string | null,
  localRaw: string | null,
  server: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  let local: Record<string, unknown> | undefined;
  try {
    local = localRaw ? (JSON.parse(localRaw) as Record<string, unknown>) : undefined;
  } catch {
    local = undefined;
  }
  return mark === "edited" ? (local ?? server) : (server ?? local);
}
