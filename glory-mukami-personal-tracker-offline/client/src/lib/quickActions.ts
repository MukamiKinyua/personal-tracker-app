/**
 * Small record-store actions shared by quick-add and search, so both write the
 * same record the Tasks and Water pages read.
 */
type Journal = {
  add: (input: { scope: string; body: Record<string, unknown>; undoLabel: string }) => unknown;
};

export function addTodayTask(journal: Journal, title: string) {
  journal.add({
    scope: "task",
    body: { title, when: "today", due: "Today", area: "Life admin", priority: "Medium", nextStep: "", note: "", done: false, subtasks: [] },
    undoLabel: `Added ${title}`,
  });
}

export function logWater(journal: Journal, amountMl = 250) {
  journal.add({ scope: "water", body: { amountMl }, undoLabel: `Logged ${amountMl} ml` });
}
