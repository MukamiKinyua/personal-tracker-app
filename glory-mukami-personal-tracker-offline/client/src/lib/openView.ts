/**
 * App-wide "open this page" signal, so things mounted outside the journal
 * (search, the floating quick-add) can turn to a page without a reference
 * to it. Home listens and turns the page the usual way.
 */
import { journalViews, type JournalView } from "./journalState";

export const OPEN_VIEW_EVENT = "tracker-open-view";
export const OPEN_SEARCH_EVENT = "tracker-open-search";

export function openView(view: string) {
  if (!(journalViews as readonly string[]).includes(view)) return;
  window.dispatchEvent(new CustomEvent<JournalView>(OPEN_VIEW_EVENT, { detail: view as JournalView }));
}

export function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

/** Record-store scopes → the page that shows them. */
const SCOPE_VIEW: Record<string, JournalView> = {
  task: "tasks",
  water: "water",
  sleep: "sleep",
  meal: "nutrition",
  grocery: "nutrition",
  workout: "workouts",
  focus: "productivity",
  mood: "wellbeing",
  habit: "habits",
};

export function viewForScope(scope: string): string {
  return Object.prototype.hasOwnProperty.call(SCOPE_VIEW, scope) ? SCOPE_VIEW[scope] : scope;
}
