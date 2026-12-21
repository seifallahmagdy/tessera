// Organizer dashboard, attendee list and data privacy.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers.js';

let s;
let org;
let fan;
let other;
let ev;
let second;
before(async () => {
  s = await startServer();
  org = await s.signup('organizer', 'Dash Org');
  fan = await s.signup('attendee', 'Zara Fan');
  other = await s.signup('attendee', 'adam Other');
  ev = await s.createEvent(org, { title: 'Main Night' }); // General 100.00 x5, VIP 500.00 x2
  second = await s.createEvent(org, { title: 'Second Night', startsAt: s.future(14) });

  const a = (await s.book(fan, ev, { General: 2, VIP: 1 })).body.booking;
  await s.book(fan, second, { General: 1 });
  const cancelled = (await s.book(other, ev, { General: 1 })).body.booking;
  await s.api('POST', `/bookings/${cancelled.id}/cancel`, { token: other.token });
  await s.book(other, ev, { VIP: 1 });
  await s.api('POST', `/organizer/events/${ev.id}/check-in`, { token: org.token, body: { code: a.tickets[0].reference } });
});
after(() => s.close());

test('the dashboard adds up real bookings, check-ins, revenue and stock', async () => {
  const res = await s.api('GET', '/organizer/dashboard', { token: org.token });
  assert.equal(res.status, 200);
  const { totals, upcoming, recentBookings } = res.body;
  assert.deepEqual(totals, {
    events: 2,
    upcomingEvents: 2,
    bookings: 3, // the cancelled booking does not count
    ticketsSold: 5,
    checkedIn: 1,
    revenueCents: 2 * 10000 + 50000 + 10000 + 50000,
    remaining: 7 + 7 - 5,
  });
  assert.deepEqual(upcoming.map((e) => [e.title, e.sold, e.checkedIn, e.capacity, e.activeBookings]), [
    ['Main Night', 4, 1, 7, 2],
    ['Second Night', 1, 0, 7, 1],
  ]);
  assert.equal(recentBookings.length, 4);
  assert.deepEqual(Object.keys(recentBookings[0]).sort(), ['attendeeName', 'createdAt', 'eventId', 'eventTitle', 'id', 'reference', 'status', 'tickets', 'totalCents']);
  assert.deepEqual(recentBookings.map((b) => b.status), ['confirmed', 'cancelled', 'confirmed', 'confirmed']);

  const stranger = await s.signup('organizer');
  const empty = (await s.api('GET', '/organizer/dashboard', { token: stranger.token })).body;
  assert.deepEqual(empty.totals, { events: 0, upcomingEvents: 0, bookings: 0, ticketsSold: 0, checkedIn: 0, revenueCents: 0, remaining: 0 });
  assert.deepEqual([empty.upcoming, empty.recentBookings], [[], []]);
});

test('the attendee list shows every ticket and booking of the event, sorted by name', async () => {
  const res = await s.api('GET', `/organizer/events/${ev.id}/attendees`, { token: org.token });
  assert.equal(res.status, 200);
  const { tickets, bookings } = res.body;
  // Names sort case-insensitively: "adam Other" before "Zara Fan".
  assert.deepEqual(tickets.map((t) => [t.attendeeName, t.ticketType, t.status]), [
    ['adam Other', 'General', 'cancelled'],
    ['adam Other', 'VIP', 'valid'],
    ['Zara Fan', 'General', 'used'],
    ['Zara Fan', 'General', 'valid'],
    ['Zara Fan', 'VIP', 'valid'],
  ]);
  assert.equal(tickets[0].attendeeEmail, other.user.email);
  assert.deepEqual(bookings.map((b) => [b.attendeeName, b.tickets, b.checkedIn, b.status]), [
    ['adam Other', 1, 0, 'confirmed'],
    ['adam Other', 1, 0, 'cancelled'],
    ['Zara Fan', 3, 1, 'confirmed'],
  ]);
  const detail = (await s.api('GET', `/organizer/events/${ev.id}`, { token: org.token })).body.event;
  assert.deepEqual(detail.ticketTypes.map((t) => [t.name, t.sold, t.issued, t.checkedIn, t.remaining]), [
    ['General', 2, 3, 1, 3],
    ['VIP', 2, 2, 0, 0],
  ]);
});

test('responses never expose QR secrets, password hashes or other organizers\' attendees', async () => {
  const secrets = (await s.db.collection('tickets').find().toArray()).flatMap((t) => [t.tokenHash, t.tokenNonce]);
  const hashes = (await s.db.collection('users').find().toArray()).map((u) => u.passwordHash);
  const responses = [
    await s.api('GET', `/organizer/events/${ev.id}/attendees`, { token: org.token }),
    await s.api('GET', '/organizer/dashboard', { token: org.token }),
    await s.api('GET', '/bookings', { token: fan.token }),
    await s.api('GET', `/events/${ev.id}`, { token: fan.token }),
  ];
  for (const res of responses) {
    const text = JSON.stringify(res.body);
    for (const secret of [...secrets, ...hashes]) assert.ok(!text.includes(secret));
    assert.doesNotMatch(text, /tokenHash|tokenNonce|passwordHash|"_id"/);
  }
  const bookings = responses[2].body.bookings;
  assert.ok(bookings.every((b) => b.tickets.every((t) => t.qr === undefined)), 'QR codes only come from the single-ticket endpoint');

  const intruder = await s.signup('organizer');
  assert.equal((await s.api('GET', `/organizer/events/${ev.id}/attendees`, { token: intruder.token })).status, 404);
  assert.equal((await s.api('GET', `/organizer/events/${ev.id}/attendees`, { token: fan.token })).status, 403);
  assert.equal((await s.api('GET', `/organizer/events/${ev.id}/attendees`)).status, 401);
});
