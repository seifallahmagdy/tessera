# MongoDB setup and data layer

Since 28 November 2026 Tessera stores everything in **MongoDB Atlas**, using the official `mongodb` Node.js driver (no Mongoose).

- **What stayed the same:** the attendee and organizer apps, every API route, the JSON each route returns, the login flow and the numeric ids.
- **What changed:** only the server's data layer.
- **The old version** used a local SQLite file. No code reads it any more, and it is not part of the submitted source. The project owner keeps a backup of that version.

## 1. Architecture

```
attendee app (5173)  ─┐
                      ├─ /api ─► Express API (4000) ─► MongoDB Atlas, database tickets-system-dev
organizer app (5174) ─┘            │
                                   └─ /uploads ─► server/data/uploads/ (event images on local disk)
```

- The browsers only ever talk to the Express API, through `shared/src/api.js`.
- No frontend file contains MongoDB code or credentials.
- The built apps contain no connection string. This was checked by searching the build output.

## 2. Connection architecture

| File | Role |
|---|---|
| `server/src/env.js` | Loads `server/.env` by absolute path, from any working folder. Real environment variables win over the file. |
| `server/src/db.js` | `resolveDbTarget()` reads the settings and applies the safety rules. `connectDb()` creates **one** `MongoClient` (with its connection pool), pings the server to prove the connection and credentials, and returns the database. `tx()` runs multi-document transactions; `nextId()` issues numeric ids. |
| `server/src/schema.js` | Collections, validators and indexes. `ensureSchema()` only creates what is missing. |
| `server/src/index.js` | Startup in this order: check the target, connect, create any missing structure, start Express. On Ctrl+C or SIGTERM it stops accepting requests, finishes running ones and closes the pool. |

More details:

- **One connection per process:** every request reuses that one client; nothing connects per request.
- **Retries:** the driver retries reads and writes on transient network errors, and `withTransaction` retries transactions on write conflicts.
- **Connection failures:** the server stops with a short message that never contains the connection string.

## 3. Environment variables (`server/.env`)

| Variable | Value |
|---|---|
| `NODE_ENV` | `development` (required locally; the deployed API uses `production`, see [DEPLOYMENT.md](DEPLOYMENT.md); any other value stops the server) |
| `PORT` | `4000` |
| `MONGODB_URI` | Your Atlas connection string (required). Never commit it, paste it in chat or put it in a frontend file. |
| `MONGODB_DB` | `tickets-system-dev` (required, exactly) |
| `TICKET_SECRET` | Leave unset in development: the secret in `server/data/.ticket-secret` is used |
| `GEMINI_API_KEY` | Optional. Enables AI comment summaries with Google Gemini. |
| `GEMINI_MODEL` | Optional. Default `gemini-3.5-flash-lite`. |

`server/.env.example` has placeholders only. `server/.env` is git-ignored (`.gitignore` line `.env`) and is never served: Express serves only `server/data/uploads/` and the built apps, and a test checks that `../` paths can't reach anything else.

## 4–6. Atlas setup, permissions and network access

1. **Cluster:** `tickets-system`, MongoDB 8.0, a 3-member replica set, so transactions work.
2. **Database user:** under **Database Access**, the user needs `readWrite` on `tickets-system-dev`. When last checked (28 November 2026) it had the broad `atlasAdmin` role. **Replace it with a user limited to `readWrite` on `tickets-system-dev`**: [CREDENTIAL-ROTATION.md](CREDENTIAL-ROTATION.md) has the steps. The code guards below are a second line of defence, not a replacement.
3. **Network access:** under **Network Access**, add your current public IP ("Add Current IP Address"). Avoid `0.0.0.0/0`.
4. **Connection string:** in Atlas, go to Connect → Drivers → Node.js, copy the `mongodb+srv://…` string and put your password in it. If the password contains special characters such as `@`, `:` or `/`, write them URL-encoded (for example `@` becomes `%40`). Put the result after `MONGODB_URI=` in `server/.env`.
5. **If the API can't connect:** the usual cause is that your IP address changed and is no longer listed under **Network Access**. The next most likely is a paused cluster.
6. **No manual setup:** you don't create collections by hand. The API creates them, with validators and indexes, on first start.

## Database safety rules

| Rule | Where it is enforced |
|---|---|
| Only `tickets-system-dev`, only with `NODE_ENV=development` (or `production` with the restricted user on the expected cluster) | `checkTarget()` in `db.js` runs before every connection: server, seed and test helpers. Any other name or mode throws "Refusing to start". With `NODE_ENV=production` the connection string must also be `mongodb+srv://`, sign in as `MONGODB_EXPECTED_USER` and point at `MONGODB_EXPECTED_HOST`. There are no defaults and no fallback to the database named in the connection string. |
| No path to the shared database `tickets-system` | There is no setting, mode or command that targets it. `test/safety.test.js` fails if any source file even names it. |
| Every operation uses the configured name | Only `connectDb()` calls `client.db(name)`, always with the checked name. The safety test fails if another file opens a connection. |
| Nothing drops, renames or empties data | No code calls `dropDatabase`, `drop`, `renameCollection` or `deleteMany({})`, and the safety test scans for them. There is no reset command. |
| Tests never touch Atlas | Test helpers start a local MongoDB 8.0.30 replica set in a temp folder. `checkTarget()` refuses any test target that isn't `127.0.0.1`/`localhost` with a `tessera-test-*` name. |

## Collections

| Collection | One document per | Key fields |
|---|---|---|
| `users` | account | `_id` (number), `role` (`attendee`/`organizer`), `name`, `email` (stored lower-case), `passwordHash` (scrypt), `createdAt` |
| `sessions` | sign-in | `_id` = SHA-256 of the token (the token itself is never stored), `userId`, `expiresAt` |
| `events` | event | `_id`, `organizerId`, `title`, `description`, `category`, `startsAt`, `venue`, `imageUrl`, `status` (`published`/`cancelled`), `cancelReason`, `cancelledAt`, `createdAt`, `updatedAt`, `bookingSeq` |
| `ticket_types` | ticket type | `_id`, `eventId`, `name`, `priceCents`, `quantity`, `sold` |
| `booking` | booking | `_id`, `reference` (`BK-XXXXXX`), `userId`, `eventId`, `status` (`confirmed`/`cancelled`/`event_cancelled`), `totalCents`, `idempotencyKey` (only when sent), `createdAt`, `cancelledAt` |
| `tickets` | admission | `_id`, `bookingId`, `eventId`, `ticketTypeId`, `userId`, `reference` (`TS-XXXX-XXXX`), `tokenNonce`, `tokenHash`, `priceCents`, `status` (`valid`/`used`/`cancelled`), `checkedInAt`, `checkedInBy` |
| `reviews` | rating or comment | `kind: "rating"` documents have `userId`, `eventId`, `stars` (1–5), `createdAt`, `updatedAt`. `kind: "comment"` documents have a numeric `_id`, `eventId`, `userId`, `body` (1–1000 characters), `createdAt`. Every query names its kind. |
| `flags` | report | `reporterId`, `targetId`, `eventId`, `reason`, `details`, `createdAt` (reports in both directions) |
| `ai_summaries` | event | `_id` = event id, `commentCount`, `lastCommentId`, `fingerprint`, `summary`, `model`, `createdAt`. A stored summary is used only while `fingerprint` (a SHA-256 of the ids and text of the newest 200 comments) still matches |
| `images` | uploaded image in ImageKit | `_id` = the file name the upload route chose (`<24 hex>.png`), `fileId` (ImageKit's id), `url` (the address events store), `createdAt`. Written by the deployed API and `npm run migrate:uploads`; empty in local development |
| `counters` | id sequence | `_id` = collection name, `seq` |

How documents link and are stored:

- **Relationships** are by numeric id: `organizerId` and `userId` point to `users`; `eventId`, `bookingId` and `ticketTypeId` point to their collections.
- **Dates** are stored as BSON dates and come out of the API as ISO-8601 UTC strings.
- **No ObjectIds in the API:** none are ever sent to the browser.

**Numeric ids:** `nextId()` adds to the collection's counter in `counters` with one atomic operation, so two requests can never get the same id.

- **Outside transactions on purpose:** inside a transaction every concurrent booking would conflict on the counter document.
- **Gaps are harmless:** an aborted transaction leaves an unused number, never a duplicate, and nothing depends on ids being consecutive.

## Validators

- **Required fields and types:** every collection is created with a `$jsonSchema` validator for its required fields, their types and the allowed status values.
- **Capacity:** `ticket_types` also refuses `sold < 0` or `sold > quantity`.
- **Reports:** `flags` refuses a report about yourself.
- **Reviews:** a document must be exactly one kind, a valid rating or a valid comment.

Validators are set when a collection is created. `ensureSchema()` never changes an existing one; that would need `collMod`, done by hand with approval. They allow extra fields, which is why `fingerprint` could be added to `ai_summaries` without touching existing databases.

## Indexes

| Collection | Index | Purpose |
|---|---|---|
| `users` | `{email, role}` unique | One account per email **per role**. Emails are lower-cased before saving, so this is case-insensitive. |
| `sessions` | `{expiresAt}` TTL | MongoDB deletes expired sessions. The API also refuses expired ones itself. |
| `events` | `{status, startsAt}`, `{organizerId, startsAt}` | Public listing; organizer pages |
| `ticket_types` | `{eventId, name}` unique | Unique type names within an event |
| `booking` | `{reference}` unique; `{userId, idempotencyKey}` unique **partial** (only where a key exists); `{userId}`, `{eventId}` | References; retry protection (bookings without a key never collide); lists |
| `tickets` | `{reference}` unique, `{tokenHash}` unique, `{eventId, status}`, `{bookingId}`, `{userId}`, `{ticketTypeId}` | References; QR lookup; check-in counts; lists |
| `reviews` | `{eventId, userId}` unique **partial** on `kind: "rating"`; `{eventId, kind, _id}` | One rating per attendee and event (comments not limited); newest comments first |
| `flags` | `{reporterId, targetId, eventId}` unique, `{targetId}` | One report per person and event; report counts |

The `_id` index makes every id unique.

## Critical business logic

- **Booking**, in one transaction (`services/bookings.js`):
  1. Check the event is published and in the future.
  2. Bump the event's `bookingSeq`. This makes a booking and a concurrent cancellation of the same event conflict, so only one commits first.
  3. Reserve each ticket type with one conditional update: "add N to `sold` only if `sold + N <= quantity`".
  4. Compute prices on the server.
  5. Insert the booking and one ticket per seat, each with its own QR credential.

  Any failure aborts the whole transaction, and conflicting transactions are retried with fresh data.
- **No overselling:** the conditional update is atomic. The validator refuses `sold > quantity` even if code were wrong. A test sends 40 simultaneous requests for 5 seats, and another uses 6 separate database connections for 25 seats; both sell exactly the capacity.
- **Retries:** a repeated request with the same `Idempotency-Key` returns the first booking (200) instead of creating another. The unique partial index catches two retries arriving at the same moment.
- **Cancelling a booking:** a conditional status change (`confirmed` → `cancelled`) lets only one cancel through. The booking's valid tickets are cancelled and their seats released in the same transaction, so stock is restored exactly once.
- **Cancelling an event:** marks the event cancelled, cancels confirmed bookings and unused tickets, and releases those seats in one transaction. A second cancel is refused before anything changes. A test cancels an event while people are booking it and checks that no live ticket is left behind.
- **QR codes:** the credential is `TSR1.` + HMAC-SHA256(ticket secret, random nonce). The database stores only the nonce and the SHA-256 of the credential, so someone with a database copy still can't make a valid code.
- **Check-in:** a single conditional update: `valid` → `used`. Only one of any number of simultaneous scans succeeds. Forged, cancelled, already-used, wrong-event and other organizers' scans are refused.

## 7–9. Starting the apps

Run these from the project folder.

```powershell
npm run dev
```

That one command starts all three. To run them separately, use one terminal each:

```powershell
npm run dev -w server
```

```powershell
npm run dev -w attendee
```

```powershell
npm run dev -w organizer
```

The attendee app is at http://localhost:5173 and the organizer app at http://localhost:5174/organizer/ (with the trailing slash). The API log should say `MongoDB database: tickets-system-dev`.

## 10. Automated tests

```powershell
npm test
```

- **What runs:** 61 tests on a throwaway local MongoDB 8.0.30 replica set, never Atlas.
- **First run:** downloads the MongoDB server once (about 640 MB) into `%USERPROFILE%\.cache\mongodb-binaries`.
- **Isolation:** each test file gets its own temporary database, deleted when the file finishes.

## 11. Development database initialization

Starting the API creates any missing collections, validators and indexes in `tickets-system-dev`. It never seeds, changes or deletes data.

## 12. Demo data

```powershell
npm run seed:dev
```

- **Scope:** only `tickets-system-dev`.
- **Idempotent:** each demo account and event is created only if it doesn't exist, and an event's bookings, check-ins, reviews and reports are added only when the event is created. Running it again adds nothing.
- **Optional:** the database works fine without it.
- **Demo password:** `tessera-demo`.

## 13. Images

- **Where they go:** uploads are checked (PNG, JPEG or WebP by their bytes; at most 3 MB) and saved to `server/data/uploads/`. MongoDB stores the `/uploads/…` path.
- **Local disk:** the files live on the computer running the API, so a second computer or a hosted server won't have them unless the folder is copied.

## 14. QR secret

- **Development:** the secret is read from `server/data/.ticket-secret` unless `TICKET_SECRET` is set. If neither exists, one is created on first use.
- **Keep it:** changing or losing it makes every issued QR code invalid. Never print, commit or share it. Read [CREDENTIAL-ROTATION.md](CREDENTIAL-ROTATION.md#3-the-ticket-secret-decide-first) before changing it.
- **Hosted server:** set `TICKET_SECRET` there.

## 15. Checking bookings and check-in by hand

1. Register an organizer at `/organizer/register` and create an event with two ticket types.
2. Register an attendee at `/register`, book tickets, then open **My tickets** → **Show ticket** to see the QR code.
3. As the organizer, open the event → **Check-in** and type the ticket reference. You should see "Checked in". Typing it again should show "Already checked in".
4. As the attendee, cancel a different booking. The event page should show the seats available again.
5. Check the organizer dashboard totals, rate and comment as the attendee (after check-in), and report each other.

## Verified

### 20 December 2026 (final audit)

- **Tests:** 61 of 61 passed on a throwaway local MongoDB 8.0.30.
- **Stored data after the browser journeys** (local database): stock matched the tickets, only hashes of credentials and passwords were stored, one rating per attendee, one summary per event.
- **Atlas: not checked.** It refused the connection from this computer, most likely because the computer's address isn't on the access list. Nothing was read or written there.

### 28 November 2026 (after the move from SQLite)

- **Tests:** 46 of 46 (the number at that time) passed on three consecutive runs.
- **Same API answers:** 376 responses from the old SQLite server and the new MongoDB code (same data) were identical.
- **Lint and builds:** lint has no errors; the attendee, organizer and combined builds succeed.
- **Atlas smoke test** on `tickets-system-dev`: register an organizer and an attendee, create an event with two ticket types, book, open the QR pass, restart the API (data and sign-in kept), check in by reference, repeat check-in refused, QR check-in (success, repeat refused, forged refused), cancel a booking (seat released once, repeat cancel refused), dashboard totals, rating and comment, reports in both directions.
