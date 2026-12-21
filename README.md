# Tessera — event ticketing platform

Two web apps and one API:

| App | Who it's for | `npm run dev` | After a build (`npm start`) |
|---|---|---|---|
| **Attendee** (`attendee/`) | Discover events, book, show QR tickets, rate, comment, report organizers | http://localhost:5173 | `/` |
| **Organizer** (`organizer/`) | Create and manage events, see bookings, scan tickets, report attendees | http://localhost:5174/organizer/ | `/organizer/` |
| **API** (`server/`) | Node + Express + MongoDB Atlas; all business rules live here | http://localhost:4000/api | `/api` |

Stack: React 19, React Router 8, Vite 8, Tailwind CSS 4 · Node 24, Express 5, MongoDB Atlas (official `mongodb` driver) · `qrcode` (ticket QR), `qr-scanner` (camera scanning), `@google/genai` (Google Gemini, AI comment summaries).

- MongoDB setup, data layer, safety rules and how to verify: **[docs/MONGODB.md](docs/MONGODB.md)**
- What was built, how it was verified, known limitations and what is left: **[docs/HANDOFF.md](docs/HANDOFF.md)**
- User story → implementation → verification map: **[docs/CHECKLIST.md](docs/CHECKLIST.md)**
- How the code works, with questions and answers: **[docs/CODE_GUIDE.md](docs/CODE_GUIDE.md)**
- Testing it by hand, step by step: **[docs/TESTING.md](docs/TESTING.md)**
- Replacing the database login or other secrets: **[docs/CREDENTIAL-ROTATION.md](docs/CREDENTIAL-ROTATION.md)**
- Who owns which part of the code: **[docs/team-assignments/](docs/team-assignments/README.md)**

## Run it

You need **Node.js 24** and a MongoDB Atlas login that can read and write the database `tickets-system-dev`.

1. Install the packages (exact versions from the lockfile):

```bash
npm ci
```

2. Copy `server/.env.example` to `server/.env` and put your connection string after `MONGODB_URI=`. Leave the other values as they are. The API only ever connects to `tickets-system-dev`; it refuses to start otherwise.
3. In Atlas, under **Network Access**, allow your current IP address.
4. Start everything:

```bash
npm run dev
```

`npm run dev` starts the API and both apps together; on startup the API creates any missing collections and indexes. The database starts empty: register accounts in the apps, or run `npm run seed:dev` once to add the demo data below. The seed only adds demo records that don't exist yet (running it again adds nothing), and nothing in the project deletes or resets data.

### Demo accounts (after `npm run seed:dev`)

Every demo account's password is `tessera-demo` (local test data only).

| Role | Email | Notes |
|---|---|---|
| Attendee | `attendee@tessera.test` | Laila Hassan: upcoming tickets, a past event she attended (can rate), a booking for an event the organizer cancelled |
| Organizer | `organizer@tessera.test` | Nile Nights Collective: most events, including the past "Jazz at the Citadel" with comments |
| Organizer | `techhub@tessera.test` | Cairo Tech Hub: a second organizer (useful for testing ownership rules) |

Other seeded attendees (`omar@`, `nour@`, `karim@`, `mariam@`, `youssef@`, `salma@`, `hassan@tessera.test`) share the same password.

### One-process mode (for a demo, or a phone on the same Wi‑Fi)

```bash
npm run build
```

```bash
npm start
```

Keep `NODE_ENV=development`. This is not a deployment: it runs only on this computer. To put Tessera online on free hosting (Render for the API, Cloudflare Pages for both apps, Cloudflare R2 for images), follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

The API then also serves the attendee app at `http://<host>:4000/` and the organizer app at `http://<host>:4000/organizer/`. Phones on the same network can open `http://<your-laptop-IP>:4000/` to view tickets. **Camera scanning needs HTTPS** (or `localhost`): browsers refuse camera access on plain-HTTP network addresses. Manual reference entry works everywhere.

## Configuration

Copy `server/.env.example` to `server/.env`. Never commit it (it is git-ignored).

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Atlas connection string. Required. Keep it only in `server/.env`. |
| `MONGODB_DB` | Must be exactly `tickets-system-dev`. Anything else stops the server and every script before they connect. |
| `NODE_ENV` | `development` on your computer. `production` only for the deployed API, which then also needs the settings in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). Any other value stops the server and every script. |
| `TICKET_SECRET` | Optional in development: if unset, the secret in `server/data/.ticket-secret` is used (keep that file; changing the secret invalidates every issued QR code). |
| `GEMINI_API_KEY` | Enables AI comment summaries with Google Gemini (used only by the server). Without it the app says summaries are not configured; it never makes one up. |
| `GEMINI_MODEL` | Defaults to `gemini-3.5-flash-lite`. Any Gemini 3 or later model works, for example `gemini-3.8-flash` (stronger, slower). |
| `PORT`, `DATA_DIR` | Server port (4000), and where uploaded images and the development ticket secret live (default `server/data/`). |

`server/.env` is loaded by absolute path, so the server and scripts work from any folder. Values already set in the real environment win over the file.

## AI comment summaries

A signed-in user presses **Summarize comments** on an event with at least 3 comments, and the server asks Google Gemini for a short, balanced overview. It uses Google's official SDK, `@google/genai`.

- **Setup:** create a key in Google AI Studio (https://aistudio.google.com/apikey), put it after `GEMINI_API_KEY=` in `server/.env`, and restart the API. The log should say "AI summaries: enabled (gemini-3.5-flash-lite)".
- **Sent to Google:** the event title and the text of the newest comments (at most 200). Never names, emails, ratings or ids. The page says so.
- **Free tier:** Google may use what is sent to improve its products, so use the free tier only with demo or test data, and a paid tier for real users. Its request limits belong to the Google Cloud project, not the key, are shared by everyone using the site, and are shown in AI Studio; the daily count resets at midnight Pacific time. When they run out, the page says to try again and nothing is stored.
- **Quota:** opening a page never calls Gemini. A summary is stored and shown to everyone until a comment is added, edited or removed, and each person can start at most 10 new ones an hour.
- **Safety:** comments are sent as untrusted data, the answer is checked before it is stored, and it is labelled as AI-generated.
- **Tested with the real service:** the automated tests use a fake provider. `npm run test:live-ai` makes one real call with made-up comments; it passed on 21 December 2026.

## Brand intro (both apps)

A ~3-second liquid-glass logo intro (ReactDrops `LiquidGlassLogo`; its ReactDrops Component License 1.0 allows use inside finished apps but not redistributing the component itself as a reusable kit) plays once per browser session in each app:

| App | Look | Plays when arriving on |
|---|---|---|
| Attendee | Dark navy (`#080d1b`), white `TESSERA` | the discovery page `/` |
| Organizer | Light (`#f4f6fb`, the dashboard background), navy `TESSERA`, indigo `ORGANIZER` caption | `/organizer/`, `/organizer/login`, `/organizer/register` |

It never plays on deep links (a ticket opened at the door, the organizer check-in scanner), under "reduce motion", or after the first time in a session. It has a Skip button (or Esc), a static-logo fallback when WebGL 2 isn't available, and a 6-second hard cap. The WebGL code is a separate chunk that only downloads when the intro plays.

- Code: `shared/src/intro/BrandIntro.jsx`, mounted as `<BrandIntro variant="attendee" />` / `<BrandIntro variant="organizer" />` in each app's `App.jsx` (delete that line to remove it from one app).
- Settings: `TIMING` (speed and timings, shared) and `LOOKS` (per app: `enabled` on/off, entry pages, colours, glass look) at the top of `BrandIntro.jsx`.
- Logo: `shared/src/intro/tessera-mark.svg` (same shape as the header logo in `shared/src/ui.jsx` and both favicons).
- Replay it while testing: `http://localhost:5173/?intro=1` or `http://localhost:5174/organizer/?intro=1`.

## Checks

| Command | What it does |
|---|---|
| `npm test` | 61 tests (Node's built-in runner), including booking and check-in races, the AI summary with a fake provider, and the database safety rules. They run on a throwaway local MongoDB, never Atlas; the first run downloads MongoDB 8.0.30 (about 640 MB, cached in `%USERPROFILE%\.cache\mongodb-binaries`) |
| `npm run seed:dev` | Adds the demo data to `tickets-system-dev` (only what is missing) |
| `npm run lint` | ESLint for all workspaces |
| `npm run build` | Builds both apps into their `dist/` folders |
| `npm run test:live-ai` | One real call to Gemini with made-up comments (uses a little free-tier quota). Needs `GEMINI_API_KEY`; never part of `npm test` |

## Project layout

```
server/src/      index.js (startup + shutdown) · env.js (loads server/.env) · app.js (Express app) · db.js (connection + safety rules)
                 schema.js (collections, validators, indexes) · auth.js · http.js (validation) · seed.js (idempotent demo data)
                 routes/      auth, events (public + ratings/comments/summary/flags), bookings, organizer
                 services/    bookings (capacity + cancellation), tickets (QR + check-in), events, flags, summary (AI)
server/test/     API tests + worker-thread race tests; live/ holds the real-AI check
shared/src/      Design tokens (theme.css), UI components, API client, auth context, formatting, constants
attendee/src/    Attendee app (dark theme, mobile-first)
organizer/src/   Organizer app (light theme)
```

## Database safety

- The server and every script connect only to `tickets-system-dev`, and only with `NODE_ENV=development`, or `NODE_ENV=production` with the restricted Atlas user on the expected cluster (the deployed API). Anything else stops them before they connect.
- No setting or command reaches the shared team database `tickets-system`; using it later needs the project owner's explicit approval and a code change.
- Nothing drops, renames, empties or resets a database or collection. `server/test/safety.test.js` fails if such a call is added.
- Tests use throwaway local databases only.

Details: [docs/MONGODB.md](docs/MONGODB.md).
