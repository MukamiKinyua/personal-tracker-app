// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useMemo, useState } from "react";
import { HeartPulse, Plus } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { FileAttachments } from "@/components/FileAttachments";
import { usePublishUpcoming } from "@/hooks/usePublishUpcoming";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { documentReviewStatus, documentReviewSummary, sortDocumentsForReview, type RenewalRecord, type RenewalState } from "../../lib/documentTracker";
import { JournalActions } from "./shared";


export function DocumentRenewalPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  const today = sleepDateInputValue(new Date());
  const [records, setRecords] = useState<RenewalRecord[]>([]);
  // Records still waiting on a review or renewal become notifications, each
  // with its own "how far ahead" setting (see lib/upcoming).
  usePublishUpcoming(
    "document",
    records
      .filter(
        record =>
          record.reviewDate &&
          record.state !== "Renewed" &&
          record.state !== "Archived"
      )
      .map(record => ({
        id: record.id,
        source: "document" as const,
        title: record.title,
        date: record.reviewDate,
        timing: record.reviewWindow,
      }))
  );
  const [lastRecords, setLastRecords] = useState<RenewalRecord[] | null>(null);
  const [customTypes, setCustomTypes] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const auth = useAuth();
  function reviewWhen(record: RenewalRecord) {
    if (!record.reviewDate) return null;
    return assignmentDueDetail(record.reviewDate, today);
  }
  const [draft, setDraft] = useState({
    title: "",
    type: "Identity",
    customType: "",
    reviewDate: "",
    reviewWindow: "30 days before",
    nextAction: "",
    note: "",
    state: "Not started" as RenewalState,
  });
  useMongoJournalScope({
    scope: "documents",
    payload: { records, customTypes },
    hydrate: payload => {
      if (Array.isArray(payload.records))
        setRecords(payload.records as RenewalRecord[]);
      if (Array.isArray(payload.customTypes))
        setCustomTypes(payload.customTypes as string[]);
    },
  });
  const types = [
    "Identity",
    "Education",
    "Financial",
    "Health",
    "Home",
    "Warranty",
    "Other",
    ...customTypes,
  ];
  const sorted = useMemo(() => sortDocumentsForReview(records), [records]);
  const summary = useMemo(() => documentReviewSummary(records), [records]);
  const reviewNow = sorted.filter(
    record =>
      ["Past due", "Approaching"].includes(documentReviewStatus(record)) ||
      record.state === "In progress"
  );
  const later = sorted.filter(
    record =>
      !reviewNow.some(item => item.id === record.id) &&
      !["Renewed", "Archived"].includes(documentReviewStatus(record))
  );
  const renewed = sorted.filter(
    record => documentReviewStatus(record) === "Renewed"
  );
  const archived = sorted.filter(
    record => documentReviewStatus(record) === "Archived"
  );
  function resetDraft() {
    setEditingId(null);
    setDraft({
      title: "",
      type: "Identity",
      customType: "",
      reviewDate: "",
      reviewWindow: "30 days before",
      nextAction: "",
      note: "",
      state: "Not started",
    });
  }
  function saveRecord(event: React.FormEvent) {
    event.preventDefault();
    const type = draft.type === "Custom" ? draft.customType.trim() : draft.type;
    if (!draft.title.trim() || !type) return;
    if (draft.type === "Custom" && !customTypes.includes(type))
      setCustomTypes(current => [...current, type]);
    const existing = records.find(record => record.id === editingId);
    const next: RenewalRecord = {
      id: editingId || `${Date.now()}-document`,
      title: draft.title.trim(),
      type,
      reviewDate: draft.reviewDate,
      reviewWindow: draft.reviewWindow,
      nextAction: draft.nextAction.trim(),
      note: draft.note.trim(),
      state: draft.state,
      renewals: existing?.renewals || [],
      attachment: existing?.attachment,
      attachments: existing?.attachments,
    };
    setRecords(current =>
      editingId
        ? current.map(record => (record.id === editingId ? next : record))
        : [next, ...current]
    );
    toast(editingId ? "Document updated" : `${next.title} added`);
    resetDraft();
  }
  function editRecord(record: RenewalRecord) {
    setEditingId(record.id);
    setDraft({
      title: record.title,
      type: types.includes(record.type) ? record.type : "Custom",
      customType: types.includes(record.type) ? "" : record.type,
      reviewDate: record.reviewDate,
      reviewWindow: record.reviewWindow,
      nextAction: record.nextAction,
      note: record.note,
      state: record.state,
    });
  }
  function updateRecord(
    id: string,
    updater: (record: RenewalRecord) => RenewalRecord
  ) {
    setRecords(current =>
      current.map(record => (record.id === id ? updater(record) : record))
    );
  }
  function RecordCard({ record }: { record: RenewalRecord }) {
    const status = documentReviewStatus(record);
    return (
      <article
        className={cn(
          "document-renewal-card",
          status.toLowerCase().replace(" ", "-")
        )}
      >
        <i>{record.type.slice(0, 1)}</i>
        <div className="document-renewal-copy">
          <div>
            <b>{record.title}</b>
            <span>{status}</span>
          </div>
          <small>
            {record.type} ·{" "}
            {record.reviewDate ? (
              <>
                <time dateTime={record.reviewDate}>
                  {reviewWhen(record)?.exact}
                </time>
                {status === "Past due" || status === "Approaching" || status === "Upcoming"
                  ? ` (${reviewWhen(record)?.label.toLowerCase()})`
                  : ""}
              </>
            ) : (
              "no review date"
            )}{" "}
            · {record.reviewWindow}
          </small>
          {record.nextAction ? (
            <em>Next: {record.nextAction}</em>
          ) : (
            <em>Add a smallest next action when it would help.</em>
          )}
          {record.note ? <p>{record.note}</p> : null}
          {record.renewals.length ? (
            <small>
              {record.renewals.length} local renewal
              {record.renewals.length === 1 ? "" : "s"} recorded
            </small>
          ) : null}
          {record.attachment ? (
            // Attached before files were kept on the device: still opens, and
            // can be forgotten, but new files go through the list below.
            <div className="document-attachment">
              <a href={record.attachment.url} target="_blank" rel="noreferrer">
                Open {record.attachment.originalName}
              </a>
              <small>
                {Math.ceil(record.attachment.size / 1024)} KB ·{" "}
                {record.attachment.mimeType}
              </small>
              <button
                type="button"
                onClick={() =>
                  updateRecord(record.id, current => ({
                    ...current,
                    attachment: undefined,
                  }))
                }
              >
                Forget this file
              </button>
            </div>
          ) : null}
          <FileAttachments
            files={record.attachments ?? []}
            onChange={next =>
              updateRecord(record.id, current => ({
                ...current,
                attachments: next,
              }))
            }
          />
        </div>
        <div className="document-renewal-actions">
          <button type="button" onClick={() => editRecord(record)}>
            Edit
          </button>
          {record.state === "Not started" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, current => ({
                  ...current,
                  state: "In progress",
                }))
              }
            >
              Start
            </button>
          ) : null}
          {record.state === "In progress" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, current => ({
                  ...current,
                  state: "Renewed",
                  renewals: [...current.renewals, today],
                }))
              }
            >
              Mark renewed
            </button>
          ) : null}
          {record.state === "Renewed" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, current => ({
                  ...current,
                  state: "Not started",
                }))
              }
            >
              Set next review
            </button>
          ) : null}
          {record.state !== "Archived" ? (
            <button
              type="button"
              onClick={() =>
                updateRecord(record.id, current => ({
                  ...current,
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
                updateRecord(record.id, current => ({
                  ...current,
                  state: "Not started",
                }))
              }
            >
              Restore
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setLastRecords(records);
              setRecords(current =>
                current.filter(item => item.id !== record.id)
              );
              if (editingId === record.id) resetDraft();
              toast(
                record.attachment || record.attachments?.length
                  ? `Removed ${record.title}. Its attached files stay stored until you remove them.`
                  : `Removed ${record.title}`
              );
            }}
            aria-label={`Remove ${record.title}`}
          >
            Remove
          </button>
        </div>
      </article>
    );
  }
  return (
    <section
      className="journal-spread documents-spread glass-scope"
      aria-labelledby="documents-title"
    >
      <div className="spread-page documents-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · documents</p>
        <h2 id="documents-title">
          Keep the dates,
          <br />
          <em>and the files.</em>
        </h2>
        <p className="page-intro">
          Track the dates that help you review or renew an important record,
          and attach the file or a photo of it. Files stay on this device and
          back up to your account when you are signed in.
        </p>
        <div className="document-safety">
          <HeartPulse size={15} />
          <span>
            {auth.isAuthenticated
              ? "Stored on this device, backed up to your account"
              : "Stored on this device only. Sign in to back them up"}
          </span>
        </div>
      </div>
      <div className="spread-page documents-workbench">
        <section className="document-review-summary">
          <div>
            <span>Review, factually</span>
            <b>
              {summary.pastDue + summary.approaching} to review now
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
            {summary.pastDue
              ? `${summary.pastDue} record${summary.pastDue === 1 ? " is" : "s are"} past the date you entered.`
              : summary.approaching
                ? `${summary.approaching} record${summary.approaching === 1 ? " is" : "s are"} within its local review window.`
                : "No local record is currently marked past due or approaching."}
          </p>
          <div>
            <span>Past due {summary.pastDue}</span>
            <span>Approaching {summary.approaching}</span>
            <span>Later {summary.upcoming}</span>
          </div>
        </section>
        <section className="document-renewal-form">
          <div>
            <span>{editingId ? "Edit metadata" : "Add metadata"}</span>
            {editingId ? (
              <button type="button" onClick={resetDraft}>
                Cancel edit
              </button>
            ) : (
              <b>Private local record</b>
            )}
          </div>
          <form onSubmit={saveRecord}>
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              aria-label="Document label"
              placeholder="Document label, e.g. passport or student card"
            />
            <div className="document-renewal-core">
              <label>
                Type
                <select
                  value={draft.type}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      type: event.target.value,
                    }))
                  }
                >
                  {types.map(type => (
                    <option key={type}>{type}</option>
                  ))}
                  <option>Custom</option>
                </select>
              </label>
              <label>
                Review or expiry date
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
                Review window
                <select
                  value={draft.reviewWindow}
                  onChange={event =>
                    setDraft(current => ({
                      ...current,
                      reviewWindow: event.target.value,
                    }))
                  }
                >
                  <option>Review when ready</option>
                  <option>90 days before</option>
                  <option>30 days before</option>
                  <option>14 days before</option>
                  <option>7 days before</option>
                </select>
              </label>
            </div>
            {draft.type === "Custom" ? (
              <input
                value={draft.customType}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    customType: event.target.value,
                  }))
                }
                placeholder="Name a local type"
              />
            ) : null}
            <input
              value={draft.nextAction}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  nextAction: event.target.value,
                }))
              }
              aria-label="Smallest next action"
              placeholder="Smallest next action, optional"
            />
            <input
              value={draft.note}
              onChange={event =>
                setDraft(current => ({ ...current, note: event.target.value }))
              }
              aria-label="Renewal note"
              placeholder="Optional renewal note"
            />
            <label>
              Review state
              <select
                value={draft.state}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    state: event.target.value as RenewalState,
                  }))
                }
              >
                <option>Not started</option>
                <option>In progress</option>
                <option>Renewed</option>
                <option>Archived</option>
              </select>
            </label>
            <small>
              Save metadata first, then optionally attach a PDF, image, text, or
              Office file to its record. Files are stored separately from
              journal metadata.
            </small>
            <button type="submit">
              <Plus size={14} />{" "}
              {editingId ? "Save metadata" : "Add local record"}
            </button>
          </form>
        </section>
        <section className="document-review-section">
          <div>
            <span>Review now</span>
            <b>{reviewNow.length} records</b>
          </div>
          {reviewNow.length ? (
            reviewNow.map(record => (
              <RecordCard key={record.id} record={record} />
            ))
          ) : (
            <small>
              Nothing needs a local review now. Add only dates you want to keep
              visible.
            </small>
          )}
        </section>
        <section className="document-review-section later">
          <div>
            <span>Later or no date</span>
            <b>{later.length} records</b>
          </div>
          {later.length ? (
            later.map(record => <RecordCard key={record.id} record={record} />)
          ) : (
            <small>Records with future or no dates will appear here.</small>
          )}
        </section>
        <section className="document-renewed-log">
          <div>
            <span>Renewed locally</span>
            <b>{renewed.length} records</b>
          </div>
          {renewed.length ? (
            renewed.map(record => (
              <RecordCard key={record.id} record={record} />
            ))
          ) : (
            <small>
              Mark a record renewed when your own review is complete, then set
              its next date when you are ready.
            </small>
          )}
        </section>
        <section className="document-archive">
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
              <small>No archived local records.</small>
            )
          ) : null}
        </section>
      </div>
    </section>
  );
}
