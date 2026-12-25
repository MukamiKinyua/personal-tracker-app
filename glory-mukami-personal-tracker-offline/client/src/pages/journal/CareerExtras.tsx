// Additions to Projects & CV: add a project to the CV's experience, and
// interview-prep notes per internship application.
import { useState } from "react";
import { useExtraScope } from "../../hooks/useExtraScope";
import { useSavedScope } from "./FinanceExtras";

type Project = { id?: string; title: string; status: string; milestone: string; evidence: string; closeout: string };

export function ProjectsToCv({ experience, onAppend }: { experience: string; onAppend: (line: string) => void }) {
  const projects = useSavedScope<{ projects?: Project[] }>("projects")?.projects ?? [];
  if (!projects.length) return null;
  return (
    <section className="px-card" aria-label="Add a project to your CV">
      <h3 className="px-title">From your projects</h3>
      <p>Adds a line to Experience that you can then edit.</p>
      <ul className="px-list">
        {projects.map((p, i) => {
          const on = experience.includes(p.title);
          return (
            <li key={p.id ?? i} className="px-row">
              <span>{p.title} · {p.status}</span>
              <button
                type="button"
                className="px-btn"
                disabled={on}
                onClick={() => onAppend(`• ${p.title}${p.closeout ? ` — ${p.closeout}` : p.evidence ? ` — ${p.evidence}` : p.milestone ? ` — ${p.milestone}` : ""}`)}
              >
                {on ? "On your CV" : "Add to Experience"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type Prep = { research: string; questions: string; stories: string; askThem: string };
const EMPTY: Prep = { research: "", questions: "", stories: "", askThem: "" };
const FIELDS: Array<[keyof Prep, string, string]> = [
  ["research", "About them", "What they do, recent news, why this role"],
  ["questions", "Questions I might get", "One per line"],
  ["stories", "My stories", "Situation, what I did, what happened"],
  ["askThem", "Questions to ask them", "One per line"],
];

export function InterviewPrep({ applications }: { applications: Array<{ id?: string; role: string; organization: string; status: string }> }) {
  const [store, setStore] = useExtraScope("internships-extras", { prep: {} as Record<string, Prep> });
  const [openId, setOpenId] = useState<string | null>(null);
  const list = applications.filter(a => a.id);
  if (!list.length) return null;
  const current = openId ? { ...EMPTY, ...store.prep[openId] } : null;
  return (
    <section className="px-card" aria-label="Interview prep">
      <h3 className="px-title">Interview prep</h3>
      <div className="px-row" style={{ flexWrap: "wrap" }}>
        {list.map(a => (
          <button key={a.id} type="button" className={`px-chip${openId === a.id ? " is-on" : ""}`} aria-pressed={openId === a.id} onClick={() => setOpenId(id => (id === a.id ? null : a.id!))}>
            {a.role} · {a.organization}
          </button>
        ))}
      </div>
      {current && openId && (
        <div className="px-stack">
          {FIELDS.map(([key, label, hint]) => (
            <label key={key} className="px-stack">
              <span>{label}</span>
              <textarea
                rows={3}
                placeholder={hint}
                value={current[key]}
                onChange={e => setStore(s => ({ ...s, prep: { ...s.prep, [openId]: { ...EMPTY, ...s.prep[openId], [key]: e.target.value } } }))}
              />
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
