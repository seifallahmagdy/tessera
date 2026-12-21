# Tessera: team distribution overview

This document is the **single source of truth** for who owns what, the contracts between features, and how the team works. Read it once, then read your own assignment. Written on 1 Dec 2026 and updated on 20 Dec 2026 after the final audit (MongoDB version, 28 API endpoints, 61 passing tests, no Git repository yet).

**How to use the documents:** start with [README.md](README.md) (who reads what, in which order). Shared technical detail lives in two references so the handbooks don't repeat it: [reference/PLATFORM.md](reference/PLATFORM.md) (startup, database layer, Express app, API client, hooks, UI kit, test helpers) and [reference/DATA-MODEL.md](reference/DATA-MODEL.md) (every collection, field, index, and who writes and reads it).

| Doc | Person | Branch |
|---|---|---|
| [00-INTEGRATION-LEAD.md](00-INTEGRATION-LEAD.md) | Integration lead (project owner, unless reassigned) | `main` (merges only) |
| [01-PERSON-1-AUTHENTICATION.md](01-PERSON-1-AUTHENTICATION.md) | Person 1: authentication and accounts | `feature/auth-accounts` |
| [02-PERSON-2-EVENT-DISCOVERY.md](02-PERSON-2-EVENT-DISCOVERY.md) | Person 2: event discovery and details | `feature/event-discovery` |
| [03-PERSON-3-ORGANIZER-EVENTS.md](03-PERSON-3-ORGANIZER-EVENTS.md) | Person 3: organizer event management | `feature/organizer-events` |
| [04-PERSON-4-BOOKINGS-TICKETS.md](04-PERSON-4-BOOKINGS-TICKETS.md) | Person 4: bookings, checkout and digital tickets | `feature/bookings-tickets` |
| [05-PERSON-5-ORGANIZER-OPERATIONS.md](05-PERSON-5-ORGANIZER-OPERATIONS.md) | Person 5: dashboard, attendees and check-in | `feature/organizer-operations-checkin` |
| [06-PERSON-6-REVIEWS-MODERATION.md](06-PERSON-6-REVIEWS-MODERATION.md) | Person 6: reviews, reports and AI summaries | `feature/reviews-moderation` |

## 1. What the project is

Tessera is an event-ticketing platform: an **attendee app** (`attendee/`, React 19 + Vite + Tailwind, http://localhost:5173), an **organizer app** (`organizer/`, same stack, http://localhost:5174/organizer/), one **API** (`server/`, Node 24 + Express 5, http://localhost:4000/api) on **MongoDB Atlas** through the official `mongodb` driver, and **shared code** (`shared/`: API client, auth context, UI kit, formatting, constants). Every feature already exists and works; this plan gives each person ownership of one feature area end to end, so they can verify it, harden it and extend it without stepping on each other.

### 1.1 System architecture

```mermaid
flowchart LR
  subgraph Browser
    ATT["Attendee app<br/>attendee/ · Vite :5173"]
    ORG["Organizer app<br/>organizer/ · Vite :5174 /organizer/"]
    SH["shared/src<br/>api.js · auth.jsx · ui.jsx · hooks · format · constants"]
    ATT --> SH
    ORG --> SH
  end
  subgraph "Node.js · server/ :4000"
    APP["app.js<br/>JSON · authenticate · routers · errors"]
    R1["routes/auth.js (P1)"]
    R2["routes/events.js (P2 + P6 today)"]
    R3["routes/organizer.js (P3 + P5 + P6 today)"]
    R4["routes/bookings.js (P4)"]
    SV["services/<br/>events (P3) · bookings, tickets (P4/P5) · flags, summary (P6)"]
    DB["db.js (lead)<br/>guard · connectDb · tx · nextId"]
    SC["schema.js (lead)<br/>validators · indexes"]
    APP --> R1 & R2 & R3 & R4
    R1 & R2 & R3 & R4 --> SV
    R1 & R2 & R3 & R4 --> DB
    SV --> DB
    SC --> DB
  end
  SH -- "fetch /api/* (Vite proxy in dev)" --> APP
  DB --> MDB[("MongoDB Atlas<br/>tickets-system-dev")]
  SV -. "optional, server only" .-> CL["Gemini API<br/>(AI summaries)"]
  APP --> UP[("server/data/uploads<br/>event images")]
```

- **Two front ends, one API.** Both Vite dev servers proxy `/api` and `/uploads` to port 4000; in production the API serves both built apps itself (`app.js` lines 28–33).
- **One database connection** per server process, opened by `db.js` after the database guard has checked that the target is `tickets-system-dev` (or a `tessera-test-*` database for tests).
- **Authentication** runs on every request (`authenticate` sets `req.user` or `null`); each route then applies `requireRole(...)`.
- **Secrets stay on the server:** `server/.env` (MongoDB URI, `TICKET_SECRET`, optional `GEMINI_API_KEY`) is never sent to the browser or committed.

The full request path, with code, is in [reference/PLATFORM.md section 1](reference/PLATFORM.md#1-how-one-request-travels-through-tessera).

## 2. The six feature areas

| Person | Owns (front end + back end) | Endpoints | MongoDB (writes) |
|---|---|---|---|
| 1 Authentication | Register, sign in, sign out, auth state, protected routes, profile | 5 under `/api/auth` | `users`, `sessions` |
| 2 Discovery | Discover page, search, filters, event cards, event detail page | `GET /api/events`, `GET /api/events/:id` | none (read-only) |
| 3 Organizer events | Organizer event list, create/edit form, ticket types, image upload, event page, event cancellation | 6 under `/api/organizer` (events, uploads) | `events`, `ticket_types` (except `sold`) |
| 4 Bookings and tickets | Ticket selection, checkout, bookings, My tickets, ticket pass and QR, booking cancellation, stock release | 5 (`/api/bookings*`, `/api/tickets/:id`) | `booking`, `tickets` (create/cancel), `ticket_types.sold`, `events.bookingSeq` |
| 5 Operations | Dashboard, attendee roster, check-in (camera and manual), scan picker | `GET /api/organizer/dashboard`, `…/attendees`, `…/check-in` | `tickets` (valid → used only) |
| 6 Reviews and moderation | Ratings, comments, AI summary, report organizer, report attendee | 7 (comments ×2, rating, summary ×2, two report endpoints) | `reviews`, `flags`, `ai_summaries` |

The **integration lead** is not a seventh feature: it reviews and merges every pull request and owns the shared platform files (section 4).

### 2.1 Ownership model

- **Vertical slices.** Each person owns a whole user-facing feature: its pages and components, its routes and services, its tests, and the logical ownership of the data it writes. Nobody owns "the front end" or "the database".
- **One owner per file.** Every project file has exactly one owner in section 4. If two features need the same file, the shared part moves to a lead-owned file (Step 0 does this once).
- **Shared fields have one writer per field.** Where two people write the same collection, each writes different fields (for example P3 writes `ticket_types.name/priceCents/quantity`, P4 writes only `sold`; P4 creates tickets, P5 only sets `valid → used`).
- **The lead owns the platform** (configuration, database layer, schema, shared UI, routing, test helpers) and merges every PR. Owners propose platform changes; the lead applies them.
- **Contracts beat code.** Section 6 lists every shape another person relies on. Changing one needs a contract-change PR that merges before the PRs that use it.

```mermaid
flowchart TB
  LEAD["Integration lead<br/>platform · schema · UI kit · routing · test helpers · merges"]
  P1["P1 Authentication<br/>users · sessions"]
  P2["P2 Discovery<br/>(read-only)"]
  P3["P3 Organizer events<br/>events · ticket_types (not sold)"]
  P4["P4 Bookings & tickets<br/>booking · tickets · sold · bookingSeq"]
  P5["P5 Operations & check-in<br/>tickets valid→used"]
  P6["P6 Reviews & moderation<br/>reviews · flags · ai_summaries"]
  LEAD --- P1 & P2 & P3 & P4 & P5 & P6
  P1 -->|"auth for all"| P2 & P3 & P4 & P5 & P6
  P3 -->|events, types| P2 & P4 & P5
  P4 -->|tickets, bookings| P5 & P6 & P2
  P5 -->|"used = attended"| P6
  P6 -->|ratings, report counts| P2 & P5
```

## 3. Step 0: split the mixed files before anyone branches

The current code has a few files that hold several people's features. Parallel work in those files would collide. The integration lead does this **behaviour-preserving** split first, on `main`, verified by the 61 tests (exact steps in [00-INTEGRATION-LEAD.md](00-INTEGRATION-LEAD.md)):

| Today | Mixed between | After Step 0 |
|---|---|---|
| `server/src/routes/events.js` | P2 (listing, detail) and P6 (comments, rating, report organizer, summary) | `routes/events.js` (P2) + **new** `routes/reviews.js` (P6) |
| `server/src/routes/organizer.js` | P3 (events, uploads), P5 (dashboard, attendees, check-in), P6 (report attendee) | **new** `routes/organizer-events.js` (P3) + **new** `routes/organizer-operations.js` (P5); report-attendee route moves to `routes/reviews.js` (P6); `organizer.js` deleted |
| helpers in those route files (`byId`, `eventBase`, `withOrgStats`, `ownedEvent`) | used by P2, P3, P5, P6 | **new** `server/src/views.js` (lead) |
| `server/src/services/tickets.js` | P4 (QR credentials, references) and P5 (`checkIn`, `normalizeReference`) | `services/tickets.js` (P4) + **new** `services/checkin.js` (P5) |
| `server/src/services/events.js` `cancelEvent` | P3 (event state) and P4 (cancel bookings/tickets, release seats) | P3 keeps `cancelEvent`; it calls **new** `cancelEventBookings(db, eventId, at, session)` in `services/bookings.js` (P4) inside the same transaction |
| `attendee/src/pages/EventDetail.jsx` | P2 (page) and P6 (report organizer) | P2 keeps the page; **new** `attendee/src/components/ReportOrganizer.jsx` (P6) |
| `organizer/src/pages/EventManage.jsx` | P3 (page, inventory, cancel), P5 (attendee roster, inline check-in), P6 (report attendee) | P3 keeps the page; **new** `organizer/src/components/CancelEventDialog.jsx` (P3), `AttendeeRoster.jsx` (P5), `ReportAttendeeDialog.jsx` (P6) |
| `Segmented` in `organizer/src/pages/Events.jsx` | P3 and P5 (roster tabs) | moves to `organizer/src/components/bits.jsx` (lead) |
| `FlagDialog` in `shared/src/ui.jsx` | lead's UI kit, but it's P6's report form | **new** `shared/src/FlagDialog.jsx` (P6) |
| `server/test/events.test.js` | P3 tests + P2's search test | P3 keeps it; search test moves to **new** `server/test/discovery.test.js` (P2) |

Until Step 0 is merged, every file in the "Today" column is **integration-controlled**: only the lead edits it.

## 4. File ownership matrix

One primary owner per file. **Lead** = integration lead (owner or reviewer for shared platform files; feature owners propose changes through a PR the lead approves). *(new)* = created by the lead in Step 0. Files not listed here (`node_modules/`, `dist/`, `server/data/`, `server/.env`, `graphify-out/`) are never committed.

### Project and configuration
| File | Owner | Why |
|---|---|---|
| `package.json`, `package-lock.json`, `eslint.config.js`, `.gitignore` | Lead | Workspaces, dependencies, lint, ignore rules |
| `attendee/package.json`, `attendee/vite.config.js`, `attendee/index.html`, `attendee/public/*` | Lead | Build config, proxy, favicon |
| `organizer/package.json`, `organizer/vite.config.js`, `organizer/index.html`, `organizer/public/*` | Lead | Build config, proxy, base path |
| `shared/package.json`, `server/package.json`, `server/.env.example` | Lead | Dependencies, scripts, safe placeholders |
| `README.md`, `docs/*.md`, `docs/team-assignments/*` | Lead | Documentation and this plan |
| `.claude/*` | Lead | Project tooling (Graphify skill) |

### Server
| File | Owner | Why |
|---|---|---|
| `server/src/index.js`, `env.js`, `config.js`, `app.js` | Lead | Startup, `.env` loading, router mounting, error handling |
| `server/src/db.js` | Lead | The one MongoDB connection, database guard, transactions, `nextId` |
| `server/src/schema.js` | Lead | Validators and indexes for every collection (owners propose changes) |
| `server/src/http.js` | Lead | Shared validation helpers and `HttpError` |
| `server/src/seed.js` | Lead | Demo data uses every feature's services |
| `server/src/views.js` *(new)* | Lead | Shared serializers and the organizer-ownership check |
| `server/src/auth.js` | P1 | Password hashing, sessions, `authenticate`, `requireRole`, login throttle (exports are a platform contract, see 6.1) |
| `server/src/routes/auth.js` | P1 | `/api/auth/*` |
| `server/src/routes/events.js` | P2 | Public listing and event detail |
| `server/src/routes/organizer-events.js` *(new)* | P3 | Organizer event CRUD, cancel, uploads |
| `server/src/services/events.js` | P3 | Event validation, create, update, `cancelEvent` |
| `server/src/routes/bookings.js` | P4 | Bookings and ticket pass |
| `server/src/services/bookings.js` | P4 | Booking transaction, cancellation, `cancelEventBookings` *(new function)* |
| `server/src/services/tickets.js` | P4 | QR credentials, ticket secret, references |
| `server/src/routes/organizer-operations.js` *(new)* | P5 | Dashboard, attendee roster, check-in |
| `server/src/services/checkin.js` *(new)* | P5 | `checkIn`, `normalizeReference` |
| `server/src/routes/reviews.js` *(new)* | P6 | Comments, rating, summary, both report endpoints |
| `server/src/services/flags.js`, `services/summary.js` | P6 | Reports, AI summaries |
| `server/src/routes/organizer.js` | (deleted in Step 0) | Split into the three files above |

### Server tests
| File | Owner | Why |
|---|---|---|
| `server/test/helpers.js`, `race-worker.js`, `safety.test.js` | Lead | Shared test server, concurrency worker (used by P4 and P5), safety rules |
| `server/test/auth.test.js` | P1 | |
| `server/test/discovery.test.js` *(new)* | P2 | |
| `server/test/events.test.js` | P3 | |
| `server/test/bookings.test.js` | P4 | |
| `server/test/checkin.test.js`, `organizer.test.js` | P5 | |
| `server/test/social.test.js`, `summary.test.js`, `live/gemini.js` | P6 | |

### Shared front-end code (`shared/src`)
| File | Owner | Why |
|---|---|---|
| `api.js` | Lead | API client, token storage, 401 handling |
| `ui.jsx`, `theme.css`, `fonts.js`, `intro/*` | Lead | Design system, theme, brand intro |
| `format.js`, `hooks.js`, `constants.js` | Lead | Used by every feature (owners propose new constants) |
| `auth.jsx`, `AuthScreen.jsx`, `ProfileForm.jsx` | P1 | Auth state, `RequireAuth`, sign-in/register screen, profile form (`useAuth()` shape is a contract, see 6.1) |
| `FlagDialog.jsx` *(new)* | P6 | Report form used by both apps |

### Attendee app (`attendee/src`)
| File | Owner | Why |
|---|---|---|
| `App.jsx`, `main.jsx`, `Layout.jsx`, `api.js`, `index.css`, `pages/NotFound.jsx` | Lead | Routes, navigation, app shell |
| `pages/AuthPage.jsx`, `pages/Account.jsx` | P1 | |
| `pages/Discover.jsx`, `pages/EventDetail.jsx`, `components/EventCard.jsx` | P2 | |
| `pages/Checkout.jsx`, `pages/Booking.jsx`, `pages/Tickets.jsx`, `pages/TicketPass.jsx`, `components/TicketSelector.jsx`, `components/QrCode.jsx`, `components/BookingBits.jsx` | P4 | |
| `components/Reviews.jsx`, `components/ReportOrganizer.jsx` *(new)* | P6 | |

### Organizer app (`organizer/src`)
| File | Owner | Why |
|---|---|---|
| `App.jsx`, `main.jsx`, `Layout.jsx`, `api.js`, `index.css`, `pages/NotFound.jsx`, `components/bits.jsx` | Lead | Routes, navigation, shared organizer widgets (`Meter`, `StatTile`, badges, `Segmented`) |
| `pages/AuthPage.jsx`, `pages/Account.jsx` | P1 | |
| `pages/Events.jsx`, `pages/EventForm.jsx`, `pages/EventManage.jsx`, `components/CancelEventDialog.jsx` *(new)* | P3 | |
| `pages/Dashboard.jsx`, `pages/CheckIn.jsx`, `pages/ScanPicker.jsx`, `components/AttendeeRoster.jsx` *(new)* | P5 | |
| `components/ReportAttendeeDialog.jsx` *(new)* | P6 | |

### Files that stay shared after Step 0 (integration-controlled)
| File | Who contributes | Process |
|---|---|---|
| `server/src/schema.js` | Each owner for their collections | Propose the validator/index change in your PR description; the lead applies it. New indexes are created on startup; changing an existing validator needs `collMod`, done by the lead with the owner's approval |
| `server/src/seed.js` | P3, P4, P5, P6 (demo data) | Propose in the PR; the lead edits |
| `shared/src/constants.js` | P2/P3 (`CATEGORIES`), P4 (`MAX_TICKETS_PER_BOOKING`), P6 (flag reasons, `MIN_COMMENTS_FOR_SUMMARY`) | Changing a value changes server validation too; contract-change PR |
| `attendee/src/App.jsx`, `organizer/src/App.jsx` | Anyone adding a page | Ask the lead to register the route |
| `attendee/src/Layout.jsx`, `organizer/src/Layout.jsx` | P1 (sign-out button in the organizer header) | Propose; lead edits |
| `server/src/app.js` | Anyone adding a router | Lead mounts it |

## 5. MongoDB collections

All writes use `server/src/db.js` (`connectDb`, `tx`, `nextId`); nobody opens a second connection. Ids are positive integers from `counters`; dates are BSON dates (ISO strings in the API); money is integer piastres (`priceCents`, `totalCents`, `revenueCents`, shown as EGP).

| Collection | Writer (logical owner) | Readers |
|---|---|---|
| `users` | P1 | everyone (names, emails for organizers' rosters) |
| `sessions` | P1 | `authenticate` middleware (P1) |
| `events` | P3 (all fields except `bookingSeq`) · P4 increments `bookingSeq` inside bookings | P2, P4, P5, P6 |
| `ticket_types` | P3 (`name`, `priceCents`, `quantity`, create, delete unsold) · P4 (`sold`, only with the conditional `$inc`) | P2, P4, P5 |
| `booking` (singular) | P4 (P3's `cancelEvent` calls P4's `cancelEventBookings`) | P2 (viewer), P5 (dashboard, roster), P6 (report eligibility) |
| `tickets` | P4 (create, cancel) · P5 (`valid → used`, `checkedInAt`, `checkedInBy`) | P2 (viewer), P4, P5 (stats, roster, check-in), P6 (attendance for ratings) |
| `reviews` (`kind: "rating" \| "comment"`) | P6 | P2 (rating average, count, `viewer.myRating`) |
| `flags` | P6 | P2 (`organizerReports`, `viewer.reportedOrganizer`), P5 (`attendeeReports`, `flaggedByMe`) |
| `ai_summaries` | P6 | P6 |
| `counters` | `nextId()` in `db.js` (lead) | P1 users · P3 events, ticket_types · P4 booking, tickets · P6 reviews |

Field-level detail, example documents, every index and the exact write sites (file:line) are in [reference/DATA-MODEL.md](reference/DATA-MODEL.md).

### 5.1 API ownership: all 28 endpoints

Checked against every `r.get/post/put/patch` call in `server/src/routes/` on 20 Dec 2026. "Today" is where the handler lives now; Step 0 moves some of them (section 3).

| # | Method and path | Who may call | Owner | Today (file:line) | After Step 0 |
|---|---|---|---|---|---|
| 1 | `POST /api/auth/register` | anyone | P1 | `routes/auth.js:12` | same |
| 2 | `POST /api/auth/login` | anyone | P1 | `routes/auth.js:28` | same |
| 3 | `POST /api/auth/logout` | signed in | P1 | `routes/auth.js:40` | same |
| 4 | `GET /api/auth/me` | signed in | P1 | `routes/auth.js:45` | same |
| 5 | `PATCH /api/auth/me` | signed in | P1 | `routes/auth.js:47` | same |
| 6 | `GET /api/events` | anyone | P2 | `routes/events.js:97` | same |
| 7 | `GET /api/events/:id` | anyone (`viewer` for attendees) | P2 | `routes/events.js:114` | same |
| 8 | `GET /api/events/:id/comments` | anyone | P6 | `routes/events.js:142` | `routes/reviews.js` |
| 9 | `POST /api/events/:id/comments` | attendee | P6 | `routes/events.js:150` | `routes/reviews.js` |
| 10 | `PUT /api/events/:id/rating` | attendee who attended | P6 | `routes/events.js:171` | `routes/reviews.js` |
| 11 | `POST /api/events/:id/flag-organizer` | attendee who booked | P6 | `routes/events.js:187` | `routes/reviews.js` |
| 12 | `GET /api/events/:id/summary` (read only) | signed in | P6 | `routes/events.js:237` | `routes/reviews.js` |
| 13 | `GET /api/organizer/dashboard` | organizer | P5 | `routes/organizer.js:72` | `routes/organizer-operations.js` |
| 14 | `GET /api/organizer/events` | organizer | P3 | `routes/organizer.js:126` | `routes/organizer-events.js` |
| 15 | `POST /api/organizer/events` | organizer | P3 | `routes/organizer.js:131` | `routes/organizer-events.js` |
| 16 | `GET /api/organizer/events/:id` | owning organizer | P3 | `routes/organizer.js:136` | `routes/organizer-events.js` |
| 17 | `PUT /api/organizer/events/:id` | owning organizer | P3 | `routes/organizer.js:159` | `routes/organizer-events.js` |
| 18 | `POST /api/organizer/events/:id/cancel` | owning organizer | P3 (P4 block inside) | `routes/organizer.js:165` | `routes/organizer-events.js` |
| 19 | `GET /api/organizer/events/:id/attendees` | owning organizer | P5 | `routes/organizer.js:172` | `routes/organizer-operations.js` |
| 20 | `POST /api/organizer/events/:id/check-in` | owning organizer | P5 | `routes/organizer.js:232` | `routes/organizer-operations.js` |
| 21 | `POST /api/organizer/events/:id/flags` | owning organizer | P6 | `routes/organizer.js:238` | `routes/reviews.js` |
| 22 | `POST /api/organizer/uploads` | organizer | P3 | `routes/organizer.js:248` | `routes/organizer-events.js` |
| 23 | `POST /api/bookings` | attendee | P4 | `routes/bookings.js:58` | same |
| 24 | `GET /api/bookings` | attendee (own bookings) | P4 | `routes/bookings.js:67` | same |
| 25 | `GET /api/bookings/:id` | attendee who owns it | P4 | `routes/bookings.js:69` | same |
| 26 | `POST /api/bookings/:id/cancel` | attendee who owns it | P4 | `routes/bookings.js:71` | same |
| 27 | `GET /api/tickets/:id` | attendee who owns it | P4 | `routes/bookings.js:77` | same |
| 28 | `POST /api/events/:id/summary` (may generate) | signed in | P6 | `routes/events.js:243` | `routes/reviews.js` |

Count per owner: P1 5, P2 2, P3 6, P4 5, P5 3, P6 7. Unknown `/api/*` paths return 404 `{ "error": "Not found" }` (`app.js` line 25, lead). Each handbook's section E has request and response examples for its endpoints.

## 6. Cross-feature contracts (do not change without a contract-change PR)

Common rules: every response is JSON; errors are `{ "error": "message", "field"?: "...", ...extra }` with 400 (validation, `field` names the input), 401 (not signed in), 403 (wrong role or not allowed), 404 (not found or not yours), 409 (conflict), 413 (upload too big), 429 (too many logins or new AI summaries), 502 (AI provider down). Authentication is `Authorization: Bearer <token>`; the front ends add it through `createApi()` in `shared/src/api.js`.

### 6.1 User and session (producer P1, consumers all)
- **User** `{ id: number, role: "attendee" | "organizer", name, email, createdAt }`, returned by register, login, `GET /api/auth/me`, `PATCH /api/auth/me`. Never includes `passwordHash`.
- **Session:** the client keeps an opaque token (attendee app: `localStorage["tessera.attendee.session"]`, organizer: `tessera.organizer.session`); the database stores only SHA-256 of it in `sessions` (`_id`, `userId`, `expiresAt` = 30 days, TTL index). The same email may hold one attendee and one organizer account.
- **Server contract** (`server/src/auth.js`): `authenticate(db)` sets `req.user` (the user above) or `null`; `requireRole()` = any signed-in user (401 otherwise), `requireRole('organizer' | 'attendee')` = that role (403 otherwise); `sha256(value)` is used by tickets and check-in.
- **Client contract** (`shared/src/auth.jsx`): `useAuth()` returns `{ user, loading, login(email, password), register(name, email, password), logout(), setUser(user) }`; `<AuthProvider api role>`; `<RequireAuth>` redirects to `/login?next=…`. The cached profile lives in `localStorage["tessera.<role>.user"]`.

### 6.2 Event (producer P3, consumers P2, P4, P5, P6)
- Stored: `{ _id, organizerId, title, description, category, startsAt: Date, venue, imageUrl, status: "published" | "cancelled", cancelReason, cancelledAt, createdAt, updatedAt, bookingSeq? }`. There are no drafts: creating an event publishes it.
- **Public card** (P2, `GET /api/events`): `{ id, title, description, category, startsAt, venue, imageUrl, status, cancelReason, organizerId, organizerName, minPriceCents, capacity, remaining, avgRating, ratingCount }`. The list shows only `published` events starting now or later, sorted by `startsAt`, at most 100.
- **Organizer row** (P3, `views.js` `withOrgStats`): `{ id, title, description, category, startsAt, venue, imageUrl, status, cancelReason, cancelledAt, capacity, sold, checkedIn, revenueCents, activeBookings }`.
- **Ownership:** an organizer only sees and changes events where `organizerId === req.user.id`; anything else is 404 (`ownedEvent()` in `views.js`).

### 6.3 Ticket type (producer P3, `sold` maintained by P4, consumers P2, P4, P5)
- Stored: `{ _id, eventId, name, priceCents (0–10,000,000), quantity (1–100,000), sold }`; unique `name` per event; 1–10 types per event; validator keeps `0 ≤ sold ≤ quantity`.
- Public (`GET /api/events/:id`): `{ id, name, priceCents, quantity, remaining }` sorted by price then id. Organizer (`GET /api/organizer/events/:id`): `{ id, name, priceCents, quantity, sold, remaining, issued, checkedIn }`.
- P3 may not lower `quantity` below `sold` or delete a type with issued tickets; P3 never writes `sold`; P4 never writes name, price or quantity.

### 6.4 Booking (producer P4, consumers P2, P3, P5, P6)
- Stored: `{ _id, reference: "BK-XXXXXX", userId, eventId, status: "confirmed" | "cancelled" | "event_cancelled", totalCents, idempotencyKey?, createdAt, cancelledAt }`.
- API (`GET /api/bookings`, `/bookings/:id`): `{ id, reference, status, totalCents, createdAt, cancelledAt, eventId, eventTitle, startsAt, venue, imageUrl, category, eventStatus, cancelReason, tickets: [{ id, bookingId, reference, status, checkedInAt, priceCents, ticketType }] }`.
- Create: `POST /api/bookings` `{ eventId, items: [{ ticketTypeId, quantity }] }` + optional header `Idempotency-Key` (≤100 chars; the checkout sends a random one). 201 new, 200 replay of the same key, 409 `{ code: "insufficient_inventory", ticketTypeId, remaining }`. At most 10 tickets per booking; prices always from the server.
- **Event-cancellation service** (P4 provides, P3 calls inside its transaction): `cancelEventBookings(db, eventId, at, session) → { bookingsCancelled, ticketsCancelled }`; sets confirmed bookings to `event_cancelled`, valid tickets to `cancelled`, and releases their seats. There is exactly one seat-release algorithm (P4's).

### 6.5 Individual ticket (producer P4, status `used` set by P5, consumers P2, P5, P6)
- Stored: `{ _id, bookingId, eventId, ticketTypeId, userId, reference: "TS-XXXX-XXXX", tokenNonce, tokenHash, priceCents, status: "valid" | "used" | "cancelled", checkedInAt, checkedInBy }`.
- QR credential = `"TSR1." + HMAC-SHA256(ticket secret, tokenNonce)` (base64url), produced only by `tokenFor()` in `services/tickets.js`; the database stores only `tokenHash = sha256(credential)`. `GET /api/tickets/:id` returns `qr` (or `null` when cancelled) with `Cache-Control: no-store`; no other endpoint returns a QR.
- Check-in (P5): `POST /api/organizer/events/:id/check-in` `{ code }`, where `code` is a QR credential or a typed reference (case, spaces and dashes don't matter). One conditional update `valid → used`. Response `{ result, message, ticket?: { reference, ticketType, attendeeName, checkedInAt }, stats: { checkedIn, total } }` with `success` (200), `already_used` / `cancelled` / `event_cancelled` / `wrong_event` (409), `invalid` (404, no ticket details), `not_found` (404, event not yours, no stats).
- **Attendance** (P6's rating rule and the "Attended" badge): an attendee attended an event if they have at least one ticket with `status: "used"` for it.

### 6.6 Reviews and reports (producer P6, consumers P2, P5)
- `reviews` rating: `{ _id: ObjectId, kind: "rating", userId, eventId, stars: 1–5, createdAt, updatedAt }`, one per attendee and event (partial unique index). Comment: `{ _id: number, kind: "comment", eventId, userId, body (2–1000 via the API), createdAt }`. **Every query filters on `kind`.**
- `flags`: `{ reporterId, targetId, eventId, reason, details, createdAt }`; reasons come from `shared/src/constants.js`; `details` required (5–500) when `reason` is `other`; one per reporter, person and event; no self-reports.
- `ai_summaries`: `{ _id: eventId, commentCount, lastCommentId, fingerprint, summary: { overview, sentiment, positives, negatives }, model, createdAt }`, valid only while `fingerprint` matches the newest 200 comments. `GET …/summary` only reads; `POST …/summary` generates (at most 10 new ones per person per hour).
- Consumed by P2's `GET /api/events/:id`: `avgRating` (rounded to 1 decimal), `ratingCount`, `organizerReports` (distinct reporters about the organizer), `viewer { activeTickets, hasBooked, attended, myRating, reportedOrganizer }` (attendees only, `null` otherwise). Consumed by P5's roster: `attendeeReports` (distinct reporters), `flaggedByMe`.

### 6.7 Front-end composition contracts (after Step 0)
| Component (owner) | Used by (owner) | Props |
|---|---|---|
| `TicketSelector` (P4) | `EventDetail` (P2) | `types` (public ticket types), `quantities`, `onChange`, `disabled`; checkout URL `/events/:id/checkout?items=<typeId>x<qty>,…` |
| `Reviews` (P6) | `EventDetail` (P2) | `event`, `onRated({ myRating, avgRating, ratingCount })` |
| `ReportOrganizer` (P6) | `EventDetail` (P2) | `event` (with `viewer`), `onReported()` |
| `CancelEventDialog` (P3) | `EventManage` (P3) | `open`, `onClose`, `event`, `onCancelled(result)` |
| `AttendeeRoster` (P5) | `EventManage` (P3) | `event`, `onReport(ticketRow)`, `onChanged()` |
| `ReportAttendeeDialog` (P6) | `EventManage` (P3) | `event`, `attendee` (roster row or `null`), `onClose`, `onReported()` |
| `FlagDialog` (P6) | `ReportOrganizer`, `ReportAttendeeDialog` (P6) | `open`, `onClose`, `title`, `description`, `reasons`, `onSubmit(body)` |

## 7. Dependencies and order

| Producer → consumer | What | How it's checked |
|---|---|---|
| P1 → everyone | `authenticate`/`requireRole`, `useAuth`/`RequireAuth`, user shape | `auth.test.js` + every other test signs up through `/api/auth/register` |
| P3 → P2 | Published events and ticket types | `discovery.test.js` creates events through P3's endpoint |
| P3 → P4 | Event status, `startsAt`, ticket types | `bookings.test.js` |
| P3 → P5 | `GET /api/organizer/events(/:id)` for the scan picker and check-in header; ownership | `checkin.test.js`, `organizer.test.js` |
| P4 → P3 | `cancelEventBookings` | `events.test.js` "cancelling an event…" |
| P4 → P5 | Ticket fields, `tokenFor`/`TOKEN_PREFIX`, booking fields | `checkin.test.js`, `organizer.test.js` |
| P4 → P2 | `GET /api/bookings` (Discover's "your next event" banner) | browser checklist |
| P5 → P6 | `tickets.status = "used"` = attended | `social.test.js` |
| P5 → P4 | A used ticket blocks booking cancellation | `bookings.test.js` last test |
| P6 → P2 | Rating and report fields in event detail | `social.test.js`, `discovery.test.js` |
| P6 → P5 | Report fields in the roster | `organizer.test.js` |

**Order.** Because the whole app already works, all six people can start in parallel the moment Step 0 is merged; nobody waits for another person's code. What has to be ordered is **contract changes and merging**:

1. **Step 0** (lead): Git baseline, file split, tag `team-baseline`.
2. **Contracts first:** any PR that changes a contract in section 6 merges before the PRs that use it.
3. **Recommended merge order** (each PR rebased on the latest `main` before merging): P1 → P3 → P2 → P4 → P5 → P6, then a full regression on `main`. The boundaries that need the most care: P3/P4 (event cancellation calls P4's service; P3 never touches `sold`), P4/P5 (ticket status and QR format), P5/P6 (attendance).
4. Front-end work can run ahead of a back-end change with mock data shaped exactly like section 6.

### 7.1 Dependency graph

```mermaid
flowchart LR
  PLAT["Lead platform<br/>db.js · schema.js · http.js · app.js · api.js · ui.jsx · hooks · helpers.js"]
  P1["P1 auth.js<br/>authenticate · requireRole · useAuth"]
  P3["P3 events + ticket types"]
  P2["P2 discovery"]
  P4["P4 bookings + tickets"]
  P5["P5 dashboard · roster · check-in"]
  P6["P6 reviews · reports · summary"]
  PLAT --> P1 & P2 & P3 & P4 & P5 & P6
  P1 --> P2 & P3 & P4 & P5 & P6
  P3 -->|"published events, types"| P2
  P3 -->|"status, startsAt, types"| P4
  P3 -->|"GET organizer events, ownership"| P5
  P4 -->|"cancelEventBookings"| P3
  P4 -->|"ticket fields, TOKEN_PREFIX"| P5
  P4 -->|"GET /api/bookings (next-event banner)"| P2
  P4 -->|"TicketSelector"| P2
  P5 -->|"used = attended"| P6
  P5 -->|"used blocks cancellation"| P4
  P5 -->|"AttendeeRoster"| P3
  P6 -->|"ratings, viewer flags, Reviews"| P2
  P6 -->|"report counts, ReportAttendeeDialog"| P5
```

### 7.2 Integration sequence

```mermaid
sequenceDiagram
  participant L as Integration lead
  participant M as main
  participant F as Feature branches (P1-P6)
  L->>M: baseline commit (current working app, 61 tests green)
  L->>M: Step 0 split (behaviour-preserving, 61 tests green) + tag team-baseline
  M-->>F: everyone branches from team-baseline
  F->>F: Phase 1-2: understand + verify (no code changes)
  F->>M: contract-change PRs first (if any), lead merges
  F->>F: rebase on main, Phase 3-5: fix, improve, test
  F->>M: PRs in order P1 → P3 → P2 → P4 → P5 → P6 (each rebased, npm test green)
  L->>M: full regression: npm test ×3, lint, both builds, browser checklist
```

## 8. Git workflow (summary; full steps in the lead's doc)

- There is **no Git repository yet** (checked 30 Nov 2026). The lead creates a **private** GitHub repository, commits the current version as the baseline, does Step 0 on `main`, and tags `team-baseline`. Nobody initializes or publishes the repo except the lead.
- `.gitignore` already excludes `.env`, `.ticket-secret`, database files, `server/data/` (uploads, ticket secret, the old SQLite file), `node_modules/`, `dist/`, `*.log`, `graphify-out/`. The backup of the SQLite version lives outside the project and is never added.
- Branches (all from `team-baseline`): `feature/auth-accounts`, `feature/event-discovery`, `feature/organizer-events`, `feature/bookings-tickets`, `feature/organizer-operations-checkin`, `feature/reviews-moderation`.
- Everyone works in **their own clone** on their own computer; nobody shares a project folder. `main` is protected: no direct pushes, pull requests only, the lead reviews and merges.

### 8.1 Branch and pull-request flow

```mermaid
gitGraph
  commit id: "baseline"
  commit id: "Step 0 split" tag: "team-baseline"
  branch feature/auth-accounts
  commit id: "P1 work"
  checkout main
  branch feature/organizer-events
  commit id: "P3 work"
  checkout main
  merge feature/auth-accounts id: "PR P1"
  checkout feature/organizer-events
  merge main id: "rebase/update"
  checkout main
  merge feature/organizer-events id: "PR P3"
  commit id: "regression"
```

(Two branches shown; all six follow the same pattern.)

**Every pull request:**
1. Comes from the owner's `feature/*` branch, rebased on the latest `main` (`git fetch origin; git rebase origin/main`).
2. Touches only the owner's files (section 4), or includes a lead-approved proposal for a shared file.
3. States any contract change (section 6) and links its contract-change PR.
4. Shows `npm test` (count), `npm run lint` and the browser checks done.
5. Contains no `server/.env`, no secrets, no `server/data/`, no screenshots with connection strings.
6. Is reviewed and merged by the lead only; `main` accepts no direct pushes.

## 9. Rules for everyone

1. Use the existing MongoDB layer (`server/src/db.js`): no second connection, no Mongoose, numeric ids (never ObjectIds in the API), `tx()` for multi-document changes.
2. The only Atlas database is **`tickets-system-dev`**. Never connect to `tickets-system` (the shared final database). The server refuses to start otherwise; don't work around it.
3. Never run seed, reset, drop or bulk-delete commands against Atlas. `npm run seed:dev` (idempotent, adds only missing demo data) is the only data script, and only with the lead's OK.
4. Tests run on a throwaway local MongoDB (`npm test`); never point them at Atlas.
5. Never commit `server/.env`, never paste connection strings, passwords or the ticket secret into chat, code, docs or screenshots.
6. **Everyone sets the same `TICKET_SECRET`** in `server/.env` (the lead shares it privately). Otherwise a QR code issued on one laptop won't verify on another, because you all share `tickets-system-dev`.
7. Keep the booking transaction and the conditional stock update (`$expr: sold + requested ≤ quantity` with `$inc`, `services/bookings.js` lines 50–55), the QR hashing, role checks and ownership checks exactly as strong as they are.
8. Don't change a contract in section 6 or someone else's file without an approved contract-change PR.
9. No visual redesign; reuse `shared/src/ui.jsx`, `format.js`, `hooks.js`.
10. Name your test data so it's recognisable (for example `p4-test-…@example.test`, event titles starting with `[P4]`), because the dev database is shared.

## 10. Platform responsibilities (integration lead)

| Area | Files | The lead guarantees |
|---|---|---|
| Startup and configuration | `server/src/index.js`, `env.js`, `config.js`, `server/.env.example` | the server refuses to start against any database but `tickets-system-dev` in development; `.env` is never committed |
| Database layer | `server/src/db.js` | one connection, the database guard, `tx()` with retries, `nextId()` |
| Schema | `server/src/schema.js` | validators and indexes for every collection; `ensureSchema` never drops or empties anything; owners' proposals applied by the lead |
| HTTP helpers and app | `server/src/http.js`, `app.js` | uniform validation errors `{ error, field }`, router mounting, 404 for unknown `/api/*`, the error handler |
| Shared views (after Step 0) | `server/src/views.js` | `byId`, `eventBase`, `withOrgStats`, `ownedEvent` keep their outputs for P2, P3, P5, P6 |
| Front-end platform | `shared/src/api.js`, `ui.jsx`, `hooks.js`, `format.js`, `constants.js`, both `App.jsx` and `Layout.jsx`, `organizer/src/components/bits.jsx` | one API client, one design system, routes registered on request |
| Tests | `server/test/helpers.js`, `race-worker.js`, `safety.test.js` | an isolated throwaway MongoDB per run (pinned MongoDB 8.0.30 in `server/package.json`), concurrency workers for P4 and P5 |
| Seed | `server/src/seed.js`, `npm run seed:dev` | idempotent, adds only missing demo data, never deletes, only in `tickets-system-dev` |
| Process | `main`, PR reviews, Step 0, regressions | merges in the order of section 7, full regression after each round |

Detail with code: [reference/PLATFORM.md](reference/PLATFORM.md). The lead's own steps: [00-INTEGRATION-LEAD.md](00-INTEGRATION-LEAD.md).

## 11. Security rules and where they are enforced

| Rule | Enforced in | Owner |
|---|---|---|
| Only `tickets-system-dev` (or `tessera-test-*` for tests) | `db.js` guard (`checkTarget`, `resolveDbTarget`); `safety.test.js` | Lead |
| Passwords hashed with scrypt; never returned | `server/src/auth.js`; user shape in 6.1 | P1 |
| Session tokens stored only as SHA-256; 30-day expiry; TTL index | `auth.js`, `schema.js` `expire_sessions` | P1 / lead |
| Login throttling (8 failures / 15 minutes per account) | `auth.js` `loginThrottle` (in memory, resets on restart) | P1 |
| Role checks on every protected route | `requireRole` in each router | P1 (helper), each owner (use) |
| Organizers only see and change their own events (404 otherwise) | `ownedEvent`; check-in service | P3 / P5 / lead |
| Capacity can never be oversold | conditional `$inc` in the booking transaction + `ticket_types` `$expr` validator | P4 / lead |
| QR codes can't be forged; only hashes stored | `services/tickets.js` (HMAC with `TICKET_SECRET`, `tokenHash`) | P4 |
| A ticket is admitted once | conditional `valid → used` update | P5 |
| Ratings only after attendance; reports only by eligible users; no self-reports | `routes/events.js`, `organizer.js`, `flags` validator | P6 / lead |
| AI summary: comments are sent as untrusted JSON data, the answer is validated, the key stays on the server, and generating is limited per person | `services/summary.js`, `routes/events.js`, `limiter` in `auth.js` | P6 / P1 |
| Uploads: PNG, JPEG or WebP only (content sniffed), at most 3 MB, random server-chosen file names | `routes/organizer.js` lines 248–259; `app.js` static serving (404 for traversal attempts) | P3 / lead |
| Never commit or paste secrets (`server/.env`, URIs, passwords, `TICKET_SECRET`, API keys) | `.gitignore`; PR review | everyone |

## 12. Testing and acceptance criteria

| Test file | Owner | Tests (20 Dec 2026) | Covers |
|---|---|---|---|
| `server/test/auth.test.js` | P1 | 10 | register, login, sessions, profile, roles, throttle |
| `server/test/events.test.js` | P3 (+ P2's search test until Step 0) | 10 | event create/update/cancel, ticket types, uploads, search |
| `server/test/discovery.test.js` *(new in Step 0)* | P2 | (receives the search test) | public listing and detail |
| `server/test/bookings.test.js` | P4 | 9 | booking transaction, idempotency, oversell races, cancellation, ticket pass |
| `server/test/checkin.test.js` | P5 | 8 | credentials, check-in once, manual entry, refusals, concurrency |
| `server/test/organizer.test.js` | P5 | 3 | dashboard, roster, privacy |
| `server/test/social.test.js` | P6 | 5 | ratings, comments, reports |
| `server/test/summary.test.js` | P6 | 12 | AI summary: reading, generating, cache, limits, failures, prompt safety, answer checks (fake provider) |
| `server/test/safety.test.js` | Lead | 4 | database guard, disposable test databases, no destructive calls (and only `db.js` connects), seed idempotency |
| **Total** | | **61** | |

**Commands:** `npm test` from the project root runs everything; single files run from `server/` (`cd server; node --test --test-concurrency=1 test/<file>`), so the pinned MongoDB version is used.

**A feature is accepted when:**
1. Its handbook's section K items are each verified (test name or browser check) or listed as a known gap.
2. `npm test` passes three times in a row (the concurrency tests are timing-sensitive), with the new tests for every change.
3. `npm run lint` and both builds (`npm run build -w attendee`, `npm run build -w organizer`) pass.
4. The handbook's browser workflow and demo (sections L and N) were done with `[Pn]` test data.
5. No contract in section 6 changed, or the contract-change PR merged first.
6. The PR touches only the owner's files and contains no secrets.

**The release is accepted when** all six PRs are merged, the lead's verification list in [00-INTEGRATION-LEAD.md section D](00-INTEGRATION-LEAD.md#d-verification-before-calling-a-release-done) passes on `main`, and a full attendee → organizer → check-in → rating walk-through works in the browser.

## 13. Corrections in this revision (1 Dec 2026)

| What the earlier documents said | What the code shows | Where fixed |
|---|---|---|
| P2 backlog: "keep filters in the URL" | already implemented (`q`, `category`, `when`, `day` in `Discover.jsx`) | [P2 section K](02-PERSON-2-EVENT-DISCOVERY.md) |
| P2 "reads `organizerReports`" | `GET /api/events/:id` returns it, but no screen displays it | [P6 section K](06-PERSON-6-REVIEWS-MODERATION.md), section 6.6 |
| Rule 7: "`sold + quantity <= quantity`" | the guard is `sold + requested ≤ quantity` | section 9 |
| Readers of `ticket_types` and `tickets` | P4 and P5 also read them | section 5 |
| Single test files could be run from the project root | they must run from `server/` to use the pinned MongoDB 8.0.30 | [PLATFORM.md section 8](reference/PLATFORM.md#8-test-infrastructure-servertesthelpersjs), every handbook's section L |
| Demo accounts are always present | they exist only after `npm run seed:dev` | [P1 handbook](01-PERSON-1-AUTHENTICATION.md) |
