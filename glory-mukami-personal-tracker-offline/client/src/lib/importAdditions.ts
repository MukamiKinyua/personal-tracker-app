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
  deadline?: string;
  due?: string;
  measurable?: string;
  minimum?: string;
  area?: string;
  resources?: string;
  weeklyGoal?: string;
};

export const KINDS = [
  "tasks",
  "goals",
  "projects",
  "habits",
  "hobbies",
  "experiences",
  "purchases",
  "learning",
  "courses",
  "growth",
] as const;

export type Kind = (typeof KINDS)[number];
export const LIST_KINDS = [
  "habits",
  "hobbies",
  "experiences",
  "purchases",
  "learning",
  "courses",
  "growth",
] as const;
export type ListKind = (typeof LIST_KINDS)[number];

/** Where each list is saved: the page's scope, and the key holding its list. */
export const PAGES: Record<ListKind, { scope: string; key: string; one: string }> = {
  habits: { scope: "habits", key: "habits", one: "habit" },
  hobbies: { scope: "hobbies", key: "hobbies", one: "hobby" },
  experiences: { scope: "experiences", key: "experiences", one: "experience" },
  purchases: { scope: "purchases", key: "purchases", one: "purchase" },
  learning: { scope: "learning", key: "skills", one: "skill" },
  courses: { scope: "courses", key: "courses", one: "course" },
  growth: { scope: "personal-growth", key: "entries", one: "growth" },
};

export type Additions = Record<Kind, Addition[]>;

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
    for (const key of ["nextStep", "note", "why", "milestone", "deadline", "due", "measurable", "minimum", "area", "resources", "weeklyGoal"] as const) {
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
  const additions = Object.fromEntries(
    KINDS.map(kind => [kind, entries(raw[kind])])
  ) as Additions;
  if (KINDS.every(kind => !additions[kind].length)) {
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
    due: item.due ?? "Later",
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
    type: item.measurable ? "measurable-target" : "intention",
    category: "Growth",
    deadline: item.deadline ?? "",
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

const lists: Record<ListKind, (item: Addition, today: string) => Record<string, unknown>> = {
  habits: item => ({
    name: item.title,
    schedule: "Every day",
    minimum: item.minimum ?? "",
    cue: "",
    archived: false,
  }),
  hobbies: (item, today) => ({
    title: item.title,
    project: "",
    rhythm: "When I have time",
    supplies: "",
    inspiration: item.note ?? "",
    reflection: "",
    createdAt: today,
  }),
  experiences: (item, today) => ({
    title: item.title,
    date: "",
    detail: item.note ?? "",
    anticipation: "",
    memory: "",
    reflection: "",
    createdAt: today,
  }),
  purchases: item => ({
    title: item.title,
    stage: "Planned",
    returnDate: "",
    warranty: "",
    receipt: "",
    reflection: item.note ?? "",
  }),
  learning: item => ({
    name: item.title,
    goal: item.why ?? "",
    level: "Beginner",
    progress: 0,
    color: "#3c9aa1",
    milestone: item.nextStep ?? "",
    practice: 0,
    resources: item.resources ?? "",
    notes: item.note ?? "",
    logs: [],
  }),
  courses: item => ({
    title: item.title,
    code: "",
    target: "",
    focus: item.note ?? "",
    weeklyGoal: Number(item.weeklyGoal) || 90,
    termEnd: "",
    milestones: [],
    materials: [],
    assessments: [],
    work: [],
    archived: false,
  }),
  growth: (item, today) => ({
    value: item.title,
    area: item.area ?? "",
    practice: "",
    reflection: item.note ?? "",
    nextStep: item.nextStep ?? "",
    createdAt: today,
  }),
};

/** Appends to a page that holds one list; the page's other data is kept. */
export function addToList(
  page: ListKind,
  held: Record<string, unknown> | undefined,
  incoming: Addition[],
  stamp: number,
  today: string
) {
  const { key, one } = PAGES[page];
  const list = Array.isArray(held?.[key])
    ? (held[key] as { title?: unknown; name?: unknown; value?: unknown }[])
    : [];
  const added = unseen(
    list.map(entry => entry.title ?? entry.name ?? entry.value),
    incoming
  ).map((item, index) => ({ id: `${one}-${stamp}-${index}`, ...lists[page](item, today) }));
  return { added: added.length, payload: { ...held, [key]: [...list, ...added] } as Record<string, unknown> };
}
