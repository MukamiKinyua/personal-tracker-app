# Vision Board photo sorting: plan

**Goal:** "Sort photos for me" suggests one of the 24 areas for each chosen photo; the user checks, then saves.

**Spec:** `docs/superpowers/specs/2026-12-31-vision-board-photo-sorting-design.md`

## Constraints
- Key only on the server: `GEMINI_API_KEY`. Without it: "not set up".
- At most 30 photos per go; at most 200 a day across all accounts (any Google account can sign in).
- Signed-in users only. The server keeps no picture. Nothing saved before "Add to board".
- Model `gemini-3.5-flash-lite` (override `GEMINI_MODEL`), JSON output limited to the 24 area ids.
- The copy sent for sorting is at most 1024 px on its long edge, with camera metadata removed.

## Tasks
1. `server/photoSorting.ts` (+ test): `photoSortingConfigured()`, `takeDailySlot(now?)`, `suggestArea(client, image) -> area id | null`.
2. `server/routers.ts`: `vision.sortStatus` query, `vision.sortPhoto` mutation (both signed-in).
3. `client/src/lib/photoSorting.ts` (+ test): `SORT_LIMIT`, `choosePhotos(files)`, `sortingCopy(file, mimeType)`.
4. `client/src/pages/journal/SortPhotos.tsx`: button, review list, "Add to board"; `VisionBoardPage` shares one `storePhoto` with manual adding.
5. Browser run against a local database and a stand-in AI service.

## Review focus
- A photo the service refuses or cannot read stays listed with no area, and is not added until one is chosen.
- A failed request (offline, limit reached) keeps the rest of the list.
- Cancelling mid-sort stops further requests.
