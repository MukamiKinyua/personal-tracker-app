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
| Phone's own calendar | CalendarContract | EventKit (native only) | Not possible | Not built (next) |
| Steps, sleep, heart rate | Health Connect | HealthKit (native only) | Not possible | Not built (next) |
| Location and routes | Geolocation | Web geolocation, app open only | Same | Not built |
| Home Screen widgets | 8 widgets | Native app only | Not possible | Android existing |
| Camera, photos, files | System pickers | System pickers | System pickers | Existing (attachments use pickers, no scanning) |

## How imported data is stored

Anything read from a device or platform API goes into its own server collection (`imported_records`, see `server/mongoImports.ts`). It is never mixed into what you type in by hand. Each row keeps:

- the source API (`android-usage`, and later `android-calendar` and `health-connect`);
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
- Not yet verified on the device: queued uploads draining after the connection returns. The emulator stopped responding during that run. The queue logic itself is covered by unit tests.

### iPhone (not possible for this app as it is)

Apple's Screen Time APIs (FamilyControls, DeviceActivity, ManagedSettings) need:

- a native app;
- the Family Controls entitlement, which Apple must approve for distribution;
- a Device Activity report extension.

Usage numbers can only be drawn inside that extension, and the app cannot read them or send them anywhere. So even a native iOS version could show screen time on the iPhone itself, but could not sync it to the account or other devices. A website cannot use any of this.

### Browser

Websites cannot see how long you use your device or other apps. The Digital Life card says so, and shows the Android phone's imported numbers instead.

## Not built yet: researched

**Phone calendar, Android:**

- `READ_CALENDAR` runtime permission (plus `WRITE_CALENDAR` only if creating events), read through CalendarContract.
- Each event has a stable id, so it fits the import store: one row per event occurrence, deletions handled by replacing a day range.
- Planned: choose which calendars to connect, then show them in the universal calendar marked as imported.

**Phone calendar, iPhone:** EventKit, native only. Not reachable from a website. Google Calendar sync already covers people who use Google on iPhone.

**Health Connect, Android:**

- Built into Android 14 and later; earlier versions need the Health Connect app.
- One permission per data type (steps, distance, exercise, sleep, heart rate, resting heart rate, blood pressure), asked when the person picks categories.
- Records carry their own ids and the app that wrote them, which become the external id and source.
- By default only about the 30 days before access was first granted can be read; older history needs a separate permission.
- Google Play requires a health permissions declaration before release.
- Testing needs an Android 14+ emulator. An Android 16 system image is installed but has no emulator set up yet.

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
| Android, end to end | Emulator run as described above (scripts kept outside the repo) |
