// Additions to the Reflections page: prompt packs, "on this day" and a
// printable month. Packs reuse the page's own custom-prompt list.
import { useState } from "react";
import type { ReflectionEntry } from "../../lib/journalState";

type Prompt = { key: string; title: string; prompt: string };
type Period = "weekly" | "monthly";

const PACKS: Array<{ name: string; prompts: Array<Omit<Prompt, "key">> }> = [
  {
    name: "Gentle reset",
    prompts: [
      { title: "What drained me", prompt: "What took more energy than it gave back?" },
      { title: "What refilled me", prompt: "What gave energy back, even a little?" },
      { title: "One thing to drop", prompt: "What could you let go of next time?" },
    ],
  },
  {
    name: "Study term",
    prompts: [
      { title: "What clicked", prompt: "Which idea finally made sense?" },
      { title: "Still unclear", prompt: "What do you need to ask or revisit?" },
      { title: "Next study step", prompt: "What is the next small study step?" },
    ],
  },
  {
    name: "Relationships",
    prompts: [
      { title: "Who I saw", prompt: "Who did you spend real time with?" },
      { title: "Who I miss", prompt: "Who would you like to reach out to?" },
    ],
  },
  {
    name: "Money & choices",
    prompts: [
      { title: "A good spend", prompt: "What spend felt worth it?" },
      { title: "A pause", prompt: "What did you decide not to buy, and why?" },
    ],
  },
];

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function daysBetween(a: string, b: string) {
  return Math.round((new Date(`${a}T12:00:00`).getTime() - new Date(`${b}T12:00:00`).getTime()) / 86400000);
}

function shiftKey(today: string, months: number) {
  const d = new Date(`${today}T12:00:00`);
  d.setMonth(d.getMonth() - months);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function ReflectionExtras({
  period,
  entries,
  customPrompts,
  setCustomPrompts,
  promptTitles,
  today,
  onOpen,
}: {
  period: Period;
  entries: ReflectionEntry[];
  customPrompts: Record<Period, Prompt[]>;
  setCustomPrompts: (update: (c: Record<Period, Prompt[]>) => Record<Period, Prompt[]>) => void;
  promptTitles: Map<string, string>;
  today: string;
  onOpen: (entry: ReflectionEntry) => void;
}) {
  const months = Array.from(new Set(entries.map(e => e.date.slice(0, 7)))).sort().reverse();
  const [month, setMonth] = useState(today.slice(0, 7));

  const packOn = (name: string) =>
    PACKS.find(p => p.name === name)!.prompts.every(p => customPrompts[period].some(c => c.key === `pack-${slug(name)}-${slug(p.title)}`));

  function togglePack(name: string) {
    const pack = PACKS.find(p => p.name === name)!;
    const prefix = `pack-${slug(name)}-`;
    setCustomPrompts(c => {
      const list = c[period];
      const next = packOn(name)
        ? list.filter(p => !p.key.startsWith(prefix))
        : [...list, ...pack.prompts.filter(p => !list.some(x => x.key === prefix + slug(p.title))).map(p => ({ ...p, key: prefix + slug(p.title) }))];
      return { ...c, [period]: next };
    });
  }

  const lookBack = [
    { label: "A month ago", key: shiftKey(today, 1) },
    { label: "A year ago", key: shiftKey(today, 12) },
  ].map(slot => ({
    ...slot,
    entry: entries
      .filter(e => Math.abs(daysBetween(e.date, slot.key)) <= 3)
      .sort((a, b) => Math.abs(daysBetween(a.date, slot.key)) - Math.abs(daysBetween(b.date, slot.key)))[0],
  }));

  function printMonth() {
    const list = entries.filter(e => e.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
    const title = new Date(`${month}-01T12:00:00`).toLocaleDateString([], { month: "long", year: "numeric" });
    const body = list
      .map(e => {
        const fields = Object.entries(e.fields)
          .filter(([, v]) => v.trim())
          .map(([k, v]) => `<h3>${escapeHtml(promptTitles.get(k) ?? k)}</h3><p>${escapeHtml(v).replace(/\n/g, "<br>")}</p>`)
          .join("");
        return `<section><h2>${escapeHtml(e.date)} · ${e.period}</h2>${fields}</section>`;
      })
      .join("");
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(
      `<!doctype html><meta charset="utf-8"><title>Reflections · ${escapeHtml(title)}</title><style>body{font:15px/1.55 Georgia,serif;max-width:680px;margin:40px auto;padding:0 20px;color:#222}h1{font-size:26px}h2{font-size:17px;border-top:1px solid #ccc;padding-top:16px;margin-top:28px}h3{font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#666;margin:14px 0 4px}p{margin:0}</style><h1>Reflections · ${escapeHtml(title)}</h1>${body || "<p>No reflections saved this month.</p>"}`
    );
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <>
      <section className="px-card" aria-label="Prompt packs">
        <h3 className="px-title">Prompt packs for {period === "weekly" ? "weekly" : "monthly"} reflections</h3>
        <p>Adds a few extra questions to the form. Tap again to remove them; saved answers stay.</p>
        <div className="px-row" style={{ flexWrap: "wrap" }}>
          {PACKS.map(p => (
            <button key={p.name} type="button" className={`px-chip${packOn(p.name) ? " is-on" : ""}`} aria-pressed={packOn(p.name)} onClick={() => togglePack(p.name)}>
              {p.name}
            </button>
          ))}
        </div>
      </section>

      <section className="px-card" aria-label="On this day">
        <h3 className="px-title">On this day</h3>
        <ul className="px-list">
          {lookBack.map(slot => (
            <li key={slot.label} className="px-row">
              <span>{slot.label}</span>
              {slot.entry ? (
                <button type="button" className="px-btn is-quiet" onClick={() => onOpen(slot.entry!)}>
                  Read {slot.entry.period} reflection · {slot.entry.date}
                </button>
              ) : (
                <small>Nothing saved around {slot.key}</small>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="px-card" aria-label="Print a month">
        <h3 className="px-title">Print or save a month</h3>
        <div className="px-row">
          <select aria-label="Month to print" value={month} onChange={e => setMonth(e.target.value)}>
            {Array.from(new Set([today.slice(0, 7), ...months])).map(m => (
              <option key={m} value={m}>
                {new Date(`${m}-01T12:00:00`).toLocaleDateString([], { month: "long", year: "numeric" })}
              </option>
            ))}
          </select>
          <button type="button" className="px-btn is-primary" onClick={printMonth}>
            Print / save as PDF
          </button>
        </div>
      </section>
    </>
  );
}
