# Shared platform reference

**Who reads this:** everyone, and the integration lead in full. **Who owns these files:** the integration lead. Feature owners **use** this code but don't edit it; propose changes in your pull request description instead.

Every code block below is copied from the repository with its real line numbers (generated and verified on 1 Dec 2026). Click the file link to open the whole file. If a line range no longer matches after someone edits a file, the file in the repository is the truth.

## 1. How one request travels through Tessera

```mermaid
flowchart LR
  subgraph Browser
    P[React page or component] --> H[useAsync / event handler]
    H --> C["api.get/post/put/patch<br/>(shared/src/api.js)"]
  end
  C -->|"fetch /api/... + Bearer token"| V["Vite dev proxy<br/>5173/5174 → 4000"]
  V --> M1["Express app (server/src/app.js)<br/>security headers → JSON body → authenticate"]
  M1 --> R["Router (server/src/routes/*.js)<br/>requireRole, validation (http.js)"]
  R --> S["Service (server/src/services/*.js)"]
  S --> D["db.js: tx(), nextId()<br/>MongoDB driver"]
  D --> DB[("MongoDB Atlas<br/>tickets-system-dev")]
  R -->|"throws HttpError"| E["Error handler (app.js)<br/>→ { error, field? }"]
```

In development the two Vite servers forward `/api` and `/uploads` to the API on port 4000. In one-process mode (`npm start`), the API serves the built apps itself, so the same relative URLs work. The Cloudflare Pages builds set `VITE_API_BASE_URL`, so `shared/src/api.js` calls the API on Render instead ([DEPLOYMENT.md](../../DEPLOYMENT.md)).

<!-- excerpt: attendee/vite.config.js 1-13 -->
[`attendee/vite.config.js`](../../../attendee/vite.config.js#L1-L13), lines 1–13

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { dedupe: ['react', 'react-dom', 'react-router'] },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://localhost:4000', '/uploads': 'http://localhost:4000' },
  },
});
```

## 2. Startup and configuration

### `server/src/env.js`: loading `server/.env`

<!-- excerpt: server/src/env.js 1-6 -->
[`server/src/env.js`](../../../server/src/env.js#L1-L6), lines 1–6

```js
// Loads server/.env by absolute path, so it works from any working directory.
// Variables already set in the real environment win over the file.
import { existsSync } from 'node:fs';

const file = new URL('../.env', import.meta.url);
if (existsSync(file)) process.loadEnvFile(file);
```

`process.loadEnvFile` is built into Node 24. The file is found from this module's own location, so `node server/src/index.js` works from any folder. A variable already set in the real environment wins over the file.

### `server/src/config.js`

<!-- excerpt: server/src/config.js 1-52 -->
[`server/src/config.js`](../../../server/src/config.js#L1-L52), lines 1–52

```js
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Uploaded images and the development ticket secret. (data/tessera.db is the old SQLite database,
// no longer used by the app and kept only as a rollback copy.)
export const DATA_DIR = process.env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url));
export const UPLOAD_DIR = join(DATA_DIR, 'uploads');
export const PORT = Number(process.env.PORT) || 4000;
export const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Front-end sites allowed to call the API from another origin: the two Cloudflare Pages apps, as exact
// origins in CORS_ORIGINS (comma-separated). Development also allows the Vite dev servers, which
// normally go through their proxy and don't need it.
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:5174'];

export function corsOrigins(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const listed = (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const origin of listed) {
    let parsed = null;
    try {
      parsed = new URL(origin);
    } catch {
      // Reported below.
    }
    if (origin.includes('*') || parsed?.origin !== origin || (production && parsed.protocol !== 'https:')) {
      throw new Error(`CORS_ORIGINS entry "${origin}" must be an exact ${production ? 'https ' : ''}origin such as https://tessera-attendee.pages.dev (no wildcard, path or trailing slash)`);
    }
  }
  return production ? listed : [...new Set([...listed, ...DEV_ORIGINS])];
}

// ImageKit, where the deployed API keeps uploaded images: both settings, or none. The private key stays on
// the server; it must never go into a VITE_ variable, which would put it in the front-end code.
export function imagekitConfig(env = process.env) {
  const privateKey = env.IMAGEKIT_PRIVATE_KEY?.trim();
  const urlEndpoint = env.IMAGEKIT_URL_ENDPOINT?.trim().replace(/\/+$/, '');
  if (!privateKey && !urlEndpoint) return null;
  if (!privateKey || !urlEndpoint) throw new Error('ImageKit is only partly configured: set both IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT');
  if (!privateKey.startsWith('private_')) throw new Error('IMAGEKIT_PRIVATE_KEY must be the ImageKit private key (it starts with "private_")');
  if (!/^https:\/\/[^\s/]+\/\S*$/.test(`${urlEndpoint}/`)) throw new Error('IMAGEKIT_URL_ENDPOINT must be an https address such as https://ik.imagekit.io/your_imagekit_id');
  return { privateKey, urlEndpoint };
}

// What the deployed API can't run without, checked at startup so a mistake fails the deploy, not a request.
export function checkProductionConfig(env = process.env) {
  // Every QR credential depends on this secret; a new one would invalidate every ticket already issued.
  if (!env.TICKET_SECRET?.trim()) throw new Error('TICKET_SECRET must be set when NODE_ENV=production (see server/.env.example)');
  if (!corsOrigins(env).length) throw new Error('CORS_ORIGINS must list the attendee and organizer site origins when NODE_ENV=production');
  // The host's disk is wiped on every restart, so images must go to ImageKit.
  if (!imagekitConfig(env)) throw new Error('IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT must be set when NODE_ENV=production: uploaded images are kept in ImageKit');
}
```

- `DATA_DIR` holds `uploads/` and the development `.ticket-secret`.
- `server/data/tessera.db` is the old SQLite file, kept unused as a rollback copy.

### `server/src/index.js`: the startup sequence

<!-- excerpt: server/src/index.js 1-57 -->
[`server/src/index.js`](../../../server/src/index.js#L1-L57), lines 1–57

```js
import './env.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { checkProductionConfig, corsOrigins, imagekitConfig, IS_PRODUCTION, PORT, UPLOAD_DIR } from './config.js';
import { closeDb, connectDb, resolveDbTarget } from './db.js';
import { ensureSchema } from './schema.js';
import { createSummarizer, SUMMARY_MODEL } from './services/summary.js';
import { checkTicketSecret } from './services/tickets.js';
import { diskStorage, imagekitStorage } from './storage.js';

// Fail at startup, not at the first booking or upload: TICKET_SECRET, CORS_ORIGINS and ImageKit (config.js).
if (IS_PRODUCTION) checkProductionConfig();

// Throws before connecting unless MONGODB_DB=tickets-system-dev and NODE_ENV is development, or
// production with the restricted Atlas user on the expected cluster (db.js).
const target = resolveDbTarget();
const db = await connectDb(target);
await ensureSchema(db); // creates missing collections, validators and indexes; never seeds or deletes
const tickets = IS_PRODUCTION ? await checkTicketSecret(db) : null;
if (tickets && tickets.matched < tickets.checked) {
  await closeDb(db);
  throw new Error(`TICKET_SECRET does not match the tickets already issued (${tickets.matched} of ${tickets.checked} recent tickets verify). Use the existing secret; a new one would invalidate every QR code.`);
}

const attendee = fileURLToPath(new URL('../../attendee/dist', import.meta.url));
const organizer = fileURLToPath(new URL('../../organizer/dist', import.meta.url));
const built = existsSync(attendee) && existsSync(organizer);

const summarize = createSummarizer();
const imagekit = IS_PRODUCTION ? imagekitConfig() : null; // development keeps images on disk even if ImageKit is set for the migration script
const storage = imagekit ? imagekitStorage(imagekit, db) : diskStorage(UPLOAD_DIR);
const app = createApp({ db, summarize, storage, corsOrigins: corsOrigins(), staticDirs: built ? { attendee, organizer } : null });

const server = app.listen(PORT, () => {
  console.log(`Tessera API on http://localhost:${PORT}  (MongoDB database: ${target.dbName})`);
  console.log(summarize ? `AI summaries: enabled (${SUMMARY_MODEL})` : 'AI summaries: not configured (set GEMINI_API_KEY to enable)');
  console.log(imagekit ? `Uploaded images: ImageKit (${imagekit.urlEndpoint})` : `Uploaded images: ${UPLOAD_DIR}`);
  if (tickets) console.log(`Ticket secret: verified against ${tickets.checked} existing tickets`);
  if (built) console.log(`Attendee app: http://localhost:${PORT}/   Organizer app: http://localhost:${PORT}/organizer/`);
});

// Graceful shutdown: stop accepting requests, let running ones finish, then close the connection pool.
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: shutting down`);
    server.close(async () => {
      await closeDb(db);
      process.exit(0);
    });
    server.closeIdleConnections();
    setTimeout(() => process.exit(1), 10_000).unref(); // don't hang on a stuck connection
  });
}
```

The startup order matters:
1. `import './env.js'` runs first, so every module sees the environment.
2. With `NODE_ENV=production`, `checkProductionConfig()` first requires `TICKET_SECRET`, `CORS_ORIGINS` and the ImageKit settings. `resolveDbTarget()` then refuses to continue unless `MONGODB_DB=tickets-system-dev` and `NODE_ENV=development`, or `production` with the restricted Atlas user on the expected cluster.
3. `connectDb()` opens the **single** `MongoClient` and pings MongoDB.
4. `ensureSchema()` creates missing collections and indexes.
5. `createApp()` builds Express.
6. On Ctrl+C or SIGTERM the server stops accepting requests, then closes the connection pool.

## 3. Database layer: `server/src/db.js`

### The database guard

<!-- excerpt: server/src/db.js 8-57 -->
[`server/src/db.js`](../../../server/src/db.js#L8-L57), lines 8–57

```js
export const DEV_DB = 'tickets-system-dev';
const TEST_DB = /^tessera-test-[a-z0-9]{6,}$/;
const LOCAL_URI = /^mongodb:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?(\?.*)?$/i;

export function checkTarget({ uri, dbName, nodeEnv, expectedUser, expectedHost } = {}) {
  if (nodeEnv === 'test') {
    if (!uri || !TEST_DB.test(dbName ?? '') || !LOCAL_URI.test(uri)) {
      throw new Error('Tests may only use a disposable local database (tessera-test-*) on this computer, never Atlas.');
    }
    return { uri, dbName, nodeEnv };
  }
  if (nodeEnv !== 'development' && nodeEnv !== 'production') {
    throw new Error(`NODE_ENV must be "development" or "production" (got "${nodeEnv ?? ''}"). Refusing to start.`);
  }
  // Production (the deployed API) still uses the development database: it is a demo deployment.
  if (dbName !== DEV_DB) throw new Error(`MONGODB_DB must be exactly "${DEV_DB}" (got "${dbName ?? ''}"). Refusing to start.`);
  if (!uri) throw new Error('MONGODB_URI is not set. Put the connection string in server/.env (or the host\'s environment settings).');
  if (nodeEnv === 'production') checkProductionAccount(uri, expectedUser, expectedHost);
  return { uri, dbName, nodeEnv, expectedUser, expectedHost };
}

// The deployed API must also sign in as the restricted Atlas user on the expected cluster. Both are set
// apart from the secret connection string (MONGODB_EXPECTED_USER, MONGODB_EXPECTED_HOST), so a wrong
// string pasted into the host's settings can't start. Messages never repeat what the string contains.
function checkProductionAccount(uri, expectedUser, expectedHost) {
  if (!expectedUser || !expectedHost) {
    throw new Error('MONGODB_EXPECTED_USER and MONGODB_EXPECTED_HOST must be set when NODE_ENV=production. Refusing to start.');
  }
  let url = null;
  let user = null;
  try {
    url = new URL(uri);
    user = decodeURIComponent(url.username);
  } catch {
    // Reported below without echoing the string.
  }
  if (url?.protocol !== 'mongodb+srv:') throw new Error('MONGODB_URI must be an Atlas mongodb+srv:// connection string when NODE_ENV=production. Refusing to start.');
  if (user !== expectedUser) throw new Error(`MONGODB_URI must sign in as "${expectedUser}" (MONGODB_EXPECTED_USER). Refusing to start.`);
  if (url.hostname.toLowerCase() !== expectedHost.toLowerCase()) throw new Error('MONGODB_URI must point at the cluster in MONGODB_EXPECTED_HOST. Refusing to start.');
}

// From server/.env (see env.js) or the host's environment. No defaults and no fallback to the database named in the URI.
export const resolveDbTarget = (env = process.env) =>
  checkTarget({
    uri: env.MONGODB_URI?.trim(),
    dbName: env.MONGODB_DB?.trim(),
    nodeEnv: env.NODE_ENV?.trim(),
    expectedUser: env.MONGODB_EXPECTED_USER?.trim(),
    expectedHost: env.MONGODB_EXPECTED_HOST?.trim(),
  });
```

- **`checkTarget()`** accepts exactly three kinds of target:
  - **development:** `NODE_ENV=development` and the name `tickets-system-dev`;
  - **production** (the deployed API): the same name, plus a `mongodb+srv://` string that signs in as `MONGODB_EXPECTED_USER` on `MONGODB_EXPECTED_HOST`;
  - **test:** a throwaway `tessera-test-*` database on `127.0.0.1` or `localhost`.

  Anything else throws "Refusing to start".
- **`resolveDbTarget()`** reads `MONGODB_URI`, `MONGODB_DB` and `NODE_ENV`. It has **no defaults**, so a missing value is an error, never a fallback.
- **There is no code path to the shared team database `tickets-system`.** `server/test/safety.test.js` fails if a source file names it.

### One connection per process

<!-- excerpt: server/src/db.js 62-82 -->
[`server/src/db.js`](../../../server/src/db.js#L62-L82), lines 62–82

```js
const clients = new WeakMap();

export async function connectDb(target) {
  const { uri, dbName } = checkTarget(target);
  const client = new MongoClient(uri, { appName: 'tessera', serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    const db = client.db(dbName); // always the checked name, never the URI's default database
    await db.command({ ping: 1 }); // proves the connection and credentials before serving requests
    clients.set(db, client);
    return db;
  } catch (err) {
    await client.close().catch(() => {});
    // Driver messages don't include the password; strip any connection string anyway. The original
    // error is left out on purpose so a printed cause can't carry connection details.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Could not connect to MongoDB database "${dbName}": ${String(err?.message ?? err).replace(/mongodb(\+srv)?:\/\/\S+/gi, '<connection string>')}`);
  }
}

export const closeDb = (db) => clients.get(db)?.close();
```

- `client.db(dbName)` always uses the checked name, never the database written in the connection string.
- The `WeakMap` remembers which client belongs to which `db`, so `tx()` and `closeDb()` can find it.
- Connection errors are rethrown with any connection string removed.

### Transactions: `tx(db, fn)`

<!-- excerpt: server/src/db.js 84-97 -->
[`server/src/db.js`](../../../server/src/db.js#L84-L97), lines 84–97

```js
// Runs fn(session) as one multi-document transaction; MongoDB retries it on write conflicts,
// so a conflicting booking, cancellation or check-in re-reads fresh data before it can commit.
export async function tx(db, fn) {
  const session = clients.get(db).startSession();
  try {
    return await session.withTransaction(() => fn(session), {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      readPreference: 'primary',
    });
  } finally {
    await session.endSession();
  }
}
```

`fn(session)` runs inside one MongoDB multi-document transaction.

- **Every operation inside must pass `{ session }`.** An operation without it runs outside the transaction.
- `withTransaction` **re-runs `fn`** when MongoDB reports a temporary write conflict (another transaction changed the same document first). The callback must therefore be safe to run twice: it only reads and writes through the session.
- Throwing (for example `fail(409, …)`) aborts the transaction and passes the error to Express.

Used by: `createBooking`, `cancelBooking` (P4); `createEvent`, `updateEvent`, `cancelEvent` (P3).

### Numeric ids: `nextId(db, name, count)`

<!-- excerpt: server/src/db.js 99-108 -->
[`server/src/db.js`](../../../server/src/db.js#L99-L108), lines 99–108

```js
// Numeric ids, like the SQLite version, so URLs, saved tickets and the API stay the same.
// One atomic $inc per allocation, so concurrent requests never get the same id. It runs outside
// transactions on purpose: inside one, every concurrent booking would conflict on the counter
// document. An aborted transaction just leaves an unused number (a gap), never a duplicate.
export async function nextId(db, name, count = 1) {
  const { seq } = await db.collection('counters').findOneAndUpdate({ _id: name }, { $inc: { seq: count } }, { upsert: true, returnDocument: 'after' });
  return seq - count + 1;
}

export const now = () => new Date();
```

The API uses positive integer ids, as the SQLite version did. `nextId` atomically adds `count` to `counters.<name>.seq` and returns the first id of the reserved range. For example, booking 3 tickets calls `nextId(db, 'tickets', 3)` and uses `first`, `first + 1` and `first + 2`.

| Counter `_id` | Used by |
|---|---|
| `users` | `routes/auth.js` register (P1), `seed.js` |
| `events` | `services/events.js` `createEvent` (P3) |
| `ticket_types` | `createEvent`, `updateEvent` (P3) |
| `booking` | `createBooking` (P4) |
| `tickets` | `createBooking` (P4) |
| `reviews` | comment ids in `routes/events.js` (P6), `seed.js` |

## 4. Collections, validators and indexes: `server/src/schema.js`

<!-- excerpt: server/src/schema.js 1-82 -->
[`server/src/schema.js`](../../../server/src/schema.js#L1-L82), lines 1–82

```js
// Collections, validation rules and indexes. Replaces schema.sql from the SQLite version.
// ensureSchema only adds what is missing: it never drops, renames or empties anything.

const int = { bsonType: ['int', 'long'] };
const str = { bsonType: 'string' };
const date = { bsonType: 'date' };
const nullable = (type) => ({ bsonType: [...[type.bsonType].flat(), 'null'] });
const doc = (properties, { optional = [], expr } = {}) => ({
  $jsonSchema: { bsonType: 'object', required: Object.keys(properties).filter((k) => !optional.includes(k)), properties },
  ...(expr && { $expr: expr }),
});

export const VALIDATORS = {
  counters: doc({ _id: str, seq: int }),
  users: doc({ _id: int, role: { enum: ['attendee', 'organizer'] }, name: str, email: str, passwordHash: str, createdAt: date }),
  sessions: doc({ _id: str, userId: int, expiresAt: date }),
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
  // The capacity rule lives in the database too: sold can never go below 0 or above quantity.
  ticket_types: doc(
    { _id: int, eventId: int, name: str, priceCents: { ...int, minimum: 0 }, quantity: { ...int, minimum: 1 }, sold: { ...int, minimum: 0 } },
    { expr: { $lte: ['$sold', '$quantity'] } },
  ),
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
  flags: doc({ reporterId: int, targetId: int, eventId: int, reason: str, details: nullable(str), createdAt: date }, { expr: { $ne: ['$reporterId', '$targetId'] } }),
  // Summaries also store `fingerprint` (a hash of the comments they cover). It is left out of the validator,
  // which allows extra fields, so databases created earlier need no change.
  // Event images stored in ImageKit (deployed API and migrate-uploads.js): _id is the file name the upload
  // route chose, fileId is ImageKit's id for the file, url is the address events store.
  images: doc({ _id: str, fileId: str, url: str, createdAt: date }),
  ai_summaries: doc({ _id: int, commentCount: int, lastCommentId: int, summary: { bsonType: 'object' }, model: str, createdAt: date }),
};
```

- **`doc()`** builds a `$jsonSchema` validator where every listed field is required unless named in `optional`. An `expr` adds an extra rule, for example `sold <= quantity`.
- **`int`** accepts BSON `int` or `long`. The Node driver stores whole JavaScript numbers as `int`.
- **`reviews`** uses `oneOf`, so a document must be exactly one valid kind: a rating or a comment.

<!-- excerpt: server/src/schema.js 84-133 -->
[`server/src/schema.js`](../../../server/src/schema.js#L84-L133), lines 84–133

```js
export const INDEXES = {
  users: [{ key: { email: 1, role: 1 }, name: 'email_role_unique', unique: true }],
  sessions: [
    { key: { expiresAt: 1 }, name: 'expire_sessions', expireAfterSeconds: 0 }, // MongoDB deletes expired sessions itself
    { key: { userId: 1 }, name: 'by_user' },
  ],
  events: [
    { key: { status: 1, startsAt: 1 }, name: 'by_status_start' },
    { key: { organizerId: 1, startsAt: 1 }, name: 'by_organizer' },
  ],
  ticket_types: [{ key: { eventId: 1, name: 1 }, name: 'event_name_unique', unique: true }],
  booking: [
    { key: { reference: 1 }, name: 'reference_unique', unique: true },
    // Partial: bookings without a key are not "duplicates" of each other.
    { key: { userId: 1, idempotencyKey: 1 }, name: 'idempotency_unique', unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
    { key: { userId: 1 }, name: 'by_user' },
    { key: { eventId: 1 }, name: 'by_event' },
  ],
  tickets: [
    { key: { reference: 1 }, name: 'reference_unique', unique: true },
    { key: { tokenHash: 1 }, name: 'token_unique', unique: true },
    { key: { eventId: 1, status: 1 }, name: 'by_event_status' },
    { key: { bookingId: 1 }, name: 'by_booking' },
    { key: { userId: 1 }, name: 'by_user' },
    { key: { ticketTypeId: 1 }, name: 'by_type' },
  ],
  reviews: [
    // Partial: one rating per attendee and event; comments are not limited.
    { key: { eventId: 1, userId: 1 }, name: 'one_rating_unique', unique: true, partialFilterExpression: { kind: 'rating' } },
    { key: { eventId: 1, kind: 1, _id: -1 }, name: 'by_event_kind_newest' },
  ],
  flags: [
    { key: { reporterId: 1, targetId: 1, eventId: 1 }, name: 'one_report_unique', unique: true },
    { key: { targetId: 1 }, name: 'by_target' },
  ],
};

export async function ensureSchema(db) {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const [name, validator] of Object.entries(VALIDATORS)) {
    // shortcut: an existing collection keeps its validator; changing one needs collMod, done by hand with approval.
    if (existing.has(name)) continue;
    try {
      await db.createCollection(name, { validator, validationLevel: 'strict', validationAction: 'error' });
    } catch (err) {
      if (err?.codeName !== 'NamespaceExists') throw err; // another process created it first
    }
  }
  for (const [name, indexes] of Object.entries(INDEXES)) await db.collection(name).createIndexes(indexes);
}
```

**`ensureSchema(db)`** runs at every startup:
- It **creates** missing collections with their validators and creates the indexes (creating an index that already exists does nothing).
- It **never** drops, renames or empties anything, and never changes an existing collection's validator; that needs `collMod`, done by the lead by hand.

**Unique indexes and partial indexes:**
- A unique index makes MongoDB refuse a second matching document with error code **11000**, which `isUniqueViolation()` turns into a 409.
- A **partial** index only covers documents that match its filter:
  - the booking idempotency index ignores bookings without a key;
  - the rating index ignores comments.

## 5. Input validation and errors: `server/src/http.js`

<!-- excerpt: server/src/http.js 1-54 -->
[`server/src/http.js`](../../../server/src/http.js#L1-L54), lines 1–54

```js
// Errors and input validation for the trust boundary. Every client value passes through here.

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function fail(status, message, extra) {
  throw new HttpError(status, message, extra);
}

export function text(value, field, label, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (optional) return null;
    fail(400, `${label} is required`, { field });
  }
  if (typeof value !== 'string') fail(400, `${label} must be text`, { field });
  const s = value.trim();
  if (s.length < min) fail(400, `${label} must be at least ${min} characters`, { field });
  if (s.length > max) fail(400, `${label} must be at most ${max} characters`, { field });
  return s;
}

export function integer(value, field, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) {
    fail(400, `${label} must be a whole number from ${min} to ${max}`, { field });
  }
  return n;
}

export function oneOf(value, field, label, options) {
  if (!options.includes(value)) fail(400, `${label} is not valid`, { field });
  return value;
}

export const idParam = (value) => integer(value, 'id', 'Id', { min: 1 });

export function email(value) {
  const s = text(value, 'email', 'Email', { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'Enter a valid email address', { field: 'email' });
  return s;
}

export function isoDate(value, field, label) {
  const d = typeof value === 'string' ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) fail(400, `${label} must be a valid date and time`, { field });
  return d.toISOString();
}

export const isUniqueViolation = (err) => err?.code === 11000; // MongoDB duplicate key
```

Every value from the client passes through these helpers. Each one returns the clean value or throws an `HttpError(400, message, { field })`. The `field` tells the front end which input to mark. For example, `ApiError.field` drives the red message under the input in `AuthScreen` and `EventForm`.

## 6. The Express app: `server/src/app.js`

<!-- excerpt: server/src/app.js 1-73 -->
[`server/src/app.js`](../../../server/src/app.js#L1-L73), lines 1–73

```js
import express from 'express';
import { join } from 'node:path';
import { authenticate } from './auth.js';
import { HttpError } from './http.js';
import authRoutes from './routes/auth.js';
import bookingRoutes from './routes/bookings.js';
import eventRoutes from './routes/events.js';
import organizerRoutes from './routes/organizer.js';
import { diskStorage } from './storage.js';

// The Cloudflare Pages front-ends call this API from other origins. Only the listed origins get CORS
// headers, so the browser refuses every other site. Sign-in uses a bearer token, never cookies, so
// credentials mode stays off.
function cors(origins) {
  const allowed = new Set(origins);
  return (req, res, next) => {
    res.vary('Origin');
    const origin = req.get('origin');
    if (!allowed.has(origin)) return next();
    res.set('Access-Control-Allow-Origin', origin);
    if (req.method !== 'OPTIONS') return next();
    res.set({
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key',
      'Access-Control-Max-Age': '600',
    });
    res.sendStatus(204);
  };
}

// storage: where uploaded images live (storage.js); defaults to uploadDir on disk.
// corsOrigins: other sites allowed to call the API (config.js). staticDirs (optional): built
// front-ends to serve, so one process can run the whole product.
export function createApp({ db, summarize = null, uploadDir, storage = diskStorage(uploadDir), corsOrigins = [], staticDirs = null }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    next();
  });
  if (corsOrigins.length) app.use(cors(corsOrigins));
  // For the host's health checks: answers without touching the database or the session.
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use(express.json({ limit: '5mb' }));
  app.use(authenticate(db));

  app.use('/api/auth', authRoutes(db));
  app.use('/api/organizer', organizerRoutes(db, { storage }));
  app.use('/api', eventRoutes(db, { summarize }));
  app.use('/api', bookingRoutes(db));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/uploads', storage.serve);

  if (staticDirs) {
    app.use('/organizer', express.static(staticDirs.organizer));
    app.get('/organizer/{*path}', (_req, res) => res.sendFile(join(staticDirs.organizer, 'index.html')));
    app.use(express.static(staticDirs.attendee));
    app.get('/{*path}', (_req, res) => res.sendFile(join(staticDirs.attendee, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too large' });
    // 403 comes from the static file server refusing a "../" path: answer as if nothing is there.
    if (err.status === 404 || err.status === 403) return res.status(404).json({ error: 'Not found' });
    // Any other client mistake Express reports itself, such as a malformed %-escape in the address.
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'The request could not be understood' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });
  return app;
}
```

**Order of middleware for every request:**
1. Security headers.
2. JSON body (up to 5 MB, for base64 image uploads).
3. `authenticate(db)` (P1), which sets `req.user` or `null`.
4. Routers, in mount order.
5. `/api` 404.
6. Static uploads and the built apps.
7. The error handler.

**Errors:**
- An `HttpError` becomes `{ error, ...extra }` with its status.
- Express 5 passes errors thrown in `async` handlers to this error handler automatically, which is why the routes need no `try/catch`.
- Unknown errors are logged and answered with a generic 500 that never contains internals.

**Router mounting today, and after Step 0:**

| Prefix | Today | After Step 0 |
|---|---|---|
| `/api/auth` | `routes/auth.js` (P1) | unchanged |
| `/api/organizer` | `routes/organizer.js` (P3 + P5 + P6) | `routes/organizer-events.js` (P3), `routes/organizer-operations.js` (P5) |
| `/api` | `routes/events.js` (P2 + P6), `routes/bookings.js` (P4) | `routes/events.js` (P2), `routes/reviews.js` (P6), `routes/bookings.js` (P4) |

## 7. Front-end platform

### The API client: `shared/src/api.js`

<!-- excerpt: shared/src/api.js 1-74 -->
[`shared/src/api.js`](../../../shared/src/api.js#L1-L74), lines 1–74

```js
// Address of the API. Empty (the default) means this site's own origin, as in development and
// one-process mode; separately hosted builds (Cloudflare Pages) set VITE_API_BASE_URL at build time.
export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

// Uploaded images are served by the API, so their stored /uploads/ paths need the API's address.
export const assetUrl = (url) => (url?.startsWith('/uploads/') ? API_BASE + url : url);

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || 'Something went wrong. Please try again.');
    this.status = status;
    this.body = body ?? {};
    this.field = body?.field;
  }
}

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

// Each app keeps its own session token, so one browser can be signed in to both apps at once.
export function createApi(storageKey) {
  let token = read(storageKey);
  const listeners = new Set();

  function setToken(next) {
    token = next;
    try {
      if (next) localStorage.setItem(storageKey, next);
      else localStorage.removeItem(storageKey);
    } catch {
      // Private mode or blocked storage: the session simply lasts for this tab.
    }
    listeners.forEach((fn) => fn(next));
  }

  async function request(method, path, body, headers = {}) {
    let res;
    try {
      res = await fetch(`${API_BASE}/api${path}`, {
        method,
        headers: {
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...(token && { authorization: `Bearer ${token}` }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, { error: "Can't reach Tessera right now. Check your connection and try again." });
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.status === 401 && token) setToken(null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body = {}, headers) => request('POST', path, body, headers),
    put: (path, body) => request('PUT', path, body),
    patch: (path, body) => request('PATCH', path, body),
    getToken: () => token,
    setToken,
    onToken(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
```

- **`createApi(storageKey)`** returns `{ get, post, put, patch, getToken, setToken, onToken }`. Each app creates one:
  - `attendee/src/api.js` uses `tessera.attendee.session`;
  - `organizer/src/api.js` uses `tessera.organizer.session`.

  So one browser can be signed in to both apps at once.
- **Every request** goes to `/api<path>` with `Authorization: Bearer <token>` when signed in.
- **A 401** clears the token. `AuthProvider` (P1) listens through `onToken` and signs the user out of the UI.
- **Errors** throw `ApiError` with `status`, `body` and `field`. Status `0` means the network failed.
- `post(path, body, headers)` takes extra headers; checkout uses this for `Idempotency-Key`.

<!-- excerpt: attendee/src/api.js 1-19 -->
[`attendee/src/api.js`](../../../attendee/src/api.js#L1-L19), lines 1–19

```js
import { createApi } from '@tessera/shared/api.js';

export const api = createApi('tessera.attendee.session');

// Tickets saved for offline use hold a working QR code, so signing out (or an expired session) removes
// them: the next person to use this device must not find them.
export const TICKET_CACHE = 'tessera.ticket.';
api.onToken((token) => {
  if (token) return;
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(TICKET_CACHE)) localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing was saved.
  }
});

// In development each app has its own Vite server. In production one server hosts both, unless the apps
// are deployed as separate sites (Cloudflare Pages): then VITE_ORGANIZER_URL names the organizer site.
export const ORGANIZER_URL = import.meta.env.DEV ? 'http://localhost:5174/organizer/' : import.meta.env.VITE_ORGANIZER_URL || '/organizer/';
```

### Data-loading hooks: `shared/src/hooks.js`

<!-- excerpt: shared/src/hooks.js 1-42 -->
[`shared/src/hooks.js`](../../../shared/src/hooks.js#L1-L42), lines 1–42

```js
import { useCallback, useEffect, useState } from 'react';

// Loads data for a page. Keeps the previous data while reloading so lists don't flash empty. If a load for
// different deps fails, the old data is dropped: one ticket's or event's data never stands in for another's.
// `loading` is derived: true until the result for the current deps (and reload count) arrives.
export function useAsync(load, deps) {
  const [version, setVersion] = useState(0);
  const source = JSON.stringify(deps);
  const key = `${source}#${version}`;
  const [state, setState] = useState({ data: null, error: null, key: null, source: null });

  useEffect(() => {
    let alive = true;
    load().then(
      (data) => alive && setState({ data, error: null, key, source }),
      (error) => alive && setState((s) => ({ data: s.source === source ? s.data : null, error, key, source })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback((update) => setState((s) => ({ ...s, data: typeof update === 'function' ? update(s.data) : update })), []);
  return { data: state.data, error: state.error, loading: state.key !== key, reload, setData };
}

export function useDebounced(value, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export function useDocumentTitle(title) {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
```

- **`useAsync(load, deps)`** is how every page loads data. It returns `{ data, error, loading, reload, setData }`:
  - `loading` is true until the result for the **current** `deps` arrives;
  - old data stays on screen while reloading;
  - `setData` lets a page update its copy after a successful action without refetching (for example the rating on the event page).
- **`useDebounced`** delays a value (Discover's search box, 300 ms).
- **`useDocumentTitle`** sets the browser tab title.

### Formatting: `shared/src/format.js`

<!-- excerpt: shared/src/format.js 1-50 -->
[`shared/src/format.js`](../../../shared/src/format.js#L1-L50), lines 1–50

```js
const whole = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP', minimumFractionDigits: 2 });

export const money = (cents, { free = 'Free' } = {}) =>
  cents === 0 ? free : (cents % 100 === 0 ? whole : exact).format(cents / 100);

const fmt = (options, locale = 'en-GB') => new Intl.DateTimeFormat(locale, options);
const shortDate = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const longDate = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const clock = fmt({ hour: 'numeric', minute: '2-digit' }, 'en-US');
const monthShort = fmt({ month: 'short' });

export const formatDate = (iso) => shortDate.format(new Date(iso));
export const formatLongDate = (iso) => longDate.format(new Date(iso));
export const formatTime = (iso) => clock.format(new Date(iso));
export const formatDateTime = (iso) => `${formatDate(iso)} · ${formatTime(iso)}`;
export const dateParts = (iso) => {
  const d = new Date(iso);
  return { day: d.getDate(), month: monthShort.format(d).toUpperCase() };
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function relativeDay(iso) {
  const days = Math.round((startOfDay(new Date(iso)) - startOfDay(new Date())) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1 && days < 7) return `In ${days} days`;
  if (days === -1) return 'Yesterday';
  return null;
}

export function timeAgo(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  if (minutes < 60 * 24 * 7) return `${Math.round(minutes / 1440)}d ago`;
  return formatDate(iso);
}

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
```

- **Money:** always integer piastres in the API (`priceCents`), and `money(15000)` → "EGP 150".
- **Dates:** always ISO-8601 strings in the API, formatted here. Times use `en-US` (7:30 PM); dates use `en-GB`.

### Shared lists: `shared/src/constants.js`

<!-- excerpt: shared/src/constants.js 1-32 -->
[`shared/src/constants.js`](../../../shared/src/constants.js#L1-L32), lines 1–32

```js
// Shared by the API (validation) and both apps (labels), so the lists can never drift apart.

export const CATEGORIES = [
  { id: 'music', label: 'Music' },
  { id: 'tech', label: 'Tech' },
  { id: 'arts', label: 'Arts & Theatre' },
  { id: 'sports', label: 'Sports' },
  { id: 'food', label: 'Food & Drink' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'workshops', label: 'Workshops' },
  { id: 'community', label: 'Community' },
];

export const ATTENDEE_FLAG_REASONS = [
  { id: 'no_show', label: 'Booked but did not show up' },
  { id: 'disruptive', label: 'Disruptive or inappropriate behaviour' },
  { id: 'ticket_misuse', label: 'Ticket misuse or resale' },
  { id: 'other', label: 'Something else' },
];

export const ORGANIZER_FLAG_REASONS = [
  { id: 'cancelled_without_notice', label: 'Cancelled without proper notice' },
  { id: 'misrepresented', label: 'Event was misrepresented' },
  { id: 'unsafe', label: 'Unsafe or badly run event' },
  { id: 'other', label: 'Something else' },
];

export const MAX_TICKETS_PER_BOOKING = 10;
export const MIN_COMMENTS_FOR_SUMMARY = 3;
export const MAX_COMMENTS_IN_SUMMARY = 200; // the newest ones; the rest are left out and the UI says so

export const categoryLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
```

These lists are imported by **both** the API (validation) and the apps (labels), so they can't drift apart. Changing one changes server validation too, which makes it a contract change.

### UI kit: `shared/src/ui.jsx` (reuse these; don't restyle)

| Export | Line | What it is |
|---|---|---|
| `cx` | 7 | joins class names |
| `LogoMark`, `Logo` | 16, 33 | brand mark |
| `Button` | 59 | variants, sizes, `loading`, `icon`, `as` |
| `Input`, `Textarea`, `Select` | 115, 124, 133 | labelled fields with `hint` and `error` |
| `Badge`, `Alert` | 156, 165 | status pill; callout with `tone` |
| `Spinner`, `PageSpinner`, `Skeleton` | 179, 183, 191 | loading states |
| `EmptyState`, `ErrorState` | 195, 210 | empty list; load error with retry |
| `Card` | 218 | surface |
| `Stars` | 226 | star rating display |
| `Avatar` | 236 | initials circle |
| `Dialog`, `ConfirmDialog` | 249, 288 | modal; confirm/cancel modal |
| `FlagDialog` | 322 | report form (moves to `shared/src/FlagDialog.jsx`, owned by P6, in Step 0) |
| `useToast`, `ToastProvider` | 381, 383 | toast messages |
| `CategoryIcon`, `EventImage` | 408, 414 | category icon; event image with branded fallback |

### Routing: `attendee/src/App.jsx` and `organizer/src/App.jsx`

<!-- excerpt: attendee/src/App.jsx 17-47 -->
[`attendee/src/App.jsx`](../../../attendee/src/App.jsx#L17-L47), lines 17–47

```jsx
const guard = (page) => <RequireAuth>{page}</RequireAuth>;

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Discover /> },
      { path: '/events/:id', element: <EventDetail /> },
      { path: '/events/:id/checkout', element: guard(<Checkout />) },
      { path: '/bookings/:id', element: guard(<Booking />) },
      { path: '/tickets', element: guard(<Tickets />) },
      { path: '/tickets/:id', element: guard(<TicketPass />) },
      { path: '/account', element: guard(<Account />) },
      { path: '*', element: <NotFound /> },
    ],
  },
  { path: '/login', element: <AuthPage mode="login" /> },
  { path: '/register', element: <AuthPage mode="register" /> },
]);

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider api={api} role="attendee">
        {/* Outside the router so navigation never replays it; remove this line to drop the intro. */}
        <BrandIntro variant="attendee" />
        <RouterProvider router={router} />
      </AuthProvider>
    </ToastProvider>
  );
}
```

<!-- excerpt: organizer/src/App.jsx 17-53 -->
[`organizer/src/App.jsx`](../../../organizer/src/App.jsx#L17-L53), lines 17–53

```jsx
const router = createBrowserRouter(
  [
    {
      element: (
        <RequireAuth>
          <Layout />
        </RequireAuth>
      ),
      children: [
        { path: '/', element: <Dashboard /> },
        { path: '/events', element: <Events /> },
        { path: '/events/new', element: <EventForm /> },
        { path: '/events/:id', element: <EventManage /> },
        { path: '/events/:id/edit', element: <EventForm /> },
        { path: '/events/:id/check-in', element: <CheckIn /> },
        { path: '/check-in', element: <ScanPicker /> },
        { path: '/account', element: <Account /> },
        { path: '*', element: <NotFound /> },
      ],
    },
    { path: '/login', element: <AuthPage mode="login" /> },
    { path: '/register', element: <AuthPage mode="register" /> },
  ],
  { basename: import.meta.env.BASE_URL }, // '/organizer/', or '/' when deployed as its own site
);

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider api={api} role="organizer">
        {/* Outside the router so navigation never replays it; remove this line to drop the intro. */}
        <BrandIntro variant="organizer" />
        <RouterProvider router={router} />
      </AuthProvider>
    </ToastProvider>
  );
}
```

- **Attendee:** browsing is public; checkout, bookings, tickets and account are wrapped in `RequireAuth` (P1).
- **Organizer:** everything except sign-in and register is behind `RequireAuth`, and the router's `basename` is `/organizer/` (with the slash, so refreshing the dashboard works on the dev server).
- **`BrandIntro`** sits outside the router, so navigation never replays it.

## 8. Test infrastructure: `server/test/helpers.js`

<!-- excerpt: server/test/helpers.js 1-38 -->
[`server/test/helpers.js`](../../../server/test/helpers.js#L1-L38), lines 1–38

```js
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';
import { closeDb, connectDb } from '../src/db.js';
import { ensureSchema } from '../src/schema.js';

process.env.TICKET_SECRET = 'test-only-secret';

// One throwaway MongoDB replica set on 127.0.0.1 per test file (transactions need a replica set).
// It lives in a temp folder and is deleted when the last server closes: tests never touch Atlas.
let replSet = null;
let open = 0;

export async function testTarget() {
  replSet ??= MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return { uri: (await replSet).getUri(), dbName: `tessera-test-${randomBytes(6).toString('hex')}`, nodeEnv: 'test' };
}

async function release() {
  if (--open === 0 && replSet) {
    const rs = await replSet;
    replSet = null;
    await rs.stop();
  }
}

// A real HTTP server on a random port, backed by a fresh database per call. Other options go to createApp.
// storage may also be a function of the database (ImageKit storage keeps its records there).
export async function startServer({ summarize = null, storage, ...appOptions } = {}) {
  open += 1;
  const target = await testTarget();
  const db = await connectDb(target);
  await ensureSchema(db);
```

<!-- excerpt: server/test/helpers.js 90-123 -->
[`server/test/helpers.js`](../../../server/test/helpers.js#L90-L123), lines 90–123

```js
  const book = (attendee, event, lines, headers) =>
    api('POST', '/bookings', {
      token: attendee.token,
      headers,
      body: { eventId: event.id, items: Object.entries(lines).map(([name, quantity]) => ({ ticketTypeId: event.types[name], quantity })) },
    });

  async function close() {
    await new Promise((r) => server.close(r));
    await closeDb(db);
    await release();
  }

  return { api, db, target, origin, uploadDir: join(dir, 'uploads'), signup, createEvent, book, future, close };
}

// Runs `count` worker threads, each with its own MongoDB connection, released at the same instant.
export async function raceWorkers(count, data) {
  const gate = new SharedArrayBuffer(4);
  let ready = 0;
  const results = Array.from({ length: count }, () => {
    const worker = new Worker(new URL('./race-worker.js', import.meta.url), { workerData: { ...data, gate } });
    return new Promise((resolve, reject) => {
      worker.on('message', (msg) => {
        if (msg === 'ready' && ++ready === count) {
          Atomics.store(new Int32Array(gate), 0, 1);
          Atomics.notify(new Int32Array(gate), 0);
        } else if (msg !== 'ready') resolve(msg);
      });
      worker.on('error', reject);
    });
  });
  return Promise.all(results);
}
```

`startServer()` gives each test file:
- a **real HTTP server** on a random port;
- a **fresh throwaway database** on a local MongoDB 8.0.30 replica set (transactions need a replica set). It's created in a temp folder and deleted when the last server closes, so tests never touch Atlas;
- helpers:
  - `api(method, path, { token, body, headers })` returns `{ status, body }`;
  - `signup(role, name?)`;
  - `createEvent(org, overrides?)` makes a General 100 EGP ×5 + VIP 500 EGP ×2 event 7 days ahead, and returns `types` mapping names to ids;
  - `book(attendee, event, { General: 2 })`;
  - `future(days)`;
- `db` for direct database assertions, plus `target`, `origin`, `uploadDir` and `close()`.

`raceWorkers(count, data)` starts worker threads (`server/test/race-worker.js`), each with its **own** MongoDB connection, released at the same instant. The two concurrency tests use it.

**Commands** (run from the project root):

```powershell
npm test
```

```powershell
cd server; node --test --test-concurrency=1 test/bookings.test.js
```

```powershell
cd server; node --test --test-concurrency=1 --test-name-pattern="Idempotency" test/bookings.test.js
```

```powershell
npm run lint; npm run build
```

The first `npm test` on a computer downloads MongoDB 8.0.30 (about 640 MB) into `%USERPROFILE%\.cache\mongodb-binaries`, once. **Run single test files from the `server` folder** (as above): the pinned MongoDB version is configured in `server/package.json`, and from the project root the test library would download a different MongoDB build.

## 9. Security rules this platform enforces

| Rule | Where |
|---|---|
| Only `tickets-system-dev`, only `NODE_ENV=development` or the restricted user in `production` | `checkTarget()` in `db.js` |
| Tests never touch Atlas | `checkTarget()` test branch, `helpers.js` |
| No drops, renames or bulk deletes in the code | `safety.test.js` source scan |
| One connection, explicit database name | `connectDb()`; `safety.test.js` checks no other file opens a connection |
| No secrets in errors | `connectDb()` error cleaning; generic 500 in `app.js` |
| Uploads can't reach other files | `express.static` + `app.js` 403 → 404 mapping; `events.test.js` |
| Security headers | `app.js` lines 14–17 |
