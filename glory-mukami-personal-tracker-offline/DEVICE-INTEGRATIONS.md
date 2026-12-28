# Device integrations: what is possible, what is built, what is verified

Last updated 27 Dec 2026. Status words mean exactly this:

- **Verified on emulator**: run on the Android emulator (API 32) against a throwaway server and test account. Not run on a physical phone.
- **Verified in browser**: run in desktop Chrome or Edge against a throwaway server.
- **Unit and database tested**: automated tests only, with an isolated test database.
- **Not built**: researched only.

No iOS work has been built or tested. iOS needs a Mac with Xcode, which this project does not have.

## Summary

| Capability | Android app | iPhone / iPad | Browser | Status |
|---|---|---|---|---|
| Notifications with the app closed | Native local notifications | Web push, iOS 16.4+, Home Screen app only | Web push (Chrome, Edge, Firefox) | Android shipped earlier; web push verified in browser |
| Sync between your own devices | Yes | Yes (web) | Yes | Existing; device ids, offline queue, versioned saves |
| Screen time per app | UsageStatsManager | Not possible for this app (see below) | Not possible | **Built; verified on emulator** |
| Google Calendar | Yes (server OAuth) | Yes | Yes | Existing |
| Phone's own calendar | CalendarContract | EventKit (native only) | Not possible | **Built; verified on emulator** |
| Steps, sleep, workouts, heart rate | Health Connect | HealthKit (native only) | Not possible | **Built; verified on emulator** |
| Location and routes | Geolocation | Web geolocation, app open only | Same | Not built |
| Home Screen widgets | 8 widgets | Native app only | Not possible | Android existing |
| Camera, photos, files | System pickers | System pickers | System pickers | Existing (attachments use pickers, no scanning) |

## How imported data is stored

Anything read from a device or platform API goes into its own server collection (`imported_records`, see `server/mongoImports.ts`). It is never mixed into what you type in by hand. Each row keeps:

- the source API (`android-usage`, `android-calendar`, and later `health-connect`);
- the device that read it (device id and name);
- that API's own id for the record (the external id);
- the local day it belongs to, and the time zone it was read in;
- start and end time;
- when it was first imported and when it last changed.

(source, device, external id) is unique per account, so:

- importing the same thing twice changes nothing;
- two phones importing at once can never overwrite each other;
- disconnecting deletes only that device's rows.

On the device (`client/src/lib/deviceImports.ts`):

- each read is cached at once, so it shows offline;
- the upload waits in a queue that survives restarts and retries when the connection returns;
- a newer read of the same days replaces a queued older one.

Other devices get the records from the server and cache them too.

Whether a source is connected or paused is a per-device choice: granting access on the phone says nothing about the tablet. Deleting the account deletes all imported records.

## Screen time

### Android (built)

- **API:** UsageStatsManager, through a small native plugin (`android/.../DeviceUsagePlugin.java`).
- **Permission:** Usage access (`PACKAGE_USAGE_STATS`). Android does not show a pop-up for it; the person switches it on in Settings > Usage access. The app opens that screen when they press Connect, and never asks at start-up.
- **Measurement:**
  - Time per app is measured from foreground and background events and cut at local midnight, which is how Digital Wellbeing counts.
  - Unlocks are counted.
  - The home screen and system interface are left out.
- **History:** Android keeps those events for roughly a week to ten days. Imports start from what is still there and are kept from then on, so the history builds up and is never lost to the phone's own clean-up. For a day with no events, the phone's own daily totals are used and the page says they are less exact.
- **Manufacturers** may record differently. Each day records which method produced it.
- **Revoking:** if Usage access is switched off in Settings, the page says so and reading stops; what was imported stays.
- **Controls:** Pause, Update now, Disconnect (keep what was imported, or delete it from this phone and the account).
- **Where it shows:** the Digital Life page: today, daily average, this week compared with last week, this month, a seven-day chart against the daily goal, and the top apps for today, 7 days or the month. It shows on every signed-in device, with a device filter if more than one phone imports.
- **Before Play release:** usage access is a special permission and Google Play reviews apps that use it. Check Play's current policy and complete any declaration it asks for.
- **App names:** shown only for apps with a launcher icon, through a limited `<queries>` entry rather than the restricted `QUERY_ALL_PACKAGES`.

**Verified on emulator (API 32):**

- Connecting: the card explains Usage access, its button opens Android's Usage access screen, and coming back without granting connects nothing. After granting and returning, it connects and reads by itself.
- Accuracy: apps used on the emulator are listed by name. Settings, used for about 40 seconds by hand, showed 51 seconds. The launcher is not counted.
- Server records: the import reached the account with source, device, external id, time zone and method.
- No duplicates: "Update now" again created no extra rows.
- Revoking in Settings: detected and explained, and imported data was kept.
- Pause and disconnect: Pause is shown. Disconnect-and-delete removed this phone's rows from the account.
- Offline: data read while offline still shows on the phone.
- Queued uploads draining after the connection returns: verified later on the phone-calendar run (below), which uses the same queue.

### iPhone (not possible for this app as it is)

Apple's Screen Time APIs (FamilyControls, DeviceActivity, ManagedSettings) need:

- a native app;
- the Family Controls entitlement, which Apple must approve for distribution;
- a Device Activity report extension.

Usage numbers can only be drawn inside that extension, and the app cannot read them or send them anywhere. So even a native iOS version could show screen time on the iPhone itself, but could not sync it to the account or other devices. A website cannot use any of this.

### Browser

Websites cannot see how long you use your device or other apps. The Digital Life card says so, and shows the Android phone's imported numbers instead.

## Phone calendar

### Android (built)

- **API:** CalendarContract, through a small native plugin (`android/.../DeviceCalendarPlugin.java`). Events are read from the Instances table, so a repeating event arrives as one row per occurrence and the system has already applied moved or cancelled occurrences. Declined invitations and cancelled occurrences are left out.
- **Permission:** `READ_CALENDAR` only, asked with Android's own prompt when the person presses Connect on the Integrations page, never at start-up. The app never writes to the phone's calendar. If Android will no longer show the prompt (refused before), Connect opens the app's settings page instead, and the app connects by itself when the person comes back with Calendar allowed.
- **What is read:** 30 days back to 120 days ahead, from the calendars the person ticks (all visible ones to begin with). Up to 3,000 occurrences per read; if a read is cut short, only the days it reached are replaced, so nothing past the cut is deleted.
- **Stored:** one imported record per occurrence, external id = event id + start time. Title, times, place, all-day flag, last day, calendar name and colour. All-day events keep the days Android stores (UTC), with an exclusive end.
- **Deletions and changes:** each read names every day it covered, so an event deleted or moved on the phone disappears from those days here and in the account.
- **Where it shows:** the Calendar page (all views) and the dashboard's day list, as "Phone calendar" events under Your events, with the calendar name and place as the detail line. Multi-day events show on each day. These events cannot be edited in the app.
- **Controls:** Update now, the calendar ticks, Pause, Disconnect (keep events, or delete this phone's events from the phone and the account).
- **Refreshing:** on open and on each return to the app, at most every 15 minutes.

**Verified on emulator (API 32), 23 of 23 checks**, against a throwaway server and test account, with three local test calendars:

- Permission: Connect shows Android's prompt; Don't allow connects nothing; Connect again and Allow connects.
- Import: both calendars listed and ticked; records reach the account with source, device, time zone; a weekly event becomes 4 rows with distinct ids; past and future events inside the window come in, one 200 days ahead does not; times, place and calendar name kept; a 3-day all-day trip keeps its days.
- No duplicates: Update now again created no extra rows.
- Calendar page shows the phone events.
- An event deleted on the phone is removed on the next read.
- Unticking a calendar removes its events here and in the account; ticking it again brings them back.
- Offline: with the server unreachable, a newly included event shows on the phone and waits in the upload queue; when the server is back, the queue drains and the event reaches the account.
- Calendar access revoked in Settings: the card says so; imported events stay.
- Disconnect and delete removes this phone's events from the account.
- No script errors in the app.

Not tested: a physical phone, a Google account calendar (the emulator had local calendars only), and calendars from other manufacturers' calendar apps.

### iPhone

EventKit, native only. Not reachable from a website. Google Calendar sync already covers people who use Google on iPhone.

## Health Connect

Android app only, read only. Connected on Integrations; each kind is chosen there and asked on Health Connect's own screen.

| Kind | Stored as | Shown |
|---|---|---|
| Steps and distance | One row per local day, `steps:YYYY-MM-DD`, from Health Connect's own daily totals (overlaps between a phone and a watch removed by Health Connect) | Workout Studio; today's steps on the dashboard Workout tile |
| Sleep | One row per night, keyed by Health Connect's id, on the day you woke; minutes asleep, in bed, deep, light, REM, awake when the app recorded stages | Sleep page, "Measured sleep", beside the nights logged by hand |
| Exercise sessions | One row per session, keyed by its id, on the day it started; type name, minutes, active calories when recorded | Workout Studio |
| Heart rate | One row per day, `hr:YYYY-MM-DD`: resting average, low, high, average | Workout Studio only; never on the dashboard |

- Each read covers the last 30 days and names every one of those days as complete, so a session deleted in Health Connect disappears here on the next read. A kind that is not chosen, or is switched off in Health Connect, is left alone rather than wiped.
- Reads on open and on each return to the app, at most every 15 minutes; "Update now" on the card reads at once. Nothing in the background.
- Two phones importing the same day: the fuller day wins instead of adding them; a session seen from two devices (same start within ten minutes) shows once.
- Disconnect offers "keep readings" or "delete this phone's readings" (local cache, queue and account).
- Health Connect's "why this app needs it" link opens a plain native screen (`HealthPrivacyActivity`) saying what is read and where it goes.
- Android build: Kotlin plugin `HealthConnectPlugin.kt`, `androidx.health.connect:connect-client` 1.1.0, kotlinx-coroutines. The library needs Android 8 (API 26); the app's minSdk stays 24 with a run-time check, and the card says when a phone is too old or lacks Health Connect (with a Play Store link on Android 13 and older).
- Google Play requires a health permissions declaration before a release with these permissions.

**Verified on the Android 16 emulator (API 36, Health Connect built in), 23 of 23 checks:** permission screen shown; refusing connects nothing; allowing imports all four kinds; per-day steps (two walks added, a 45-day-old one left out), distance, sleep stages, a night without stages, workouts with and without calories, heart rate range and resting rate; no duplicates on repeat reads; Sleep page, Workout Studio and dashboard tile show it, no heart rate on the dashboard; a deleted workout removed; one kind switched off keeps its rows and the card says so; offline read kept and queued, then sent; all access taken back; disconnect and delete; the privacy screen resolves. Test readings were synthetic, written by a QA-only receiver in a temporary debug source set that was removed afterwards; the test account was on a throwaway database.

**Test caveat:** the QA writer got write access through `pm grant`, and on this emulator Health Connect left it off its Activity data-source list (so steps and calories totals came back empty) until that list was opened once in Health Connect's settings. The test opens it during setup. A real fitness app gets access through Health Connect's own screen; that this adds it to the list straight away is expected but **not verified**.

**Not tested:** a physical phone, a real watch or fitness app (Samsung Health, Fitbit, Google Fit), Android 13 and older with the Health Connect app, data older than 30 days.

## Not built yet: researched

**HealthKit, iPhone:** native iOS only.

**Location:**

- Foreground location with permission is straightforward on all three platforms.
- Continuous or background tracking (routes, trips) needs background location permission. On Android that also means Play review; on iOS it needs a native app. It also drains battery.
- Not built, and not on by default if it ever is.

**Wearables:** most watches and bands write to Health Connect or HealthKit, so those two cover them without separate vendor accounts. Direct vendor APIs (Fitbit, Garmin and so on) each need their own developer agreement and OAuth.

**Outlook calendar:** Microsoft Graph with OAuth. **Apple iCloud calendar:** no public web API apart from CalDAV with an app-specific password.

## Tests

| Area | Tests |
|---|---|
| Import store (server, isolated test database) | `server/imports.integration.test.ts`: idempotent upsert, in-place update, two devices kept apart, account isolation, per-device delete |
| Device engine and screen-time maths | `client/src/lib/deviceImports.test.ts`: cache, offline queue and retry, newer read replaces queued, server merge keeps pending, disconnect, day-safe chunking, weekly and monthly totals, multi-device |
| Phone calendar mapping and display | `client/src/lib/deviceCalendar.test.ts`: one record per occurrence, all-day days in UTC, truncated reads, calendar display across days, upload split at 60 days |
| Health Connect mapping and summaries | `client/src/lib/healthConnect.test.ts`: per-day steps and heart rate, sleep on the wake day with stages, workouts named with calories, categories not granted left alone, empty reads still claim their days, two-device de-duplication |
| Android, end to end | Emulator runs as described above (scripts kept outside the repo) |
