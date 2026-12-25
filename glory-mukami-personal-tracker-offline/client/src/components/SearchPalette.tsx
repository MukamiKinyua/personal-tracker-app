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
];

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
    "description",
    "label",
    "note",
    "notes",
  ]) {
    const value = body[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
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

  if (!open) return null;

  const total = groups.reduce((sum, group) => sum + group.hits.length, 0);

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
      <div className="search-palette">
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Search your journal…"
          onChange={event => setQuery(event.target.value)}
        />

        {query.trim() === "" ? (
          <p className="search-hint">
            Type to search every chapter. Nothing leaves this device.
          </p>
        ) : total === 0 ? (
          <p className="search-hint">No entries match “{query}”.</p>
        ) : (
          <div className="search-results">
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
          </div>
        )}
      </div>
    </div>
  );
}
