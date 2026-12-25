/**
 * The lock screen. Shown on start when a PIN is set, after the app has been
 * away longer than the chosen delay, and whenever "hide now" is pressed.
 * Without a PIN, "hide now" shows a plain cover that a tap removes.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LOCK_CHANGED_EVENT, LOCK_EVENT, checkPin, readLock } from "@/lib/appLock";

export function AppLock() {
  const [settings, setSettings] = useState(() => readLock());
  const [locked, setLocked] = useState(() => !!readLock());
  const [cover, setCover] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const hiddenAt = useRef<number | null>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const refresh = () => setSettings(readLock());
    const now = () => {
      if (readLock()) setLocked(true);
      else setCover(true);
    };
    window.addEventListener(LOCK_CHANGED_EVENT, refresh);
    window.addEventListener(LOCK_EVENT, now);
    return () => {
      window.removeEventListener(LOCK_CHANGED_EVENT, refresh);
      window.removeEventListener(LOCK_EVENT, now);
    };
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        if (settings && settings.afterMinutes === 0) setLocked(true);
      } else if (settings && hiddenAt.current && Date.now() - hiddenAt.current >= settings.afterMinutes * 60000) {
        setLocked(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [settings]);

  useEffect(() => {
    if (locked) {
      setPin("");
      setError("");
      window.setTimeout(() => field.current?.focus(), 50);
    }
  }, [locked]);

  // Keyboard can't reach the journal behind the screen.
  useEffect(() => {
    const showing = (locked && settings) || cover;
    if (!showing) return;
    const root = document.getElementById("root");
    root?.setAttribute("inert", "");
    root?.setAttribute("aria-hidden", "true");
    return () => {
      root?.removeAttribute("inert");
      root?.removeAttribute("aria-hidden");
    };
  }, [locked, settings, cover]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (Date.now() < waitUntil) return;
    if (await checkPin(pin)) {
      setLocked(false);
      setCover(false);
      setTries(0);
      return;
    }
    const next = tries + 1;
    setTries(next);
    setPin("");
    // A short pause after every few wrong tries; never a lock-out that loses data.
    if (next % 5 === 0) {
      setWaitUntil(Date.now() + 30000);
      setError("Too many tries. Wait 30 seconds.");
      window.setTimeout(() => setError(""), 30000);
    } else setError("That PIN didn't match.");
  }

  if (locked && settings) {
    return createPortal(
      <div className="app-lock" role="dialog" aria-modal="true" aria-label="Journal locked">
        <form className="app-lock-card" onSubmit={submit}>
          <h2>Journal locked</h2>
          <p>Enter your PIN to continue.</p>
          <input
            ref={field}
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            aria-label="PIN"
            value={pin}
            onChange={e => setPin(e.target.value.replace(/\D/g, ""))}
          />
          <button type="submit" disabled={pin.length < 4 || Date.now() < waitUntil}>Unlock</button>
          <small role="status">{error}</small>
          <small className="app-lock-note">Forgot it? Clearing this site's data in the browser removes the PIN — and the journal kept on this device with it, unless you're signed in.</small>
        </form>
      </div>,
      document.body
    );
  }
  if (cover) {
    return createPortal(
      <button type="button" className="app-lock app-lock-cover" aria-label="Show the journal again" onClick={() => setCover(false)}>
        <span>Tap to return</span>
      </button>,
      document.body
    );
  }
  return null;
}
