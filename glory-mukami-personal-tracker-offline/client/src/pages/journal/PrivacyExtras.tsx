// Privacy addition: set up the PIN lock and explain the hide-now button.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { TEXT_SIZES, readTextSize, saveTextSize, type TextSize } from "@/lib/textSize";
import { LOCK_CHANGED_EVENT, checkPin, lockNow, readLock, removePin, setLockDelay, setPin, validPin } from "@/lib/appLock";

const DELAYS: Array<[number, string]> = [
  [0, "As soon as I leave"],
  [1, "After 1 minute away"],
  [5, "After 5 minutes away"],
  [15, "After 15 minutes away"],
];

export function AppLockSettings() {
  const [settings, setSettings] = useState(() => readLock());
  const [mode, setMode] = useState<"idle" | "set" | "remove">("idle");
  const [first, setFirst] = useState("");
  const [again, setAgain] = useState("");
  const [current, setCurrent] = useState("");
  const [delay, setDelay] = useState(settings?.afterMinutes ?? 5);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const refresh = () => setSettings(readLock());
    window.addEventListener(LOCK_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(LOCK_CHANGED_EVENT, refresh);
  }, []);

  function reset() {
    setMode("idle");
    setFirst("");
    setAgain("");
    setCurrent("");
    setMessage("");
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (settings && !(await checkPin(current))) return setMessage("Your current PIN didn't match.");
    if (!validPin(first)) return setMessage("Use 4 to 8 digits.");
    if (first !== again) return setMessage("The two PINs don't match.");
    await setPin(first, delay);
    toast(settings ? "PIN changed" : "PIN lock is on");
    reset();
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    if (!(await checkPin(current))) return setMessage("That PIN didn't match.");
    removePin();
    toast("PIN lock is off");
    reset();
  }

  const pinInput = (label: string, value: string, set: (v: string) => void) => (
    <input type="password" inputMode="numeric" autoComplete="off" maxLength={8} aria-label={label} placeholder={label} value={value} onChange={e => set(e.target.value.replace(/\D/g, ""))} />
  );

  return (
    <section className="px-card" aria-label="App lock">
      <h3 className="px-title">Lock with a PIN</h3>
      <p>
        Covers the journal until the PIN is entered, on this device only. It keeps a glance from someone nearby; it does not encrypt
        what is stored here.
      </p>
      {settings ? (
        <div className="px-stack">
          <div className="px-row">
            <span>PIN lock is on</span>
            <select
              aria-label="When to lock"
              value={settings.afterMinutes}
              onChange={e => {
                setLockDelay(Number(e.target.value));
                setDelay(Number(e.target.value));
              }}
            >
              {DELAYS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
            </select>
          </div>
          {mode === "idle" && (
            <div className="px-row">
              <button type="button" className="px-btn" onClick={() => setMode("set")}>Change PIN</button>
              <button type="button" className="px-btn is-quiet" onClick={() => setMode("remove")}>Turn off</button>
              <button type="button" className="px-btn is-quiet" onClick={lockNow}>Lock now</button>
            </div>
          )}
        </div>
      ) : (
        mode === "idle" && <button type="button" className="px-btn is-primary" onClick={() => setMode("set")}>Set a PIN</button>
      )}

      {mode === "set" && (
        <form className="px-stack" onSubmit={save}>
          {settings && pinInput("Current PIN", current, setCurrent)}
          {pinInput("New PIN (4–8 digits)", first, setFirst)}
          {pinInput("New PIN again", again, setAgain)}
          {!settings && (
            <select aria-label="When to lock" value={delay} onChange={e => setDelay(Number(e.target.value))}>
              {DELAYS.map(([m, l]) => <option key={m} value={m}>{l}</option>)}
            </select>
          )}
          <div className="px-row">
            <button type="submit" className="px-btn is-primary">Save PIN</button>
            <button type="button" className="px-btn is-quiet" onClick={reset}>Cancel</button>
          </div>
        </form>
      )}
      {mode === "remove" && (
        <form className="px-row" onSubmit={remove}>
          {pinInput("Current PIN", current, setCurrent)}
          <button type="submit" className="px-btn">Turn off</button>
          <button type="button" className="px-btn is-quiet" onClick={reset}>Cancel</button>
        </form>
      )}
      {message && <small role="alert">{message}</small>}
      <small>
        The eye button in the bottom corner hides everything at once, on any page. With a PIN set it locks; without one, a tap brings
        the journal back. Fingerprint unlock isn't available yet.
      </small>
    </section>
  );
}

/** Text size for this device: smaller by default, one tap to change. */
export function TextSizeSetting() {
  const [size, setSize] = useState<TextSize>(() => readTextSize());
  return (
    <section className="px-card" aria-label="Text size">
      <h3 className="px-title">Text size</h3>
      <p>Sets how large the writing is across the whole app on this device.</p>
      <div className="px-row" role="radiogroup" aria-label="Text size" style={{ marginTop: 10 }}>
        {TEXT_SIZES.map(option => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={size === option.id}
            className={size === option.id ? "px-chip is-on" : "px-chip"}
            onClick={() => {
              setSize(option.id);
              saveTextSize(option.id);
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}
