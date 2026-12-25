// Split out of pages/Home.tsx so this page loads only when it is opened.
import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useMongoJournalScope } from "../../hooks/useMongoJournalScope";
import { sleepDateInputValue } from "../../lib/sleepTracker";
import { assignmentDueDetail } from "../../lib/assignmentTracker";
import { JournalActions } from "./shared";


import { WaitList } from "./FinanceExtras";
export function PurchasesPage({
  onContents,
  onCover,
}: {
  onContents: () => void;
  onCover: () => void;
}) {
  type Purchase = {
    id: string;
    title: string;
    stage: string;
    returnDate: string;
    warranty: string;
    receipt: string;
    reflection: string;
  };
  type PurchaseDraft = Omit<Purchase, "id">;
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [draft, setDraft] = useState<PurchaseDraft>({
    title: "",
    stage: "Planned",
    returnDate: "",
    warranty: "",
    receipt: "",
    reflection: "",
  });
  useMongoJournalScope({
    scope: "purchases",
    payload: { purchases },
    hydrate: payload => {
      if (Array.isArray(payload.purchases))
        setPurchases(payload.purchases as Purchase[]);
    },
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [lastPurchases, setLastPurchases] = useState<Purchase[] | null>(null);
  const today = sleepDateInputValue(new Date());
  function returnWindow(purchase: Purchase) {
    if (!purchase.returnDate || purchase.stage === "Returned") return null;
    const detail = assignmentDueDetail(purchase.returnDate, today);
    const label =
      detail.kind === "overdue"
        ? `Return window passed · ${Math.abs(detail.daysAway ?? 0)} day${Math.abs(detail.daysAway ?? 0) === 1 ? "" : "s"} ago`
        : detail.kind === "today"
          ? "Last day to return"
          : detail.kind === "tomorrow"
            ? "Return by tomorrow"
            : `${detail.daysAway} days left to return`;
    return { ...detail, label };
  }
  function removePurchase(purchase: Purchase) {
    setLastPurchases(purchases);
    setPurchases(current => current.filter(item => item.id !== purchase.id));
    if (editingId === purchase.id) setEditingId(null);
    toast(`Removed ${purchase.title}`);
  }
  const [editDraft, setEditDraft] = useState<PurchaseDraft>({
    title: "",
    stage: "Planned",
    returnDate: "",
    warranty: "",
    receipt: "",
    reflection: "",
  });
  function addPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    setPurchases(current => [
      ...current,
      { id: `${Date.now()}`, ...draft, title: draft.title.trim() },
    ]);
    toast(`${draft.title.trim()} added as ${draft.stage.toLowerCase()}`);
    setDraft({
      title: "",
      stage: "Planned",
      returnDate: "",
      warranty: "",
      receipt: "",
      reflection: "",
    });
  }
  function saveEdit(id: string) {
    if (!editDraft.title.trim()) return;
    setPurchases(current =>
      current.map(item =>
        item.id === id
          ? { id, ...editDraft, title: editDraft.title.trim() }
          : item
      )
    );
    setEditingId(null);
    toast("Purchase updated");
  }
  return (
    <section
      className="journal-spread purchases-spread glass-scope"
      aria-labelledby="purchases-title"
    >
      <div className="spread-page purchases-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">life · purchases</p>
        <h2 id="purchases-title">
          Buy with a little
          <br />
          <em>more clarity.</em>
        </h2>
        <p className="page-intro">
          Keep a quiet record of planned or completed purchases, practical
          dates, and a later reflection—without storing receipt images or
          payment details.
        </p>
        <div className="purchase-note">
          <Sparkles size={15} />
          <span>Metadata only · no payment or receipt-file storage</span>
        </div>
      </div>
      <div className="spread-page purchases-page">
        <WaitList />
        <form className="purchase-form" onSubmit={addPurchase}>
          <label>
            Item or purchase
            <input
              value={draft.title}
              onChange={event =>
                setDraft(current => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. Desk lamp"
            />
          </label>
          <div>
            <label>
              Stage
              <select
                value={draft.stage}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    stage: event.target.value,
                  }))
                }
              >
                <option>Planned</option>
                <option>Purchased</option>
                <option>Returned</option>
              </select>
            </label>
            <label>
              Return-by date
              <input
                type="date"
                value={draft.returnDate}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    returnDate: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          <label>
            Warranty or cover note
            <input
              value={draft.warranty}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  warranty: event.target.value,
                }))
              }
              placeholder="e.g. 12 months, keep provider name"
            />
          </label>
          <label>
            Receipt metadata
            <input
              value={draft.receipt}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  receipt: event.target.value,
                }))
              }
              placeholder="Store name, purchase date, or reference label only"
            />
          </label>
          <label>
            Later reflection
            <input
              value={draft.reflection}
              onChange={event =>
                setDraft(current => ({
                  ...current,
                  reflection: event.target.value,
                }))
              }
              placeholder="Was it useful, enjoyable, or worth repeating?"
            />
          </label>
          <Button className="ink-button" type="submit">
            <Plus size={15} /> Save purchase note
          </Button>
        </form>
        <div className="purchase-list">
          <div>
            <span>purchase notes</span>
            <b>
              {purchases.length} saved
              {lastPurchases && (
                <button
                  type="button"
                  className="local-undo"
                  onClick={() => {
                    setPurchases(lastPurchases);
                    setLastPurchases(null);
                    toast("Purchase restored");
                  }}
                >
                  Undo remove
                </button>
              )}
            </b>
          </div>
          {purchases.length === 0 ? (
            <small>
              Add a future purchase, a return date, or a reflection only when it
              would help you decide or remember.
            </small>
          ) : (
            purchases.map(purchase => (
              <article key={purchase.id}>
                <i>{purchase.stage.slice(0, 1)}</i>
                {editingId === purchase.id ? (
                  <div className="purchase-review-form">
                    <input
                      value={editDraft.title}
                      aria-label="Item or purchase"
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          title: event.target.value,
                        }))
                      }
                    />
                    <select
                      value={editDraft.stage}
                      aria-label="Stage"
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          stage: event.target.value,
                        }))
                      }
                    >
                      <option>Planned</option>
                      <option>Purchased</option>
                      <option>Returned</option>
                    </select>
                    <input
                      type="date"
                      aria-label="Return-by date"
                      value={editDraft.returnDate}
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          returnDate: event.target.value,
                        }))
                      }
                    />
                    <input
                      value={editDraft.warranty}
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          warranty: event.target.value,
                        }))
                      }
                      placeholder="Warranty note"
                      aria-label="Warranty note"
                    />
                    <input
                      value={editDraft.receipt}
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          receipt: event.target.value,
                        }))
                      }
                      placeholder="Receipt metadata"
                      aria-label="Receipt metadata"
                    />
                    <input
                      value={editDraft.reflection}
                      onChange={event =>
                        setEditDraft(current => ({
                          ...current,
                          reflection: event.target.value,
                        }))
                      }
                      placeholder="Later reflection"
                      aria-label="Later reflection"
                    />
                    <div>
                      <button type="button" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => saveEdit(purchase.id)}
                      >
                        Save update
                      </button>
                    </div>
                  </div>
                ) : (
                  <p>
                    <b>{purchase.title}</b>
                    <small>
                      {purchase.stage}
                      {purchase.returnDate ? (
                        <>
                          {" · "}
                          {purchase.stage === "Returned" ? "return window was " : "return by "}
                          <time dateTime={purchase.returnDate}>
                            {assignmentDueDetail(purchase.returnDate, today).exact}
                          </time>
                        </>
                      ) : null}
                    </small>
                    {returnWindow(purchase) ? (
                      <small
                        className={cn(
                          "purchase-return",
                          `is-${returnWindow(purchase)!.kind}`
                        )}
                      >
                        {returnWindow(purchase)!.label}
                      </small>
                    ) : null}
                    <em>Warranty: {purchase.warranty || "Not noted"}</em>
                    <em>Receipt metadata: {purchase.receipt || "Not noted"}</em>
                    <em>
                      Reflection: {purchase.reflection || "Not added yet"}
                    </em>
                    <span className="purchase-actions">
                      <button
                        type="button"
                        className="review-purchase"
                        onClick={() => {
                          const { id: _id, ...saved } = purchase;
                          setEditDraft(saved);
                          setEditingId(purchase.id);
                        }}
                      >
                        Review / update
                      </button>
                      <button
                        type="button"
                        className="review-purchase purchase-remove"
                        onClick={() => removePurchase(purchase)}
                        aria-label={`Remove ${purchase.title}`}
                      >
                        Remove
                      </button>
                    </span>
                  </p>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
