# Tessera data model reference

Every MongoDB collection Tessera uses: fields, types, validators, indexes, illustrative documents, who writes it and who reads it. The person handbooks link here instead of repeating it.

| | |
|---|---|
| **Source of truth** | [`server/src/schema.js`](../../../server/src/schema.js) (validators lines 13–79, indexes lines 81–116, `ensureSchema` from line 118), owned by the integration lead |
| **Database** | `tickets-system-dev` during development; tests use a throwaway local MongoDB (`tessera-test-*`). Never `tickets-system`. |
| **Driver** | the native MongoDB driver through [`server/src/db.js`](../../../server/src/db.js); no Mongoose |
| **Platform details** | [PLATFORM.md section 3](PLATFORM.md#3-database-layer-serversrcdbjs) (guard, connection, `tx`, `nextId`) and [section 4](PLATFORM.md#4-collections-validators-and-indexes-serversrcschemajs) (the whole `schema.js` with commentary) |
| **Code as of** | 1 Dec 2026 |

> **All example documents below are fake.** They are illustrations of the shape, not data from any database. Real passwords, session tokens, credential nonces and attendee data never appear in these documents.

---

## 1. Overview

```mermaid
erDiagram
  users ||--o{ sessions : "userId"
  users ||--o{ events : "organizerId"
  events ||--|{ ticket_types : "eventId"
  users ||--o{ booking : "userId (attendee)"
  events ||--o{ booking : "eventId"
  booking ||--|{ tickets : "bookingId"
  ticket_types ||--o{ tickets : "ticketTypeId"
  events ||--o{ tickets : "eventId"
  users ||--o{ tickets : "userId / checkedInBy"
  events ||--o{ reviews : "eventId"
  users ||--o{ reviews : "userId"
  users ||--o{ flags : "reporterId / targetId"
  events ||--o{ flags : "eventId"
  events ||--o| ai_summaries : "_id = eventId"
```

| Collection | Logical owner | `_id` | Documents |
|---|---|---|---|
| `users` | P1 | int, `nextId('users')` | one per account (an email can have one attendee and one organizer account) |
| `sessions` | P1 | string: SHA-256 hex of the session token | one per signed-in device; deleted by MongoDB after `expiresAt` |
| `events` | P3 | int, `nextId('events')` | one per event |
| `ticket_types` | P3 (`sold`: P4) | int, `nextId('ticket_types')` | 1+ per event |
| `booking` (singular) | P4 | int, `nextId('booking')` | one per checkout |
| `tickets` | P4 (`used`: P5) | int, `nextId('tickets')` | one per admitted person |
| `reviews` | P6 | ratings: ObjectId (upsert); comments: int, `nextId('reviews')` | ratings and comments, told apart by `kind` |
| `flags` | P6 | ObjectId | one per report |
| `ai_summaries` | P6 | int = the event's id | at most one cached summary per event |
| `counters` | Lead | string = collection name | one per id sequence |

**Ids are numbers** (not ObjectIds) wherever the app shows or links them: URLs like `/events/21` and the old SQLite ids carried over. Only ratings, flags and the auto-generated ones keep ObjectIds, because nothing links to them.

**Times** are BSON dates (`now()` from `db.js`); the API sends them as ISO strings.

---

## 2. Collections

### `counters` (lead)

<!-- excerpt: server/src/schema.js 14-14 -->
[`server/src/schema.js`](../../../server/src/schema.js#L14-L14), lines 14–14

```js
  counters: doc({ _id: str, seq: int }),
```

| Field | Type | Meaning |
|---|---|---|
| `_id` | string | sequence name: `users`, `events`, `ticket_types`, `booking`, `tickets`, `reviews` |
| `seq` | int | last id handed out |

```json
{ "_id": "tickets", "seq": 142 }
```

- **Written by** `nextId(db, name, count)` with `$inc` and upsert, deliberately **outside** transactions (a retried transaction may skip numbers; that is fine).
- Call sites: `routes/auth.js:18` (users), `services/events.js:55-56` and `:94` (events, ticket types), `services/bookings.js:68-69` (booking, tickets), `routes/events.js:161` (comments), and the dev seed.

### `users` (Person 1)

<!-- excerpt: server/src/schema.js 15-15 -->
[`server/src/schema.js`](../../../server/src/schema.js#L15-L15), lines 15–15

```js
  users: doc({ _id: int, role: { enum: ['attendee', 'organizer'] }, name: str, email: str, passwordHash: str, createdAt: date }),
```

| Field | Type | Notes |
|---|---|---|
| `_id` | int | from `nextId('users')` |
| `role` | `"attendee"` \| `"organizer"` | fixed at registration |
| `name` | string | editable via `PATCH /api/auth/me` |
| `email` | string | trimmed and lower-cased by `http.js` `email()` |
| `passwordHash` | string | scrypt; never returned by any endpoint |
| `createdAt` | date | |

**Index:** `email_role_unique { email, role }` unique: duplicate registration → 409 "An account with this email already exists".

```json
{ "_id": 9, "role": "attendee", "name": "[P1] Test Fan", "email": "p1-fan@example.test",
  "passwordHash": "<scrypt hash, never shown>", "createdAt": { "$date": "2026-12-01T10:00:00Z" } }
```

### `sessions` (Person 1)

<!-- excerpt: server/src/schema.js 16-16 -->
[`server/src/schema.js`](../../../server/src/schema.js#L16-L16), lines 16–16

```js
  sessions: doc({ _id: str, userId: int, expiresAt: date }),
```

| Field | Type | Notes |
|---|---|---|
| `_id` | string | `sha256(token)`: the raw token exists only in the browser |
| `userId` | int | → `users._id` |
| `expiresAt` | date | now + 30 days (`SESSION_DAYS` in `server/src/auth.js`) |

**Indexes:** `expire_sessions { expiresAt }` with `expireAfterSeconds: 0` (MongoDB deletes expired sessions itself, within about a minute); `by_user { userId }`.

```json
{ "_id": "<64 hex characters>", "userId": 9, "expiresAt": { "$date": "2026-12-31T10:00:00Z" } }
```

### `events` (Person 3)

<!-- excerpt: server/src/schema.js 17-32 -->
[`server/src/schema.js`](../../../server/src/schema.js#L17-L32), lines 17–32

```js
  events: doc({
    _id: int,
    organizerId: int,
    title: str,
    description: str,
    category: str,
    startsAt: date,
    venue: str,
    imageUrl: nullable(str),
    status: { enum: ['published', 'cancelled'] },
    cancelReason: nullable(str),
    cancelledAt: nullable(date),
    createdAt: date,
    updatedAt: date,
    bookingSeq: int,
  }, { optional: ['bookingSeq'] }),
```

| Field | Type | Notes |
|---|---|---|
| `_id`, `organizerId` | int | owner → `users._id` (organizer) |
| `title`, `description`, `category`, `venue` | string | `category` ∈ `CATEGORIES` ids (`shared/src/constants.js`) |
| `startsAt` | date | |
| `imageUrl` | string \| null | `/uploads/<file>` from `POST /api/organizer/uploads` |
| `status` | `"published"` \| `"cancelled"` | no drafts |
| `cancelReason`, `cancelledAt` | string/date \| null | set by `cancelEvent` |
| `createdAt`, `updatedAt` | date | |
| `bookingSeq` | int, optional | bumped by every booking transaction (`services/bookings.js:40`) so concurrent bookings and event edits conflict and retry instead of overselling |

**Indexes:** `by_status_start { status, startsAt }` (public listing), `by_organizer { organizerId, startsAt }`.

```json
{ "_id": 21, "organizerId": 4, "title": "[P3] Demo Night", "description": "A test event.", "category": "music",
  "startsAt": { "$date": "2026-12-20T17:30:00Z" }, "venue": "Test Hall", "imageUrl": null, "status": "published",
  "cancelReason": null, "cancelledAt": null, "createdAt": { "$date": "2026-12-01T09:00:00Z" },
  "updatedAt": { "$date": "2026-12-01T09:00:00Z" }, "bookingSeq": 3 }
```

### `ticket_types` (Person 3; `sold` maintained by Person 4)

<!-- excerpt: server/src/schema.js 33-37 -->
[`server/src/schema.js`](../../../server/src/schema.js#L33-L37), lines 33–37

```js
  // The capacity rule lives in the database too: sold can never go below 0 or above quantity.
  ticket_types: doc(
    { _id: int, eventId: int, name: str, priceCents: { ...int, minimum: 0 }, quantity: { ...int, minimum: 1 }, sold: { ...int, minimum: 0 } },
    { expr: { $lte: ['$sold', '$quantity'] } },
  ),
```

| Field | Type | Notes |
|---|---|---|
| `_id`, `eventId` | int | |
| `name` | string | unique per event |
| `priceCents` | int ≥ 0 | 0 = free |
| `quantity` | int ≥ 1 | capacity of this type |
| `sold` | int ≥ 0 | live tickets; the validator's `$expr` enforces `sold ≤ quantity` in the database itself |

**Index:** `event_name_unique { eventId, name }` unique.

```json
{ "_id": 33, "eventId": 21, "name": "General Admission", "priceCents": 25000, "quantity": 5, "sold": 3 }
```

### `booking` (Person 4)

<!-- excerpt: server/src/schema.js 38-48 -->
[`server/src/schema.js`](../../../server/src/schema.js#L38-L48), lines 38–48

```js
  booking: doc({
    _id: int,
    reference: str,
    userId: int,
    eventId: int,
    status: { enum: ['confirmed', 'cancelled', 'event_cancelled'] },
    totalCents: { ...int, minimum: 0 },
    idempotencyKey: str,
    createdAt: date,
    cancelledAt: nullable(date),
  }, { optional: ['idempotencyKey'] }),
```

| Field | Type | Notes |
|---|---|---|
| `_id`, `userId`, `eventId` | int | |
| `reference` | string | `BK-` + 6 Crockford base-32 characters, unique |
| `status` | `"confirmed"` \| `"cancelled"` \| `"event_cancelled"` | `event_cancelled` is set when the organizer cancels the event |
| `totalCents` | int ≥ 0 | |
| `idempotencyKey` | string, optional | the client's key for safe retries |
| `createdAt` | date; `cancelledAt` date \| null | |

**Indexes:** `reference_unique`; `idempotency_unique { userId, idempotencyKey }` unique and **partial** (only documents that have a key); `by_user`; `by_event`.

```json
{ "_id": 7, "reference": "BK-7Q2M9X", "userId": 9, "eventId": 21, "status": "confirmed", "totalCents": 50000,
  "idempotencyKey": "3f6c1a7e-0000-4000-8000-000000000000", "createdAt": { "$date": "2026-12-01T12:00:00Z" }, "cancelledAt": null }
```

### `tickets` (Person 4; check-in fields Person 5)

<!-- excerpt: server/src/schema.js 49-62 -->
[`server/src/schema.js`](../../../server/src/schema.js#L49-L62), lines 49–62

```js
  tickets: doc({
    _id: int,
    bookingId: int,
    eventId: int,
    ticketTypeId: int,
    userId: int,
    reference: str,
    tokenNonce: str,
    tokenHash: str,
    priceCents: { ...int, minimum: 0 },
    status: { enum: ['valid', 'used', 'cancelled'] },
    checkedInAt: nullable(date),
    checkedInBy: nullable(int),
  }),
```

| Field | Type | Notes |
|---|---|---|
| `_id`, `bookingId`, `eventId`, `ticketTypeId`, `userId` | int | |
| `reference` | string | `TS-XXXX-XXXX` (Crockford base 32), unique; typed at the door |
| `tokenNonce` | string | random value the QR credential is derived from; never returned by the API |
| `tokenHash` | string | `sha256(TSR1.<HMAC>)`; unique; what the scanner looks up |
| `priceCents` | int ≥ 0 | price paid (revenue figures) |
| `status` | `"valid"` \| `"used"` \| `"cancelled"` | `valid → used` only by check-in; `valid → cancelled` by booking or event cancellation |
| `checkedInAt` | date \| null; `checkedInBy` int \| null | set by check-in (organizer id) |

**Indexes:** `reference_unique`, `token_unique`, `by_event_status { eventId, status }`, `by_booking`, `by_user`, `by_type`.

```json
{ "_id": 15, "bookingId": 7, "eventId": 21, "ticketTypeId": 33, "userId": 9, "reference": "TS-4EBC-7DA0",
  "tokenNonce": "<random, never shown>", "tokenHash": "<64 hex characters>", "priceCents": 25000,
  "status": "valid", "checkedInAt": null, "checkedInBy": null }
```

### `reviews` (Person 6)

<!-- excerpt: server/src/schema.js 63-74 -->
[`server/src/schema.js`](../../../server/src/schema.js#L63-L74), lines 63–74

```js
  // Ratings and comments in one collection; `kind` says which, and each kind has its own required fields.
  reviews: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['kind', 'eventId', 'userId', 'createdAt'],
      properties: { kind: { enum: ['rating', 'comment'] }, eventId: int, userId: int, createdAt: date },
      oneOf: [
        { required: ['stars', 'updatedAt'], properties: { kind: { enum: ['rating'] }, stars: { ...int, minimum: 1, maximum: 5 }, updatedAt: date } },
        { required: ['_id', 'body'], properties: { kind: { enum: ['comment'] }, _id: int, body: { ...str, minLength: 1, maxLength: 1000 } } },
      ],
    },
  },
```

| Field | rating | comment |
|---|---|---|
| `_id` | ObjectId (created by the upsert) | int from `nextId('reviews')` |
| `kind` | `"rating"` | `"comment"` |
| `eventId`, `userId` | int | int |
| `stars` | int 1–5 | n/a |
| `body` | n/a | string, 1–1000 in the database (the API requires 2–1000) |
| `createdAt` | date | date |
| `updatedAt` | date | n/a |

**Indexes:** `one_rating_unique { eventId, userId }` unique, **partial on `kind: "rating"`** (one rating per person per event; comments unlimited); `by_event_kind_newest { eventId, kind, _id: -1 }`.

**Rule:** every query on `reviews` names its `kind`.

```json
{ "_id": { "$oid": "6750c0ffee0000000000abcd" }, "kind": "rating", "eventId": 21, "userId": 9, "stars": 5,
  "createdAt": { "$date": "2026-12-21T09:00:00Z" }, "updatedAt": { "$date": "2026-12-21T09:05:00Z" } }
{ "_id": 31, "kind": "comment", "eventId": 21, "userId": 9, "body": "Great sound.", "createdAt": { "$date": "2026-12-21T09:10:00Z" } }
```

### `flags` and `ai_summaries` (Person 6)

<!-- excerpt: server/src/schema.js 75-81 -->
[`server/src/schema.js`](../../../server/src/schema.js#L75-L81), lines 75–81

```js
  flags: doc({ reporterId: int, targetId: int, eventId: int, reason: str, details: nullable(str), createdAt: date }, { expr: { $ne: ['$reporterId', '$targetId'] } }),
  // Summaries also store `fingerprint` (a hash of the comments they cover). It is left out of the validator,
  // which allows extra fields, so databases created earlier need no change.
  // Event images stored in ImageKit (deployed API and migrate-uploads.js): _id is the file name the upload
  // route chose, fileId is ImageKit's id for the file, url is the address events store.
  images: doc({ _id: str, fileId: str, url: str, createdAt: date }),
  ai_summaries: doc({ _id: int, commentCount: int, lastCommentId: int, summary: { bsonType: 'object' }, model: str, createdAt: date }),
```

| `flags` field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `reporterId`, `targetId`, `eventId` | int | the `$expr` refuses `reporterId === targetId` |
| `reason` | string | an id from `ATTENDEE_FLAG_REASONS` or `ORGANIZER_FLAG_REASONS` |
| `details` | string \| null | required for `other` (5–500) |
| `createdAt` | date | |

**Indexes:** `one_report_unique { reporterId, targetId, eventId }` unique; `by_target { targetId }`.

| `ai_summaries` field | Type | Notes |
|---|---|---|
| `_id` | int | the event's id |
| `commentCount`, `lastCommentId` | int | how many comments existed, and the newest one, when it was made |
| `fingerprint` | string | SHA-256 of the ids and text of the comments it covers: **the cache key**. Adding, editing or removing one changes it. Not in the validator (which allows extra fields), so older databases need no change; documents without it are simply replaced |
| `summary` | object | `{ overview, sentiment, positives, negatives }` |
| `model` | string | the model that answered |
| `createdAt` | date | shown as "generated … ago" |

```json
{ "_id": { "$oid": "6750c0ffee0000000000abce" }, "reporterId": 9, "targetId": 4, "eventId": 21, "reason": "misrepresented",
  "details": "The venue was different.", "createdAt": { "$date": "2026-12-21T09:20:00Z" } }
{ "_id": 21, "commentCount": 4, "lastCommentId": 34, "fingerprint": "<sha-256>", "model": "gemini-3.5-flash-lite", "createdAt": { "$date": "2026-12-21T10:00:00Z" },
  "summary": { "overview": "...", "sentiment": "mixed", "positives": ["Sound quality"], "negatives": ["Long queue"] } }
```

---

## 3. Who writes and who reads each collection

Verified by searching `server/src` for every insert, update, replace and delete call (the dev seed `server/src/seed.js` also writes every collection, only in `tickets-system-dev` and only when asked).

| Collection | Written by (file:line today) | Read by |
|---|---|---|
| `users` | P1: insert `routes/auth.js:20`, name update `:49` | P1 (`authenticate`), P2 (organizer names, search), P4/P5 (names), P6 (comment authors) |
| `sessions` | P1: insert `auth.js:27`, delete on logout `routes/auth.js:41`; MongoDB TTL | P1 (`authenticate`) |
| `events` | P3: insert `services/events.js:61`, update `:79`, cancel `:124`; P4: `bookingSeq` `services/bookings.js:40` | everyone |
| `ticket_types` | P3: insert `services/events.js:64` and `:98`, update `:92` (temporary names) and `:106`, delete `:89`; P4: `sold` reservation `services/bookings.js:51`, release `:140`; P4's block in P3's `cancelEvent` `services/events.js:135` | P2 (availability), P3, P4, P5 (stats) |
| `booking` | P4: insert `services/bookings.js:71`, cancel `:133`; P4's block in `cancelEvent` `services/events.js:127` | P2 (`viewer.hasBooked`), P4, P5 (dashboard, roster), P6 (report eligibility) |
| `tickets` | P4: insert `services/bookings.js:86`, cancel `:139`, event cancel `services/events.js:134`; P5: check-in `services/tickets.js:135` | P2 (`viewer`), P4, P5, P6 (attended) |
| `reviews` | P6: comment `routes/events.js:162`, rating upsert `:180` | P2 (average, `viewer.myRating`), P6 |
| `flags` | P6: `services/flags.js:9` | P2 (`organizerReports`, `viewer.reportedOrganizer`), P5 (`attendeeReports`, `flaggedByMe`), P6 |
| `ai_summaries` | P6: `routes/events.js:233` | P6 |
| `counters` | Lead: `db.js:74` (`nextId`) | n/a |

**Multi-document transactions** (`tx()` in `db.js`), five in total: event creation (`services/events.js:58`), event update (`:71`), event cancellation (`:117`), booking creation (`services/bookings.js:29`) and booking cancellation (`:121`). Everything else is a single-document write.

---

## 4. Rules everyone follows

1. **Only `tickets-system-dev`.** The guard in `db.js` refuses any other database in development; tests use `tessera-test-*` on a local MongoDB.
2. **Never drop, rename or empty collections.** `ensureSchema` only adds missing collections, validators and indexes.
3. **Validators and indexes are the lead's.** A change is a contract-change PR, because other people's queries depend on them.
4. **Numeric ids come from `nextId`**, never from `Math.random()` or `Date.now()`.
5. **Never return secrets:** `passwordHash`, `sessions._id`, `tokenNonce`, `tokenHash`.
6. **Name the `kind`** in every `reviews` query.
