// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useMemo, useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { learningPracticeSummary, mostRecentPractice } from "../../lib/learningTracker";
import { addPracticeSession, practiceProgress, practiceTotals, type PracticeMilestone } from "../../lib/journalState";
import { JournalActions, PixelsGrid } from "./shared";


import { PracticeReminders } from "./LearningExtras";
export function LearningWorkbenchPage({
  onContents,
  onCover,
  onRecordPractice,
}: {
  onContents: () => void;
  onCover: () => void;
  onRecordPractice: (minutes: number, label: string) => void;
}) {
  type PracticeEntry = {
    date: string;
    minutes: number;
    note: string;
    link?: string;
  };
  type Skill = {
    id: string;
    name: string;
    goal: string;
    level: string;
    progress: number;
    color: string;
    /** Legacy single "next action" text; kept as the smallest next step. */
    milestone: string;
    milestones?: PracticeMilestone[];
    practice: number;
    resources: string;
    notes: string;
    logs: PracticeEntry[];
  };
  const [milestoneDraft, setMilestoneDraft] = useState("");
  const [skills, setSkills] = useState<Skill[]>([]);
  const [activeSkillId, setActiveSkillId] = useState("javascript");
  const [skillFormOpen, setSkillFormOpen] = useState(false);
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  useMongoJournalScope({
    scope: "learning",
    payload: { skills, activeSkillId },
    hydrate: payload => {
      if (Array.isArray(payload.skills)) setSkills(payload.skills as Skill[]);
      if (typeof payload.activeSkillId === "string")
        setActiveSkillId(payload.activeSkillId);
    },
  });
  const [form, setForm] = useState({
    name: "",
    goal: "",
    level: "Beginner",
    milestone: "",
    resources: "",
    notes: "",
  });
  const [logDraft, setLogDraft] = useState({
    date: sleepDateInputValue(new Date()),
    minutes: "25",
    note: "",
    link: "",
  });
  const activeSkill =
    skills.find(skill => skill.id === activeSkillId) || skills[0];
  const summary = useMemo(() => learningPracticeSummary(skills), [skills]);
  const recentlyPractised = useMemo(() => mostRecentPractice(skills), [skills]);
  function resetForm() {
    setEditingSkillId(null);
    setForm({
      name: "",
      goal: "",
      level: "Beginner",
      milestone: "",
      resources: "",
      notes: "",
    });
    setSkillFormOpen(false);
  }
  function saveSkill(event: React.FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) return;
    const colour = ["#d238a4", "#1987b9", "#f1b633", "#5ca99d"][
      skills.length % 4
    ];
    if (editingSkillId)
      setSkills(current =>
        current.map(skill =>
          skill.id === editingSkillId
            ? { ...skill, ...form, name: form.name.trim() }
            : skill
        )
      );
    else {
      const id = `${Date.now()}-skill`;
      setSkills(current => [
        ...current,
        {
          id,
          ...form,
          name: form.name.trim(),
          progress: 0,
          color: colour,
          practice: 0,
          logs: [],
        },
      ]);
      setActiveSkillId(id);
    }
    resetForm();
  }
  function editSkill(skill: Skill) {
    setEditingSkillId(skill.id);
    setForm({
      name: skill.name,
      goal: skill.goal,
      level: skill.level,
      milestone: skill.milestone,
      resources: skill.resources,
      notes: skill.notes,
    });
    setSkillFormOpen(true);
  }
  function savePractice() {
    if (!activeSkill) return;
    const minutes = Math.max(1, Number(logDraft.minutes) || 0);
    const link = logDraft.link.trim();
    const entry: PracticeEntry = {
      date: logDraft.date || sleepDateInputValue(new Date()),
      minutes,
      note: logDraft.note.trim() || "Focused practice session.",
      ...(link ? { link } : {}),
    };
    setSkills(current =>
      current.map(skill =>
        skill.id === activeSkill.id ? addPracticeSession(skill, entry) : skill
      )
    );
    onRecordPractice(minutes, `${activeSkill.name} practice`);
    setLogDraft({
      date: sleepDateInputValue(new Date()),
      minutes: "25",
      note: "",
      link: "",
    });
    setLogOpen(false);
    setHistoryOpen(true);
    toast(`${minutes} min of ${activeSkill.name} logged`);
  }
  function updateProgress(value: number) {
    if (!activeSkill) return;
    setSkills(current =>
      current.map(skill =>
        skill.id === activeSkill.id ? { ...skill, progress: value } : skill
      )
    );
  }
  function updateActiveSkill(update: (skill: Skill) => Skill) {
    if (!activeSkill) return;
    setSkills(current =>
      current.map(skill => (skill.id === activeSkill.id ? update(skill) : skill))
    );
  }
  function addMilestone() {
    const label = milestoneDraft.trim();
    if (!label) return;
    updateActiveSkill(skill => ({
      ...skill,
      milestones: [
        ...(skill.milestones ?? []),
        { id: `${Date.now()}-milestone`, label, done: false },
      ],
    }));
    setMilestoneDraft("");
  }
  function toggleMilestone(id: string) {
    updateActiveSkill(skill => ({
      ...skill,
      milestones: (skill.milestones ?? []).map(item =>
        item.id === id ? { ...item, done: !item.done } : item
      ),
    }));
  }
  function removeMilestone(id: string) {
    updateActiveSkill(skill => ({
      ...skill,
      milestones: (skill.milestones ?? []).filter(item => item.id !== id),
    }));
  }
  const progress = activeSkill ? practiceProgress(activeSkill) : null;
  const totals = activeSkill ? practiceTotals(activeSkill) : null;
  return (
    <section
      className="journal-spread learning-spread glass-scope"
      aria-labelledby="learning-title"
    >
      <div className="spread-page learning-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">growth · learning something new</p>
        <h2 id="learning-title">
          Your curiosity
          <br />
          <em>has a home.</em>
        </h2>
        <p className="page-intro">
          Every skill has its own path, pace, and reason for mattering. Keep the
          next small practice clear without copying a course platform.
        </p>
        <div className="learning-intro-note">
          <Sparkles size={15} />
          <span>
            Local practice record · no lesson imports or pressure streaks
          </span>
        </div>
      </div>
      <div className="spread-page learning-workbench">
        <section className="learning-today-summary">
          <div>
            <span>Practice, factually</span>
            <b>{summary.todayMinutes} min today</b>
          </div>
          <p>
            <strong>This week:</strong> {summary.weekMinutes} minutes ·{" "}
            <strong>All local records:</strong> {summary.sessions} sessions
          </p>
          <small>
            {recentlyPractised
              ? `Most recent: ${recentlyPractised.name}`
              : "Choose a skill to begin."}
          </small>
        </section>
        <section className="learning-skill-chooser">
          <div>
            <span>Your skills</span>
            <button
              type="button"
              onClick={() => {
                resetForm();
                setSkillFormOpen(current => !current);
              }}
            >
              <Plus size={13} /> Add skill
            </button>
          </div>
          <div className="learning-skill-tabs">
            {skills.map(skill => (
              <button
                type="button"
                key={skill.id}
                className={cn(activeSkill?.id === skill.id && "active")}
                onClick={() => {
                  setActiveSkillId(skill.id);
                  setLogOpen(false);
                }}
              >
                <i style={{ background: skill.color }} aria-hidden="true" />
                <span>
                  <b>{skill.name}</b>
                  <small>
                    {practiceProgress(skill).percent}%
                    {practiceProgress(skill).source === "milestones"
                      ? " of milestones"
                      : " estimated"}{" "}
                    · {skill.level}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </section>
        {skillFormOpen ? (
          <section className="learning-skill-form">
            <div>
              <span>
                {editingSkillId ? "Edit local skill" : "Add local skill"}
              </span>
              <button type="button" onClick={resetForm}>
                Cancel
              </button>
            </div>
            <form onSubmit={saveSkill}>
              <div className="learning-form-grid">
                <label>
                  Skill
                  <input
                    required
                    value={form.name}
                    onChange={event =>
                      setForm(current => ({
                        ...current,
                        name: event.target.value,
                      }))
                    }
                    placeholder="What are you learning?"
                  />
                </label>
                <label>
                  Stage
                  <select
                    value={form.level}
                    onChange={event =>
                      setForm(current => ({
                        ...current,
                        level: event.target.value,
                      }))
                    }
                  >
                    <option>Beginner</option>
                    <option>Intermediate</option>
                    <option>Advanced</option>
                  </select>
                </label>
              </div>
              <input
                value={form.goal}
                onChange={event =>
                  setForm(current => ({ ...current, goal: event.target.value }))
                }
                placeholder="What does progress mean to you?"
              />
              <input
                value={form.milestone}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    milestone: event.target.value,
                  }))
                }
                placeholder="Smallest next practice or milestone"
              />
              <input
                value={form.resources}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    resources: event.target.value,
                  }))
                }
                placeholder="Optional resource or material"
              />
              <input
                value={form.notes}
                onChange={event =>
                  setForm(current => ({
                    ...current,
                    notes: event.target.value,
                  }))
                }
                placeholder="Optional note"
              />
              <button type="submit">
                {editingSkillId ? "Save changes" : "Add skill"}
              </button>
            </form>
          </section>
        ) : null}
        {activeSkill ? (
          <>
            <section className="learning-active-skill">
              <div className="learning-active-heading">
                <i style={{ background: activeSkill.color }}>
                  <Sparkles size={15} />
                </i>
                <div>
                  <span>Current practice</span>
                  <h3>{activeSkill.name}</h3>
                  <small>
                    {activeSkill.level} ·{" "}
                    {activeSkill.goal || "Personal learning path"}
                  </small>
                </div>
                <button type="button" onClick={() => editSkill(activeSkill)}>
                  Edit
                </button>
              </div>
              <div className="learning-next-action">
                <span>Smallest next action</span>
                <b>
                  {activeSkill.milestone || "Name one practical next action"}
                </b>
                <small>
                  {activeSkill.resources
                    ? `Material: ${activeSkill.resources}`
                    : "Add a material only if it helps."}
                </small>
              </div>
              <div className="learning-progress-control">
                <div>
                  <span>
                    {progress?.source === "milestones"
                      ? "Progress, from your milestones"
                      : "Progress, as you estimate it"}
                  </span>
                  <b>
                    {progress?.percent ?? 0}%
                    {progress?.source === "milestones"
                      ? ` · ${progress.done} of ${progress.total}`
                      : ""}
                  </b>
                </div>
                {progress?.source === "milestones" ? (
                  <div
                    className="learning-progress-bar"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={progress.total}
                    aria-valuenow={progress.done}
                    aria-valuetext={`${progress.done} of ${progress.total} milestones done, ${progress.percent}%`}
                  >
                    <i
                      style={{
                        width: `${progress.percent}%`,
                        background: activeSkill.color,
                      }}
                    />
                  </div>
                ) : (
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={activeSkill.progress}
                    onChange={event =>
                      updateProgress(Number(event.target.value))
                    }
                    style={{ accentColor: activeSkill.color }}
                    aria-label="Your progress estimate"
                    aria-valuetext={`${activeSkill.progress} percent, your own estimate`}
                  />
                )}
                <small>
                  {progress?.source === "milestones"
                    ? `${progress.percent}% is simply ${progress.done} ticked of ${progress.total} milestones you wrote. Untick or remove one and it moves back — nothing is inferred.`
                    : "A number you set by hand, not a prediction or a course score. Add milestones below and it becomes a count of them instead."}
                </small>
              </div>
              <div className="learning-milestones">
                <div>
                  <span>Milestones</span>
                  <b>
                    {(activeSkill.milestones ?? []).length
                      ? `${(activeSkill.milestones ?? []).filter(item => item.done).length} done`
                      : "None yet"}
                  </b>
                </div>
                {(activeSkill.milestones ?? []).map(item => (
                  <div className="learning-milestone-row" key={item.id}>
                    <button
                      type="button"
                      className={cn(item.done && "done")}
                      onClick={() => toggleMilestone(item.id)}
                      aria-pressed={item.done}
                    >
                      <span aria-hidden="true">{item.done ? "✓" : ""}</span>
                      {item.label}
                    </button>
                    <button
                      type="button"
                      className="learning-milestone-remove"
                      onClick={() => removeMilestone(item.id)}
                      aria-label={`Remove milestone ${item.label}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div className="learning-milestone-add">
                  <input
                    value={milestoneDraft}
                    onChange={event => setMilestoneDraft(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addMilestone();
                      }
                    }}
                    placeholder="A concrete step, e.g. build a working demo"
                    aria-label="New milestone"
                  />
                  <button type="button" onClick={addMilestone}>
                    Add milestone
                  </button>
                </div>
              </div>
            </section>
            <section className="learning-practice-session">
              <div>
                <span>Record a practice session</span>
                <b>
                  {logOpen ? "Details ready" : "One small session is enough"}
                </b>
              </div>
              {logOpen ? (
                <div className="learning-log-form">
                  <label>
                    Date
                    <input
                      type="date"
                      value={logDraft.date}
                      onChange={event =>
                        setLogDraft(current => ({
                          ...current,
                          date: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label>
                    Minutes
                    <input
                      type="number"
                      min="1"
                      value={logDraft.minutes}
                      onChange={event =>
                        setLogDraft(current => ({
                          ...current,
                          minutes: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <input
                    value={logDraft.note}
                    onChange={event =>
                      setLogDraft(current => ({
                        ...current,
                        note: event.target.value,
                      }))
                    }
                    placeholder="What did you practice?"
                  />
                  <input
                    type="url"
                    inputMode="url"
                    value={logDraft.link}
                    onChange={event =>
                      setLogDraft(current => ({
                        ...current,
                        link: event.target.value,
                      }))
                    }
                    placeholder="Evidence link, optional — a repo, doc, recording"
                    aria-label="Evidence link"
                  />
                  <div>
                    <button type="button" onClick={() => setLogOpen(false)}>
                      Cancel
                    </button>
                    <button type="button" onClick={savePractice}>
                      Save practice
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => setLogOpen(true)}>
                  Log practice
                </button>
              )}
            </section>
            <section className="learning-history">
              <div>
                <span>Recent practice</span>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(current => !current)}
                >
                  {historyOpen
                    ? "Show less"
                    : `View all ${activeSkill.logs.length}`}
                </button>
              </div>
              {totals && totals.sessions > 0 && (
                <p className="learning-totals">
                  {totals.sessions} session{totals.sessions === 1 ? "" : "s"} ·{" "}
                  {totals.minutes >= 60
                    ? `${Math.floor(totals.minutes / 60)} h ${totals.minutes % 60} min`
                    : `${totals.minutes} min`}{" "}
                  in all · last practised {totals.lastDate}
                </p>
              )}
              {activeSkill.logs.length ? (
                activeSkill.logs
                  .slice(0, historyOpen ? activeSkill.logs.length : 3)
                  .map((entry, index) => (
                    <article key={`${entry.date}-${index}`}>
                      <b>
                        {entry.date} · {entry.minutes} min
                      </b>
                      <small>
                        {entry.note}
                        {entry.link ? (
                          <>
                            {" · "}
                            <a
                              href={entry.link}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              evidence ↗
                            </a>
                          </>
                        ) : null}
                      </small>
                    </article>
                  ))
              ) : (
                <small>Your practice notes will appear here.</small>
              )}
            </section>
          </>
        ) : null}
        <PracticeReminders skills={skills} />
        <section className="learning-year">
          <div>
            <span>Year in practice</span>
            <b>Optional consistency record</b>
          </div>
          <p>
            Choose a colour and mark the days you practised. It is a factual
            record, not a streak to protect.
          </p>
          <PixelsGrid tracker="learning" />
        </section>
      </div>
    </section>
  );
}
