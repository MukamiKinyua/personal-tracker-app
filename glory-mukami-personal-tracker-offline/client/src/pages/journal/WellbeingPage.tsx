// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useContext, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { moodContextOptions, moodPatternSummary, toggleMoodContext, type MoodEntry } from "../../lib/moodTracker";
import { MoodSleepWeek, moodPrompt } from "./WellbeingExtras";
import { type InsightActivity, JournalActions, PixelsGrid, PixelsTrackerContext, pixelsProfiles, useSeeMore } from "./shared";


export function WellbeingPage({
  onContents,
  onCover,
  onRecord,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecord: (activity: Omit<InsightActivity, "id" | "createdAt">) => void;
}) {
  const pixelStore = useContext(PixelsTrackerContext);
  const [mood, setMood] = useState("Steady");
  const [energy, setEnergy] = useState(3);
  const [note, setNote] = useState("");
  const [contexts, setContexts] = useState<string[]>([]);
  const [entries, setEntries] = useState<MoodEntry[]>([]);
  const [lastEntries, setLastEntries] = useState<MoodEntry[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  useMongoJournalScope({
    scope: "wellbeing",
    payload: { entries },
    hydrate: payload => {
      if (Array.isArray(payload.entries))
        setEntries(payload.entries as MoodEntry[]);
    },
  });
  const moods = pixelsProfiles.mood.statuses.map(status => status.label);
  const energyWords: Record<number, string> = {
    1: "Running on empty",
    2: "Low",
    3: "Enough",
    4: "Good",
    5: "Full",
  };
  const pattern = moodPatternSummary(entries);
  const firstMoodRef = useRef<HTMLButtonElement>(null);
  // Latest entry for each calendar day, so the year grid can show what a
  // cell actually holds instead of only its colour.
  const entryByDate = new Map<string, MoodEntry>();
  for (const entry of entries) {
    if (!entryByDate.has(entry.date)) entryByDate.set(entry.date, entry);
  }
  function describeMoodDay(monthIndex: number, day: number) {
    const key = `${new Date().getFullYear()}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const entry = entryByDate.get(key);
    if (!entry) return undefined;
    return [
      `${entry.mood}, energy ${entry.energy}/5 (${energyWords[entry.energy] ?? ""})`,
      entry.contexts.length ? entry.contexts.join(", ") : null,
      entry.note ? `“${entry.note}”` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function clearForm() {
    setMood("Steady");
    setEnergy(3);
    setNote("");
    setContexts([]);
    setEditingId(null);
  }
  function saveCheckIn() {
    const savedNote = note.trim();
    const entry: MoodEntry = {
      id: editingId || `${Date.now()}-${mood}`,
      date: sleepDateInputValue(new Date()),
      mood,
      energy,
      note: savedNote,
      contexts,
    };
    setLastEntries(entries);
    setEntries(current =>
      editingId
        ? current.map(item => (item.id === editingId ? entry : item))
        : [entry, ...current]
    );
    onRecord({ module: "Wellbeing", amount: 1, label: `${mood} check-in` });
    clearForm();
    const monthIndex = new Date().getMonth();
    const day = new Date().getDate();
    const color = pixelsProfiles.mood.statuses.find(
      status => status.label === mood
    )?.color;
    if (color) pixelStore?.set("mood", monthIndex, day, color);
    toast(editingId ? "Check-in updated" : `${mood} check-in saved`);
  }
  function editEntry(entry: MoodEntry) {
    setMood(entry.mood);
    setEnergy(entry.energy);
    setNote(entry.note);
    setContexts(entry.contexts);
    setEditingId(entry.id);
  }
  const entryList = useSeeMore(entries);
  return (
    <section
      className="journal-spread wellbeing-spread glass-scope"
      aria-labelledby="wellbeing-title"
    >
      <div className="spread-page wellbeing-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <div className="editorial-contrast-panel">
          <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">mind · wellbeing</p>
          <h2 id="wellbeing-title">
            Meet yourself
            <br />
            <em>where you are.</em>
          </h2>
          <p className="page-intro">
            A calm daily check-in for noticing your emotional weather, energy,
            and what could care for you next.
          </p>
          <button
            type="button"
            className="ink-button"
            onClick={() => {
              setEditingId(null);
              firstMoodRef.current?.focus();
            }}
          >
            <Plus size={15} /> Begin check-in
          </button>
        </div>
      </div>
      <div className="spread-page wellbeing-page">
        <section className="mood-checkin">
          <div className="mood-checkin-heading">
            <div>
              <span>Today’s check-in</span>
              <b>
                {editingId ? "Editing a saved check-in" : "Private and local"}
              </b>
            </div>
            <small>Choose what fits. Leave the rest blank.</small>
          </div>
          <div className="wellbeing-section">
            <span id="mood-word-label">
              Which word is closest? <small>No right answer</small>
            </span>
            <div
              className="mood-pills"
              role="radiogroup"
              aria-labelledby="mood-word-label"
            >
              {moods.map((item, index) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={mood === item}
                  ref={index === 0 ? firstMoodRef : undefined}
                  className={cn(mood === item && "active")}
                  onClick={() => setMood(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="wellbeing-section">
            <span id="energy-label">
              Energy today · {energy}/5 · {energyWords[energy]}
            </span>
            <div
              className="energy-scale"
              role="radiogroup"
              aria-labelledby="energy-label"
            >
              {[1, 2, 3, 4, 5].map(value => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={energy === value}
                  className={cn(value <= energy && "active")}
                  onClick={() => setEnergy(value)}
                  aria-label={`${value} out of 5, ${energyWords[value]}`}
                  title={energyWords[value]}
                >
                  ✦
                </button>
              ))}
            </div>
            <div className="energy-anchors" aria-hidden="true">
              <small>1 · {energyWords[1]}</small>
              <small>5 · {energyWords[5]}</small>
            </div>
          </div>
          <div className="mood-context">
            <span>
              What may have shaped today? <small>Optional</small>
            </span>
            <div>
              {moodContextOptions.map(context => (
                <button
                  type="button"
                  key={context}
                  className={cn(contexts.includes(context) && "active")}
                  onClick={() =>
                    setContexts(current => toggleMoodContext(current, context))
                  }
                >
                  {context}
                </button>
              ))}
            </div>
          </div>
          <label className="wellbeing-note">
            A small note
            <textarea
              value={note}
              onChange={event => setNote(event.target.value)}
              placeholder={moodPrompt(mood)}
            />
          </label>
          <div className="tracker-action-row">
            <Button type="button" className="ink-button" onClick={saveCheckIn}>
              {editingId ? "Update check-in" : "Save check-in"}
            </Button>
            {editingId ? (
              <button type="button" className="local-undo" onClick={clearForm}>
                Cancel edit
              </button>
            ) : lastEntries ? (
              <button
                type="button"
                className="local-undo"
                onClick={() => {
                  setEntries(lastEntries);
                  setLastEntries(null);
                }}
              >
                Undo last
              </button>
            ) : null}
          </div>
        </section>
        <MoodSleepWeek entries={entries} />
        <section className="mood-pattern">
          <div>
            <span>Recent pattern</span>
            <b>Last {pattern?.count || 0} check-ins</b>
          </div>
          {pattern ? (
            <p>
              <strong>{pattern.commonMood}</strong> was the word you chose most
              often. Energy averaged{" "}
              <strong>{pattern.averageEnergy.toFixed(1)}/5</strong>. That’s a
              count, not a verdict.
            </p>
          ) : (
            <p>Save a few check-ins to see a simple count of your words here.</p>
          )}
        </section>
        <section className="mood-year">
          <div>
            <span>Year in check-ins</span>
            <b>Hover or focus a day to read its entry</b>
          </div>
          <PixelsGrid tracker="mood" describeDay={describeMoodDay} />
        </section>
        <section className="wellbeing-history">
          <div>
            <span>Recent check-ins</span>
            <b>{entries.length} saved</b>
          </div>
          {entries.length === 0 ? (
            <small>Your private check-ins will appear here.</small>
          ) : (
            entryList.visible.map(entry => (
              <article key={entry.id}>
                <div>
                  <b>
                    {entry.date} · {entry.mood} · energy {entry.energy}/5
                    {energyWords[entry.energy]
                      ? ` (${energyWords[entry.energy].toLowerCase()})`
                      : ""}
                  </b>
                  <small>
                    {entry.contexts.length
                      ? `${entry.contexts.join(" · ")}${entry.note ? " · " : ""}`
                      : ""}
                    {entry.note || "Quiet check-in"}
                  </small>
                </div>
                <div>
                  <button type="button" onClick={() => editEntry(entry)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLastEntries(entries);
                      setEntries(current =>
                        current.filter(item => item.id !== entry.id)
                      );
                      toast("Check-in removed — Undo last brings it back");
                    }}
                    aria-label={`Remove check-in from ${entry.date}`}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))
          )}
          {entryList.control}
        </section>
      </div>
    </section>
  );
}
