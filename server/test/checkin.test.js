import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { raceWorkers, startServer } from './helpers.js';

let s;
let org;
let fan;
before(async () => {
  s = await startServer();
  org = await s.signup('organizer', 'Owner Org');
  fan = await s.signup('attendee', 'Sara Fan');
});
after(() => s.close());

async function bookTickets(ev, lines = { General: 2 }) {
  const { booking } = (await s.book(fan, ev, lines)).body;
  const tickets = await Promise.all(booking.tickets.map((t) => s.api('GET', `/tickets/${t.id}`, { token: fan.token })));
  return { booking, tickets: tickets.map((r) => r.body.ticket) };
}
const scan = (ev, code, token = org.token) => s.api('POST', `/organizer/events/${ev.id}/check-in`, { token, body: { code } });
// Changes the last character, so the result is never the real credential (appending 'A'
// to a code that already ended in 'A' made this test fail about 1 run in 64).
const forge = (qr) => qr.slice(0, -1) + (qr.endsWith('A') ? 'B' : 'A');

test('every ticket gets its own opaque credential, and only its hash is stored', async () => {
  const ev = await s.createEvent(org);
  const { tickets } = await bookTickets(ev, { General: 3 });
  const codes = tickets.map((t) => t.qr);
  assert.equal(new Set(codes).size, 3);
  // Prefix + 256-bit HMAC only: no ids, names or emails inside the QR.
  for (const code of codes) assert.match(code, /^TSR1\.[A-Za-z0-9_-]{43}$/);
  const rows = await s.db.collection('tickets').find().toArray();
  const stored = JSON.stringify(rows);
  for (const code of codes) assert.ok(!stored.includes(code.slice(5)), 'raw credential must not be in the database');
  // Two fetches of the same ticket show the same QR (it is static per ticket).
  assert.equal((await s.api('GET', `/tickets/${tickets[0].id}`, { token: fan.token })).body.ticket.qr, codes[0]);
});

test('a valid QR checks in once; the same QR is then rejected as already used', async () => {
  const ev = await s.createEvent(org);
  const { tickets } = await bookTickets(ev);

  const first = await scan(ev, tickets[0].qr);
  assert.equal(first.status, 200);
  assert.equal(first.body.result, 'success');
  assert.equal(first.body.ticket.attendeeName, 'Sara Fan');
  assert.equal(first.body.ticket.ticketType, 'General');
  assert.equal(first.body.ticket.reference, tickets[0].reference);
  assert.deepEqual(first.body.stats, { checkedIn: 1, total: 2 });

  const second = await scan(ev, tickets[0].qr);
  assert.equal(second.status, 409);
  assert.equal(second.body.result, 'already_used');
  assert.equal(second.body.ticket.checkedInAt, first.body.ticket.checkedInAt);
  assert.deepEqual(second.body.stats, { checkedIn: 1, total: 2 });

  const mine = (await s.api('GET', `/tickets/${tickets[0].id}`, { token: fan.token })).body.ticket;
  assert.equal(mine.status, 'used');
});

test('manual reference lookup works and tolerates formatting', async () => {
  const ev = await s.createEvent(org);
  const { tickets } = await bookTickets(ev, { General: 1 });
  const typed = tickets[0].reference.toLowerCase().replace(/-/g, ' ');
  const res = await scan(ev, typed);
  assert.equal(res.status, 200);
  assert.equal((await scan(ev, tickets[0].reference)).body.result, 'already_used');
});

test('invalid, forged and cancelled credentials are refused without revealing attendee data', async () => {
  const ev = await s.createEvent(org);
  const { booking, tickets } = await bookTickets(ev);

  for (const code of ['hello', 'TSR1.forged-token-forged-token-forged-token-xx', forge(tickets[0].qr), 'TS-0000-0000']) {
    const res = await scan(ev, code);
    assert.equal(res.status, 404, code);
    assert.equal(res.body.result, 'invalid');
    assert.equal(res.body.ticket, undefined);
  }

  assert.equal((await s.api('POST', `/bookings/${booking.id}/cancel`, { token: fan.token })).status, 200);
  const cancelled = await scan(ev, tickets[1].qr);
  assert.equal(cancelled.status, 409);
  assert.equal(cancelled.body.result, 'cancelled');
  assert.equal((await s.api('GET', `/tickets/${tickets[1].id}`, { token: fan.token })).body.ticket.qr, null);
  assert.equal((await s.db.collection('tickets').findOne({ _id: tickets[1].id })).status, 'cancelled');
});

test('tickets only work at their own event and only for its organizer', async () => {
  const ev = await s.createEvent(org, { title: 'Main Stage' });
  const sameOrgOther = await s.createEvent(org, { title: 'Side Stage' });
  const stranger = await s.signup('organizer', 'Stranger Org');
  const strangersEvent = await s.createEvent(stranger);
  const { tickets } = await bookTickets(ev, { General: 1 });

  const wrongEvent = await scan(sameOrgOther, tickets[0].qr);
  assert.equal(wrongEvent.status, 409);
  assert.equal(wrongEvent.body.result, 'wrong_event');
  assert.match(wrongEvent.body.message, /Main Stage/);

  const elsewhere = await scan(strangersEvent, tickets[0].qr, stranger.token);
  assert.equal(elsewhere.status, 404);
  assert.equal(elsewhere.body.result, 'invalid');
  assert.equal(elsewhere.body.ticket, undefined);

  assert.equal((await scan(ev, tickets[0].qr, stranger.token)).status, 404);
  assert.equal((await scan(ev, tickets[0].qr, fan.token)).status, 403);
  assert.equal((await s.db.collection('tickets').findOne({ reference: tickets[0].reference })).status, 'valid');
});

test('20 simultaneous scans of one QR produce exactly one successful check-in', async () => {
  const ev = await s.createEvent(org);
  const { tickets } = await bookTickets(ev, { General: 1 });
  const results = await Promise.all(Array.from({ length: 20 }, () => scan(ev, tickets[0].qr)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.ok(results.filter((r) => r.status !== 200).every((r) => r.body.result === 'already_used'));
});

test('scanners on separate database connections cannot double-admit', async () => {
  const ev = await s.createEvent(org);
  const { tickets } = await bookTickets(ev, { General: 1 });
  const results = await raceWorkers(4, { op: 'checkin', target: s.target, organizerId: org.user.id, eventId: ev.id, code: tickets[0].qr, attempts: 5 });
  assert.equal(results.reduce((sum, r) => sum + r.ok, 0), 1);
  assert.equal(results.reduce((sum, r) => sum + r.rejected, 0), 19);
});

test('cancelled events refuse check-in', async () => {
  const ev = await s.createEvent(org);
  const { tickets } = await bookTickets(ev, { General: 1 });
  await s.api('POST', `/organizer/events/${ev.id}/cancel`, { token: org.token, body: { reason: 'Storm warning' } });
  const res = await scan(ev, tickets[0].qr);
  assert.equal(res.status, 409);
  assert.equal(res.body.result, 'event_cancelled');
});
