import { describe, expect, it } from "vitest";
import {
  addGoals,
  addProjects,
  addToList,
  heldCopy,
  newTasks,
  parseAdditions,
} from "./importAdditions";

const file = (extra: Record<string, unknown>) =>
  JSON.stringify({ kind: "tracker-additions", ...extra });

const stamp = 1_800_000_000_000;

describe("parseAdditions", () => {
  it("refuses a file that is not JSON", () => {
    expect(parseAdditions("nope")).toEqual({
      ok: false,
      message: "This file is not valid JSON.",
    });
  });

  it("refuses a backup or any other JSON file", () => {
    const result = parseAdditions(JSON.stringify({ formatVersion: "1" }));
    expect(result.ok).toBe(false);
  });

  it("keeps titled entries, trims them and drops the rest", () => {
    const result = parseAdditions(
      file({
        tasks: [{ title: "  Apply  " }, { title: "   " }, 4],
        goals: [{ title: "Sleep 8 hours" }],
      })
    );
    expect(result).toEqual({
      ok: true,
      additions: {
        tasks: [{ title: "Apply" }],
        goals: [{ title: "Sleep 8 hours" }],
        projects: [],
        habits: [],
        hobbies: [],
        experiences: [],
        purchases: [],
        learning: [],
        courses: [],
        growth: [],
      },
    });
  });

  it("refuses a file with nothing to add", () => {
    expect(parseAdditions(file({ tasks: [] })).ok).toBe(false);
  });
});

describe("newTasks", () => {
  it("skips titles already held, ignoring case and spacing, and repeats", () => {
    const added = newTasks(
      ["Declutter  my room"],
      [{ title: "declutter my room" }, { title: "Journal" }, { title: "JOURNAL" }]
    );
    expect(added.map(task => task.title)).toEqual(["Journal"]);
  });

  it("gives each task the fields the Tasks page needs, open and for later", () => {
    const [task] = newTasks([], [{ title: "Journal", nextStep: "Buy a notebook" }]);
    expect(task).toEqual({
      title: "Journal",
      when: "later",
      due: "Later",
      area: "Personal",
      priority: "Medium",
      nextStep: "Buy a notebook",
      note: "",
      done: false,
      subtasks: [],
    });
  });
});

describe("addGoals", () => {
  const held = {
    goals: [{ id: "goal-1", title: "Save money", state: "paused" }],
    currentGoalId: "goal-1",
  };

  it("appends new goals and leaves the held ones exactly as they were", () => {
    const result = addGoals(held, [{ title: "save money" }, { title: "Read more" }], stamp);
    expect(result.added).toBe(1);
    expect(result.payload.goals[0]).toBe(held.goals[0]);
    expect(result.payload.goals[1]).toEqual({
      id: `goal-${stamp}-0`,
      title: "Read more",
      type: "intention",
      category: "Growth",
      deadline: "",
      nextAction: "",
      nextActionDone: false,
      why: "",
      obstacle: "",
      state: "active",
      manualProgress: 0,
      milestones: [],
      reviewNote: "",
    });
    expect(result.payload.currentGoalId).toBe("goal-1");
  });

  it("works for an account that has no goals yet", () => {
    const result = addGoals(undefined, [{ title: "Read more" }], stamp);
    expect(result.payload.goals).toHaveLength(1);
    expect(result.payload.currentGoalId).toBe(`goal-${stamp}-0`);
  });
});

describe("addProjects", () => {
  it("appends new projects only", () => {
    const held = { projects: [{ title: "Research notebook", status: "Active" }] };
    const result = addProjects(
      held,
      [{ title: "Research Notebook" }, { title: "Cosy room", milestone: "New bedding" }],
      stamp,
      "2026-12-30"
    );
    expect(result.added).toBe(1);
    expect(result.payload.projects).toEqual([
      held.projects[0],
      {
        id: `project-${stamp}-0`,
        title: "Cosy room",
        status: "Planning",
        milestone: "New bedding",
        evidence: "",
        closeout: "",
        createdAt: "2026-12-30",
      },
    ]);
  });
});

describe("heldCopy", () => {
  const local = JSON.stringify({ goals: ["local"] });
  const server = { goals: ["server"] };

  it("takes the account's copy when nothing here is waiting to be sent", () => {
    expect(heldCopy(null, local, server)).toEqual(server);
  });

  it("takes this device's copy when it has edits the account lacks", () => {
    expect(heldCopy("edited", local, server)).toEqual({ goals: ["local"] });
  });

  it("falls back to this device when the account has no copy", () => {
    expect(heldCopy(null, local, undefined)).toEqual({ goals: ["local"] });
    expect(heldCopy(null, null, undefined)).toBeUndefined();
    expect(heldCopy("edited", "{broken", server)).toEqual(server);
  });
});

describe("deadlines and due dates", () => {
  it("gives a goal its deadline and a measurable target when the file says so", () => {
    const result = addGoals(
      undefined,
      [{ title: "Read", deadline: "2027-12-31", measurable: "yes" }],
      stamp
    );
    expect(result.payload.goals[0]).toMatchObject({
      deadline: "2027-12-31",
      type: "measurable-target",
    });
  });

  it("gives a task its due date", () => {
    expect(newTasks([], [{ title: "Apply", due: "25 January 2027" }])[0].due).toBe(
      "25 January 2027"
    );
  });
});

describe("addToList", () => {
  it("adds habits by name, keeping the rest of the habits page", () => {
    const held = {
      habits: [{ id: "h1", name: "Wear sunscreen" }],
      records: [{ habitId: "h1" }],
    };
    const result = addToList(
      "habits",
      held,
      [{ title: "wear sunscreen" }, { title: "Read 10 pages" }],
      stamp,
      "2026-12-30"
    );
    expect(result.added).toBe(1);
    expect(result.payload.records).toBe(held.records);
    expect(result.payload.habits).toEqual([
      held.habits[0],
      {
        id: `habit-${stamp}-0`,
        name: "Read 10 pages",
        schedule: "Every day",
        minimum: "",
        cue: "",
        archived: false,
      },
    ]);
  });

  it.each([
    ["hobbies", { rhythm: "When I have time", project: "", supplies: "" }],
    ["experiences", { date: "", detail: "", memory: "" }],
    ["purchases", { stage: "Planned", returnDate: "", receipt: "" }],
  ] as const)("adds %s with the fields that page expects", (page, fields) => {
    const result = addToList(page, undefined, [{ title: "Painting" }], stamp, "2026-12-30");
    expect(result.added).toBe(1);
    expect((result.payload[page] as unknown[])[0]).toMatchObject({
      title: "Painting",
      ...fields,
    });
  });
});

describe("study pages", () => {
  const add = (page: "learning" | "courses" | "growth", held: Record<string, unknown> | undefined, incoming: { title: string; [key: string]: string }[]) =>
    addToList(page, held, incoming, stamp, "2026-12-30");

  it("adds a skill with its resources and keeps the chosen skill", () => {
    const held = { skills: [{ id: "s1", name: "Spanish" }], activeSkillId: "s1" };
    const result = add("learning", held, [
      { title: "spanish" },
      { title: "Psychology", resources: "Ten schools", note: "n", nextStep: "Read one" },
    ]);
    expect(result.added).toBe(1);
    expect(result.payload.activeSkillId).toBe("s1");
    expect((result.payload.skills as unknown[])[1]).toMatchObject({
      name: "Psychology",
      level: "Beginner",
      resources: "Ten schools",
      notes: "n",
      milestone: "Read one",
      progress: 0,
      practice: 0,
      logs: [],
    });
  });

  it("adds a course with every list the Courses page reads", () => {
    const result = add("courses", undefined, [{ title: "Justice", note: "Harvard", weeklyGoal: "180" }]);
    expect((result.payload.courses as unknown[])[0]).toMatchObject({
      title: "Justice",
      focus: "Harvard",
      weeklyGoal: 180,
      milestones: [],
      materials: [],
      assessments: [],
      work: [],
      archived: false,
    });
  });

  it("adds a growth note under its area and skips one already held", () => {
    const held = { entries: [{ value: "The 2-day rule" }] };
    const result = add("growth", held, [
      { title: "The 2-Day Rule" },
      { title: "Habit stacking", area: "Habits", note: "Attach it", nextStep: "Try it" },
    ]);
    expect(result.added).toBe(1);
    expect((result.payload.entries as unknown[])[1]).toMatchObject({
      value: "Habit stacking",
      area: "Habits",
      reflection: "Attach it",
      nextStep: "Try it",
    });
  });
});
