# QA Report — Personal Tracker

Date: 25 Dec 2026 · Branch: `main` (changes uncommitted) · Tester: Claude Code (automated)

**Test-type key:**
- **CI**: code inspection
- **SIM**: simulated
- **MOCK**: automated with mocks
- **INT**: real integration (isolated DB)
- **E2E**: against a running build in a headless browser or over HTTP

**Data safety:**
- All database tests used a throwaway in-memory MongoDB on 127.0.0.1:27999 (`qa_e2e`), with synthetic users and a test-only JWT secret.
- No production data was read or written.
- Nothing was deployed and no credentials were rotated or shown.
- The UI was not visually changed. Accessibility fixes are attribute-only.

---

## A. Executive summary

The app is in good shape. 11 defects were found and fixed. Three of them matter most:
- Concurrent edits silently overwrote each other (lost updates).
- A database outage made signed-in users look signed out (401 instead of 503).
- Rapid double-clicks created duplicate entries.

After the fixes, every check passes:

| Check | Result |
|---|---|
| Type check | pass |
| Unit / component tests | 838 pass, 16 skipped |
| Database integration tests | 15 / 15 |
| Signed-in API end-to-end tests | 33 / 33 |
| Production dependency audit | 0 vulnerabilities |
| Colour contrast (axe-core) | no violations |

Known issues remain:
- Dev-tool vulnerabilities.
- Pinch-zoom is disabled.
- No rate limiting.
- Firefox and Safari were not tested.
- The APK is stale.

**Recommendation: READY FOR RELEASE WITH MINOR ISSUES** (see L).

## B. Scope and environment

- **Stack:** React 19 + Vite 7 client; Express 4 + tRPC 11 server; MongoDB 7 driver; Capacitor Android.
- **OS:** Windows 11. Node from `C:\Program Files\nodejs`. pnpm 10.4.1 via npx.
- **Servers used:**

  | Server | Port | Purpose |
  |---|---|---|
  | Vite dev | :3000 | development |
  | Production build | :3100 | no DB |
  | Production build | :3200 | throwaway DB |
  | mongodb-memory-server 7.0.24 | :27999 | throwaway DB |

- **Browser:** headless Microsoft Edge (Chromium) through CDP :9444, using a scratch profile.
- **Not in scope / blocked:**
  - real Google sign-in and two-factor (sessions were minted by the harness instead);
  - Google Calendar against real Google;
  - production MongoDB;
  - device notifications;
  - Firefox and Safari;
  - an APK build (interrupted earlier, by request).

## C. Audit findings (CI)

- **Inventory:**
  - tRPC routers: auth, records, devices, journal, calendar, system.
  - HTTP routes: `/api/files` (GET, PUT, DELETE), `/api/documents/upload`, `/api/oauth/callback`, `/api/calendar/google/callback`, `/media/runtime/*`.
- **Auth:**
  - HS256 JWT in an `httpOnly` cookie or a Bearer header.
  - Protected and admin procedures are enforced server-side.
  - Records are scoped per owner by `ownerId` on every query.
- **Coverage before QA:**
  - 18.9% statements overall.
  - Pages and components are mostly untested by unit tests.
  - lib/core is at 95%.
  - New tests were added for appLock, visionAreas, openView, submitGuard, fileRefs, googleAuth, the auth-unavailable path and Mongo integration.
- **Unused code:** 70 files and 42 packages were removed earlier this session. The removal is staged, not committed.

## D. Functional testing

| ID | Type | Test | Expected | Actual | Status |
|---|---|---|---|---|---|
| UT-ALL | MOCK | `npx vitest run` | all pass | 90 files, 838 passed, 16 skipped | PASS |
| TS-01 | CI | `npx tsc --noEmit` | exit 0 | exit 0 | PASS |
| BLD-01 | INT | `pnpm run build` | exit 0 | exit 0 | PASS |
| E2E-01 | E2E | Quick-add a task, reload, see it on Tasks | persists | persists | PASS |
| E2E-02 | E2E | Ctrl+K search finds the task and opens Tasks | opens | opens | PASS |
| E2E-03 | E2E | Esc closes search | closes | closes | PASS (weak selector) |
| E2E-04 | E2E | Empty submit | nothing added | nothing added | PASS |
| E2E-05 | E2E | 5000-character task | no overflow | no overflow | PASS |
| E2E-06 | E2E | Triple-click Add | 1 item | 3 items before fix, 1 after | FIXED → PASS |
| E2E-07 | E2E | Two different items quickly | both added | both added | PASS |
| E2E-08 | E2E | Same title again after 1 s | allowed | allowed | PASS |
| E2E-09 | E2E | Water quick add, then reload | 250 → 750 kept | kept | PASS |

## E. UI/UX, responsive and accessibility

**Layout sweep (E2E):** 48 views at 320, 375, 414, 768, 1024, 1440 and 1920 px.
- No horizontal overflow and no broken images.
- 22 unlabeled fields and 1 unnamed button were found. All now have aria-labels.
- Final re-sweep of 7 key views: 0 errors, 0 overflow, 0 unlabeled fields, 0 unnamed buttons.

**axe-core 4.10.2, WCAG A/AA (E2E):** 16 pages at 2 widths.
- Fixed:
  - `aria-allowed-attr` (2190 nodes on the pixel grids);
  - calendar `aria-required-parent/children`;
  - `button-name`;
  - `scrollable-region-focusable` (planner grid).
- No contrast violations.
- Still open: `meta-viewport`. Zoom is disabled in `index.html` (WCAG 1.4.4). It was left alone because changing it alters how the app behaves on phones.

**Reported, not changed (UI is frozen):**
- About 370 pixel-grid cells are smaller than 24 px tap targets. This is a design choice.
- Most pages have no `<h1>`.

## F. Backend, API and database

**Signed-in API E2E, 33/33 PASS** (`node apie2e.mjs`, prod build on :3200):
- record create / pull / update, owner isolation, conflict detection;
- validation limits: 200 writes, negative cursor, scope name, label length;
- file upload and download; another user cannot read or delete them;
- `.exe` refused with 415;
- unknown `/api` route returns 404 JSON;
- account deletion needs the confirmation phrase; the token dies afterwards; other users are unaffected.

**Database integration, 15/15 PASS** (`RUN_DB_TESTS=1`):
- CRUD, duplicates, conflicts, soft delete, owner isolation, paging;
- concurrent creates and concurrent edits;
- journal state, users, purge, reconnect.

**Unauthenticated access:**
- Every protected procedure returns 401 and admin returns 403.
- Files and uploads return 401 without a session.
- Zod validation errors return 400. Production errors contain no stack traces.

**Resilience:**
- With MongoDB killed, `connection` reports not ready, signed-in calls return 503, files return 503, and the server stays up.
- With MongoDB restored, the server recovers on the first request with no restart.

## G. Security

| ID | Type | Test | Result |
|---|---|---|---|
| SEC-01 | E2E | Forged sessions: expired, wrong key, swapped uid, `alg:none` | all 401 — PASS |
| SEC-02 | E2E | Forged Google ID token | was 500 leaking the jose message; now 401 — FIXED |
| SEC-03 | E2E | CORS preflight from an evil origin | 403, no allow-origin — PASS |
| SEC-04 | E2E | text/plain and form-urlencoded POST (CSRF forms) | 415 — PASS |
| SEC-05 | E2E | Path traversal to `.env` through assets and media | not served — PASS |
| SEC-06 | E2E | Security headers | were missing; now nosniff, Referrer-Policy, X-Frame-Options SAMEORIGIN, Permissions-Policy; `x-powered-by` removed — FIXED |
| SEC-07 | E2E | Malformed JSON | was an HTML stack page; now JSON 400 — FIXED |
| SEC-08 | E2E | 16 MB upload | was 413 with an HTML body; now 413 `{"error":"body-too-large"}` — FIXED |
| SEC-09 | CI | Prototype keys (`__proto__`, `constructor`) in three lookups | returned non-strings; now guarded with `hasOwnProperty` — FIXED |
| SEC-10 | E2E | JSON POST with an evil Origin from curl (no browser) | accepted. Browsers are blocked by the preflight. — INFO / MEDIUM |
| SEC-11 | E2E | 50 concurrent unauthenticated requests | all 401, no rate limiting — OPEN (LOW) |
| SEC-12 | INT | `pnpm audit --prod` | 0 (was 10 critical, 100 high before updates) — FIXED |

## H. Performance and load (INT, local machine, autocannon)

| Scenario | Throughput | p99 | Errors |
|---|---|---|---|
| health, 10 connections | 2478 rps | 14 ms | 0 |
| health, 100 connections (after fixes) | 3197 rps | 71 ms | 0 |
| home page, 50 connections | 2013 rps | 39 ms | 0 |
| spike, 300 connections | 2821 rps | 247 ms | 0 |
| signed-in `records.pull`, 50 connections | 1183 rps | 72 ms | 0 |

- Endurance: about 137k requests. Memory went from 337 MB to 328 MB, so there is no leak.
- These are local numbers. Production hardware will differ.

## I. Compatibility

- Chromium (Edge headless): PASS at every width tested.
- Firefox and Safari: NOT TESTED (blocked; no engine available).
- Android: the APK was not rebuilt. `android/app/build/outputs/apk/debug/app-debug.apk` dates from 16 Oct and is stale.

## J. Defect register

| # | Sev | Defect | Fix | Verified by |
|---|---|---|---|---|
| D1 | High | Concurrent edits to one record were all "applied" (lost updates) | `server/mongoRecords.ts`: conditional per-record writes keyed on revision | INT concurrent-edit test |
| D2 | High | DB outage returned 401, signing users out | `context.ts` / `trpc.ts` / `filesRoutes.ts`: 503 when the account lookup fails | `authUnavailable.test.ts`, DB-kill run |
| D3 | Med | Rapid clicks submitted forms twice; same-millisecond duplicate ids | `lib/submitGuard.ts` (global, 800 ms); FloatingQuickAdd guard; random id suffix in Home history | E2E-06, `submitGuard.test.ts` |
| D4 | Med | Forged Google token gave a 500 and leaked details | `googleAuth.ts`: map JOSE errors to 401 | `googleAuth.test.ts` |
| D5 | Med | Prototype-key lookups returned functions | `hasOwnProperty` in visionAreas, fileRefs, openView | new unit tests |
| D6 | Med | Production dependency vulnerabilities | package updates + `proxy-addr` override | `pnpm audit --prod` = 0 |
| D7 | Low | Malformed JSON / oversize body gave HTML errors | JSON error handlers in `_core/index.ts` | curl checks |
| D8 | Low | Unknown `/api` paths returned the SPA with 200 | `/api` 404 JSON | API test |
| D9 | Low | Missing security headers | headers in `_core/index.ts` | curl `-I` |
| D10 | Low | No warning on missing or weak config | startup warnings (names only) | run without env |
| D11 | Low | 22 unlabeled fields, ARIA misuse on grids and calendar | attribute-only aria changes | sweep + axe re-run |

## K. Outstanding issues and risks

1. **Zoom disabled.** `meta-viewport` sets `user-scalable=no` (accessibility, WCAG 1.4.4). Recommend allowing zoom.
2. **No rate limiting** on auth and API routes. Recommend `express-rate-limit` on `auth.google` / `verifyTotp`.
3. **No Origin check on mutations** (SEC-10). Browsers are protected by CORS. An Origin allow-list for POSTs would add defence in depth; it must include the Capacitor origin.
4. **Dev-tool vulnerabilities** remain in vitest 2, tar, cross-spawn (Capacitor CLI) and postcss. Tailwind was left alone to avoid UI drift.
5. **Not tested:** Firefox, Safari, real Google sign-in and two-factor, real Calendar sync, notifications on a device, production DB.
6. **Stale APK.** Rebuild before any Android release.
7. **Coverage is low** for pages and components (about 0%). Most UI confidence comes from the E2E and sweep runs.
8. **Leftover test data in the browser profile:** the vision board makes 401 requests for `/api/files/none`. This data was seeded by QA in the scratch profile only.

## L. Release recommendation

**READY FOR RELEASE WITH MINOR ISSUES.** The high-severity defects (D1, D2) are fixed and covered by tests. Before a public or Android release:
- rebuild the APK;
- decide on zoom (K1);
- add rate limiting (K2).

---

### Exact commands

Run from `glory-mukami-personal-tracker-offline/` unless noted.

```
npx tsc --noEmit
npx vitest run
npx vitest run --coverage
RUN_DB_TESTS=1 npx vitest run server/mongo.integration.test.ts
npx -y pnpm@10.4.1 run build
npx -y pnpm@10.4.1 audit --json
npx -y pnpm@10.4.1 audit --prod --json
npx -y knip@5
PORT=3100 NODE_ENV=production node dist/index.js
npx tsx <scratchpad>/authharness.mts <projectRoot>        # throwaway Mongo :27999 + test tokens
PORT=3200 NODE_ENV=production MONGODB_URI=mongodb://127.0.0.1:27999/qa_e2e JWT_SECRET=<test-only> node dist/index.js
node <scratchpad>/apie2e.mjs
node <scratchpad>/sweep.mjs out.json <view,view,...>
node <scratchpad>/axe.mjs out.json axe-dl/package/axe.min.js <views>
npx autocannon@7 -c <N> -d <S> -j <url>
curl checks for headers, CORS preflight, CSRF content types, path traversal, oversize upload, forged tokens
```

The scratchpad scripts and raw outputs (`api-final2.txt`, `sweep*.json`, `axe*.json`, `cov.txt`, `audit*.json`) live in the session scratchpad. That folder is temporary.
