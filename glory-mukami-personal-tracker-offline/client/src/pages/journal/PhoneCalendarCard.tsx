// Integrations: the phone's own calendars, read only, on the Android app.
// Same card as Google Calendar beside it, so the two read alike. Imported
// events show on the Calendar page and the dashboard, marked "Phone calendar".
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useImportedRecords, useImportOwner, usePhoneCalendarSource } from "@/hooks/useDeviceImports";
import { CALENDAR_DAYS_AHEAD, CALENDAR_DAYS_BACK } from "@/lib/deviceCalendar";
import { shiftDayKey } from "@/lib/core/datetime";
import { useRecordStore } from "@/contexts/RecordStoreContext";

export function PhoneCalendarCard() {
  const journal = useRecordStore();
  const { device, signedIn } = useImportOwner();
  const source = usePhoneCalendarSource();
  const range = useMemo(() => ({ from: shiftDayKey(journal.today, -CALENDAR_DAYS_BACK), to: shiftDayKey(journal.today, CALENDAR_DAYS_AHEAD) }), [journal.today]);
  const { records } = useImportedRecords("calendar-event", range);
  const [confirming, setConfirming] = useState(false);
  const { setting, status, calendars } = source;
  const connectedHere = source.supported && setting.connected;
  const revoked = connectedHere && !status.granted;
  const chosen = new Set(setting.calendars ?? []);
  const devices = Array.from(new Set(records.map(record => record.deviceName)));
  const upcoming = records.filter(record => record.day >= journal.today).length;
  const lastRead = setting.lastReadAt ? new Date(setting.lastReadAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : null;

  // On the web, with nothing imported from a phone: say plainly why there is nothing to connect.
  if (!source.supported && !records.length) {
    return (
      <article className="integration-live-card">
        <div className="integration-live-heading">
          <div>
            <span>Android app only</span>
            <b>Phone calendar</b>
          </div>
        </div>
        <dl>
          <div>
            <dt>Why not here</dt>
            <dd>
              A website cannot read your phone's calendar. Connect it in the Android app and its events show here as well
              {signedIn ? "" : " once you are signed in"}. On an iPhone, Google Calendar above covers a Google calendar.
            </dd>
          </div>
        </dl>
      </article>
    );
  }

  async function connect() {
    const result = await source.connect();
    if (result === "denied") toast("Calendar access was not allowed. Press Connect again to allow it.");
    else if (result === "opened-settings") toast("Open Permissions, then Calendar, choose Allow, and come back.");
    else toast("Phone calendar connected.");
  }

  async function toggle(id: string) {
    const next = chosen.has(id) ? Array.from(chosen).filter(item => item !== id) : [...Array.from(chosen), id];
    const read = await source.chooseCalendars(next);
    if (read.ok) toast(`${read.events} event${read.events === 1 ? "" : "s"} from ${next.length} calendar${next.length === 1 ? "" : "s"}`);
  }

  async function readNow() {
    const read = await source.readNow();
    if (read.ok) toast(`Phone calendar updated: ${read.events} event${read.events === 1 ? "" : "s"}`);
    else if (read.reason === "not-granted") toast("Calendar access is off for this app in Settings.");
    else toast("Could not read the calendar just now.");
  }

  async function disconnect(deleteImported: boolean) {
    await source.disconnect(deleteImported);
    setConfirming(false);
    toast(deleteImported ? "Disconnected, and this phone's imported events were deleted." : "Disconnected. Imported events stay until you delete them.");
  }

  return (
    <article className="integration-live-card phone-calendar-card">
      <div className="integration-live-heading">
        <div>
          <span>{connectedHere ? (revoked ? "Access switched off" : setting.paused ? "Paused" : "Connected") : records.length ? "Imported from a phone" : "Not connected"}</span>
          <b>Phone calendar</b>
        </div>
        {source.supported ? (
          connectedHere && !revoked ? (
            <button type="button" disabled={source.reading} onClick={readNow}>
              {source.reading ? "Reading…" : "Update now"}
            </button>
          ) : (
            <button type="button" onClick={connect}>
              {revoked ? "Allow again" : "Connect"}
            </button>
          )
        ) : null}
      </div>
      <dl>
        <div>
          <dt>What it does</dt>
          <dd>
            Shows the events in your phone's calendars on the Calendar page and the dashboard, marked "Phone calendar".
            {` From ${CALENDAR_DAYS_BACK} days back to ${CALENDAR_DAYS_AHEAD} days ahead, updated when you open the app.`}
          </dd>
        </div>
        <div>
          <dt>Permission</dt>
          <dd>Read your calendar, asked with Android's own prompt. It never adds, changes or deletes an event on the phone.</dd>
        </div>
        <div>
          <dt>Where it goes</dt>
          <dd>
            {signedIn
              ? "Titles, times, places and calendar names are kept on this phone and in your account, so your other devices show them too."
              : "Kept on this phone only until you sign in."}
          </dd>
        </div>
        {connectedHere && calendars.length ? (
          <div>
            <dt>Calendars</dt>
            <dd>
              <ul className="phone-calendar-list">
                {calendars.map(calendar => (
                  <li key={calendar.id}>
                    <label>
                      <input type="checkbox" checked={chosen.has(calendar.id)} onChange={() => void toggle(calendar.id)} />
                      <i style={{ background: calendar.color }} aria-hidden="true" />
                      <span>
                        {calendar.name || "Calendar"}
                        {calendar.account && calendar.account !== calendar.name ? <small> · {calendar.account}</small> : null}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
        {records.length || connectedHere ? (
          <div>
            <dt>Imported</dt>
            <dd>
              {records.length} event{records.length === 1 ? "" : "s"}, {upcoming} still to come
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
            <dd>Calendar access was switched off in Settings, so nothing new is read. What was imported stays.</dd>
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
                    <button type="button" className="integration-inline-link" onClick={() => void disconnect(false)}>Disconnect, keep events</button>
                    <button type="button" className="integration-inline-link" onClick={() => void disconnect(true)}>Disconnect and delete {device?.label ? `${device.label}'s` : "this phone's"} events</button>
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
