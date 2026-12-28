// Digital Life: screen time measured by Android, next to what is logged by
// hand. Reuses the seven-day chart's look (digital-week-*), so measured and
// typed-in time read the same way; the card says which one it is.
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useImportedRecords, useImportOwner, useScreenTimeSource } from "@/hooks/useDeviceImports";
import { formatDuration, summariseScreenTime, todayKeyFor, type ScreenTimeRange } from "@/lib/screenTime";
import { shiftDayKey } from "@/lib/core/datetime";

const CHART_H = 120;
const LABEL_SPACE = 18;
const RANGES: { key: ScreenTimeRange; label: string }[] = [
  { key: "day", label: "Today" },
  { key: "week", label: "7 days" },
  { key: "month", label: "This month" },
];

export function ScreenTimeCard({ goalMinutes }: { goalMinutes: number }) {
  const today = todayKeyFor();
  const range = useMemo(() => ({ from: shiftDayKey(today, -62), to: today }), [today]);
  const { records, refreshing } = useImportedRecords("screen-time", range);
  const { device, signedIn } = useImportOwner();
  const source = useScreenTimeSource();
  const [view, setView] = useState<ScreenTimeRange>("week");
  const [deviceFilter, setDeviceFilter] = useState<string | null>(null);
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const summary = useMemo(
    () => summariseScreenTime(records, { today, range: view, deviceId: deviceFilter }),
    [records, today, view, deviceFilter]
  );
  const hasData = summary.daysWithData > 0;
  const { setting, status } = source;
  const connectedHere = source.supported && setting.connected;
  const revoked = connectedHere && !status.granted;

  async function connect() {
    const result = await source.connect();
    if (result === "opened-settings") toast("Find this app under Usage access, switch it on, then come back.");
    else {
      const read = await source.readNow();
      if (read.ok) toast(`Screen time imported for ${read.days} days`);
    }
  }

  async function readNow() {
    const read = await source.readNow();
    if (read.ok) toast(`Screen time updated (${read.days} days)`);
    else if (read.reason === "not-granted") toast("Usage access is off for this app in Settings.");
    else toast("Could not read screen time just now.");
  }

  async function disconnect(deleteImported: boolean) {
    await source.disconnect(deleteImported);
    setConfirmingDisconnect(false);
    toast(deleteImported ? "Disconnected, and this phone's imported screen time was deleted." : "Disconnected. What was already imported stays.");
  }

  // Nothing to show and nothing to connect here: say why, once, plainly.
  if (!source.supported && !hasData) {
    return (
      <section className="px-card screen-time-card" aria-label="Measured screen time">
        <h3 className="px-title">Measured screen time</h3>
        <p className="px-muted">
          A website cannot read how long you spend on your devices. Install the Android app and connect screen time
          there; the totals then show here as well{signedIn ? "" : " once you are signed in"}.
        </p>
      </section>
    );
  }

  const goalMs = goalMinutes * 60_000;
  const top = Math.max(goalMs, ...summary.week.map(d => d.ms ?? 0)) * 1.08 || 1;
  const plotH = CHART_H - LABEL_SPACE;
  const topApp = summary.topApps[0]?.ms ?? 1;
  const weekChange = summary.lastWeekMs ? Math.round(((summary.weekMs - summary.lastWeekMs) / summary.lastWeekMs) * 100) : null;
  const lastRead = setting.lastReadAt ? new Date(setting.lastReadAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : null;

  return (
    <section className="px-card screen-time-card" aria-label="Measured screen time">
      <h3 className="px-title">Measured screen time</h3>
      <p className="px-muted">
        {connectedHere
          ? `Read from Android on ${device?.label ?? "this phone"}${lastRead ? `, last at ${lastRead}` : ""}${setting.paused ? ". Paused." : "."}`
          : hasData
            ? `Imported from ${summary.devices.map(d => d.deviceName).join(" and ")}. Typed-in entries above are separate.`
            : "See how long you spend in each app, measured by your phone instead of typed in."}
      </p>

      {source.supported && !setting.connected && (
        <div className="screen-time-connect">
          <p>
            Android needs you to switch on <b>Usage access</b> for this app in Settings. It lets the app read which apps
            were open and for how long. Nothing else, and nothing in the background.
            {signedIn ? " The daily totals sync to your account so your other devices can show them." : " It stays on this phone until you sign in."}
          </p>
          <button type="button" className="px-btn is-primary" onClick={connect}>
            {status.granted ? "Connect screen time" : "Open Usage access settings"}
          </button>
        </div>
      )}

      {revoked && (
        <div className="screen-time-connect" role="status">
          <p>Usage access was switched off in Settings, so nothing new is being read. What was imported stays.</p>
          <button type="button" className="px-btn" onClick={connect}>Turn usage access back on</button>
        </div>
      )}

      {hasData && (
        <>
          {summary.devices.length > 1 && (
            <div className="px-row" role="radiogroup" aria-label="Which device">
              <button type="button" role="radio" aria-checked={!deviceFilter} className={deviceFilter ? "px-chip" : "px-chip is-on"} onClick={() => setDeviceFilter(null)}>
                All devices
              </button>
              {summary.devices.map(d => (
                <button key={d.deviceId} type="button" role="radio" aria-checked={deviceFilter === d.deviceId} className={deviceFilter === d.deviceId ? "px-chip is-on" : "px-chip"} onClick={() => setDeviceFilter(d.deviceId)}>
                  {d.deviceName}
                </button>
              ))}
            </div>
          )}
          <dl className="screen-time-stats">
            <div>
              <dt>Today</dt>
              <dd>{summary.todayMs === null ? "Not read yet" : formatDuration(summary.todayMs)}</dd>
              {summary.todayUnlocks !== null && <small>{summary.todayUnlocks} unlocks</small>}
            </div>
            <div>
              <dt>Daily average</dt>
              <dd>{summary.weekAverageMs === null ? "–" : formatDuration(summary.weekAverageMs)}</dd>
              <small>last 7 days</small>
            </div>
            <div>
              <dt>This week</dt>
              <dd>{formatDuration(summary.weekMs)}</dd>
              <small>{weekChange === null ? "no week before to compare" : weekChange === 0 ? "same as the week before" : `${Math.abs(weekChange)}% ${weekChange > 0 ? "more" : "less"} than the week before`}</small>
            </div>
            <div>
              <dt>This month</dt>
              <dd>{formatDuration(summary.monthMs)}</dd>
            </div>
          </dl>

          <div className="digital-week-legend" aria-hidden="true">
            <span><i className="is-within" /> Within goal</span>
            <span><i className="is-over" /> Over goal</span>
            <span><i className="is-goal" /> Goal line</span>
          </div>
          <div
            className="digital-week-plot"
            style={{ height: CHART_H }}
            role="img"
            aria-label={summary.week.map(d => `${d.day}: ${d.ms === null ? "not recorded" : formatDuration(d.ms)}`).join("; ")}
          >
            <div className="digital-week-goal" style={{ bottom: (goalMs / top) * plotH }}>
              <span>{goalMinutes} min</span>
            </div>
            {summary.week.map(d => {
              const h = d.ms ? Math.max(4, (d.ms / top) * plotH) : 0;
              return (
                <div key={d.day} className="digital-week-col" title={`${d.day}: ${d.ms === null ? "not recorded" : formatDuration(d.ms)}`}>
                  <small className="digital-week-value">{d.ms === null ? "–" : formatDuration(d.ms)}</small>
                  <div className={(d.ms ?? 0) > goalMs ? "digital-week-bar is-over" : "digital-week-bar is-within"} style={{ height: h }} />
                </div>
              );
            })}
          </div>
          <div className="digital-week-days" aria-hidden="true">
            {summary.week.map(d => (
              <small key={d.day} className={d.day === today ? "is-today" : undefined}>
                {d.day === today ? "Today" : new Date(`${d.day}T12:00:00`).toLocaleDateString([], { weekday: "short" })}
              </small>
            ))}
          </div>

          <div className="digital-week-apps">
            <div className="screen-time-apps-head">
              <span className="digital-week-apps-title">Where the time went</span>
              <div className="px-row" role="radiogroup" aria-label="Period">
                {RANGES.map(r => (
                  <button key={r.key} type="button" role="radio" aria-checked={view === r.key} className={view === r.key ? "px-chip is-on" : "px-chip"} onClick={() => setView(r.key)}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
            {summary.topApps.length ? (
              <ul>
                {summary.topApps.map(app => (
                  <li key={app.package}>
                    <span className="digital-week-app">{app.label}</span>
                    <b className="digital-week-min">{formatDuration(app.ms)}</b>
                    <i aria-hidden="true" style={{ width: `${Math.round((app.ms / topApp) * 100)}%` }} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-muted">No app time recorded for this period.</p>
            )}
          </div>
          {summary.estimated && (
            <p className="px-muted">Some older days use Android's own daily totals, which are less exact than the measured days.</p>
          )}
        </>
      )}

      {connectedHere && (
        <div className="px-row screen-time-actions">
          <button type="button" className="px-btn" onClick={readNow} disabled={source.reading || revoked}>
            {source.reading ? "Reading…" : refreshing ? "Syncing…" : "Update now"}
          </button>
          <button type="button" className="px-btn" onClick={() => source.setPaused(!setting.paused)}>
            {setting.paused ? "Resume" : "Pause"}
          </button>
          {!confirmingDisconnect ? (
            <button type="button" className="px-btn" onClick={() => setConfirmingDisconnect(true)}>Disconnect</button>
          ) : (
            <span className="screen-time-confirm" role="group" aria-label="Disconnect screen time">
              <button type="button" className="px-btn" onClick={() => disconnect(false)}>Keep what was imported</button>
              <button type="button" className="px-btn" onClick={() => disconnect(true)}>Delete it too</button>
            </span>
          )}
        </div>
      )}
      {(setting.lastError || setting.uploadError) && !revoked && <p className="px-muted" role="status">{[setting.lastError, setting.uploadError].filter(Boolean).join(" · ")}</p>}
    </section>
  );
}
