// Additions to the Vision Board: link a picture to a goal, and a full-screen
// slideshow of every pin (with its goal, when linked).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useExtraScope } from "../../hooks/useExtraScope";
import { useSavedScope } from "./FinanceExtras";
import { Photo, type Pin } from "./VisionBoardPage";

export function VisionExtras({ pins }: { pins: Pin[] }) {
  const [store, setStore] = useExtraScope("vision-extras", { goalFor: {} as Record<string, string> });
  const goals = (useSavedScope<{ goals?: Array<{ id: string; title: string; state: string }> }>("goals")?.goals ?? []).filter(g => g.state !== "archived");
  const [linking, setLinking] = useState("");
  const [show, setShow] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (show === null || paused || pins.length < 2) return;
    const t = window.setTimeout(() => setShow(i => (i === null ? null : (i + 1) % pins.length)), 5000);
    return () => window.clearTimeout(t);
  }, [show, paused, pins.length]);
  useEffect(() => {
    if (show === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShow(null);
      if (e.key === "ArrowRight") setShow(i => (i === null ? null : (i + 1) % pins.length));
      if (e.key === "ArrowLeft") setShow(i => (i === null ? null : (i - 1 + pins.length) % pins.length));
      if (e.key === " ") {
        e.preventDefault();
        setPaused(p => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, pins.length]);

  if (!pins.length) return null;
  const current = show === null ? null : pins[show];
  const goalTitle = (pin: Pin) => goals.find(g => g.id === store.goalFor[pin.id])?.title;

  return (
    <div className="px-card vision-extras" aria-label="Slideshow and goal links">
      <div className="px-row" style={{ flexWrap: "wrap" }}>
        <button type="button" className="px-btn is-primary" onClick={() => { setShow(0); setPaused(false); }}>
          Play slideshow
        </button>
        {goals.length > 0 && (
          <>
            <select aria-label="Picture to link" value={linking} onChange={e => setLinking(e.target.value)}>
              <option value="">Link a picture to a goal…</option>
              {pins.map((p, i) => (
                <option key={p.id} value={p.id}>
                  {p.caption || p.name || `Picture ${i + 1}`}
                  {goalTitle(p) ? ` → ${goalTitle(p)}` : ""}
                </option>
              ))}
            </select>
            {linking && (
              <select
                aria-label="Goal"
                value={store.goalFor[linking] ?? ""}
                onChange={e =>
                  setStore(s => {
                    const goalFor = { ...s.goalFor };
                    if (e.target.value) goalFor[linking] = e.target.value;
                    else delete goalFor[linking];
                    return { ...s, goalFor };
                  })
                }
              >
                <option value="">No goal</option>
                {goals.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
              </select>
            )}
          </>
        )}
      </div>
      {current &&
        createPortal(
          <div className="vision-slideshow" role="dialog" aria-modal="true" aria-label="Vision board slideshow">
            <div className="vision-slideshow-photo" key={current.id}>
              <Photo pin={current} />
            </div>
            <div className="vision-slideshow-bar">
              <span>
                {current.caption}
                {goalTitle(current) ? `${current.caption ? " · " : ""}Goal: ${goalTitle(current)}` : ""}
              </span>
              <small>{(show ?? 0) + 1} / {pins.length}</small>
              <button type="button" className="px-btn" aria-label="Previous" onClick={() => setShow(i => ((i ?? 0) - 1 + pins.length) % pins.length)}>‹</button>
              <button type="button" className="px-btn" onClick={() => setPaused(p => !p)}>{paused ? "Play" : "Pause"}</button>
              <button type="button" className="px-btn" aria-label="Next" onClick={() => setShow(i => ((i ?? 0) + 1) % pins.length)}>›</button>
              <button type="button" className="px-btn is-primary" onClick={() => setShow(null)} autoFocus>Close</button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
