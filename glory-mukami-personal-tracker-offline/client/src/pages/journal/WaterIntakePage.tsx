// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { cn } from "@/lib/utils";
import { pixelsCellKey } from "../../lib/pixelsTracker";
import { waterProgress, waterRemaining } from "../../lib/waterTracker";
import { JournalActions, PixelsGrid, PixelsTrackerContext } from "./shared";
import { useExtraScope } from "../../hooks/useExtraScope";
import "../../page-additions.css";

const DRINKS = ["Water", "Tea", "Coffee", "Juice", "Other"];


export function WaterIntakePage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  const pixelStore = useContext(PixelsTrackerContext);
  const [customAmount, setCustomAmount] = useState("300");
  // Added: your own cup sizes and what you're drinking.
  const [extras, setExtras] = useExtraScope<{ cups: Array<{ name: string; ml: number }> }>("water-extras", { cups: [] });
  const [drink, setDrink] = useState("Water");
  const [cupName, setCupName] = useState("");
  const [cupMl, setCupMl] = useState("");

  /**
   * Every sip is its own record in the shared store, rather than a running
   * total in this page's state. That is what gives the page undo, an offline
   * queue and sync across devices without any of it living here — and what
   * lets Today, the timeline and the charts read the same entries.
   */
  const journal = useRecordStore();
  const waterRecords = journal.onDay("water", journal.today);

  const goal = journal.preferences.waterGoalMl;
  const setGoal = (next: number) =>
    journal.updatePreferences({ waterGoalMl: next });

  const remindersOn = journal.preferences.notifications.enabled;
  const setRemindersOn = (next: boolean) =>
    journal.updatePreferences({ notifications: { enabled: next } });

  // Derived from the records, never stored separately: a total kept alongside
  // the entries it sums is one undo away from disagreeing with them.
  const intake = waterRecords.reduce(
    (total, record) => total + (Number(record.body.amountMl) || 0),
    0
  );

  const entries = waterRecords
    .slice()
    .sort((a, b) => b.period.start.localeCompare(a.period.start))
    .map(record => ({
      id: record.id,
      amount: Number(record.body.amountMl) || 0,
      drink: typeof record.body.drink === "string" ? record.body.drink : "",
      time: new Date(record.period.start).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    }));
  const progress = waterProgress(intake, goal);
  const remaining = waterRemaining(intake, goal);
  const beyondGoal = Math.max(0, intake - goal);
  const timezone = journal.preferences.timezone;

  // A second tap inside this window is almost always a bounce, not a second
  // glass; the button shows what it just did and ignores the repeat.
  const [justAdded, setJustAdded] = useState<number | null>(null);
  const justAddedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (justAddedTimer.current) clearTimeout(justAddedTimer.current);
    },
    []
  );

  function paintWaterDay(totalMl: number) {
    const now = new Date();
    pixelStore?.set(
      "water",
      now.getMonth(),
      now.getDate(),
      totalMl >= goal ? "#32a7cf" : "#8fd4e7"
    );
  }

  function addWater(amount: number) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (justAdded !== null) return;

    const rounded = Math.round(amount);
    journal.add({
      scope: "water",
      body: drink === "Water" ? { amountMl: rounded } : { amountMl: rounded, drink },
      undoLabel: `Added ${rounded} ml`,
    });
    paintWaterDay(intake + rounded);

    setJustAdded(rounded);
    justAddedTimer.current = setTimeout(() => setJustAdded(null), 700);
  }

  function removeWater(id: string, amount: number) {
    journal.remove(id, `Removed ${amount} ml`);
    paintWaterDay(Math.max(0, intake - amount));
  }

  return (
    <section
      className="journal-spread water-spread glass-scope"
      aria-labelledby="water-title"
    >
      <div className="spread-page water-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">body · nutrition & hydration</p>
        <h2 id="water-title">
          A little more
          <br />
          <em>life in every sip.</em>
        </h2>
        <p className="page-intro">
          A gentle water log for your day. Choose a goal that feels right for
          you and adjust it whenever you need to.
        </p>
        <button
          type="button"
          className="ink-button"
          onClick={() => addWater(250)}
        >
          <Plus size={15} /> Log water
        </button>
      </div>
      <div className="spread-page water-page">
        <section className="water-progress-hero">
          <div
            className="water-orb"
            style={{ "--fill": `${progress}%` } as React.CSSProperties}
          >
            <div>
              <span>today</span>
              <b>{intake} ml</b>
              <small>
                {goal > 0 ? Math.round((intake / goal) * 100) : 0}% of goal
              </small>
            </div>
          </div>
          <div className="water-progress-copy" aria-live="polite">
            <span>Today’s water</span>
            <b>
              {intake} ml <small>of {goal} ml</small>
            </b>
            <strong>
              {remaining > 0
                ? `${remaining} ml remaining`
                : beyondGoal > 0
                  ? `Goal met · ${beyondGoal} ml beyond it`
                  : "Goal met for today"}
            </strong>
            {beyondGoal > 0 && (
              <small className="water-beyond-note">
                Going past the goal is fine — it’s a floor, not a ceiling. Keep
                logging if you like; nothing here penalises it.
              </small>
            )}
          </div>
        </section>
        <section className="water-log-panel" aria-label="Log water">
          <div className="water-actions">
            {[250, 350, 500].map(amount => (
              <button
                type="button"
                key={amount}
                onClick={() => addWater(amount)}
                disabled={justAdded !== null}
                className={cn(justAdded === amount && "is-just-added")}
                aria-label={
                  justAdded === amount
                    ? `Added ${amount} millilitres`
                    : `Add ${amount} millilitres`
                }
              >
                {justAdded === amount ? `Added ${amount} ml ✓` : `+${amount} ml`}
              </button>
            ))}
          </div>
          <div className="water-entry">
            <label>
              Custom amount
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={customAmount}
                onChange={event => setCustomAmount(event.target.value)}
                aria-label="Custom water amount in millilitres"
              />
              <span>ml</span>
            </label>
            <button
              type="button"
              disabled={justAdded !== null}
              onClick={() => {
                addWater(Number(customAmount));
                setCustomAmount("");
              }}
            >
              Add
            </button>
          </div>
          <div className="px-card" aria-label="Your cups and drinks">
            <span className="px-title">What are you drinking?</span>
            <div className="px-row" role="group" aria-label="Drink">
              {DRINKS.map(name => (
                <button type="button" key={name} className={cn("px-chip", drink === name && "is-on")} aria-pressed={drink === name} onClick={() => setDrink(name)}>{name}</button>
              ))}
            </div>
            <span className="px-title" style={{ marginTop: 12 }}>Your cups</span>
            <div className="px-row">
              {extras.cups.map((cup, index) => (
                <span key={`${cup.name}-${index}`} className="px-row" style={{ gap: 2 }}>
                  <button type="button" className="px-btn" disabled={justAdded !== null} onClick={() => addWater(cup.ml)}>+ {cup.name} · {cup.ml} ml</button>
                  <button type="button" className="px-btn is-quiet" aria-label={`Remove the ${cup.name} cup`} onClick={() => setExtras(current => ({ ...current, cups: current.cups.filter((_, i) => i !== index) }))}>×</button>
                </span>
              ))}
              {extras.cups.length === 0 ? <small>Save the mug or bottle you use most.</small> : null}
            </div>
            <form className="px-row" style={{ marginTop: 10 }} onSubmit={event => {
              event.preventDefault();
              const ml = Math.round(Number(cupMl));
              if (!cupName.trim() || !(ml > 0)) return;
              setExtras(current => ({ ...current, cups: [...current.cups, { name: cupName.trim(), ml }] }));
              setCupName(""); setCupMl("");
            }}>
              <input aria-label="Cup name" placeholder="e.g. Big bottle" value={cupName} onChange={e => setCupName(e.target.value)} />
              <input aria-label="Cup size in millilitres" type="number" min="1" placeholder="ml" style={{ width: 90 }} value={cupMl} onChange={e => setCupMl(e.target.value)} />
              <button type="submit" className="px-btn">Save cup</button>
            </form>
            {entries[0] ? (
              <button type="button" className="px-btn" style={{ marginTop: 10 }} onClick={() => removeWater(entries[0].id, entries[0].amount)}>
                Undo last sip ({entries[0].amount} ml at {entries[0].time})
              </button>
            ) : null}
          </div>
          <small className="water-undo-hint">
            Every entry can be undone from the message that appears after
            you add it, or removed from today’s list below.
          </small>
        </section>
        <section className="water-setup">
          <div className="water-goal-control">
            <label>
              Daily goal <b>{goal} ml</b>
              <input
                type="range"
                min="1200"
                max="3500"
                step="100"
                value={goal}
                onChange={event => setGoal(Number(event.target.value))}
              />
            </label>
          </div>
          <label className="hydration-reminder">
            <input
              type="checkbox"
              checked={remindersOn}
              onChange={event => setRemindersOn(event.target.checked)}
            />
            <span>
              <b>Gentle reminders</b>
              <small>
                {remindersOn
                  ? "Preference on · every 2 hours"
                  : "Preference off for today"}
              </small>
            </span>
          </label>
        </section>
        <section className="water-pattern">
          <div>
            <span>Year in hydration</span>
            <b>Long-term consistency</b>
          </div>
          <PixelsGrid tracker="water" />
        </section>
        <div className="water-history">
          <div>
            <span>Today’s sips</span>
            <b>{entries.length} logged</b>
            <button
              type="button"
              onClick={() => {
                // Each sip is removed as its own record, so every one of
                // them stays individually undoable rather than vanishing
                // together with no way back.
                for (const entry of entries) {
                  journal.remove(entry.id, `Removed ${entry.amount} ml`);
                }
                // The grid has no "clear" — tapping a cell with its own
                // colour toggles it off, so do exactly that.
                const now = new Date();
                const key = pixelsCellKey(now.getMonth(), now.getDate());
                const painted = pixelStore?.records.water?.[key];
                if (painted)
                  pixelStore?.update(
                    "water",
                    now.getMonth(),
                    now.getDate(),
                    painted
                  );
              }}
            >
              Clear today
            </button>
          </div>
          <small className="water-rollover-note">
            “Today” resets at midnight in {timezone}. Earlier days stay in the
            year grid above.
          </small>
          {entries.length === 0 ? (
            <small>No water logged yet today.</small>
          ) : (
            entries.map(entry => (
              <article key={entry.id}>
                <i />
                <span>{entry.time}</span>
                <b>+{entry.amount} ml{entry.drink ? ` · ${entry.drink}` : ""}</b>
                <button
                  type="button"
                  onClick={() => removeWater(entry.id, entry.amount)}
                  aria-label={`Remove ${entry.amount} ml at ${entry.time}`}
                >
                  Remove
                </button>
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
