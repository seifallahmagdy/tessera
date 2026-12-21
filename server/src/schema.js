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
