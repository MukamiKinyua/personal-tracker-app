/**
 * The global search, opened with Cmd+K.
 *
 * One field that reaches every chapter. It runs entirely over records already
 * in memory: nothing is sent anywhere, which is both faster than a round trip
 * and the only version compatible with the privacy the sensitive chapters
 * promise — a search box that phoned home would quietly undo that.
 */

import { useRecordStore } from "@/contexts/RecordStoreContext";
import {
  groupHits,
  highlight,
  search,
  type SearchDoc,
} from "@/lib/core/search";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { OPEN_SEARCH_EVENT, openView, viewForScope } from "@/lib/openView";
import { allContentsItems, mergedPages, utilityItems } from "@/pages/journal/shared";
import { readRecentViews } from "@/lib/recentViews";
import { requestNewEvent } from "@/lib/calendarHandoff";
import { addTodayTask, logWater } from "@/lib/quickActions";
import { toast } from "sonner";

/**
 * Pages that keep their own saved data (not the record store), with the page
 * each opens and a readable name for the results group. Cycle is left out on
 * purpose: it is the most private chapter and has nothing worth finding by
 * a word.
 */
const PAGE_SCOPES: Array<[scope: string, view: string, label: string]> = [
  ["goals", "goals", "Goals"],
  ["courses", "courses", "Courses"],
  ["assignments", "assignments", "Assignments"],
  ["exams", "exams", "Exams"],
  ["reflections", "reflections", "Reflections"],
  ["social-life", "social", "Social life"],
  ["family", "family", "Family"],
  ["hobbies", "hobbies", "Hobbies"],
  ["experiences", "experiences", "Experiences"],
  ["projects", "projects", "Projects"],
  ["internships", "internships", "Internships"],
  ["certifications", "certifications", "Certifications"],
  ["documents", "documents", "Documents"],
  ["learning", "learning", "Learning"],
  ["purchases", "purchases", "Purchases"],
  ["finances", "finances", "Finances"],
  ["habits", "habits", "Habits"],
  ["wellbeing", "wellbeing", "Wellbeing"],
  ["responsibilities", "responsibilities", "Responsibilities"],
  ["environment", "environment", "Home & Space"],
  ["personal-growth", "personalGrowth", "Growth"],
  ["achievements", "achievements", "Achievements"],
  ["career", "career", "Career"],
  ["portfolio", "portfolio", "Portfolio"],
  ["calendar-events", "calendar", "Calendar"],
  ["study-sessions", "studySessions", "Study sessions"],
  ["productivity", "productivity", "Focus"],
];

type PageEntry = { view: string; label: string; note: string; group: string };

/**
 * Every page by name, from the same lists the contents and tabs use, so a
 * page can be found by its name, its description, its group or its tab.
 */
const PAGES: PageEntry[] = (() => {
  const seen = new Map<string, PageEntry>();
  for (const item of allContentsItems)
    if (!seen.has(item.view)) seen.set(item.view, { view: item.view, label: item.label, note: item.note, group: item.groupLabel });
  for (const page of mergedPages)
    for (const tab of page.tabs) {
      const existing = seen.get(tab.view);
      if (existing) existing.note = `${existing.note} · ${page.label}`;
      else seen.set(tab.view, { view: tab.view, label: tab.label, note: page.note, group: page.label });
    }
  for (const item of utilityItems)
    if (!seen.has(item.view)) seen.set(item.view, { view: item.view, label: item.label, note: item.note, group: "Utilities" });
  return Array.from(seen.values());
})();

/** Pages whose name, note or group contains every word typed; name matches first. */
export function matchPages(query: string, pages: PageEntry[] = PAGES): PageEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return pages
    .map(page => {
      const name = page.label.toLowerCase();
      const all = `${name} ${page.note.toLowerCase()} ${page.group.toLowerCase()}`;
      if (!words.every(w => all.includes(w))) return null;
      const score = name.startsWith(words[0]) ? 0 : words.every(w => name.includes(w)) ? 1 : 2;
      return { page, score };
    })
    .filter((x): x is { page: PageEntry; score: number } => x !== null)
    .sort((a, b) => a.score - b.score || a.page.label.localeCompare(b.page.label))
    .map(x => x.page);
}

/** Every object inside a page's saved arrays, as a search document. */
function pageDocs(ownerKey: string): SearchDoc[] {
  const out: SearchDoc[] = [];
  for (const [scope, view, label] of PAGE_SCOPES) {
    let payload: unknown;
    try {
      const raw = window.localStorage.getItem(`glory-personal-tracker:${scope}:${ownerKey}`);
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      continue;
    }
    if (!payload || typeof payload !== "object") continue;
    for (const value of Object.values(payload as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      value.forEach((item, index) => {
        if (!item || typeof item !== "object") return;
        const body = item as Record<string, unknown>;
        const text = Object.values(body)
          .flatMap(v => (typeof v === "string" ? [v] : v && typeof v === "object" && !Array.isArray(v) ? Object.values(v).filter(x => typeof x === "string") : []))
          .join(" ");
        if (!text.trim()) return;
        out.push({
          id: `${scope}:${String(body.id ?? index)}`,
          scope: label,
          title: titleOf(body, label),
          body: text,
          day: typeof body.date === "string" ? body.date.slice(0, 10) : undefined,
          target: view,
        });
      });
    }
  }
  return out;
}

/** Pulls something human-readable out of a record whose shape varies by page. */
function titleOf(body: Record<string, unknown>, scope: string): string {
  for (const key of [
    "title",
    "name",
    "person",
    "role",
    "topic",
    "taskLabel",
    "value",
    "description",
    "label",
    "note",
    "notes",
  ]) {
    const value = body[key];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 90);
  }
  // Reflections carry a period and free-text fields, but no title.
  if (body.period === "weekly" || body.period === "monthly")
    return `${body.period === "weekly" ? "Weekly" : "Monthly"} reflection`;
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === "number") return `${value} ${key}`;
  }
  return scope;
}

export function SearchPalette({
  onOpenPage,
}: {
  onOpenPage?: (view: string) => void;
}) {
  const journal = useRecordStore();
  const auth = useAuth();
  const ownerKey = String(auth.user?.id ?? "guest");
  const [open, setOpen] = useState(false);
  // Without a handler from the caller, results turn to their page directly.
  const goTo = onOpenPage ?? openView;
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SEARCH_EVENT, show);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, show);
  }, []);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const combo =
        (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (combo) {
        event.preventDefault();
        setOpen(current => !current);
      }
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Focus only once it is actually open, so the shortcut does not steal the
  // caret from whatever the user was typing into.
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else setQuery("");
  }, [open]);

  const docs = useMemo<SearchDoc[]>(() => {
    const records = Object.values(journal.store.records).filter(
      record => !record.deletedAt
    );
    const fromRecords: SearchDoc[] = records.map(record => ({
      id: record.id,
      scope: record.scope,
      title: titleOf(record.body, record.scope),
      body: Object.values(record.body)
        .filter(value => typeof value === "string")
        .join(" "),
      day: journal.dayOf(record),
      target: viewForScope(record.scope),
    }));
    // Page data is read fresh each time the palette opens.
    return open ? fromRecords.concat(pageDocs(ownerKey)) : fromRecords;
  }, [journal, open, ownerKey]);

  const groups = useMemo(
    () => (query.trim() ? groupHits(search(query, docs, { limit: 20 })) : []),
    [docs, query]
  );
  const pages = useMemo(() => matchPages(query).slice(0, 6), [query]);
  const recent = useMemo(
    () => (open ? readRecentViews().map(v => PAGES.find(p => p.view === v)).filter((p): p is PageEntry => Boolean(p)) : []),
    [open]
  );
  const listRef = useRef<HTMLDivElement>(null);

  if (!open) return null;

  const total = groups.reduce((sum, group) => sum + group.hits.length, 0);
  const typed = query.trim();
  const close = () => setOpen(false);
  const actions: Array<{ key: string; label: string; run: () => void }> = typed
    ? [
        { key: "task", label: `Add “${typed}” as a task for today`, run: () => { addTodayTask(journal, typed); toast(`${typed} added to Today`, { action: { label: "Open Tasks", onClick: () => goTo("tasks") } }); } },
        { key: "event", label: `Add “${typed}” to the calendar`, run: () => requestNewEvent({ title: typed }) },
      ]
    : [
        { key: "event", label: "New calendar event", run: () => requestNewEvent() },
        { key: "calendar", label: "Open the calendar", run: () => goTo("calendar") },
        { key: "water", label: "Log 250 ml of water", run: () => { logWater(journal, 250); toast("250 ml of water logged"); } },
      ];

  /** Arrow keys move between every result button; Enter on the field opens the first. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = index === -1 ? (step === 1 ? 0 : buttons.length - 1) : index + step;
      if (next < 0) inputRef.current?.focus();
      else buttons[Math.min(next, buttons.length - 1)].focus();
    } else if (event.key === "Enter" && document.activeElement === inputRef.current) {
      event.preventDefault();
      buttons[0].click();
    }
  };

  const pageButton = (page: PageEntry) => (
    <li key={page.view}>
      <button type="button" onClick={() => { goTo(page.view); close(); }}>
        <span>{page.label}</span>
        <small>{page.group}</small>
      </button>
    </li>
  );

  return (
    <div
      className="search-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Search your journal"
      onClick={event => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div className="search-palette" onKeyDown={onKeyDown}>
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Search pages, entries and actions…"
          aria-label="Search pages, entries and actions"
          onChange={event => setQuery(event.target.value)}
        />

        <div className="search-results" ref={listRef}>
          {typed && pages.length > 0 ? (
            <section>
              <h3>Pages</h3>
              <ul>{pages.map(pageButton)}</ul>
            </section>
          ) : null}
          {!typed && recent.length > 0 ? (
            <section>
              <h3>Recent</h3>
              <ul>{recent.map(pageButton)}</ul>
            </section>
          ) : null}
          {groups.map(group => (
            <section key={group.scope}>
              <h3>{group.scope}</h3>
              <ul>
                {group.hits.map(hit => (
                  <li key={hit.id}>
                    <button
                      type="button"
                      onClick={() => {
                        goTo(hit.target ?? viewForScope(hit.scope));
                        setOpen(false);
                      }}
                    >
                      <span>
                        {/* Rendered as parts, so a title can never inject markup. */}
                        {highlight(hit.title, hit.matches).map(
                          (part, index) =>
                            part.matched ? (
                              <mark key={index}>{part.text}</mark>
                            ) : (
                              <span key={index}>{part.text}</span>
                            )
                        )}
                      </span>
                      {hit.day ? <small>{hit.day}</small> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section>
            <h3>Actions</h3>
            <ul>
              {actions.map(action => (
                <li key={action.key}>
                  <button type="button" onClick={() => { action.run(); close(); }}>
                    <span>{action.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <p className="search-hint" aria-live="polite">
          {typed
            ? total === 0 && pages.length === 0
              ? `No pages or entries match “${query}”.`
              : `${pages.length} page${pages.length === 1 ? "" : "s"} · ${total} entr${total === 1 ? "y" : "ies"} · ↑↓ to move, Enter to open`
            : "Type to search every page and entry. Nothing leaves this device. Ctrl K opens this anywhere."}
        </p>
      </div>
    </div>
  );
}
