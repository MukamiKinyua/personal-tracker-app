# QA Report — Personal Tracker (round 2)

- **Date:** 26 Dec 2026
- **Branch:** `calendar-and-usability`. The changes in this report are not committed.
- **Tester:** Claude Code (automated)
- **Environment:** Windows 11, Node 24.13, Chrome (headless control over CDP)
- **Round 1:** the 25 Dec report is in git history at `49e7c6d`.

**Test-type key:**
- **CI**: code inspection
- **MOCK**: automated with mocks
- **INT**: real integration with an isolated database
- **E2E**: against a running production build, over HTTP or in a real browser

**Data safety:**
- Every database and end-to-end test ran against a throwaway in-memory MongoDB on 127.0.0.1:27999 (`qa_e2e`).
- Those tests used synthetic users (A, B, C), a test-only JWT secret, and a production build served on :3200.
- The real journal (dev server :3000) was only viewed, never written to.
- Nothing was deployed. No credentials were changed or shown. The real `.env` was not touched.

**One incident:**
- **What happened:** the first local production build had the hosted API address baked in from `.env` (`VITE_API_URL`). For a few seconds, one test tab sent requests with a throwaway test token to the hosted server.
- **Result:** the hosted server rejected every request with 403. The token was signed with a fake test secret, so it could not have been accepted, and nothing was written.
- **Change made:** test builds now use `VITE_API_URL=/`.

---

## A. Release decision

**Web app: READY WITH ACCEPTED RISKS.**

**Android app: INCONCLUSIVE.** A debug APK was built and tested on an emulator (Android 12, API 32): start-up with no reachable server, navigation, saving, totals, and persistence after a force-stop all pass. Not tested:
- a real phone;
- signed-in sync from the phone;
- native notifications;
- the home-screen widget;
- a release-signed build.

### Most important finding

Testing in a real browser found **two pre-existing defects that a person would hit every day**. Neither was visible in unit tests.

| Defect | What it did |
|---|---|
| Runaway sync loop | While signed in, the app sent `records.pull` and `devices.register` about 160 times a second each: 789 of each in 5 seconds. This drains battery and data, and loads the hosted server. |
| Blank screen offline | Opening the app with no connection showed an empty screen indefinitely. A signed-in person offline would also have been treated as signed out, and shown an empty guest journal instead of their own. |

Both are fixed and verified in the browser:
- The loop is down to 3 calls per page load.
- The offline app now opens on the person's own journal.

### Results after fixes

| Check | Type | Result |
|---|---|---|
| Type check (`tsc --noEmit`) | CI | pass |
| Unit, component and database tests (`RUN_DB_TESTS=1 vitest run`) | MOCK + INT | **927 pass**, 1 skipped (live production DB ping, intentionally not run) |
| Signed-in API end-to-end tests | E2E | 33 / 33 |
| Sessions, device revoke and rate-limit end-to-end tests | E2E | 11 / 11 |
| Offline and multi-device page-save test, in a real browser | E2E | 15 / 15, three runs in a row |
| Session edges in a real browser (expired session, offline after expiry, sign-out) | E2E | 8 / 8 |
| Android debug APK on an emulator (Medium Phone, API 32) | E2E | build OK with JDK 21; 9 / 9 checks (see section E2) |
| Production dependency audit (`pnpm audit --prod`) | CI | 0 vulnerabilities |
| Accessibility (axe-core, WCAG 2.2 A/AA, 12 pages × 2 widths) | E2E | 2 rule types fail (see section D) |
| Layout sweep (51 views × 19 screen sizes, demo build) | E2E | 0 overflow in 969 checks; 1 unlabelled field (fixed) |
| Load (autocannon, 10 s, local machine) | E2E | 0 errors; p99 under 100 ms at 50–100 connections |

---

## B. Defects found and fixed in this round

Severity is about the effect on a real person: **High** means data loss, a blank or unusable app, or a security gap.

| # | Sev | Area | Defect | Fix | Proof |
|---|---|---|---|---|---|
| D1 | High | Sync | Endless request loop while signed in. `runSync` depended on whole mutation objects, which change on every status change. Each sync therefore re-created `runSync` and re-ran the "opened" sync. (pre-existing) | Depend only on the stable `mutateAsync` functions (`RecordStoreContext.tsx`). | Browser probe: 789 → 3 calls per load |
| D2 | High | Offline | Blank screen when the server can't be reached. A never-answered `auth.me` returns to "pending" on refetch; the sign-in gate unmounted the app; the remount refetched again. (pre-existing) | `loading` is true only until the first check settles (`useAuth.ts`). | SYNC-05, screenshot |
| D3 | High | Offline | A signed-in person opening the app offline was treated as a guest, so their journal looked empty and edits went to the guest copy. (pre-existing) | Remember the last account the server confirmed. Use it only while the server is unreachable. Clear it when the server says signed out, and on sign-out. | SYNC-05 to SYNC-07 |
| D4 | High | Sync | Whole-page saves (finances, habits and the rest) were last-write-wins. A stale tab or phone silently overwrote newer changes from another device. | Versioned saves: the server refuses a save made from an old version. The device keeps its own copy as a backup, shows the newer copy, and tells the person. Offline edits are marked unsaved and upload on reconnect. | 3 INT tests (including an 8-way race with exactly one winner) + SYNC-08 to SYNC-13 |
| D5 | High | Security | Revoking a device in Account did not end that device's session. | Revoking ends all older sessions; the revoking device gets a fresh one. | API QA2: the revoked token gets 401 |
| D6 | Medium | Security | No request limit on sign-in and two-step endpoints. | 30 attempts per 10 minutes per IP, then 429 with `Retry-After` (`TRUST_PROXY_HOPS` documented in DEPLOY.md). | 4 unit tests + E2E: attempt 31 gets 429 |
| D7 | Medium | Money | Money was summed in floating point (0.1 + 0.2 ≠ 0.3), so totals, budgets and the running balance could round to the wrong cent. | All money sums and rounding are done in cents. | 4 unit tests |
| D8 | Medium | Security | CSV export allowed spreadsheet formula injection (`=HYPERLINK(...)`). | Cells starting with `= + - @` or a tab or return are prefixed with `'`. | unit test |
| D9 | Medium | Habits | The dashboard streak broke on rest days and unscheduled days, so it disagreed with the Habits page. | One shared, schedule-aware `habitStreak`. | 5 unit tests |
| D10 | Low | Files | Two identical uploads at the same moment left orphaned file chunks and threw an error. | Lose the race cleanly: delete own chunks and return the winner. | INT test |
| D11 | Low | Goals and Studies | A blank manual progress showed "NaN%"; non-finite scores corrupted the grade average. | Treat them as 0 or ignore them. | 2 unit tests |
| D12 | Low | Money | Invalid amounts were silently ignored on Add. | Plain inline messages (amount, too large, missing category, date). | CI + screenshot |
| D13 | Low | Notifications | The preview said assignment and document reminders were phone-only; they also work in the browser. The page also didn't show what was actually coming. | Corrected wording and added a "coming up · next 7 days" list from the real planners. | 3 unit tests + screenshot |
| D15 | Low (a11y) | Goals | The "review note" box on finished goals had no label for screen readers. | `aria-label="Review note for <goal>"` (attribute only, no visual change). | layout sweep finding; type-checked |
| D14 | Test | Tests | The PIN test was flaky: about 4.5 s of deliberate key-derivation against a 5 s limit. The router test expected the old call shape. | Raised that test's limit to 20 s. Updated the router test and added a `baseVersion` pass-through test. | full suite green |

---

## C. Defects and risks still open (accepted or recommended)

| # | Sev | Area | Issue | Recommendation |
|---|---|---|---|---|
| O1 | High (a11y) | All pages | Pinch-zoom is disabled (`maximum-scale=1`), an axe "critical" violation of WCAG 1.4.4. It was kept so the phone app doesn't zoom on input focus. | Remove `maximum-scale=1` and use inputs of 16px or larger to prevent focus zoom. Needs a check on a real phone. |
| O2 | Medium (a11y) | Habits and Wellbeing year grid | 288 cells are smaller than 24px at desktop width (WCAG 2.5.8). | Larger cells, or a list or keyboard alternative. This is a visual change, so it needs the owner's approval. |
| O3 | Medium | Sync | The journal-shell settings save (Home) is still unversioned (last-write-wins). | Use the same `baseVersion` flow. |
| O4 | Low | Sync | Conflict backups are kept on the device, but there's no screen to view or restore them. | Add a "recovered copies" list under Privacy or Export. |
| O5 | Low | Sync | An edit made in the ~0.5 s between the server copy arriving and the save debounce can be marked as synced without uploading. | Compare fingerprints at hydrate time. |
| O6 | Low | Sleep | Sleep duration ignores daylight-saving changes. | Use dates with time zones for the calculation. |
| O7 | Low | Files | The storage-quota check and the upload are not atomic, so two uploads at once can slightly exceed the quota. | Check the quota in the same database operation as the upload. |
| O8 | Low | Performance | The main CSS bundle is 803 kB (122 kB gzip); the main JS is 721 kB (216 kB gzip). | Split per page. |
| O9 | Info | Dependencies | 100 dev-tool advisories (7 critical) in vite, vitest, rollup and others. None are in the production bundle. | Upgrade the dev toolchain. |
| O10 | Info | Build | A local production build reads `VITE_API_URL` from `.env` and talks to the hosted server. | Use `VITE_API_URL=/` for local and test builds; noted in this report. |
| O11 | Low | Android build | Capacitor 8 needs JDK 21. Gradle fails with "invalid source release: 21" under Android Studio's bundled JDK 17. | Set `JAVA_HOME` to a JDK 21 (installed at `C:\Program Files\Java\jdk-21`), or note it in DEPLOY.md. |
| O12 | Low | Android | At start-up Capacitor logs "Error injecting safe area CSS: Cannot read properties of null (reading 'style')" four times. It runs before the page body exists. No visible effect on the emulator. | Check on a real phone with a notch or punch-hole. |
| O13 | Check | Android | On the emulator's software renderer, the finance page heading looked doubled or outlined. | Look at it on a real phone before treating it as a defect. |
| O14 | Medium | Android | The APK is 186 MB, almost all of it bundled media. | Compress the exercise videos, or download them on demand. |

### C2. Unused code (Knip 5 scan, then each item checked by hand)

**Method:** Knip traced imports from every entry point. Each reported name was then searched across `client/src`, `server` and `shared`, including tests. A name is listed as unused only if its definition is the only place it appears.

**Removed on 26 Dec, with the owner's approval:** everything in the table below.
- `server/storage.ts` was deleted entirely: once the old route went, nothing used `storagePut` either.
- `ForbiddenError` and the `HttpError` base class stay, because `sdk.ts` uses them.
- The `pruneLinks` and `EntityKind` imports that only the removed code used are gone.

**After removal:**
- type check passes;
- 927 tests pass, 1 skipped;
- the production build succeeds;
- the built server starts and serves the app;
- `/api/documents/upload` now returns 404.

**What was removed:**

| Where | What | Why it's there |
|---|---|---|
| `server/db.ts` | `getJournalState`, `upsertJournalState`, `listJournalEvents`, `recordJournalEvent` | Old MySQL (Drizzle) journal storage, replaced by `mongoJournal.ts`. The `recordJournalEvent` in Home.tsx is the tRPC call, not this function. |
| `server/_core/index.ts` + `server/storage.ts` | the `/api/documents/upload` route, `storageGet`, `storageGetSignedUrl` | Old upload path. The client uploads through `/api/files` (`filesRoutes.ts`) and never calls this route. |
| `shared/_core/errors.ts` | `HttpError`, `BadRequestError`, `UnauthorizedError`, `NotFoundError` | Starter-template error classes, never imported. |
| client | `useScopeRecords`, `scheduleDaily` (native.ts), `purgeRecord`, `getRecord` (recordStore.ts), `undoToastLabel`, `VISION_TRICKS`, `resetUpcomingForTests` | Left behind after features were reworked. |
| `package.json` | `autoprefixer`, `postcss` (dev) | No PostCSS config; Tailwind runs through its Vite plugin. |

**Reported by Knip but in use (false positives):**
- `client/sw/service-worker.js`: built by `vite.config.ts`.
- The fontsource packages: imported from `fonts.css`.
- `@vitest/coverage-v8`: used by `vitest --coverage`.
- `client/public/__manus__/debug-collector.js`: injected by a Vite plugin in development only.
- The 72 files under `android/app/src/main/assets/public`: build output, not tracked in git.

**Exported but only used inside their own file:** about 40 constants and helpers, plus 58 types. This is harmless; dropping the `export` would only tidy up.

**Dormant, not dead:** the Manus OAuth layer (`_core/oauth.ts`, `sdk.ts`, `manusTypes.ts`, `/api/oauth/callback`).
- It only does anything when `VITE_OAUTH_PORTAL_URL` and `OAUTH_SERVER_URL` are set. They are empty in `.env.example`.
- `sdk.authenticateRequest` itself is still in use.
- Removing it is a design decision, not clean-up.

---

## D. Accessibility (axe-core 4.x, WCAG 2.0/2.1/2.2 A and AA)

**What was scanned:** the production build on the throwaway server, signed in as a test user. 12 pages (overview, calendar, tasks, finances, habits, notifications, sleep, wellbeing, productivity, projects, goals, security), each at 1440 px and 375 px.

| Rule | Impact | Where | Count |
|---|---|---|---|
| meta-viewport | critical | every page (O1) | 24 / 24 page scans |
| target-size | serious | habits and wellbeing at 1440 px (O2) | 288 nodes |

No colour-contrast, name, label, ARIA or landmark violations. Automated scans find only some accessibility problems. No screen-reader testing was done.

---

## E. Layout (responsive sweep)

**Method:** headless Chrome loaded each of the 51 views in the demo build (same pages, sample data) and measured it at 19 sizes. That's 969 view × size checks.

**Sizes:**
- Widths 320, 360, 375, 390, 414, 430, 480, 600, 768, 820, 1024, 1280, 1366, 1440, 1600, 1920 and 2560 px.
- Phone landscape (844 × 390) and tablet landscape (1180 × 820).

**What each check measured:** whether the page is wider than the screen, elements running past the right edge, images without alt text, buttons without a name, unlabelled fields, small targets, and the number of `h1` headings.

| Check | Result |
|---|---|
| Page wider than the screen | **0 / 969** |
| Elements running past the right edge (not clipped by a scroll container) | **0 / 969** |
| Images without alt text | 0 |
| Buttons with no accessible name | 0 |
| Unlabelled fields | 1 view: Goals, the "Brief review note" box on finished goals. **Fixed** with an `aria-label` (type-checked; not re-swept). |
| Pages without an `h1` | 931 of 969 checks. Page titles are styled text, not headings. Recommend making each page title an `h1` (no visual change). |

The 51 "errors" in the sweep log are one failed API call per view. The demo is a static build with no server, so this is expected and not a defect.

**Not covered:** browser zoom levels (80–200 %), OS text scaling, high-contrast mode and split-screen.

## E2. Android (emulator)

**Setup:**
- Debug APK built from this branch with JDK 21 (`gradlew assembleDebug`, 2 m 21 s).
- Installed on the Android emulator "Medium Phone" (API 32, x86_64, software graphics).
- Driven through the WebView debugger (`androidE2E.mjs`).
- The test build pointed at the throwaway server. Its https page couldn't call the plain-http test API, so the run is effectively "no server reachable".

| ID | Check | Result |
|---|---|---|
| AND-launch | Cold start to the cover screen | 4.2 s (2.6 s warm); memory about 86 MB |
| AND-add-00 | Finance page opens in the native app | PASS |
| AND-add-01 | An entry shows after Add | PASS |
| AND-add-02 | It is in device storage | PASS |
| AND-add-03 | The money-out total shows 12.30 | PASS |
| AND-add-99 | No page exceptions | PASS |
| AND-check-00 | Finance page opens after a force-stop and relaunch | PASS |
| AND-check-01 | The entry is still there | PASS |
| AND-check-99 | No page exceptions | PASS |

**Evidence:** `android-launch2.png` and `android-finances.png`.

**Clean-up afterwards:** the Android web assets were rebuilt from the normal `.env` (`vite build && cap sync android`), so the next phone build is not a test build.

---

## F. Coverage

Coverage with the database tests:

| Measure | Coverage |
|---|---|
| Statements | 20.3 % |
| Branches | 80.3 % |
| Functions | 64.9 % |

| Area | Coverage |
|---|---|
| lib/core | 95.1 % |
| lib | 76.8 % |
| server | 55.3 % |
| server/_core | 25.5 % |
| components | about 1–2 % |
| pages | about 1–2 % |
| hooks | about 1–2 % |

The low component, page and hook figures are why D1–D3 were only found in a real browser. A small set of browser tests (`syncE2E` style) should become part of the routine checks.

---

## G. What was NOT tested (no claim is made about these)

- **Android on a real phone:** only the emulator was used.
  - Not tested on any device: signed-in sync from the phone (the test build couldn't reach the test server: https page, http API), native notifications, the home-screen widget, the back button, and a release-signed build.
- **Other browsers:** Firefox, Safari and iOS. Not installed.
- **Real third-party services:** Google sign-in with a real account, two-step with a real authenticator app, Google Calendar sync.
- **The hosted deployment:** the hosted MongoDB and the Render server.
- **Real network conditions:** offline was simulated by blocking `/api/*` in the browser. No throttling, flaky network or captive portal was tested.
- **Long running:** soak tests and memory over hours. Load tests were 10 s on one machine.
- **Assistive technology:** screen readers and switch access.

---

## H. Evidence

Scripts and raw outputs are in the session scratchpad. They are kept with the session, not with the project:

| What | Files |
|---|---|
| Sync and offline test | `syncE2E.mjs` → `syncE2E.json` |
| API tests | `apie2e.mjs`, `apie2e-qa2.mjs` |
| Accessibility scan | `axeprod.mjs` → `axeprod.json` |
| Layout sweep | `sweep19.mjs` → `sweep19.json` |
| Session edge tests | `sessionE2E.mjs` |
| Android test | `androidE2E.mjs`, `android-launch2.png`, `android-finances.png` |
| Dead-code scan | `knip.txt` |
| Offline blank-screen screenshot (before the D2 fix) | `offline-reload.png` |

The throwaway test database is described above (Data safety). Its harness is `authharness.mts`.
