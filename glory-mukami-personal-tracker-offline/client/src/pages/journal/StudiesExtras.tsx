// Additions to Studies: a grade planner, a term calendar, flashcards, and
// quick picks that start a study session from an assignment or exam.
// Other pages' data is read from their saved copy only, never written.
import { useMemo, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useExtraScope } from "../../hooks/useExtraScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";

function useSavedScope<T>(scope: string): T | null {
  const auth = useAuth();
  const key = `glory-personal-tracker:${scope}:${auth.user?.id ?? "guest"}`;
  // Re-read on each render so a change made on a sibling tab shows straight away.
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

type Assessment = { id: string; name: string; weight: number; score: number | null };
type Course = {
  id: string;
  title: string;
  code: string;
  target: string;
  termEnd: string;
  archived: boolean;
  assessments: Assessment[];
  milestones: Array<{ id: string; label: string; due: string; done: boolean }>;
};
type Assignment = { id: string; title: string; subject: string; due: string; completed: boolean };
type Exam = { id: string; title: string; date: string; completed: boolean };

/* ------------------------------------------------------------ grades */

export function GradePlanner({ courses }: { courses: Course[] }) {
  const active = courses.filter(c => !c.archived && c.assessments.length);
  const [targets, setTargets] = useState<Record<string, string>>({});
  if (!active.length) return null;
  return (
    <section className="px-card" aria-label="Grade planner">
      <h3 className="px-title">Grade planner</h3>
      <p>From each course's assessments: where you stand, and what the rest needs to average to reach your target.</p>
      <ul className="px-list">
        {active.map(c => {
          const scored = c.assessments.filter(a => a.score !== null);
          const doneWeight = scored.reduce((n, a) => n + a.weight, 0);
          const totalWeight = c.assessments.reduce((n, a) => n + a.weight, 0) || 100;
          const earned = scored.reduce((n, a) => n + (a.weight * (a.score ?? 0)) / 100, 0);
          const current = doneWeight ? (earned / doneWeight) * 100 : null;
          const remaining = totalWeight - doneWeight;
          const targetText = targets[c.id] ?? (c.target.match(/\d+(\.\d+)?/)?.[0] ?? "");
          const target = Number(targetText);
          const needed = targetText && remaining > 0 ? ((target / 100) * totalWeight - earned) / remaining * 100 : null;
          return (
            <li key={c.id} className="px-stack">
              <div className="px-row">
                <b>{c.code || c.title}</b>
                <span>{current === null ? "No scores yet" : `Now ${current.toFixed(1)}% over ${doneWeight}% of the weight`}</span>
              </div>
              <div className="px-row">
                <label>
                  Target %{" "}
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    style={{ width: "5rem" }}
                    aria-label={`Target for ${c.title}`}
                    value={targetText}
                    onChange={e => setTargets(t => ({ ...t, [c.id]: e.target.value }))}
                  />
                </label>
                <span>
                  {remaining <= 0
                    ? "All assessments scored"
                    : needed === null
                      ? "Set a target"
                      : needed > 100
                        ? `Needs ${needed.toFixed(0)}% on the remaining ${remaining}% — out of reach, worth talking to your tutor`
                        : needed <= 0
                          ? "Target already secured"
                          : `Needs about ${needed.toFixed(0)}% on the remaining ${remaining}%`}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------------------------------------------------------- calendar */

export function TermCalendar({ courses }: { courses: Course[] }) {
  const assignments = useSavedScope<{ assignments?: Assignment[] }>("assignments")?.assignments ?? [];
  const exams = useSavedScope<{ exams?: Exam[] }>("exams")?.exams ?? [];
  const today = sleepDateInputValue(new Date());
  const items = [
    ...assignments.filter(a => !a.completed && a.due).map(a => ({ date: a.due.slice(0, 10), label: a.title, kind: "Assignment" })),
    ...exams.filter(e => !e.completed && e.date).map(e => ({ date: e.date.slice(0, 10), label: e.title, kind: "Exam" })),
    ...courses.filter(c => !c.archived).flatMap(c => [
      ...c.milestones.filter(m => !m.done && m.due).map(m => ({ date: m.due.slice(0, 10), label: `${c.code || c.title}: ${m.label}`, kind: "Milestone" })),
      ...(c.termEnd ? [{ date: c.termEnd.slice(0, 10), label: `${c.code || c.title} ends`, kind: "Term end" }] : []),
    ]),
  ]
    .filter(i => i.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!items.length) return null;

  const weeks = new Map<string, typeof items>();
  for (const i of items) {
    const d = new Date(`${i.date}T12:00:00`);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const k = sleepDateInputValue(d);
    weeks.set(k, [...(weeks.get(k) ?? []), i]);
  }
  return (
    <section className="px-card" aria-label="Term calendar">
      <h3 className="px-title">Term calendar</h3>
      {Array.from(weeks.entries()).slice(0, 10).map(([week, list]) => (
        <div key={week} className="px-stack">
          <span className="px-tag">Week of {new Date(`${week}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })}</span>
          <ul className="px-list">
            {list.map((i, n) => (
              <li key={n} className="px-row">
                <span>{new Date(`${i.date}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric" })}</span>
                <span>{i.label}</span>
                <small>{i.kind}</small>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/* -------------------------------------------------------- flashcards */

type Card = { id: string; deck: string; front: string; back: string; box: number; due: string };
const BOX_DAYS = [0, 1, 3, 7, 14, 30];

export function Flashcards() {
  const [store, setStore] = useExtraScope("studies-extras", { cards: [] as Card[] });
  const today = sleepDateInputValue(new Date());
  const [draft, setDraft] = useState({ deck: "", front: "", back: "" });
  const [studying, setStudying] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const decks = Array.from(new Set(store.cards.map(c => c.deck)));
  const dueIn = (deck: string) => store.cards.filter(c => c.deck === deck && c.due <= today);
  const queue = useMemo(() => (studying ? dueIn(studying) : []), [studying, store.cards]); // eslint-disable-line react-hooks/exhaustive-deps
  const card = queue[0];

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.front.trim() || !draft.back.trim()) return;
    const deck = draft.deck.trim() || "General";
    setStore(s => ({ ...s, cards: [...s.cards, { id: `${Date.now()}-card`, deck, front: draft.front.trim(), back: draft.back.trim(), box: 0, due: today }] }));
    setDraft({ deck, front: "", back: "" });
  }
  function grade(knew: boolean) {
    if (!card) return;
    const box = knew ? Math.min(card.box + 1, BOX_DAYS.length - 1) : 0;
    const d = new Date();
    d.setDate(d.getDate() + (knew ? BOX_DAYS[box] : 1));
    setStore(s => ({ ...s, cards: s.cards.map(c => (c.id === card.id ? { ...c, box, due: sleepDateInputValue(d) } : c)) }));
    setFlipped(false);
  }

  return (
    <section className="px-card" aria-label="Flashcards">
      <h3 className="px-title">Flashcards</h3>
      {studying ? (
        card ? (
          <div className="px-stack">
            <small>{studying} · {queue.length} left today</small>
            <button type="button" className="px-btn" style={{ minHeight: "6rem", whiteSpace: "normal" }} onClick={() => setFlipped(f => !f)} aria-label={flipped ? "Show question" : "Show answer"}>
              {flipped ? card.back : card.front}
            </button>
            {flipped ? (
              <div className="px-row">
                <button type="button" className="px-btn" onClick={() => grade(false)}>Again tomorrow</button>
                <button type="button" className="px-btn is-primary" onClick={() => grade(true)}>Knew it</button>
              </div>
            ) : (
              <small>Tap the card to see the answer.</small>
            )}
          </div>
        ) : (
          <p>Nothing else due in {studying} today.</p>
        )
      ) : decks.length ? (
        <ul className="px-list">
          {decks.map(d => (
            <li key={d} className="px-row">
              <span>{d} · {store.cards.filter(c => c.deck === d).length} cards</span>
              <button type="button" className="px-btn" disabled={!dueIn(d).length} onClick={() => { setStudying(d); setFlipped(false); }}>
                {dueIn(d).length ? `Study ${dueIn(d).length} due` : "None due"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Cards you know well come back less often; ones you miss come back tomorrow.</p>
      )}
      {studying && (
        <button type="button" className="px-btn is-quiet" onClick={() => setStudying(null)}>Back to decks</button>
      )}
      <form className="px-stack" onSubmit={add}>
        <input aria-label="Deck" placeholder="Deck, e.g. Biology" value={draft.deck} onChange={e => setDraft(d => ({ ...d, deck: e.target.value }))} list="flash-decks" />
        <datalist id="flash-decks">{decks.map(d => <option key={d} value={d} />)}</datalist>
        <input aria-label="Question" placeholder="Question" value={draft.front} onChange={e => setDraft(d => ({ ...d, front: e.target.value }))} />
        <input aria-label="Answer" placeholder="Answer" value={draft.back} onChange={e => setDraft(d => ({ ...d, back: e.target.value }))} />
        <button type="submit" className="px-btn is-primary">Add card</button>
      </form>
    </section>
  );
}

/* ------------------------------------------------- session quick picks */

export function SessionQuickPicks({ onPick }: { onPick: (type: "Assignment" | "Exam", name: string) => void }) {
  const assignments = useSavedScope<{ assignments?: Assignment[] }>("assignments")?.assignments ?? [];
  const exams = useSavedScope<{ exams?: Exam[] }>("exams")?.exams ?? [];
  const today = sleepDateInputValue(new Date());
  const picks = [
    ...assignments.filter(a => !a.completed).map(a => ({ type: "Assignment" as const, name: a.title, date: a.due.slice(0, 10) })),
    ...exams.filter(e => !e.completed && e.date.slice(0, 10) >= today).map(e => ({ type: "Exam" as const, name: e.title, date: e.date.slice(0, 10) })),
  ]
    .sort((a, b) => (a.date || "9").localeCompare(b.date || "9"))
    .slice(0, 6);
  if (!picks.length) return null;
  return (
    <section className="px-card" aria-label="Study for something coming up">
      <h3 className="px-title">Study for something coming up</h3>
      <div className="px-row" style={{ flexWrap: "wrap" }}>
        {picks.map(p => (
          <button key={`${p.type}-${p.name}`} type="button" className="px-chip" onClick={() => onPick(p.type, p.name)}>
            {p.type}: {p.name}
            {p.date ? ` · ${new Date(`${p.date}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })}` : ""}
          </button>
        ))}
      </div>
    </section>
  );
}
