# Integration lead

**Role:** coordinates the six feature owners, owns the shared platform, reviews and merges every pull request. Default: the project owner, unless they assign someone else. This is not a seventh feature.

Read [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) first: it holds the ownership matrix, the contracts (section 6) and the team rules. You keep that file current; it is the single source of truth.

**Your technical reference** is [reference/PLATFORM.md](reference/PLATFORM.md): every platform file you own, with code excerpts and line numbers (startup, database guard, `tx`, `nextId`, schema, HTTP helpers, Express app, API client, hooks, UI kit, routing, test helpers, security rules). The collections are in [reference/DATA-MODEL.md](reference/DATA-MODEL.md), including the exact write sites. [README.md](README.md) tells each person what to read.

**Study guide for the lead (read in this order):**
1. [`server/src/index.js`](../../server/src/index.js), [`env.js`](../../server/src/env.js), [`config.js`](../../server/src/config.js): how the server starts.
2. [`server/src/db.js`](../../server/src/db.js): the database guard (`checkTarget`, `resolveDbTarget`), `connectDb`, `tx`, `nextId`.
   - *Checkpoint:* what happens with `NODE_ENV=development` and `MONGODB_DB=tickets-system`? (The server refuses to start.)
3. [`server/src/schema.js`](../../server/src/schema.js): validators and indexes; `ensureSchema` only adds.
4. [`server/src/http.js`](../../server/src/http.js) and [`server/src/app.js`](../../server/src/app.js): validation helpers, router mounting, error handling.
5. [`shared/src/api.js`](../../shared/src/api.js), [`hooks.js`](../../shared/src/hooks.js), [`ui.jsx`](../../shared/src/ui.jsx), both `App.jsx` and `Layout.jsx`.
6. [`server/test/helpers.js`](../../server/test/helpers.js), [`race-worker.js`](../../server/test/race-worker.js), [`safety.test.js`](../../server/test/safety.test.js).
   - *Checkpoint:* why do single test files have to run from `server/`? (`server/package.json` pins the MongoDB binary version, 8.0.30, for `mongodb-memory-server`.)
7. The mixed files listed in the move map below, so you know exactly what Step 0 moves.

## A. What you own

| Area | Files |
|---|---|
| Server platform | `server/src/index.js`, `env.js`, `config.js`, `app.js`, `db.js`, `schema.js`, `http.js`, `seed.js`, `views.js` *(new in Step 0)* |
| Front-end platform | `shared/src/api.js`, `ui.jsx`, `theme.css`, `fonts.js`, `format.js`, `hooks.js`, `constants.js`, `intro/*`; `attendee/src/App.jsx`, `main.jsx`, `Layout.jsx`, `api.js`, `index.css`, `pages/NotFound.jsx`; `organizer/src/App.jsx`, `main.jsx`, `Layout.jsx`, `api.js`, `index.css`, `pages/NotFound.jsx`, `components/bits.jsx` |
| Tests infrastructure | `server/test/helpers.js`, `race-worker.js`, `safety.test.js` |
| Project | `package.json`, `package-lock.json`, workspace `package.json` files, `vite.config.js` files, `index.html` files, `public/*`, `eslint.config.js`, `.gitignore`, `server/.env.example`, `README.md`, `docs/*`, `.claude/*` |
| People and access | GitHub repository and branch protection, Atlas database users, the team `TICKET_SECRET` |

Feature owners may **propose** changes to these files in their PR description; you make or approve the change.

## B. Step 0: before anyone starts

Do these in order. Nobody branches until step 0.6 is done.

### 0.1 Create the private repository and the baseline

The project is **not** a Git repository yet. In PowerShell:

```powershell
cd <project folder>; git init -b main
```

```powershell
git status --ignored --short | Select-String -Pattern '\.env$|server/data|node_modules|dist/'
```

That second command must list `server/.env`, `server/data/`, `node_modules/` and `dist/` as **ignored** (`!!`). Then:

```powershell
git add .; git status --short | Select-String -Pattern '\.env$|server/data|tessera\.db|ticket-secret'
```

It must print **nothing** (no `.env`, no SQLite file, no ticket secret, no uploads). Then commit:

```powershell
git commit -m "Baseline: Tessera on MongoDB (tickets-system-dev), 61 tests passing"
```

Create an **empty private** repository on github.com (no README, no .gitignore), then:

```powershell
git remote add origin https://github.com/<your-account>/tessera.git; git push -u origin main
```

Recommended extra safety lines for `.gitignore` (your call): `*.db`, `*.db-wal`, `*.db-shm`, `.ticket-secret`, `.env.*` with `!.env.example`.

### 0.2 Protect `main`

On GitHub: **Settings → Branches → Add branch protection rule** for `main`:
- Require a pull request before merging, with 1 approval (you).
- Block force pushes and branch deletion.
- (Optional) Require conversation resolution.

Invite the six teammates as collaborators with **Write** access.

### 0.3 Split the mixed files (behaviour-preserving)

Do this on a branch `chore/ownership-split`, merge it into `main` yourself after verification. **No behaviour, response or UI change**: the 61 tests must pass unchanged except for moving the search test.

**Server**
1. Create `server/src/views.js` with the shared helpers, moved unchanged:
   - `byId`, `unique` and `eventBase` from `routes/events.js`;
   - `withOrgStats` from `routes/organizer.js`;
   - the `ownedEvent` closure from `routes/organizer.js`, turned into `export async function ownedEvent(db, id, organizerId)`.
   - Also add `requireEvent(db, id)` (the existing closure in `routes/events.js`).
2. Create `server/src/routes/reviews.js` (`export default function reviewRoutes(db, { summarize })`). Move into it from `routes/events.js`:
   - `RATING`, `COMMENT`, `round1` (also still needed by `events.js`; put it in `views.js`) and `shapeComments`;
   - `GET/POST /events/:id/comments`, `PUT /events/:id/rating`, `POST /events/:id/flag-organizer`;
   - `GET` and `POST /events/:id/summary`, with their helpers (`summaryInput`, `withoutGenerating`, `generate`), the `inflight` map and the hourly limit.

   From `routes/organizer.js`, move `POST /events/:id/flags` as `POST /organizer/events/:id/flags` guarded with `requireRole('organizer')`.
3. Split the rest of `routes/organizer.js`:
   - `routes/organizer-events.js` (`organizerEventRoutes(db, { storage })`):
     - `GET /events`, `POST /events`, `GET /events/:id`, `PUT /events/:id`, `POST /events/:id/cancel`, `POST /uploads`;
     - the image checks (`sniffImage`, `MAX_IMAGE_BYTES`) already live in `server/src/storage.js`.
   - `routes/organizer-operations.js` (`organizerOperationRoutes(db)`):
     - `GET /dashboard`, `GET /events/:id/attendees`, `POST /events/:id/check-in`;
     - plus `LIVE`, `countUsed`, `nocase` and `compare`.

   Both start with `r.use(requireRole('organizer'))`. Delete `routes/organizer.js`.
4. `server/src/app.js` mounts, in this order:
   1. `/api/auth` auth routes;
   2. `/api/organizer` organizer-events, then organizer-operations;
   3. `/api` event routes, review routes, then booking routes;
   4. the existing `/api` 404, `/uploads` static, SPA fallbacks and error handler, unchanged.
5. Create `server/src/services/checkin.js`:
   - Move `normalizeReference`, `RESULT_MESSAGES` and `checkIn` from `services/tickets.js` (import `TOKEN_PREFIX` from `./tickets.js`, `sha256` from `../auth.js`, `now` from `../db.js`).
   - Update the imports in `organizer-operations.js`, `seed.js` and `server/test/race-worker.js`.
6. In `server/src/services/bookings.js`, add `export async function cancelEventBookings(db, eventId, at, session)`:
   - Move into it the part of `cancelEvent` (in `services/events.js`) that updates `booking`, aggregates valid tickets per type, cancels valid tickets and decrements `ticket_types.sold`.
   - It returns `{ bookingsCancelled, ticketsCancelled }`.
   - `cancelEvent` keeps the event checks and the event update, and calls it with the same `session`.

**Front end**
7. Move `FlagDialog` out of `shared/src/ui.jsx` into `shared/src/FlagDialog.jsx` (default reasons `ATTENDEE_FLAG_REASONS`); remove the constants import from `ui.jsx` if nothing else uses it.
8. Create `attendee/src/components/ReportOrganizer.jsx` from `EventDetail.jsx`:
   - What moves: the "Report organizer" button / "You reported this organizer" text, the `reporting` state, the `FlagDialog` with `ORGANIZER_FLAG_REASONS`, `POST /events/:id/flag-organizer` and the toast.
   - Props: `{ event, onReported }`.
   - `EventDetail` renders `<ReportOrganizer event={event} onReported={() => setData((e) => ({ ...e, viewer: { ...e.viewer, reportedOrganizer: true } }))} />` where the button was.
9. Move `Segmented` from `organizer/src/pages/Events.jsx` into `organizer/src/components/bits.jsx`; update both imports.
10. From `organizer/src/pages/EventManage.jsx`, create three components:
    - `organizer/src/components/CancelEventDialog.jsx`: the existing `CancelEventDialog` function, unchanged.
    - `organizer/src/components/AttendeeRoster.jsx` (props `{ event, onReport, onChanged }`):
      - What moves: `AttendeeRow`, the `roster` query, the tab/search/status/type filters, the Attendees/Bookings lists and the inline check-in `ConfirmDialog`.
      - It calls `onReport(row)` where it set `flagging` before, and `onChanged()` after a check-in so the page reloads its stats.
    - `organizer/src/components/ReportAttendeeDialog.jsx` (props `{ event, attendee, onClose, onReported }`): the `FlagDialog` with `ATTENDEE_FLAG_REASONS` and `POST /organizer/events/:id/flags`.

    `EventManage` keeps the header, stat tiles, ticket inventory and cancel section, and composes the three.

**Tests**
11. Move the test `search and filters run against real event data` from `server/test/events.test.js` into a new `server/test/discovery.test.js` (same `startServer` setup).

**Move map with today's line numbers** (checked 1 Dec 2026; re-check with `graphify query` or `grep -n` before moving, since lines shift as you edit):

| What | Today | Goes to | Owner after |
|---|---|---|---|
| `byId` (8), `unique` (9), `round1` (11), `eventBase` (17–27), `requireEvent` closure (91–95) | [`server/src/routes/events.js`](../../server/src/routes/events.js) | `server/src/views.js` | Lead |
| `RATING`, `COMMENT` (12–14), `shapeComments` (64–85), comments/rating/flag-organizer/summary routes and `inflight` (142–264) | `routes/events.js` | `server/src/routes/reviews.js` | P6 |
| `LIVE`, `countUsed`, `nocase`, `compare` (13–18) | [`server/src/routes/organizer.js`](../../server/src/routes/organizer.js) | `routes/organizer-operations.js` | P5 |
| `withOrgStats` (21–48), `ownedEvent` closure (55–59) | `routes/organizer.js` | `server/src/views.js` | Lead |
| `r.use(requireRole('organizer'))` (63) | `routes/organizer.js` | the first line of both new organizer routers | n/a |
| dashboard (72–124) | `routes/organizer.js` | `routes/organizer-operations.js` | P5 |
| organizer event list/create/detail/update/cancel (126–170), uploads (248–259) | `routes/organizer.js` | `routes/organizer-events.js` | P3 |
| attendees and check-in (172–236) | `routes/organizer.js` | `routes/organizer-operations.js` | P5 |
| report attendee (238–246) | `routes/organizer.js` | `routes/reviews.js` | P6 |
| `normalizeReference` (66), `RESULT_MESSAGES` (76–84), `checkIn` (86–143) | [`server/src/services/tickets.js`](../../server/src/services/tickets.js) | `server/src/services/checkin.js` | P5 |
| booking/ticket/stock block of `cancelEvent` (125–136) | [`server/src/services/events.js`](../../server/src/services/events.js) | `cancelEventBookings` in `services/bookings.js` | P4 |
| `checkIn` imports | [`server/src/seed.js`](../../server/src/seed.js) line 11, [`server/test/race-worker.js`](../../server/test/race-worker.js) line 5 | import from `services/checkin.js` | Lead |
| `FlagDialog` (321–376) | [`shared/src/ui.jsx`](../../shared/src/ui.jsx) (imports `ATTENDEE_FLAG_REASONS` at line 5) | `shared/src/FlagDialog.jsx` | P6 |
| `reporting` state (33), report button (154–159), dialog (187–198) | [`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx) | `attendee/src/components/ReportOrganizer.jsx` | P6 |
| `Segmented` (16–34), imported by `EventManage.jsx` line 10 | [`organizer/src/pages/Events.jsx`](../../organizer/src/pages/Events.jsx) | `organizer/src/components/bits.jsx` | Lead |
| `CancelEventDialog` (12–49) | [`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx) | `organizer/src/components/CancelEventDialog.jsx` | P3 |
| `AttendeeRow` (51–93), roster state and filters (113–127), roster UI (191–275), inline check-in dialog (285–305) | `EventManage.jsx` | `organizer/src/components/AttendeeRoster.jsx` | P5 |
| report-attendee `FlagDialog` (307–318) | `EventManage.jsx` | `organizer/src/components/ReportAttendeeDialog.jsx` | P6 |
| test `search and filters run against real event data` (102–116) | [`server/test/events.test.js`](../../server/test/events.test.js) | `server/test/discovery.test.js` | P2 |

```mermaid
flowchart LR
  EV["routes/events.js"] -->|"P2 routes stay"| EV2["routes/events.js (P2)"]
  EV -->|"comments, rating, reports, summary"| RV["routes/reviews.js (P6)"]
  EV -->|"byId, eventBase, requireEvent, round1"| VW["views.js (lead)"]
  ORG["routes/organizer.js (deleted)"] -->|"events, uploads"| OE["organizer-events.js (P3)"]
  ORG -->|"dashboard, attendees, check-in"| OO["organizer-operations.js (P5)"]
  ORG -->|"report attendee"| RV
  ORG -->|"withOrgStats, ownedEvent"| VW
  TK["services/tickets.js"] -->|"checkIn, normalizeReference"| CK["services/checkin.js (P5)"]
  SE["services/events.js cancelEvent"] -->|"booking/ticket/stock block"| BK["cancelEventBookings in services/bookings.js (P4)"]
  UI["shared/src/ui.jsx"] -->|"FlagDialog"| FD["shared/src/FlagDialog.jsx (P6)"]
  ED["EventDetail.jsx"] -->|"report organizer"| RO["ReportOrganizer.jsx (P6)"]
  EM["EventManage.jsx"] -->|"CancelEventDialog"| CED["CancelEventDialog.jsx (P3)"]
  EM -->|"roster + inline check-in"| AR["AttendeeRoster.jsx (P5)"]
  EM -->|"report attendee"| RAD["ReportAttendeeDialog.jsx (P6)"]
  EVS["pages/Events.jsx"] -->|"Segmented"| BITS["components/bits.jsx (lead)"]
```

**Mount order matters:** `/api/organizer/events/:id/flags` will live in `reviews.js`, mounted at `/api` after the organizer routers. An attendee calling it is still refused with 403 by the organizer routers' `requireRole('organizer')`, as today; an organizer passes through them (no route matches) and reaches `reviews.js`. Keep `requireRole('organizer')` on the route itself as well.

**Verify**, then merge:

```powershell
npm test
```

```powershell
npm run lint; npm run build
```

- **Tests:** run `npm test` three times; 61/61 each time. To rerun one file, run it from `server/` (`cd server; node --test --test-concurrency=1 test/events.test.js`) so the pinned MongoDB 8.0.30 binary is used; from the project root `mongodb-memory-server` would download a different default version.
- **Lint and build:** 0 lint errors, both builds succeed.
- **Browser:** report an organizer from the event page; on the organizer event page, check in from the roster, report an attendee, open and close Cancel; check that the dashboard and check-in pages load.

### 0.4 Freeze the contracts

Re-read section 6 of the overview against the merged code and fix the document if anything differs. From now on, contract changes follow section E.

### 0.5 Atlas access for the team

- Create **one database user per teammate** in Atlas (**Database Access**) with only `readWrite` on `tickets-system-dev`. Never share your own admin user.
- Ask each teammate to add their IP under **Network Access**, or add it for them.
- Give each person their own connection string privately (not in chat groups, not in Git). Recommended for you too: replace your `atlasAdmin` role with `readWrite@tickets-system-dev`.

### 0.6 Team secret and baseline tag

- Generate one shared development `TICKET_SECRET` (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`) and send it privately to everyone, yourself included. Each person puts it in their own `server/.env`.
- Without this, QR codes made on one laptop fail on another. Existing dev tickets made with the old secret stop verifying; they're test data.
- Then tag the baseline:

```powershell
git tag team-baseline; git push origin team-baseline
```

Send each teammate their assignment file and their branch name.

## C. Daily responsibilities

- **Review every PR** against: owned files only (see the matrix), no contract change without a contract-change label, tests added or updated, `npm test` green, lint clean, a filled-in handoff report.
- **Merge order:** contract changes first; then P1 → P3 → P2 → P4 → P5 → P6 when several are ready. Ask authors to rebase on the latest `main` before you merge.
- **After each merge:** run `npm test` and `npm run build` on `main`, and do a two-minute browser smoke test of the merged feature.
- **Shared files:** apply requested changes to `schema.js`, `seed.js`, `constants.js`, `App.jsx`, `Layout.jsx`, `app.js`, `package.json` in small separate PRs, and tell the requester.
- **Schema changes:** new indexes are created automatically at startup. Changing an existing validator needs `collMod` on `tickets-system-dev`; you do it by hand after agreeing it with the collection's owner. Never drop collections to "fix" a schema.
- **Dependencies:** nobody adds an npm package without your approval; you install it and commit the lockfile.

## D. Verification before calling a release done

1. `npm test` three consecutive runs, all green (61 today, plus the new tests).
2. `npm run lint` (0 errors) and `npm run build` (both apps).
3. Full browser regression on `tickets-system-dev` with fresh `[RELEASE]` records:
   - register an organizer and an attendee;
   - create an event with two ticket types and an image;
   - book, open the QR pass, check in by reference, and confirm a repeat check-in is refused;
   - cancel another booking (the seat comes back) and cancel an event;
   - check the dashboard totals, rate and comment after check-in, and report in both directions;
   - restart the API and confirm everything persists.
4. Security spot checks:
   - no connection string in `attendee/`, `organizer/`, `shared/` or `dist/`;
   - `git ls-files | Select-String '\.env$'` prints nothing;
   - `server/test/safety.test.js` passes.

## E. Contract-change process

1. The owner opens a PR labelled `contract-change` that edits section 6 of the overview **and** the code **and** the consumers' tests, or tags the consumers to update theirs.
2. Every consumer listed in section 7 of the overview approves in the PR.
3. You merge it before any PR that depends on it.

## F. Copy-paste prompt for your Claude Code (Step 0 only)

```text
You are working in the Tessera project folder (Tessera: React 19 + Vite attendee and
organizer apps, Express 5 API, MongoDB Atlas via the native driver). Read
docs/team-assignments/TEAM-DISTRIBUTION-OVERVIEW.md and docs/team-assignments/00-INTEGRATION-LEAD.md,
then do ONLY "Step 0.3: split the mixed files", exactly as listed there (items 1-11).

Rules:
- Pure refactor. Do not change any API path, status code, response field, validation, UI text,
  layout or style. Move code; do not rewrite it.
- Keep using server/src/db.js for every database call. Do not add dependencies.
- Never print or read out server/.env, the MongoDB URI or server/data/.ticket-secret.
- Never connect to any database except tickets-system-dev, and do not run seed or any
  data-changing script against Atlas. Tests use the local throwaway MongoDB (npm test).
- Before editing, run `graphify query` for the files you touch, then read them fully.

Verify: npm test three times (61/61 each), npm run lint (0 errors), npm run build. Then start
`npm run dev` and in the browser check: reporting an organizer from an event page; on the
organizer event page the attendee roster, inline check-in, report attendee and the cancel dialog;
dashboard; check-in page. Report every file created, moved or deleted, the test results, and
anything that could not be moved without a behaviour change.
```

## G. Handoff you expect from each person

Every PR description must contain:
- **Files changed:** created, modified and deleted (only their own files).
- **What was implemented**, and how to run it.
- **Tests:** what they ran, with the pass/fail counts.
- **Browser checks:** which flows they tested in the browser.
- **Open issues.**
- **Contract changes:** "none", or a link to the contract-change PR.

## H. Decisions waiting for you

Collected from section K of every handbook (1 Dec 2026). Each owner may only build an item after you approve it; approved items go into the `<<LEAD: …>>` line of that person's Claude Code prompt.

| Item | Raised in | Kind | Notes |
|---|---|---|---|
| Sign-out should clear offline ticket copies (`tessera.ticket.<id>` in `localStorage`) | [P1](01-PERSON-1-AUTHENTICATION.md), [P4](04-PERSON-4-BOOKINGS-TICKETS.md) | **DONE** (20 Dec 2026) | `attendee/src/api.js` removes them whenever the session token is cleared |
| Dedicated `discovery.test.js` coverage beyond the moved search test | [P2](02-PERSON-2-EVENT-DISCOVERY.md) | **INCOMPLETE** | test-only; low risk |
| Password change while signed in; rate limit on registration | P1 | MISSING (optional) | new endpoint = contract change |
| Pagination beyond 100 events | P2 | MISSING (optional) | contract change (`GET /api/events`) |
| Orphaned upload cleanup; unsaved-changes warning | [P3](03-PERSON-3-ORGANIZER-EVENTS.md) | optional | cleanup touches `server/data/uploads/`: never delete files without a dry run |
| Partial booking cancellation | P4 | out of scope unless approved | contract change |
| CSV export of the roster; dashboard date filters; offline scan queue | [P5](05-PERSON-5-ORGANIZER-OPERATIONS.md) | optional | date filters = contract change |
| Real camera scan on a device | P5 | **NOT VERIFIED** this round | mandatory verification, not a feature |
| Comment delete; show `organizerReports` | [P6](06-PERSON-6-REVIEWS-MODERATION.md) | optional | `organizerReports` display also needs P2 |
| Legacy `password_hash` check in `auth.test.js` | P1 | **DONE** (20 Dec 2026) | it now checks `passwordHash` |
| Drafts, deleting events, password reset by email, admin moderation panel | P1, P3, P6 | out of scope | would need new infrastructure |

## I. Your own task list

| Phase | Task | Proof |
|---|---|---|
| 1 Understand | Study guide above; overview sections 1–13 | you can explain the database guard and Step 0 |
| 2 Prepare | 0.1 repository and baseline (no secrets staged), 0.2 branch protection | `git status` checks print nothing |
| 3 Step 0 | 0.3 split with the move map; 0.4 contracts re-read | 61/61 ×3, lint, build, browser checklist |
| 4 Access | 0.5 Atlas users (`readWrite@tickets-system-dev` only), 0.6 team secret + `team-baseline` tag | each teammate connects to `tickets-system-dev` only |
| 5 Run | section C daily; section H decisions; merge order | each merge followed by `npm test` on `main` |
| 6 Release | section D verification | all items pass |
