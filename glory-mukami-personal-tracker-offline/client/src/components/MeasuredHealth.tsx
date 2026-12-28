// What Health Connect measured, shown on the Sleep page and in Workout
// Studio beside what is logged by hand. Read only here: connecting, pausing
// and deleting live on the Integrations card. Each card stays hidden until
// there is something measured, or Health Connect is connected on this phone.
import { useMemo } from "react";
import { useHealthConnectSource, useImportedRecords } from "@/hooks/useDeviceImports";
import { useRecordStore } from "@/contexts/RecordStoreContext";
import { shiftDayKey } from "@/lib/core/datetime";
import { appName, distinctSessions, formatDistance, formatMinutes, HEALTH_DAYS, onePerDay, summariseSteps } from "@/lib/healthConnect";
import type { ImportedRecord } from "@/lib/deviceImports";

const num = (record: ImportedRecord | undefined, key: string) => {
  const v = record?.value[key];
  return typeof v === "number" ? v : null;
};
const text = (record: ImportedRecord, key: string) => {
  const v = record.value[key];
  return typeof v === "string" ? v : "";
};
const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

function useHealthRange() {
  const journal = useRecordStore();
  const today = journal.today;
  return {
    today,
    range: useMemo(() => ({ from: shiftDayKey(today, -HEALTH_DAYS), to: today }), [today]),
    lastSeven: useMemo(() => Array.from({ length: 7 }, (_, i) => shiftDayKey(today, -i)), [today]),
  };
}

function ConnectedLine({ connected, empty }: { connected: boolean; empty: boolean }) {
  if (!empty || !connected) return null;
  return <p className="px-muted">Connected to Health Connect. Nothing recorded in the last 30 days yet.</p>;
}

/** Sleep page: nights Health Connect recorded, marked as measured. */
export function MeasuredSleepCard() {
  const { range, lastSeven } = useHealthRange();
  const source = useHealthConnectSource();
  const nights = distinctSessions(useImportedRecords("sleep", range).records as (ImportedRecord & { end: string | null })[]);
  const connected = source.supported && source.setting.connected && (source.setting.categories ?? []).includes("sleep");
  if (!nights.length && !connected) return null;

  const week = nights.filter(night => lastSeven.includes(night.day));
  const average = week.length ? Math.round(week.reduce((sum, night) => sum + (num(night, "asleepMin") ?? 0), 0) / week.length) : null;
  const shown = nights.slice(0, 7);

  return (
    <section className="px-card screen-time-card measured-health-card" aria-label="Measured sleep">
      <h3 className="px-title">Measured sleep</h3>
      <p className="px-muted">Recorded by your watch or sleep app through Health Connect. Nights you log above are kept separately.</p>
      <ConnectedLine connected={connected} empty={!nights.length} />
      {nights.length ? (
        <>
          <dl className="screen-time-stats">
            <div>
              <dt>Last night</dt>
              <dd>{num(nights[0], "asleepMin") === null ? "–" : formatMinutes(num(nights[0], "asleepMin")!)}</dd>
              <small>{dayLabel(nights[0].day)}</small>
            </div>
            <div>
              <dt>Average asleep</dt>
              <dd>{average === null ? "–" : formatMinutes(average)}</dd>
              <small>{week.length} of the last 7 nights</small>
            </div>
          </dl>
          <ul className="px-list">
            {shown.map(night => {
              const stages = [
                num(night, "deepMin") ? `deep ${formatMinutes(num(night, "deepMin")!)}` : "",
                num(night, "remMin") ? `REM ${formatMinutes(num(night, "remMin")!)}` : "",
                num(night, "awakeMin") ? `awake ${formatMinutes(num(night, "awakeMin")!)}` : "",
              ].filter(Boolean);
              return (
                <li key={`${night.deviceId}:${night.externalId}`}>
                  <span>
                    {dayLabel(night.day)} · {formatMinutes(num(night, "asleepMin") ?? 0)} asleep
                    <br />
                    <small>
                      {text(night, "bedtime")}–{text(night, "wakeTime")}
                      {stages.length ? ` · ${stages.join(", ")}` : ""} · {appName(text(night, "origin"))}
                    </small>
                  </span>
                  <small>Measured</small>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** Workout Studio: steps, recorded workouts and heart rate from Health Connect. */
export function MeasuredActivityCard() {
  const { today, range, lastSeven } = useHealthRange();
  const source = useHealthConnectSource();
  const stepRecords = useImportedRecords("steps", range).records;
  const sessions = distinctSessions(useImportedRecords("exercise", range).records as (ImportedRecord & { end: string | null })[]);
  const heartRecords = useImportedRecords("heart-rate", range).records;
  const chosen = source.setting.categories ?? [];
  const connected = source.supported && source.setting.connected && chosen.some(c => c === "steps" || c === "exercise" || c === "heart-rate");
  const steps = summariseSteps(stepRecords, today, lastSeven);
  const heartByDay = onePerDay(heartRecords, record => (num(record, "avgBpm") !== null ? 1 : 0) + (num(record, "restingBpm") !== null ? 1 : 0));
  const heartDays = lastSeven.map(day => heartByDay.get(day)).filter((r): r is ImportedRecord => Boolean(r));
  const resting = heartDays.map(record => num(record, "restingBpm")).filter((v): v is number => v !== null);
  const latestHeart = heartDays[0];
  const empty = !stepRecords.length && !sessions.length && !heartRecords.length;
  if (empty && !connected) return null;

  return (
    <section className="px-card screen-time-card measured-health-card" aria-label="Measured activity">
      <h3 className="px-title">Measured activity</h3>
      <p className="px-muted">From your phone, watch or fitness apps through Health Connect. Workouts you log here are kept separately.</p>
      <ConnectedLine connected={connected} empty={empty} />
      {stepRecords.length || heartDays.length ? (
        <dl className="screen-time-stats">
          {stepRecords.length ? (
            <>
              <div>
                <dt>Steps today</dt>
                <dd>{steps.today === null ? "–" : steps.today.toLocaleString()}</dd>
                <small>{steps.todayDistanceM === null ? "not read yet today" : formatDistance(steps.todayDistanceM)}</small>
              </div>
              <div>
                <dt>Daily average</dt>
                <dd>{steps.weekAverage === null ? "–" : steps.weekAverage.toLocaleString()}</dd>
                <small>{steps.best ? `best ${steps.best.steps.toLocaleString()} on ${dayLabel(steps.best.day)}` : "last 7 days"}</small>
              </div>
            </>
          ) : null}
          {heartDays.length ? (
            <div>
              <dt>Resting heart rate</dt>
              <dd>{resting.length ? `${Math.round(resting.reduce((a, b) => a + b, 0) / resting.length)} bpm` : "–"}</dd>
              <small>
                {latestHeart && num(latestHeart, "minBpm") !== null
                  ? `${dayLabel(latestHeart.day)}: ${num(latestHeart, "minBpm")}–${num(latestHeart, "maxBpm")} bpm`
                  : "7-day average"}
              </small>
            </div>
          ) : null}
        </dl>
      ) : null}
      {sessions.length ? (
        <ul className="px-list">
          {sessions.slice(0, 8).map(session => (
            <li key={`${session.deviceId}:${session.externalId}`}>
              <span>
                {text(session, "title") || text(session, "name")} · {formatMinutes(num(session, "minutes") ?? 0)}
                {num(session, "kcal") ? ` · ${num(session, "kcal")} kcal` : ""}
                <br />
                <small>
                  {dayLabel(session.day)}, {text(session, "startTime")} · {appName(text(session, "origin"))}
                </small>
              </span>
              <small>Measured</small>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
