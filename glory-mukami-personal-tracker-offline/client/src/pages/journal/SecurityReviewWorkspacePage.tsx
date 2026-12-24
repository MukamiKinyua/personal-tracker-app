// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { HeartPulse, Plus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { appendSecurityReviewLog, nextSecurityReviewDate, securityReviewStatus, securityReviewSummary } from "../../lib/securityTracker";
import { JournalActions } from "./shared";


export function SecurityReviewWorkspacePage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type ReviewState = "Review now" | "In progress" | "Reviewed" | "Archived";
  type ReviewLog = { date: string; note: string };
  type SecurityRecord = {
    id: string;
    label: string;
    kind: string;
    domain: string;
    reviewDate: string;
    cadence: string;
    nextAction: string;
    whereToReview: string;
    note: string;
    state: ReviewState;
    completedAt: string;
    reviewHistory: ReviewLog[];
    twoFactor: boolean;
    updateCheck: boolean;
    privacyCheck: boolean;
    recoveryPlan: boolean;
    connectedDevices: boolean;
    thirdPartyAccess: boolean;
    sharingPermissions: boolean;
  };
  const emptyDraft = () => ({
    label: "",
    kind: "Email",
    domain: "Account access",
    reviewDate: "",
    cadence: "Every 3 months",
    nextAction: "",
    whereToReview: "",
    note: "",
    twoFactor: false,
    updateCheck: false,
    privacyCheck: false,
    recoveryPlan: false,
    connectedDevices: false,
    thirdPartyAccess: false,
    sharingPermissions: false,
  });
  const [records, setRecords] = useState<SecurityRecord[]>([]);
  const [lastRecords, setLastRecords] = useState<SecurityRecord[] | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const securityToday = sleepDateInputValue(new Date());
  function reviewWhen(reviewDate: string) {
    return reviewDate ? assignmentDueDetail(reviewDate, securityToday) : null;
  }
  useMongoJournalScope({
    scope: "security",
    payload: { records },
    hydrate: payload => {
      if (Array.isArray(payload.records))
        setRecords(payload.records as SecurityRecord[]);
    },
  });
  const summary = securityReviewSummary(records);
  const active = records.filter(
    record => record.state === "Review now" || record.state === "In progress"
  );
  const reviewNow = active.filter(
    record => securityReviewStatus(record.reviewDate) !== "Later"
  );
  const later = active.filter(
    record => securityReviewStatus(record.reviewDate) === "Later"
  );
  const reviewed = records.filter(record => record.state === "Reviewed");
  const archived = records.filter(record => record.state === "Archived");

  function resetDraft() {
    setDraft(emptyDraft());
    setEditingId(null);
  }
  function saveRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.label.trim()) return;
    if (editingId)
      setRecords(current =>
        current.map(record =>
          record.id === editingId
            ? { ...record, ...draft, label: draft.label.trim() }
            : record
        )
      );
    else
      setRecords(current => [
        ...current,
        {
          ...draft,
          id: `security-${Date.now()}`,
          label: draft.label.trim(),
          state: "Review now",
          completedAt: "",
          reviewHistory: [],
        },
      ]);
    resetDraft();
  }
  function editRecord(record: SecurityRecord) {
    setEditingId(record.id);
    setDraft({
      label: record.label,
      kind: record.kind,
      domain: record.domain,
      reviewDate: record.reviewDate,
      cadence: record.cadence,
      nextAction: record.nextAction,
      whereToReview: record.whereToReview,
      note: record.note,
      twoFactor: record.twoFactor,
      updateCheck: record.updateCheck,
      privacyCheck: record.privacyCheck,
      recoveryPlan: record.recoveryPlan,
      connectedDevices: record.connectedDevices,
      thirdPartyAccess: record.thirdPartyAccess,
      sharingPermissions: record.sharingPermissions,
    });
  }
  function updateRecord(
    id: string,
    update: (record: SecurityRecord) => SecurityRecord
  ) {
    setRecords(current =>
      current.map(record => (record.id === id ? update(record) : record))
    );
  }
  function markReviewed(record: SecurityRecord) {
    const history = appendSecurityReviewLog(record.reviewHistory, record.note);
    const nextDate = nextSecurityReviewDate(record.cadence);
    updateRecord(record.id, item => ({
      ...item,
      state: "Reviewed",
      completedAt: history[history.length - 1].date,
      reviewHistory: history,
      // The cadence finally does something: the next review is scheduled
      // from today, so the record comes back on its own.
      reviewDate: nextDate,
    }));
    toast(`${record.label} reviewed · next review ${reviewWhen(nextDate)?.exact ?? nextDate}`);
  }
  function removeRecord(record: SecurityRecord) {
    setLastRecords(records);
    setRecords(current => current.filter(item => item.id !== record.id));
    if (editingId === record.id) resetDraft();
    toast(`Removed ${record.label}`);
  }
  function RecordCard({ record }: { record: SecurityRecord }) {
    const status = securityReviewStatus(record.reviewDate);
    const checks = [
      [record.twoFactor, "Two-factor"],
      [record.updateCheck, "Updates"],
      [record.privacyCheck, "Privacy"],
      [record.recoveryPlan, "Recovery route"],
      [record.connectedDevices, "Connected devices"],
      [record.thirdPartyAccess, "Third-party access"],
      [record.sharingPermissions, "Sharing permissions"],
    ];
    return (
      <article
        className={cn(
          "security-workspace-card",
          `is-${record.state.toLowerCase().replace(" ", "-")}`
        )}
      >
        <div className="security-card-heading">
          <div>
            <span>
              {record.domain} · {record.kind} · {record.state}
            </span>
            <b>{record.label}</b>
          </div>
          <button type="button" onClick={() => editRecord(record)}>
            Edit
          </button>
        </div>
        <p className="security-date">
          <b>
            {record.state === "Reviewed"
              ? status === "Later"
                ? "Next review"
                : "Due again"
              : status}
          </b>
          {record.reviewDate ? (
            <>
              {" · "}
              <time dateTime={record.reviewDate}>
                {reviewWhen(record.reviewDate)?.exact}
              </time>
              {reviewWhen(record.reviewDate)
                ? ` (${reviewWhen(record.reviewDate)!.label.toLowerCase()})`
                : ""}
            </>
          ) : (
            " · no review date added"
          )}
        </p>
        {record.nextAction ? (
          <div className="security-action-cue">
            <span>Next local action</span>
            <b>{record.nextAction}</b>
          </div>
        ) : null}
        {record.whereToReview ? (
          <p className="security-where">
            <b>Where to review</b> · {record.whereToReview}
          </p>
        ) : null}
        <div className="security-status-checks">
          {checks.map(([done, label]) => (
            <span key={String(label)} className={cn(Boolean(done) && "done")}>
              {done ? "✓" : "○"} {label}
            </span>
          ))}
        </div>
        {record.completedAt ? (
          <p className="security-completed">
            Last marked reviewed locally · {record.completedAt}
          </p>
        ) : null}
        {record.reviewHistory.length ? (
          <div className="security-note-history">
            <span>Local review notes</span>
            {record.reviewHistory
              .slice(-2)
              .reverse()
              .map(entry => (
                <p key={`${entry.date}-${entry.note}`}>
                  <b>{entry.date}</b> · {entry.note}
                </p>
              ))}
          </div>
        ) : null}
        <small>
          Cadence · {record.cadence}: marking a review done schedules the next
          one from that day. This page does not verify settings or send
          reminders.
        </small>
        <div className="security-card-actions">
          {record.state === "Review now" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, item => ({
                  ...item,
                  state: "In progress",
                }))
              }
            >
              Start review
            </button>
          ) : null}
          {record.state === "In progress" ? (
            <button type="button" onClick={() => markReviewed(record)}>
              Mark reviewed
            </button>
          ) : null}
          {record.state === "Reviewed" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, item => ({
                  ...item,
                  state: "Review now",
                }))
              }
            >
              Review again
            </button>
          ) : null}
          {record.state !== "Archived" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, item => ({
                  ...item,
                  state: "Archived",
                }))
              }
            >
              Archive
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, item => ({
                  ...item,
                  state: "Review now",
                }))
              }
            >
              Restore
            </button>
          )}
          <button
            type="button"
            className="remove"
            onClick={() => removeRecord(record)}
            aria-label={`Remove ${record.label}`}
          >
            Remove
          </button>
        </div>
      </article>
    );
  }

  const checks: Array<{
    key:
      | "twoFactor"
      | "updateCheck"
      | "privacyCheck"
      | "recoveryPlan"
      | "connectedDevices"
      | "thirdPartyAccess"
      | "sharingPermissions";
    title: string;
    detail: string;
  }> = [
    {
      key: "twoFactor",
      title: "Two-factor protection",
      detail: "Mark only when enabled or reviewed.",
    },
    {
      key: "updateCheck",
      title: "Software updates checked",
      detail: "A local note, not a device scan.",
    },
    {
      key: "privacyCheck",
      title: "Privacy settings reviewed",
      detail: "Keep a note of your own review.",
    },
    {
      key: "recoveryPlan",
      title: "Recovery route considered",
      detail: "Never enter codes or recovery details.",
    },
    {
      key: "connectedDevices",
      title: "Connected devices considered",
      detail: "Check in the relevant account or device settings.",
    },
    {
      key: "thirdPartyAccess",
      title: "Third-party access considered",
      detail: "Review apps connected to the relevant service.",
    },
    {
      key: "sharingPermissions",
      title: "Sharing permissions considered",
      detail: "Review sharing where it matters to you.",
    },
  ];

  return (
    <section
      className="journal-spread security-spread security-workspace-spread glass-scope"
      aria-labelledby="security-title"
    >
      <div className="spread-page security-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · security</p>
        <h2 id="security-title">
          Keep your digital
          <br />
          <em>space cared for.</em>
        </h2>
        <p className="page-intro">
          A private, local review space for ordinary security habits. It never
          asks for passwords, authentication codes, account numbers, or recovery
          secrets.
        </p>
        <div className="security-safety">
          <HeartPulse size={15} />
          <span>
            {summary.reviewNow} local review{summary.reviewNow === 1 ? "" : "s"}{" "}
            to consider
          </span>
        </div>
      </div>
      <div className="spread-page security-workspace-page">
        <section className="security-review-summary">
          <div>
            <span>Review, factually</span>
            <b>
              {summary.reviewNow} to consider now
              {lastRecords && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setRecords(lastRecords);
                    setLastRecords(null);
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          <p>
            {records.length
              ? `${summary.reviewNow} review now · ${summary.later} later · ${summary.reviewed} marked reviewed.`
              : "Add only a label and review context you want to remember."}
          </p>
          <div>
            <span>Review now {summary.reviewNow}</span>
            <span>Later {summary.later}</span>
            <span>Reviewed {summary.reviewed}</span>
          </div>
        </section>
        <section className="security-review-form">
          <div className="security-section-heading">
            <div>
              <span>
                {editingId ? "Edit private review" : "Add a private review"}
              </span>
              <b>Labels and checklists only</b>
            </div>
            {editingId ? (
              <button type="button" onClick={resetDraft}>
                Cancel edit
              </button>
            ) : (
              <small>No account details or credentials are collected.</small>
            )}
          </div>
          <form onSubmit={saveRecord}>
            <label>
              Account or service label
              <input
                value={draft.label}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    label: event.target.value,
                  }))
                }
                placeholder="e.g. Main email"
              />
            </label>
            <div className="security-form-pair">
              <label>
                Account type
                <select
                  value={draft.kind}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      kind: event.target.value,
                    }))
                  }
                >
                  <option>Email</option>
                  <option>School</option>
                  <option>Finance</option>
                  <option>Social</option>
                  <option>Shopping</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                Review focus
                <select
                  value={draft.domain}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      domain: event.target.value,
                    }))
                  }
                >
                  <option>Account access</option>
                  <option>Device updates</option>
                  <option>Privacy and sharing</option>
                  <option>Recovery readiness</option>
                  <option>Scam awareness</option>
                </select>
              </label>
            </div>
            <div className="security-form-pair">
              <label>
                Review date <small>Optional</small>
                <input
                  type="date"
                  value={draft.reviewDate}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      reviewDate: event.target.value,
                    }))
                  }
                />
              </label>
              <label>
                Local review cadence
                <select
                  value={draft.cadence}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      cadence: event.target.value,
                    }))
                  }
                >
                  <option>Monthly</option>
                  <option>Every 3 months</option>
                  <option>Every 6 months</option>
                  <option>Yearly</option>
                </select>
              </label>
            </div>
            <label>
              Smallest next action <small>Optional</small>
              <input
                value={draft.nextAction}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    nextAction: event.target.value,
                  }))
                }
                placeholder="e.g. Review connected devices"
              />
            </label>
            <label>
              Where to review <small>Optional; do not enter a login link</small>
              <input
                value={draft.whereToReview}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    whereToReview: event.target.value,
                  }))
                }
                placeholder="e.g. Device Settings or account security page"
              />
            </label>
            <div className="security-review-checks">
              {checks.map(check => (
                <label key={check.key}>
                  <input
                    type="checkbox"
                    checked={draft[check.key]}
                    onChange={event =>
                      setDraft(current => ({
                        ...current,
                        [check.key]: event.target.checked,
                      }))
                    }
                  />
                  <span>
                    <b>{check.title}</b>
                    <small>{check.detail}</small>
                  </span>
                </label>
              ))}
            </div>
            <label>
              Review note{" "}
              <small>
                Optional; becomes a dated local note when marked reviewed
              </small>
              <input
                value={draft.note}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    note: event.target.value,
                  }))
                }
                placeholder="e.g. Reviewed sharing choices"
              />
            </label>
            <small className="security-form-note">
              This is a local review record. It cannot scan accounts, verify
              protection, schedule alerts, or take action in another app.
            </small>
            <button type="submit">
              <Plus size={14} />{" "}
              {editingId ? "Save local review" : "Add local review"}
            </button>
          </form>
        </section>
        <section className="security-review-section">
          <div className="security-section-heading">
            <div>
              <span>Review now</span>
              <b>{reviewNow.length} local records</b>
            </div>
            <small>Dates reflect only what you entered.</small>
          </div>
          {reviewNow.length ? (
            reviewNow.map(record => (
              <RecordCard key={record.id} record={record} />
            ))
          ) : (
            <div className="security-empty">
              <b>Nothing needs a local review now</b>
              <span>
                Records without a date or within their local review window
                appear here.
              </span>
            </div>
          )}
        </section>
        <section className="security-review-section later">
          <div className="security-section-heading">
            <div>
              <span>Later</span>
              <b>{later.length} local records</b>
            </div>
            <small>
              Future dates stay visible without an automatic reminder.
            </small>
          </div>
          {later.length ? (
            later.map(record => <RecordCard key={record.id} record={record} />)
          ) : (
            <div className="security-empty">
              <b>No later reviews</b>
              <span>Future-dated records will appear here.</span>
            </div>
          )}
        </section>
        <section className="security-reviewed-log">
          <div className="security-section-heading">
            <div>
              <span>Reviewed locally</span>
              <b>{reviewed.length} records</b>
            </div>
            <small>
              Completion dates and notes reflect only what you marked.
            </small>
          </div>
          {reviewed.length ? (
            reviewed.map(record => (
              <RecordCard key={record.id} record={record} />
            ))
          ) : (
            <div className="security-empty">
              <b>No reviewed records yet</b>
              <span>Completed local reviews remain visible here.</span>
            </div>
          )}
        </section>
        <section className="security-archive">
          <button
            type="button"
            onClick={() => setArchiveOpen(current => !current)}
          >
            <span>Archived local records</span>
            <b>
              {archiveOpen ? "−" : "+"} {archived.length} saved
            </b>
          </button>
          {archiveOpen ? (
            archived.length ? (
              archived.map(record => (
                <RecordCard key={record.id} record={record} />
              ))
            ) : (
              <div className="security-empty">
                <b>No archived records</b>
                <span>
                  Archive a record when it no longer needs regular attention.
                </span>
              </div>
            )
          ) : null}
        </section>
      </div>
    </section>
  );
}
