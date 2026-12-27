// "Arrange dashboard": choose which cards show, their order, width and
// density. Changes apply at once and are saved with the account like a page.
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  arrangeCards,
  DASHBOARD_CARDS,
  DEFAULT_LAYOUT,
  fullOrder,
  moveCard,
  toggleIn,
  type DashboardCardId,
  type DashboardLayout,
} from "@/lib/dashboardLayout";

const LABEL = Object.fromEntries(DASHBOARD_CARDS.map(card => [card.id, card.label])) as Record<DashboardCardId, string>;

export function DashboardArrange({
  layout,
  onChange,
  onClose,
}: {
  layout: DashboardLayout;
  onChange: (next: DashboardLayout) => void;
  onClose: () => void;
}) {
  const shown = arrangeCards(layout);
  const hidden = fullOrder(layout).filter(id => layout.hidden.includes(id));
  const changed = JSON.stringify(layout) !== JSON.stringify(DEFAULT_LAYOUT);

  const row = (id: DashboardCardId) => {
    const isHidden = layout.hidden.includes(id);
    const at = shown.indexOf(id);
    const canUp = !isHidden && moveCard(layout, id, -1) !== layout;
    const canDown = !isHidden && moveCard(layout, id, 1) !== layout;
    const on = (key: "wide" | "pinned" | "collapsed") => layout[key].includes(id);
    return (
      <li key={id} className={isHidden ? "is-hidden" : ""}>
        <span className="ld-arrange-name">
          {isHidden ? null : <small>{at + 1}</small>}
          {LABEL[id]}
        </span>
        <span className="ld-arrange-tools">
          <button type="button" className="cc-icon" disabled={!canUp} onClick={() => onChange(moveCard(layout, id, -1))} aria-label={`Move ${LABEL[id]} up`}><ChevronUp size={15} /></button>
          <button type="button" className="cc-icon" disabled={!canDown} onClick={() => onChange(moveCard(layout, id, 1))} aria-label={`Move ${LABEL[id]} down`}><ChevronDown size={15} /></button>
          {isHidden ? null : (
            <>
              <button type="button" className={`ld-pill${on("pinned") ? " is-on" : ""}`} aria-pressed={on("pinned")} onClick={() => onChange(toggleIn(layout, "pinned", id))} aria-label={`Pin ${LABEL[id]} to the top`}>Pin</button>
              {id === "day" ? null : (
                <button type="button" className={`ld-pill${on("wide") ? " is-on" : ""}`} aria-pressed={on("wide")} onClick={() => onChange(toggleIn(layout, "wide", id))} aria-label={`${LABEL[id]} full width`}>Wide</button>
              )}
              <button type="button" className={`ld-pill${on("collapsed") ? " is-on" : ""}`} aria-pressed={on("collapsed")} onClick={() => onChange(toggleIn(layout, "collapsed", id))} aria-label={`Fold ${LABEL[id]} to its title`}>Fold</button>
            </>
          )}
          <button type="button" className={`ld-pill${isHidden ? "" : " is-on"}`} aria-pressed={!isHidden} onClick={() => onChange(toggleIn(layout, "hidden", id))} aria-label={`${isHidden ? "Show" : "Hide"} ${LABEL[id]}`}>
            {isHidden ? "Show" : "Shown"}
          </button>
        </span>
      </li>
    );
  };

  return (
    <section className="ld-cell ld-glass ld-arrange" aria-label="Arrange dashboard" style={{ ["--accent" as string]: "var(--ld-tasks)" }}>
      <div className="ld-cell-head">
        <span className="ld-label">arrange dashboard</span>
        <span className="ld-count">saved to your account</span>
      </div>
      <p className="ld-muted">Changes show straight away. Pin keeps a card at the top, Wide gives it the whole row, Fold leaves only its title.</p>
      <ul className="ld-arrange-list">{shown.map(row)}</ul>
      {hidden.length ? (
        <>
          <span className="ld-label ld-arrange-sub">hidden <small>{hidden.length}</small></span>
          <ul className="ld-arrange-list">{hidden.map(row)}</ul>
        </>
      ) : null}
      <div className="ld-arrange-foot">
        <div className="ld-pill-row" role="radiogroup" aria-label="Spacing">
          {(["comfortable", "compact"] as const).map(density => (
            <button type="button" key={density} role="radio" aria-checked={layout.density === density} className={`ld-pill${layout.density === density ? " is-on" : ""}`} onClick={() => onChange({ ...layout, density })}>
              {density === "comfortable" ? "Roomy" : "Compact"}
            </button>
          ))}
        </div>
        <span className="ld-arrange-actions">
          <button type="button" className="ld-act" disabled={!changed} onClick={() => onChange(DEFAULT_LAYOUT)}>Reset layout</button>
          <button type="button" className="ld-act" onClick={onClose}>Done</button>
        </span>
      </div>
    </section>
  );
}
