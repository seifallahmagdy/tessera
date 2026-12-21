import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { raceWorkers, startServer } from './helpers.js';

let s;
let org;
before(async () => {
  s = await startServer();
  org = await s.signup('organizer');
});
after(() => s.close());

const sold = async (typeId) => (await s.db.collection('ticket_types').findOne({ _id: typeId })).sold;
const liveTickets = (typeId) => s.db.collection('tickets').countDocuments({ ticketTypeId: typeId, status: { $in: ['valid', 'used'] } });

test('a booking issues one ticket per seat, priced by the server', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  const res = await s.api('POST', '/bookings', {
    token: fan.token,
    body: { eventId: ev.id, items: [{ ticketTypeId: ev.types.General, quantity: 2, priceCents: 1 }, { ticketTypeId: ev.types.VIP, quantity: 1 }] },
  });
  assert.equal(res.status, 201);
  const { booking } = res.body;
  assert.equal(booking.status, 'confirmed');
  assert.equal(booking.totalCents, 2 * 10000 + 50000);
  assert.equal(booking.tickets.length, 3);
  assert.equal(new Set(booking.tickets.map((t) => t.reference)).size, 3);
  assert.ok(booking.tickets.every((t) => /^TS-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(t.reference) && t.status === 'valid'));
  assert.equal(await sold(ev.types.General), 2);
  assert.equal(await sold(ev.types.VIP), 1);
});

test('invalid booking requests are rejected without side effects', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  const other = await s.createEvent(org);
  const attempt = (items, eventId = ev.id) => s.api('POST', '/bookings', { token: fan.token, body: { eventId, items } });

  assert.equal((await attempt([])).status, 400);
  assert.equal((await attempt([{ ticketTypeId: ev.types.General, quantity: 0 }])).status, 400);
  assert.equal((await attempt([{ ticketTypeId: ev.types.General, quantity: -2 }])).status, 400);
  assert.equal((await attempt([{ ticketTypeId: ev.types.General, quantity: 1.5 }])).status, 400);
  assert.equal((await attempt([{ ticketTypeId: ev.types.General, quantity: 11 }])).status, 400);
  assert.equal((await attempt([{ ticketTypeId: other.types.General, quantity: 1 }])).status, 400);
  assert.equal((await attempt([{ ticketTypeId: ev.types.General, quantity: 1 }], 999999)).status, 404);
  assert.equal(await sold(ev.types.General), 0);
  assert.equal(await sold(other.types.General), 0);
});

test('sold-out ticket types are refused, and a partly impossible order changes nothing', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  assert.equal((await s.book(fan, ev, { General: 5 })).status, 201);
  const soldOut = await s.book(fan, ev, { General: 1 });
  assert.equal(soldOut.status, 409);
  assert.equal(soldOut.body.code, 'insufficient_inventory');
  assert.equal(soldOut.body.remaining, 0);

  const mixed = await s.book(fan, ev, { VIP: 1, General: 1 });
  assert.equal(mixed.status, 409);
  assert.equal(await sold(ev.types.VIP), 0, 'VIP reservation must be rolled back');
  assert.equal((await s.api('GET', `/events/${ev.id}`)).body.event.ticketTypes.find((t) => t.name === 'General').remaining, 0);
});

test('retrying with the same Idempotency-Key does not book twice', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  const headers = { 'idempotency-key': 'checkout-abc-123' };
  const first = await s.book(fan, ev, { General: 2 }, headers);
  const retry = await s.book(fan, ev, { General: 2 }, headers);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.booking.id, first.body.booking.id);
  assert.equal(await sold(ev.types.General), 2);
});

test('40 simultaneous HTTP requests for the last 5 tickets sell exactly 5', async () => {
  const ev = await s.createEvent(org);
  const fans = await Promise.all(Array.from({ length: 8 }, () => s.signup('attendee')));
  const responses = await Promise.all(Array.from({ length: 40 }, (_, i) => s.book(fans[i % fans.length], ev, { General: 1 })));
  const statuses = responses.map((r) => r.status);
  assert.equal(statuses.filter((x) => x === 201).length, 5);
  assert.equal(statuses.filter((x) => x === 409).length, 35);
  assert.equal(await sold(ev.types.General), 5);
  assert.equal(await liveTickets(ev.types.General), 5);
});

test('6 threads with separate database connections cannot oversell 25 seats', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org, { ticketTypes: [{ name: 'General', priceCents: 1000, quantity: 25 }] });
  const results = await raceWorkers(6, { op: 'book', target: s.target, userId: fan.user.id, eventId: ev.id, typeId: ev.types.General, quantity: 1, attempts: 10 });
  const ok = results.reduce((sum, r) => sum + r.ok, 0);
  const rejected = results.reduce((sum, r) => sum + r.rejected, 0);
  assert.equal(ok, 25);
  assert.equal(rejected, 35);
  assert.equal(await sold(ev.types.General), 25);
  assert.equal(await liveTickets(ev.types.General), 25);
});

test('cancelling restores inventory exactly once', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  const { booking } = (await s.book(fan, ev, { General: 3, VIP: 1 })).body;
  assert.equal(await sold(ev.types.General), 3);

  const cancels = await Promise.all([1, 2, 3].map(() => s.api('POST', `/bookings/${booking.id}/cancel`, { token: fan.token })));
  assert.deepEqual(cancels.map((r) => r.status).sort(), [200, 409, 409]);
  const cancelled = cancels.find((r) => r.status === 200).body.booking;
  assert.equal(cancelled.status, 'cancelled');
  assert.ok(cancelled.tickets.every((t) => t.status === 'cancelled'));
  assert.equal(await sold(ev.types.General), 0);
  assert.equal(await sold(ev.types.VIP), 0);

  // Freed seats can be sold again.
  assert.equal((await s.book(fan, ev, { General: 5 })).status, 201);
});

test("attendees cannot see or cancel other people's bookings or tickets", async () => {
  const owner = await s.signup('attendee');
  const snoop = await s.signup('attendee');
  const ev = await s.createEvent(org);
  const { booking } = (await s.book(owner, ev, { General: 1 })).body;
  assert.equal((await s.api('GET', `/bookings/${booking.id}`, { token: snoop.token })).status, 404);
  assert.equal((await s.api('POST', `/bookings/${booking.id}/cancel`, { token: snoop.token })).status, 404);
  assert.equal((await s.api('GET', `/tickets/${booking.tickets[0].id}`, { token: snoop.token })).status, 404);
  assert.equal((await s.api('GET', '/bookings', { token: snoop.token })).body.bookings.length, 0);
  assert.equal((await s.api('GET', `/tickets/${booking.tickets[0].id}`, { token: owner.token })).status, 200);
});

test('bookings close when the event starts, and used tickets block cancellation', async () => {
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  const { booking } = (await s.book(fan, ev, { General: 2 })).body;
  const checked = await s.api('POST', `/organizer/events/${ev.id}/check-in`, { token: org.token, body: { code: booking.tickets[0].reference } });
  assert.equal(checked.status, 200);
  assert.equal((await s.api('POST', `/bookings/${booking.id}/cancel`, { token: fan.token })).status, 409);

  await s.db.collection('events').updateOne({ _id: ev.id }, { $set: { startsAt: new Date(Date.now() - 60e3) } });
  assert.equal((await s.book(fan, ev, { General: 1 })).status, 409);
});
