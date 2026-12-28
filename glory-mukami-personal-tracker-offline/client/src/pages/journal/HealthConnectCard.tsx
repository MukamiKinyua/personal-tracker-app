// Integrations: Health Connect, read only, on the Android app. Same card as
// the phone calendar beside it. Readings show on the Sleep page and in
// Workout Studio, marked as measured.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useHealthConnectSource, useImportedRecords, useImportOwner } from "@/hooks/useDeviceImports";
import { HEALTH_CATEGORIES, HEALTH_CATEGORY_LABELS, HEALTH_DAYS, type HealthCategory } from "@/lib/healthConnect";
import { shiftDayKey } from "@/lib/core/datetime";
import { useRecordStore } from "@/contexts/RecordStoreContext";

const WHERE: Record<HealthCategory, string> = {
  steps: "Workout Studio, and the day's steps on the dashboard",
  sleep: "the Sleep page, beside the nights you log by hand",
  exercise: "Workout Studio, with duration and active calories when the app recorded them",
  "heart-rate": "Workout Studio only (resting rate and the day's range); not on the dashboard",
};

export function HealthConnectCard() {
  const journal = useRecordStore();
  const { device, signedIn } = useImportOwner();
  const source = useHealthConnectSource();
  const range = useMemo(() => ({ from: shiftDayKey(journal.today, -HEALTH_DAYS), to: journal.today }), [journal.today]);
  const steps = useImportedRecords("steps", range).records;
  const sleep = useImportedRecords("sleep", range).records;
  const exercise = useImportedRecords("exercise", range).records;
  const heart = useImportedRecords("heart-rate", range).records;
  const counts: Record<HealthCategory, number> = { steps: steps.length, sleep: sleep.length, exercise: exercise.length, "heart-rate": heart.length };
  const total = steps.length + sleep.length + exercise.length + heart.length;
  const [confirming, setConfirming] = useState(false);
  const { setting, status } = source;
  const [picked, setPicked] = useState<HealthCategory[] | null>(null);
  const chosen = picked ?? ((setting.categories?.length ? setting.categories : HEALTH_CATEGORIES) as HealthCategory[]);
  const connectedHere = source.supported && setting.connected;
  const grantedChosen = chosen.filter(category => status.granted.includes(category));
  const revoked = connectedHere && source.checked && grantedChosen.length === 0;
  const devices = Array.from(new Set([...steps, ...sleep, ...exercise, ...heart].map(record => record.deviceName)));
  const lastRead = setting.lastReadAt ? new Date(setting.lastReadAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : null;

  if (!source.supported && !total) {
    return (
      <article className="integration-live-card">
        <div className="integration-live-heading">
          <div>
            <span>Android app only</span>
            <b>Health Connect</b>
          </div>
        </div>
        <dl>
          <div>
            <dt>Why not here</dt>
            <dd>
              A website cannot read your health data. Connect Health Connect in the Android app and your steps, sleep,
              workouts and heart rate show here as well{signedIn ? "" : " once you are signed in"}.
            </dd>
          </div>
        </dl>
      </article>
    );
  }

  const unavailable = source.supported && source.checked && !status.available;

  async function connect(categories = chosen) {
    if (!categories.length) {
      toast("Choose at least one kind of data first.");
      return;
    }
    const result = await source.connect(categories);
    if (result === "opened-install") toast("Install or update Health Connect, then come back and press Connect.");
    else if (result === "unavailable") toast("Health Connect is not available on this phone.");
    else if (result === "denied") toast("Nothing was allowed. If Health Connect did not ask, open its settings below and allow this app there.");
    else {
      setPicked(null);
      toast("Health Connect connected.");
    }
  }

  async function toggle(category: HealthCategory) {
    const next = chosen.includes(category) ? chosen.filter(item => item !== category) : [...chosen, category];
    if (!connectedHere) {
      setPicked(next);
      return;
    }
    if (!next.length) {
      toast("Keep at least one, or disconnect instead.");
      return;
    }
    await connect(next);
  }

  async function readNow() {
    const read = await source.readNow();
    if (read.ok) toast(`Health Connect updated: ${read.records} reading${read.records === 1 ? "" : "s"}`);
    else if (read.reason === "not-granted") toast("Health Connect access is off for this app.");
    else toast("Could not read Health Connect just now.");
  }

  async function disconnect(deleteImported: boolean) {
    await source.disconnect(deleteImported);
    setConfirming(false);
    toast(deleteImported ? "Disconnected, and this phone's health readings were deleted." : "Disconnected. What was imported stays until you delete it.");
  }

  return (
    <article className="integration-live-card health-connect-card">
      <div className="integration-live-heading">
        <div>
          <span>
            {unavailable
              ? status.needsUpdate ? "Needs Health Connect" : "Not available on this phone"
              : connectedHere ? (revoked ? "Access switched off" : setting.paused ? "Paused" : "Connected") : total ? "Imported from a phone" : "Not connected"}
          </span>
          <b>Health Connect</b>
        </div>
        {source.supported && !unavailable ? (
          connectedHere && !revoked ? (
            <button type="button" disabled={source.reading} onClick={readNow}>
              {source.reading ? "Reading…" : "Update now"}
            </button>
          ) : (
            <button type="button" onClick={() => void connect()}>
              {revoked ? "Allow again" : "Connect"}
            </button>
          )
        ) : unavailable && status.needsUpdate ? (
          <button type="button" onClick={() => void source.openInstall()}>Get Health Connect</button>
        ) : null}
      </div>
      <dl>
        <div>
          <dt>What it does</dt>
          <dd>
            Brings in what your phone, watch or fitness apps already save to Health Connect, so you do not type it twice.
            {` The last ${HEALTH_DAYS} days, updated when you open the app.`}
          </dd>
        </div>
        {unavailable ? (
          <div>
            <dt>Why not</dt>
            <dd>
              {status.needsUpdate
                ? "Health Connect is missing or out of date on this phone. On Android 13 and older it is an app from the Play Store; on Android 14 and later it is built in."
                : (status.sdk ?? 26) < 26
                  ? "Health Connect needs Android 8 or newer."
                  : "This phone does not offer Health Connect."}
            </dd>
          </div>
        ) : null}
        {source.supported && !unavailable ? (
          <div>
            <dt>What to bring in</dt>
            <dd>
              <ul className="phone-calendar-list">
                {HEALTH_CATEGORIES.map(category => (
                  <li key={category}>
                    <label>
                      <input type="checkbox" checked={chosen.includes(category)} onChange={() => void toggle(category)} />
                      <span>
                        {HEALTH_CATEGORY_LABELS[category]}
                        <small>
                          {" "}· {WHERE[category]}
                          {connectedHere && chosen.includes(category) && !status.granted.includes(category) ? " · switched off in Health Connect" : ""}
                        </small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Permission</dt>
          <dd>
            Each kind is asked separately on Health Connect's own screen. The journal only reads; it never writes to Health
            Connect.{source.supported && !unavailable ? " " : ""}
            {source.supported && !unavailable ? (
              <button type="button" className="integration-inline-link" onClick={() => void source.openSettings()}>Open Health Connect settings</button>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Where it goes</dt>
          <dd>
            {signedIn
              ? "Day totals and sessions are kept on this phone and in your account, so your other devices show them too. Not shared, not used for advertising."
              : "Kept on this phone only until you sign in."}
          </dd>
        </div>
        {total || connectedHere ? (
          <div>
            <dt>Imported</dt>
            <dd>
              {HEALTH_CATEGORIES.filter(category => counts[category])
                .map(category => {
                  const n = counts[category];
                  const s = n === 1 ? "" : "s";
                  const noun = category === "steps" ? `day${s} of steps` : category === "heart-rate" ? `day${s} of heart rate` : category === "sleep" ? `night${s} of sleep` : `workout${s}`;
                  return `${n} ${noun}`;
                })
                .join(", ") || "Nothing yet"}
              {devices.length ? ` · from ${devices.join(" and ")}` : ""}
              {connectedHere && lastRead ? ` · last read ${lastRead}` : ""}
              {setting.lastError ? ` · ${setting.lastError}` : ""}
              {setting.uploadError ? ` · ${setting.uploadError}` : ""}
            </dd>
          </div>
        ) : null}
        {revoked ? (
          <div>
            <dt>Access</dt>
            <dd>Health Connect access was switched off, so nothing new is read. What was imported stays.</dd>
          </div>
        ) : null}
        {connectedHere ? (
          <div>
            <dt>Pause or disconnect</dt>
            <dd>
              <span className="phone-calendar-actions">
                <button type="button" className="integration-inline-link" onClick={() => source.setPaused(!setting.paused)}>
                  {setting.paused ? "Resume" : "Pause"}
                </button>
                {confirming ? (
                  <>
                    <button type="button" className="integration-inline-link" onClick={() => void disconnect(false)}>Disconnect, keep readings</button>
                    <button type="button" className="integration-inline-link" onClick={() => void disconnect(true)}>Disconnect and delete {device?.label ? `${device.label}'s` : "this phone's"} readings</button>
                    <button type="button" className="integration-inline-link" onClick={() => setConfirming(false)}>Cancel</button>
                  </>
                ) : (
                  <button type="button" className="integration-inline-link" onClick={() => setConfirming(true)}>Disconnect</button>
                )}
              </span>
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}
