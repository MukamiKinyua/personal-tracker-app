// Split out of pages/Home.tsx so this page loads only when it is opened.
import { ArrowRight } from "lucide-react";
import { JournalActions, type View, utilityItems } from "./shared";


export function UtilitiesPage({
  onContents,
  onCover,
  onNavigate,
}: {
  onContents: () => void;
  onCover: () => void;
  onNavigate: (destination: View) => void;
}) {
  return (
    <section
      className="journal-spread utilities-spread glass-scope"
      aria-labelledby="utilities-title"
    >
      <div className="spread-page utilities-intro">
        <JournalActions onContents={onContents} onCover={onCover} />
        <p className="page-kicker glass-panel-fit glass-panel-fit-kicker">shared tools</p>
        <h2 id="utilities-title">
          Quick access,
          <br />
          <em>with purpose.</em>
        </h2>
        <p className="page-intro">
          A quiet index for the tools that support more than one chapter of your
          journal.
        </p>
        <p className="utility-purpose">
          {utilityItems.length} shared tools · one clear way in
        </p>
      </div>
      <div className="spread-page utility-grid-page">
        <div className="utility-grid-heading">
          <p>Shared index</p>
          <h3>Choose a tool</h3>
          <span>Use these when something crosses chapters.</span>
        </div>
        <div className="utility-grid">
          {utilityItems.map(({ label, note, view }, index) => (
            <button
              type="button"
              key={label}
              className="utility-tile"
              aria-label={`Open ${label}`}
              onClick={() => onNavigate(view)}
            >
              <span className="utility-tile-index" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="utility-tile-copy">
                <b>{label}</b>
                <small>{note}</small>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
