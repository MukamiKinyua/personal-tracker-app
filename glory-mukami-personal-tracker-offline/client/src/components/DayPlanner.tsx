/**
 * The day, hour by hour.
 *
 * Not a calendar: no invitations, no attendees, no sync with anyone else's
 * diary. Just the hours you have and what you meant to do with them, which is
 * the gap between a goal and actually getting to it.
 *
 * The one hard rule is that blocks may not overlap. A plan that quietly
 * double-books an hour is worse than no plan, because it looks feasible when
 * it is not — so a clash is refused and says what it collided with.
 *
 * Shown as one timeline, in time order: every block appears once, with its
 * start and end beside it, and the open time between blocks appears as its
 * own "Free" row that can be planned in one tap. (The earlier hour grid drew
 * a block again on each hour it covered, which read as duplicates.)
 */

import { useRecordStore } from "@/contexts/RecordStoreContext";
import {
  addBlock,
  blockMinutes,
  blocksForDay,
  emptyPlanMessage,
  freeSlots,
  overcommittedNote,
  planSummary,
  toMinutes,
  toTime,
  type PlanBlock,
} from "@/lib/core/dayPlanner";
import { useEffect, useRef, useState } from "react";

type Slot = { start: string; end: string; minutes: number };
type TimelineItem =
  | { kind: "block"; at: number; block: PlanBlock }
  | { kind: "free"; at: number; slot: Slot };

function formatLength(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function minutesNow() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

export function DayPlanner() {
  const journal = useRecordStore();

  const [title, setTitle] = useState("");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("10:00");
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(minutesNow);
  const titleRef = useRef<HTMLInputElement>(null);

  // Keeps "now" and "past" honest while the page stays open.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(minutesNow()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const blocks: PlanBlock[] = journal.inScope("plan").map(record => ({
    id: record.id,
    day: journal.dayOf(record),
    start: String(record.body.start ?? "09:00"),
    end: String(record.body.end ?? "10:00"),
    title: String(record.body.title ?? ""),
    done: Boolean(record.body.done),
  }));

  const today = blocksForDay(blocks, journal.today);
  const free = freeSlots({ blocks, day: journal.today });
  const summary = planSummary({ blocks, day: journal.today });
  const crowded = overcommittedNote(summary);

  const timeline: TimelineItem[] = [
    ...today.map(block => ({ kind: "block" as const, at: toMinutes(block.start), block })),
    ...free.map(slot => ({ kind: "free" as const, at: toMinutes(slot.start), slot })),
  ].sort((a, b) => a.at - b.at);

  function add() {
    const trimmed = title.trim();
    if (!trimmed) {
      titleRef.current?.focus();
      return;
    }

    const candidate: PlanBlock = {
      id: "pending",
      day: journal.today,
      start,
      end,
      title: trimmed,
    };

    // Checked before anything is written, so a refusal costs nothing and can
    // name what it clashed with.
    const result = addBlock(today, candidate);
    if (!result.ok) {
      setError(result.reason);
      return;
    }

    journal.add({
      scope: "plan",
      body: { title: trimmed, start, end, done: false },
      undoLabel: `Planned ${trimmed}`,
    });

    setTitle("");
    setError(undefined);
  }

  /** Fills the form with a free slot (up to an hour of it) and moves focus there. */
  function planSlot(slot: Slot) {
    const from = toMinutes(slot.start);
    setStart(slot.start);
    setEnd(toTime(Math.min(from + 60, toMinutes(slot.end))));
    setError(undefined);
    titleRef.current?.focus();
    titleRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="day-planner day-timeline">
      <div className="planner-heading">
        <b>Today, hour by hour</b>
        <small>
          {summary.blocks === 0
            ? emptyPlanMessage()
            : `${formatLength(summary.plannedMinutes)} planned · ${formatLength(summary.freeMinutes)} free`}
        </small>
      </div>

      <div className="planner-add">
        <input
          ref={titleRef}
          value={title}
          aria-label="What this time is for"
          placeholder="What is this time for?"
          onChange={event => setTitle(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter") add();
          }}
        />
        <input
          type="time"
          value={start}
          onChange={event => setStart(event.target.value)}
          aria-label="Starts"
        />
        <input
          type="time"
          value={end}
          onChange={event => setEnd(event.target.value)}
          aria-label="Ends"
        />
        <button type="button" onClick={add}>
          Add
        </button>
      </div>

      {error ? (
        <p className="planner-error" role="alert">
          {error}
        </p>
      ) : null}

      {summary.blocks === 0 ? null : (
        <ol className="timeline" aria-label="Today in time order">
          {timeline.map(item => {
            if (item.kind === "free") {
              const { slot } = item;
              const from = toMinutes(slot.start);
              const to = toMinutes(slot.end);
              const isNow = now >= from && now < to;
              const isPast = to <= now;
              return (
                <li
                  key={`free-${slot.start}`}
                  className={["timeline-item", "is-free", isNow && "is-now", isPast && "is-past"]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <span className="timeline-time">
                    <b>{slot.start}</b>
                    <small>{slot.end}</small>
                  </span>
                  <div className="timeline-card">
                    <div className="timeline-copy">
                      <b>{isNow ? "Free now" : "Free"}</b>
                      <small>{formatLength(slot.minutes)} open</small>
                    </div>
                    {isPast ? null : (
                      <div className="timeline-actions">
                        <button type="button" onClick={() => planSlot(slot)}>
                          Plan this
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            }
            const { block } = item;
            const from = toMinutes(block.start);
            const to = toMinutes(block.end);
            const isNow = now >= from && now < to;
            const isPast = to <= now;
            return (
              <li
                key={block.id}
                className={[
                  "timeline-item",
                  "is-block",
                  block.done && "is-done",
                  isNow && "is-now",
                  isPast && !block.done && "is-past",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span className="timeline-time">
                  <b>{block.start}</b>
                  <small>{block.end}</small>
                </span>
                <div className="timeline-card">
                  <div className="timeline-copy">
                    <b>{block.title}</b>
                    <small>
                      {formatLength(blockMinutes(block))}
                      {block.done ? " · done" : isNow ? " · happening now" : ""}
                    </small>
                  </div>
                  <div className="timeline-actions">
                    <button
                      type="button"
                      className="timeline-done"
                      aria-pressed={Boolean(block.done)}
                      onClick={() =>
                        journal.edit(
                          block.id,
                          { ...block, done: !block.done },
                          block.done ? "Reopened" : "Done"
                        )
                      }
                    >
                      {block.done ? "Reopen" : "Done"}
                    </button>
                    <button
                      type="button"
                      className="timeline-remove"
                      onClick={() => journal.remove(block.id, `Removed ${block.title}`)}
                      aria-label={`Remove ${block.title}`}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {crowded ? <p className="planner-note">{crowded}</p> : null}
    </div>
  );
}
