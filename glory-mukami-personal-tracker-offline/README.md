# Glory Mukami's Personal Tracker

A personal, offline-first life tracker: workouts, nutrition, sleep, habits, studies, career, finances, journaling, daily planning and more, all in one app. It runs in the browser and as an Android app (APK). Every device keeps a full local copy and works without a connection. A small server syncs the copies and keeps a durable backup in MongoDB.

> Private project. See [License](#license).

---

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Testing](#testing)
- [Android app](#android-app)
- [Deployment](#deployment)
- [Backups](#backups)
- [Security and privacy](#security-and-privacy)
- [Media and assets](#media-and-assets)
- [Documentation](#documentation)
- [License](#license)

---

## Features

The app is a single-page React application. Each area lives in [client/src/pages/journal/](client/src/pages/journal/).

### Body and health
- **Workout Studio**: logs lifted sets with volume, rest and personal records. It has animated motion demos for core and glute exercises, plus workout videos and posters.
- **Nutrition**: meals tracked against personal records, with meal memory and a grocery link.
- **Water intake**, **Sleep**, **Cycle** and **Wellbeing** pages.
- **Habits** tracking with tick-offs.

### Time and productivity
- **Day Planner**: an hour-by-hour planner on the Time page.
- **Tasks**, **Productivity** and **Responsibilities**.
- **Timers**: rest and interval timers that keep running as you navigate, shown in a global timer bar.
- **Calendar** and **Google Calendar** sync, with an agenda view and a "coming up" panel on the dashboard.
- **Reminders** and local notifications on Android.

### Learning and career
- **Studies**: study and course workspaces, enhanced assignments, an exam planner and a grade planner.
- **Learning workbench**, **Certifications**, **Achievements**.
- **Career**, **CV**, **Portfolio**, **Internships** and **Projects**.

### Life
- **Finance**: cashflow and purchases.
- **Goals**, **Vision Board** (with life areas) and **Personal Growth**.
- **Social life**, **Family**, **Hobbies** and **Experiences**.
- **Environment**, **Digital life**, **Document renewals** and **Utilities**.
- **Reflection**, **Annual Portrait**, **History** and **Recommendations**.

### Across the whole app
- **Overview dashboard** with insights and a review panel.
- **Search palette** (Cmd/Ctrl + K) from anywhere.
- **Floating quick-add** for fast capture.
- **Analytics** and **Insights** pages.
- **Export** of your data.
- **Photos and documents** attached to entries, stored on the device and backed up to the server.
- **Backup status** showing whether the journal is backed up and when it last was.
- **App lock** and **two-step verification**.
- **Settings** for priorities, memory, reminders and backup.
- **Liquid-glass UI** with wallpapers, light and dark themes, and Playfair Display and DM Sans typography.

---

## How it works

```
  phone (APK)  ──┐
  laptop (web) ──┼──►  your server  ──►  MongoDB Atlas
  tablet (web) ──┘     (Node, HTTPS)     (the durable copy)
```

- **Offline first.** Each device stores its own full journal and keeps working with no connection.
- **Sync.** The Express/tRPC server is where the copies meet. Atlas is what survives losing every device.
- **Identity.** Google Sign-In tells a fresh install which journal is yours, so your account survives reinstalling the app. Two-step verification follows sign-in.
- **Files.** Photos and documents are saved on the device and mirrored to MongoDB GridFS, within a per-account quota.

---

## Tech stack

| Layer | Technology |
|---|---|
| Client | React 19, Vite, Tailwind CSS 4, Radix UI, TanStack Query, wouter (routing), tRPC client |
| Server | Node.js, Express, tRPC, Zod, superjson |
| Data | MongoDB (Atlas), with Drizzle ORM and migrations for relational data |
| Auth | Google Sign-In, JWT session cookie (jose), TOTP two-step verification |
| Mobile | Capacitor 8 (Android), with local notifications, filesystem, preferences, share and social login plugins |
| Tooling | TypeScript, Vitest, Prettier, pnpm, Docker |

---

## Project structure

```
client/        React frontend
  src/pages/       Home plus journal/ (one file per area)
  src/components/  Shared components (planner, workout studio, dashboard, app lock...)
  src/contexts/    React contexts
  src/hooks/       Custom hooks
  src/lib/         Client helpers
  public/media/    Local media served by the app
server/        Express + tRPC backend
  _core/           Framework glue: env, CORS, context, OAuth, tRPC setup
  routers.ts       API routes
  mongo*.ts        MongoDB access (journal, users, files, devices, records)
  googleAuth.ts    Google token verification
  googleCalendar.ts  Calendar sync
  totp.ts / twoFactor.ts  Two-step verification
shared/        Types and constants shared by client and server
drizzle/       Database schema and migrations
android/       Capacitor Android project
docs/          Audits, inspections, verification records and notes
scripts/       backup-mongo.sh, make-icons.mjs
media/         Wallpapers, workout videos and posters
```

---

## Getting started

### Prerequisites

- Node.js 20 or newer and [pnpm](https://pnpm.io/)
- A MongoDB connection string (a free [MongoDB Atlas](https://www.mongodb.com/atlas) M0 cluster is plenty)
- Google OAuth credentials: a Web client ID and an Android client ID
- For the Android app: Android Studio and a JDK

### Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Create your environment file and fill it in:

   ```bash
   cp .env.example .env
   ```

   Generate a session secret:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

3. Start the dev server. It serves the API and the client together:

   ```bash
   pnpm dev
   ```

   For local development only, set `REQUIRE_TWO_FACTOR=false` in `.env` to skip the authenticator step.

### Production build

```bash
pnpm build
pnpm start
```

---

## Environment variables

Copy [.env.example](.env.example) to `.env`. It explains each value in detail.

| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB Atlas connection string for the journal and accounts |
| `JWT_SECRET` | Yes | Signs the session cookie. Use at least 16 random characters and never commit it |
| `GOOGLE_CLIENT_ID` | Yes | Web OAuth client ID. Also the token audience for Android sign-in |
| `GOOGLE_CLIENT_ID_ANDROID` | Recommended | Android OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | For Calendar sync | Google OAuth client secret |
| `GOOGLE_CALENDAR_REDIRECT_URI` | For Calendar sync | OAuth redirect for Calendar |
| `REQUIRE_TWO_FACTOR` | No | On by default. Set `false` only in local development |
| `FILE_QUOTA_MB` | No | Per-account file ceiling in MB (default 100) |
| `VITE_API_URL` | Android build | API origin baked into the APK at build time |
| `CORS_ORIGINS` | No | Comma-separated extra origins, if the web app is hosted apart from the API |
| `APP_URL`, `PORT` | No | Public URL and listen port |
| `OAUTH_SERVER_URL`, `VITE_APP_ID`, `OWNER_OPEN_ID`, `DATABASE_URL` | No | Legacy Manus OAuth path. Leave blank to use Google only |

Only the Google client IDs you list are accepted as token audiences. The server refuses to sign anyone in rather than guess.

---

## Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Run the app in development mode |
| `pnpm build` | Build the client and bundle the server |
| `pnpm start` | Run the production build |
| `pnpm check` | Type-check the whole project |
| `pnpm test` | Run the Vitest suite |
| `pnpm format` | Format with Prettier |
| `pnpm db:push` | Generate and run Drizzle migrations |
| `pnpm icons` | Regenerate app icons |
| `pnpm android:sync` | Build the web app and sync it into the Android project |
| `pnpm android:debug` | Build a debug APK |
| `pnpm android:release` | Build a release APK |
| `pnpm android:open` | Open the Android project in Android Studio |

---

## Testing

```bash
pnpm test
```

Tests cover auth and Google token checks, two-step verification (TOTP), CORS, file rules and storage, journal routers and MongoDB access, Google Calendar, the time tracker, the asset manifest, and the workout and journal layout.

Tests that need a live database are opt-in:

- `RUN_DB_TESTS=1` enables the database tests.
- `RUN_MONGO_LIVE_TEST=1` enables the live MongoDB test.

---

## Android app

The web build is wrapped with Capacitor and served from `https://localhost` inside a WebView. The app ID is `com.glorymukami.tracker`.

1. Set `VITE_API_URL` to your deployed server so the APK knows where to sync.
2. Build a debug APK:

   ```bash
   pnpm android:debug
   ```

3. For a release build, create a signing key first. [DEPLOY.md](DEPLOY.md#5-a-release-key-before-giving-the-apk-to-anyone-or-reinstalling-often) walks through it.

---

## Deployment

The server runs anywhere that runs a container. A [Dockerfile](Dockerfile) is included.

[DEPLOY.md](DEPLOY.md) is the full walkthrough, in dependency order:

1. MongoDB Atlas database
2. Google Sign-In (two client IDs in one project)
3. The server (container, HTTPS)
4. The Android APK
5. A release signing key

It also covers two-step verification, notifications, photos and documents, and what each layer of backup promises.

---

## Backups

Atlas's free M0 tier has **no automated backups** and pauses after about 60 days idle. The server holds the copy that survives losing a phone, so back it up too:

```bash
./scripts/backup-mongo.sh                 # writes to ./backups
./scripts/backup-mongo.sh /path/to/dir
```

It needs `mongodump` (MongoDB Database Tools) and `MONGODB_URI`. It keeps 30 days by default (`BACKUP_KEEP_DAYS`). Run it on a schedule with cron, Task Scheduler or a CI job. The in-app **Backup status** shows whether and when the journal was last backed up.

---

## Security and privacy

- Sign-in uses Google, with token audiences restricted to your own client IDs.
- Two-step verification (authenticator app or recovery code) is on by default. Any account that has linked an app is always challenged.
- Session cookies are signed with `JWT_SECRET`. Never reuse or commit it.
- An optional app lock protects the app on the device.
- CORS only admits the APK origins and anything you list in `CORS_ORIGINS`.
- Your journal is personal data. Keep `.env`, backups and signing keys out of version control.

---

## Media and assets

Wallpapers, workout videos, posters and illustrations are served from `/media/runtime/`. The local libraries are in `media/wallpapers/files/`, `media/workouts/videos/` and `media/workouts/posters/`. Large media is deliberately kept out of `client/src`. The canonical inventory is [docs/assets/asset-manifest.md](docs/assets/asset-manifest.md), and a regression test checks that every media reference appears in it exactly once.

---

## Documentation

- [DEPLOY.md](DEPLOY.md): deploying to phone, laptop and tablet
- [docs/README.md](docs/README.md): index of audits, inspections, verification records and notes
- [QA-REPORT.md](QA-REPORT.md): quality assurance report
- [OFFLINE_EXPORT_README.md](OFFLINE_EXPORT_README.md): notes on the offline VS Code export
- [todo.md](todo.md): working task list

---

## License

Copyright (c) 2026 Glory Mukami. All rights reserved. This is proprietary software. See [LICENSE](LICENSE). It may not be copied, modified or distributed without written permission.
