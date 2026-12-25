// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { NotebookPen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/_core/hooks/useAuth";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { reflectionCarryForward, saveReflectionEntry, type ReflectionEntry } from "../../lib/journalState";
import { JournalActions } from "./shared";
import { ReflectionExtras } from "./ReflectionExtras";


export function ReflectionPage({
  onContents,
  onCover,
  onRecordReflection,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecordReflection: (label: string) => void;
}) {
  type ReflectionPeriod = "weekly" | "monthly";
  type ReflectionDrafts = Record<
    ReflectionPeriod,
    { fields: Record<string, string>; savedAt: string | null }
  >;
  const emptyDrafts: ReflectionDrafts = {
    weekly: { fields: {}, savedAt: null },
    monthly: { fields: {}, savedAt: null },
  };
  const [period, setPeriod] = useState<ReflectionPeriod>("weekly");
  const [isWriting, setIsWriting] = useState(false);
  // One draft per rhythm, kept in the persisted scope. Switching tabs or
  // leaving the page must never be how a half-written reflection is lost.
  const [drafts, setDrafts] = useState<ReflectionDrafts>(emptyDrafts);
  const draft = drafts[period].fields;
  const draftSavedAt = drafts[period].savedAt;
  const [entries, setEntries] = useState<ReflectionEntry[]>([]);
  const [customPrompts, setCustomPrompts] = useState<
    Record<
      ReflectionPeriod,
      Array<{ key: string; title: string; prompt: string }>
    >
  >({ weekly: [], monthly: [] });
  const [promptDraft, setPromptDraft] = useState("");
  const [archiveQuery, setArchiveQuery] = useState("");
  const [selectedArchive, setSelectedArchive] =
    useState<ReflectionEntry | null>(null);
  const [lastSaved, setLastSaved] = useState<ReflectionEntry | null>(null);
  const auth = useAuth();
  useMongoJournalScope({
    scope: "reflections",
    payload: { entries, customPrompts, drafts },
    hydrate: payload => {
      if (Array.isArray(payload.entries))
        setEntries(payload.entries as ReflectionEntry[]);
      if (payload.customPrompts && typeof payload.customPrompts === "object")
        setCustomPrompts(payload.customPrompts as typeof customPrompts);
      if (payload.drafts && typeof payload.drafts === "object") {
        const stored = payload.drafts as Partial<ReflectionDrafts>;
        setDrafts({
          weekly: stored.weekly ?? emptyDrafts.weekly,
          monthly: stored.monthly ?? emptyDrafts.monthly,
        });
      }
    },
  });
  function setDraftField(key: string, value: string) {
    setDrafts(current => ({
      ...current,
      [period]: {
        fields: { ...current[period].fields, [key]: value },
        savedAt: new Date().toISOString(),
      },
    }));
  }
  function clearDraft(target: ReflectionPeriod) {
    setDrafts(current => ({ ...current, [target]: emptyDrafts[target] }));
  }
  const baseFields =
    period === "weekly"
      ? [
          {
            key: "highlights",
            title: "Highlights",
            prompt: "What moments felt meaningful or worth celebrating?",
          },
          {
            key: "challenges",
            title: "Challenges",
            prompt: "What felt difficult, and what support would help?",
          },
          {
            key: "notes",
            title: "Notes",
            prompt: "What did you notice about your energy, rhythm, or needs?",
          },
          {
            key: "intentions",
            title: "Next-week intentions",
            prompt: "What is one gentle intention for the week ahead?",
          },
        ]
      : [
          {
            key: "progress",
            title: "Progress summary",
            prompt: "What moved forward this month?",
          },
          {
            key: "highlights",
            title: "Highlights",
            prompt: "What are you proud of or glad you experienced?",
          },
          {
            key: "lessons",
            title: "Lessons",
            prompt: "What did the month teach you?",
          },
          {
            key: "gratitude",
            title: "Gratitude",
            prompt: "What are you grateful for right now?",
          },
          {
            key: "intentions",
            title: "Next-month intentions",
            prompt: "What intention will guide the month ahead?",
          },
        ];
  const fieldSet = [...baseFields, ...customPrompts[period]];
  const hasDraft = Object.values(draft).some(value => value.trim());
  const otherPeriod: ReflectionPeriod =
    period === "weekly" ? "monthly" : "weekly";
  const otherHasDraft = Object.values(drafts[otherPeriod].fields).some(value =>
    value.trim()
  );
  const draftWordCount = Object.values(draft)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
  const carryForward = reflectionCarryForward(entries);
  const archiveEntries = entries.filter(entry =>
    `${entry.period} ${entry.date} ${Object.values(entry.fields).join(" ")}`
      .toLowerCase()
      .includes(archiveQuery.toLowerCase())
  );
  // Titles for every prompt key that has ever existed, so the archive can
  // show "Your prompt: …" rather than "custom-1726…: …".
  const promptTitles = new Map<string, string>();
  for (const field of [...baseFields, ...customPrompts.weekly, ...customPrompts.monthly]) {
    promptTitles.set(field.key, field.title);
  }
  for (const [key, title] of [
    ["progress", "Progress summary"],
    ["lessons", "Lessons"],
    ["gratitude", "Gratitude"],
    ["highlights", "Highlights"],
    ["challenges", "Challenges"],
    ["notes", "Notes"],
    ["intentions", "Intentions"],
  ]) {
    if (!promptTitles.has(key)) promptTitles.set(key, title);
  }
  function saveReflection() {
    if (!hasDraft) return;
    const saved = {
      period,
      date: sleepDateInputValue(new Date()),
      fields: Object.fromEntries(
        Object.entries(draft).filter(([, value]) => value.trim())
      ),
    };
    setEntries(current => saveReflectionEntry(current, saved));
    setLastSaved(saved);
    onRecordReflection(
      `${period === "weekly" ? "Weekly" : "Monthly"} reflection saved`
    );
    clearDraft(period);
    setIsWriting(false);
  }
  function switchPeriod(next: ReflectionPeriod) {
    setPeriod(next);
    setIsWriting(false);
    setLastSaved(null);
  }
  function formatSavedAt(iso: string) {
    const at = new Date(iso);
    const sameDay = at.toDateString() === new Date().toDateString();
    return sameDay
      ? at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : at.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  function addPrompt() {
    const prompt = promptDraft.trim();
    if (!prompt) return;
    setCustomPrompts(current => ({
      ...current,
      [period]: [
        ...current[period],
        { key: `custom-${Date.now()}`, title: "Your prompt", prompt },
      ],
    }));
    setPromptDraft("");
  }
  return (
    <section
      className="journal-spread reflection-spread glass-scope"
      aria-label="Weekly and monthly reflections"
    >
      <div className="spread-page reflection-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <div className="reflection-editorial-copy" aria-hidden="true">
          <p className="reflection-kicker glass-panel-fit glass-panel-fit-kicker">
            Mind · reflections
          </p>
          <div
            id="reflection-title"
            className="reflection-title"
            role="heading"
            aria-level={2}
          >
            <span>Pause.</span>
            <em>Begin again.</em>
          </div>
          <p className="reflection-summary">
            A weekly and monthly place to notice what moved you, what helped,
            and what you want next.
          </p>
          <div className="reflection-history-count">
            <span>{entries.length} saved entries</span>
            <b>{period === "weekly" ? "Weekly ritual" : "Monthly reset"}</b>
          </div>
          <button
            type="button"
            className="ink-button"
            onClick={() => setIsWriting(true)}
          >
            <Plus size={15} /> Write reflection
          </button>
        </div>
      </div>
      <div className="spread-page reflection-prompts">
        <div className="reflection-tabs" role="tablist">
          <button
            className={cn(period === "weekly" && "active")}
            type="button"
            role="tab"
            aria-selected={period === "weekly"}
            onClick={() => switchPeriod("weekly")}
          >
            Weekly
            {period !== "weekly" && otherHasDraft ? (
              <small className="reflection-tab-draft">draft</small>
            ) : null}
          </button>
          <button
            className={cn(period === "monthly" && "active")}
            type="button"
            role="tab"
            aria-selected={period === "monthly"}
            onClick={() => switchPeriod("monthly")}
          >
            Monthly
            {period !== "monthly" && otherHasDraft ? (
              <small className="reflection-tab-draft">draft</small>
            ) : null}
          </button>
        </div>
        <div className="reflection-rhythm">
          <span aria-live="polite">
            {hasDraft && draftSavedAt
              ? `Draft kept on this device · ${draftWordCount} ${draftWordCount === 1 ? "word" : "words"} · last change ${formatSavedAt(draftSavedAt)}${
                  auth.isAuthenticated ? " · syncs to your account" : ""
                }`
              : isWriting
                ? "Every keystroke is kept as you go — leave whenever you like."
                : "A quiet moment, when you are ready"}
          </span>
          <b>{period === "weekly" ? "Weekly review" : "Monthly review"}</b>
        </div>
        {period === "monthly" && carryForward.length > 0 && (
          <section className="reflection-carry-forward">
            <div>
              <span>From recent weeks</span>
              <b>{carryForward.length} moments to carry forward</b>
            </div>
            {carryForward.map(item => (
              <p key={item.date}>
                <strong>{item.date}</strong>
                {item.text}
              </p>
            ))}
            {isWriting && (
              <button
                type="button"
                onClick={() =>
                  setDraftField(
                    "progress",
                    [draft.progress, ...carryForward.map(item => item.text)]
                      .filter(Boolean)
                      .join("\n")
                  )
                }
              >
                Bring into summary
              </button>
            )}
          </section>
        )}
        {fieldSet.map((field, index) => (
          <div className="prompt structured" key={field.key}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <div>
              <b>{field.title}</b>
              <p>{field.prompt}</p>
              {isWriting && (
                <textarea
                  value={draft[field.key] || ""}
                  onChange={event =>
                    setDraftField(field.key, event.target.value)
                  }
                  placeholder="Write freely…"
                  aria-label={field.title}
                  rows={Math.min(
                    18,
                    Math.max(3, (draft[field.key] || "").split("\n").length + 1)
                  )}
                />
              )}
              {!isWriting && draft[field.key]?.trim() ? (
                <small className="reflection-draft-preview">
                  Draft: {draft[field.key].trim().slice(0, 90)}
                  {draft[field.key].trim().length > 90 ? "…" : ""}
                </small>
              ) : null}
            </div>
          </div>
        ))}
        <div className="reflection-custom-prompt">
          <label>
            Your own prompt
            <input
              value={promptDraft}
              onChange={event => setPromptDraft(event.target.value)}
              placeholder="A question you want to return to"
            />
          </label>
          <button type="button" onClick={addPrompt}>
            Add prompt
          </button>
        </div>
        {isWriting ? (
          <div className="reflection-actions">
            <button type="button" onClick={() => setIsWriting(false)}>
              Close — draft stays
            </button>
            {hasDraft && (
              <button
                type="button"
                className="reflection-discard"
                onClick={() => {
                  clearDraft(period);
                  setIsWriting(false);
                  toast("Draft discarded");
                }}
              >
                Discard draft
              </button>
            )}
            <Button
              className="ink-button"
              type="button"
              onClick={saveReflection}
              disabled={!hasDraft}
            >
              Save {period} reflection
            </Button>
          </div>
        ) : (
          <button
            className="ink-button"
            type="button"
            onClick={() => {
              setIsWriting(true);
              setLastSaved(null);
            }}
          >
            <NotebookPen size={15} /> {hasDraft ? "Resume" : "Start"} {period}{" "}
            reflection
          </button>
        )}
        {lastSaved && (
          <div className="reflection-complete">
            <b>
              {lastSaved.period === "weekly" ? "Weekly" : "Monthly"} reflection
              saved
            </b>
            <span>
              {Object.values(lastSaved.fields).filter(Boolean).length} prompts
              held for later review.
            </span>
          </div>
        )}
        <ReflectionExtras
          period={period}
          entries={entries}
          customPrompts={customPrompts}
          setCustomPrompts={setCustomPrompts}
          promptTitles={promptTitles}
          today={sleepDateInputValue(new Date())}
          onOpen={entry => {
            setSelectedArchive(entry);
            document.querySelector(".reflection-archive")?.scrollIntoView({ behavior: "smooth" });
          }}
        />
        <section className="reflection-archive">
          <div>
            <span>Reflection archive</span>
            <b>{entries.length} saved</b>
          </div>
          <input
            value={archiveQuery}
            onChange={event => setArchiveQuery(event.target.value)}
            aria-label="Search your reflections"
            placeholder="Search your reflections"
          />
          {archiveEntries.length === 0 ? (
            <small>
              {entries.length
                ? "No saved reflection matches that search."
                : "Saved reflections will gather here."}
            </small>
          ) : (
            <div className="reflection-archive-list">
              {archiveEntries.map((entry, index) => (
                <button
                  type="button"
                  className={cn(selectedArchive === entry && "active")}
                  onClick={() => setSelectedArchive(entry)}
                  key={`${entry.period}-${entry.date}-${index}`}
                >
                  <b>
                    {entry.period} · {entry.date}
                  </b>
                  <small>
                    {Object.values(entry.fields).find(Boolean) || "Reflection"}
                  </small>
                </button>
              ))}
            </div>
          )}
          {selectedArchive && (
            <article className="reflection-archive-detail">
              <b>
                {selectedArchive.period} · {selectedArchive.date}
              </b>
              {Object.entries(selectedArchive.fields)
                .filter(([, value]) => value)
                .map(([key, value]) => (
                  <small key={key}>
                    <strong>{promptTitles.get(key) ?? "Your prompt"}: </strong>
                    {value}
                  </small>
                ))}
            </article>
          )}
        </section>
      </div>
    </section>
  );
}
