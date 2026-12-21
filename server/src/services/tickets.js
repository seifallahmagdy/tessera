import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, IS_PRODUCTION } from '../config.js';
import { now } from '../db.js';
import { sha256 } from '../auth.js';

// QR credential = "TSR1." + HMAC-SHA256(server secret, random per-ticket nonce).
// The raw credential is never stored: the database keeps the nonce and SHA-256(credential).
// Someone with a copy of the database still cannot produce a valid QR without the secret.
export const TOKEN_PREFIX = 'TSR1.';

let secret;
function ticketSecret() {
  if (secret) return secret;
  // Trimmed like the development file below, so a pasted line break can't change the secret.
  const configured = process.env.TICKET_SECRET?.trim();
  if (configured) return (secret = configured);
  if (IS_PRODUCTION) throw new Error('TICKET_SECRET must be set in production');
  // Development convenience: one random secret per checkout, kept so QR codes survive restarts.
  const file = join(DATA_DIR, '.ticket-secret');
  if (!existsSync(file)) {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, randomBytes(32).toString('base64url'));
  }
  return (secret = readFileSync(file, 'utf8').trim());
}

export const tokenFor = (nonce) => TOKEN_PREFIX + createHmac('sha256', ticketSecret()).update(nonce).digest('base64url');

// Recomputes the QR credential of the newest issued tickets and compares it with the stored hash. The
// deployed API refuses to start on a mismatch: a different TICKET_SECRET would quietly invalidate
// every QR code already issued. Read-only.
export async function checkTicketSecret(db, sample = 5) {
  const tickets = await db.collection('tickets').find({}, { projection: { tokenNonce: 1, tokenHash: 1 } }).sort({ _id: -1 }).limit(sample).toArray();
  return { checked: tickets.length, matched: tickets.filter((t) => sha256(tokenFor(t.tokenNonce)) === t.tokenHash).length };
}

export function newCredential() {
  const nonce = randomBytes(16).toString('base64url');
  return { nonce, tokenHash: sha256(tokenFor(nonce)) };
}

// Crockford base32: no I, L, O or U, so references read aloud or typed by hand are unambiguous.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function randomCode(length) {
  let out = '';
  for (const byte of randomBytes(length)) out += ALPHABET[byte & 31];
  return out;
}

// `count` distinct references not yet used in the collection, checked in one query per round.
export async function uniqueReferences(collection, count, make, session) {
  let refs = [];
  for (;;) {
    while (refs.length < count) {
      const ref = make();
      if (!refs.includes(ref)) refs.push(ref);
    }
    const taken = await collection.distinct('reference', { reference: { $in: refs } }, { session });
    if (!taken.length) return refs;
    refs = refs.filter((r) => !taken.includes(r));
  }
}

export const newTicketReferences = (db, count, session) =>
  uniqueReferences(db.collection('tickets'), count, () => {
    const c = randomCode(8);
    return `TS-${c.slice(0, 4)}-${c.slice(4)}`;
  }, session);

export const newBookingReference = async (db, session) =>
  (await uniqueReferences(db.collection('booking'), 1, () => `BK-${randomCode(6)}`, session))[0];

// Accepts "ts 7k3f-9qx2", "7K3F9QX2", "TS-7K3F-9QX2"; maps look-alike letters the way Crockford does.
export function normalizeReference(input) {
  const raw = String(input ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  const body = raw.length === 10 && raw.startsWith('TS') ? raw.slice(2) : raw;
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(body) ? `TS-${body.slice(0, 4)}-${body.slice(4)}` : null;
}

const RESULT_MESSAGES = {
  success: 'Checked in',
  already_used: 'Already checked in',
  cancelled: 'This ticket was cancelled',
  event_cancelled: 'This event is cancelled',
  wrong_event: 'Ticket is for a different event',
  invalid: 'Ticket not recognised',
};

// The single source of truth for admission. Returns { status, body } for the route to send.
export async function checkIn(db, organizerId, eventId, rawCode) {
  const events = db.collection('events');
  const tickets = db.collection('tickets');
  const event = await events.findOne({ _id: eventId, organizerId }, { projection: { status: 1 } });
  if (!event) return { status: 404, body: { result: 'not_found', message: 'Event not found' } };

  const code = String(rawCode ?? '').trim();
  const ref = code.startsWith(TOKEN_PREFIX) ? null : normalizeReference(code);
  const filter = code.startsWith(TOKEN_PREFIX) ? { tokenHash: sha256(code) } : ref && { reference: ref };
  const ticket = filter ? await tickets.findOne(filter) : null;

  const stats = async () => {
    const [s] = await tickets
      .aggregate([
        { $match: { eventId } },
        {
          $group: {
            _id: null,
            checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } },
            total: { $sum: { $cond: [{ $in: ['$status', ['valid', 'used']] }, 1, 0] } },
          },
        },
      ])
      .toArray();
    return { checkedIn: s?.checkedIn ?? 0, total: s?.total ?? 0 };
  };
  const respond = async (status, result, extra = {}) => ({
    status,
    body: { result, message: RESULT_MESSAGES[result], ...extra, stats: await stats() },
  });

  if (!ticket) return respond(404, 'invalid');
  if (ticket.eventId !== eventId) {
    // Only name the other event if this organizer runs it; otherwise reveal nothing.
    const other = await events.findOne({ _id: ticket.eventId, organizerId }, { projection: { title: 1 } });
    return other ? respond(409, 'wrong_event', { message: `This ticket is for "${other.title}"` }) : respond(404, 'invalid');
  }
  const [type, attendee] = await Promise.all([
    db.collection('ticket_types').findOne({ _id: ticket.ticketTypeId }, { projection: { name: 1 } }),
    db.collection('users').findOne({ _id: ticket.userId }, { projection: { name: 1 } }),
  ]);
  const details = (checkedInAt) => ({
    ticket: { reference: ticket.reference, ticketType: type.name, attendeeName: attendee.name, checkedInAt: checkedInAt ?? null },
  });
  if (event.status === 'cancelled') return respond(409, 'event_cancelled', details(ticket.checkedInAt));

  // Atomic: only one request can move a ticket from 'valid' to 'used'. Every other
  // concurrent or repeated scan matches nothing and falls through to "already used".
  const at = now();
  const { modifiedCount } = await tickets.updateOne(
    { _id: ticket._id, status: 'valid' },
    { $set: { status: 'used', checkedInAt: at, checkedInBy: organizerId } },
  );
  if (modifiedCount === 1) return respond(200, 'success', details(at));

  const current = await tickets.findOne({ _id: ticket._id }, { projection: { status: 1, checkedInAt: 1 } });
  return respond(409, current.status === 'used' ? 'already_used' : 'cancelled', details(current.checkedInAt));
}
