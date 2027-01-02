// Dashboard "Coming up": dated things from other pages that are easy to
// forget — bills, birthdays, document reviews, certification renewals and
// internship deadlines. Read-only; every row opens its page.
import type { JournalView } from "@/lib/journalState";
import type { CashFlowEntry } from "@/lib/financeTracker";
import { formatMoney } from "@/lib/financeTracker";
import { sleepDateInputValue } from "@/lib/sleepTracker";
import { upcomingBills, useSavedScope } from "@/pages/journal/FinanceExtras";
import { daysUntilBirthday, type Birthday } from "@/pages/journal/PeopleExtras";
import { nextBackupDue } from "@/pages/journal/ExportExtras";

type Row = { key: string; title: string; when: number; view: JournalView; detail?: string };

function daysTo(date: string) {
  const today = new Date(`${sleepDateInputValue(new Date())}T12:00:00`).getTime();
  return Math.round((new Date(`${date}T12:00:00`).getTime() - today) / 86400000);
}

/** "2027-03", "2027-03-14" or "March 2027" → a day key, else null. */
function parseLooseDate(text: string): string | null {
  const iso = text.match(/(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3] ?? "01"}`;
  const t = Date.parse(text);
  return Number.isNaN(t) ? null : sleepDateInputValue(new Date(t));
}

function label(days: number) {
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} ago`;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} days`;
}

/** Layout attributes the dashboard sets on each card (order, width, folded). */
export type CardAttrs = { [attr: `data-${string}`]: string | undefined };

export function DashboardComingUp({ onOpen, ...cardAttrs }: { onOpen: (view: JournalView) => void } & CardAttrs) {
  const finances = useSavedScope<{ entries?: CashFlowEntry[]; currency?: string }>("finances");
  const people = useSavedScope<{ birthdays?: Birthday[] }>("people-extras");
  const documents = useSavedScope<{ records?: Array<{ id: string; title: string; reviewDate: string; state: string }> }>("documents");
  const certs = useSavedScope<{ certifications?: Array<{ id?: string; name: string; renewal: string }> }>("certifications");
  const backup = useSavedScope<{ lastAt?: string; everyDays?: number }>("export-extras");
  const backupDue = nextBackupDue(backup?.lastAt || undefined, backup?.everyDays ?? 0);
  const internships = useSavedScope<{ applications?: Array<{ id?: string; role: string; organization: string; deadline: string; status: string }> }>("internships");

  const rows: Row[] = [
    ...upcomingBills(finances?.entries ?? [])
      .filter(b => b.days <= 7)
      .map(b => ({ key: `bill-${b.title}`, title: b.title, when: b.days, view: "finances" as JournalView, detail: formatMoney(b.amount, finances?.currency ?? "") })),
    ...(people?.birthdays ?? [])
      .map(b => ({ b, d: daysUntilBirthday(b) }))
      .filter(({ d }) => d <= 7)
      .map(({ b, d }) => ({ key: `bday-${b.id}`, title: `${b.name}'s birthday`, when: d, view: (b.side === "family" ? "family" : "social") as JournalView, detail: b.gifts || undefined })),
    ...(documents?.records ?? [])
      .filter(r => r.reviewDate && r.state !== "Archived" && r.state !== "Renewed")
      .map(r => ({ r, d: daysTo(r.reviewDate.slice(0, 10)) }))
      .filter(({ d }) => d <= 30)
      .map(({ r, d }) => ({ key: `doc-${r.id}`, title: r.title, when: d, view: "documents" as JournalView, detail: "Review or renew" })),
    ...(certs?.certifications ?? [])
      .map(c => ({ c, date: c.renewal ? parseLooseDate(c.renewal) : null }))
      .filter((x): x is { c: { id?: string; name: string; renewal: string }; date: string } => !!x.date)
      .map(({ c, date }) => ({ c, d: daysTo(date) }))
      .filter(({ d }) => d >= -7 && d <= 60)
      .map(({ c, d }) => ({ key: `cert-${c.id ?? c.name}`, title: c.name, when: d, view: "certifications" as JournalView, detail: "Renewal" })),
    ...(internships?.applications ?? [])
      .filter(a => a.deadline && !/submitted|applied|offer|rejected|declined|closed|accepted/i.test(a.status))
      .map(a => ({ a, d: daysTo(a.deadline.slice(0, 10)) }))
      .filter(({ d }) => d >= 0 && d <= 14)
      .map(({ a, d }) => ({ key: `int-${a.id ?? a.role}`, title: `${a.role} · ${a.organization}`, when: d, view: "internships" as JournalView, detail: "Application deadline" })),
    ...(backupDue
      ? [{ d: daysTo(sleepDateInputValue(backupDue)) }]
          .filter(({ d }) => d <= 3)
          .map(({ d }) => ({ key: "backup", title: "Back up your journal", when: Math.max(d, 0), view: "exportData" as JournalView, detail: d < 0 ? "Overdue" : undefined }))
      : []),
  ].sort((a, b) => a.when - b.when);

  if (!rows.length) return null;
  return (
    <section className="ld-cell ld-glass ld-span-4" aria-label="Coming up" {...cardAttrs}>
      <div className="ld-cell-head"><span className="ld-label">coming up</span></div>
      <div className="ld-attention">
        {rows.slice(0, 6).map(r => (
          <button type="button" key={r.key} onClick={() => onOpen(r.view)}>
            <b>{r.title}</b>
            <span className={r.when <= 1 ? "is-urgent" : "is-soon"}>
              ● {label(r.when)}
              {r.detail ? ` · ${r.detail}` : ""}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
