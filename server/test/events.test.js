import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { startServer } from './helpers.js';

let s;
before(async () => (s = await startServer()));
after(() => s.close());

test('only organizers can create events', async () => {
  const attendee = await s.signup('attendee');
  const res = await s.api('POST', '/organizer/events', { token: attendee.token, body: {} });
  assert.equal(res.status, 403);
});

test('event creation validates every field', async () => {
  const org = await s.signup('organizer');
  const valid = {
    title: 'Valid',
    description: 'Long enough description for the validator to accept.',
    category: 'tech',
    startsAt: s.future(),
    venue: 'Somewhere',
    imageUrl: '/uploads/abc123.png',
    ticketTypes: [{ name: 'General', priceCents: 0, quantity: 10 }],
  };
  const cases = [
    [{ title: '' }, 'title'],
    [{ description: 'short' }, 'description'],
    [{ category: 'karaoke' }, 'category'],
    [{ startsAt: new Date(Date.now() - 3600e3).toISOString() }, 'startsAt'],
    [{ startsAt: 'not a date' }, 'startsAt'],
    [{ venue: '' }, 'venue'],
    [{ imageUrl: 'javascript:alert(1)' }, 'imageUrl'],
    [{ imageUrl: '' }, 'imageUrl'],
    [{ ticketTypes: [] }, 'ticketTypes'],
    [{ ticketTypes: [{ name: 'A', priceCents: -1, quantity: 1 }] }, 'ticketTypes.0.priceCents'],
    [{ ticketTypes: [{ name: 'A', priceCents: 1.5, quantity: 1 }] }, 'ticketTypes.0.priceCents'],
    [{ ticketTypes: [{ name: 'A', priceCents: 100, quantity: 0 }] }, 'ticketTypes.0.quantity'],
    [{ ticketTypes: [{ name: 'A', priceCents: 1, quantity: 1 }, { name: 'a', priceCents: 1, quantity: 1 }] }, 'ticketTypes.1.name'],
  ];
  for (const [override, field] of cases) {
    const res = await s.api('POST', '/organizer/events', { token: org.token, body: { ...valid, ...override } });
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(override)}`);
    assert.equal(res.body.field, field);
  }
  assert.equal((await s.api('POST', '/organizer/events', { token: org.token, body: valid })).status, 201);
});

test("organizers cannot see or change another organizer's event", async () => {
  const owner = await s.signup('organizer');
  const intruder = await s.signup('organizer');
  const ev = await s.createEvent(owner);
  for (const [method, path, body] of [
    ['GET', `/organizer/events/${ev.id}`],
    ['PUT', `/organizer/events/${ev.id}`, { title: 'Hijacked' }],
    ['POST', `/organizer/events/${ev.id}/cancel`, { reason: 'Because I can' }],
    ['GET', `/organizer/events/${ev.id}/attendees`],
    ['POST', `/organizer/events/${ev.id}/check-in`, { code: 'TS-0000-0000' }],
  ]) {
    const res = await s.api(method, path, { token: intruder.token, body });
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  assert.equal((await s.api('GET', `/events/${ev.id}`)).body.event.title, 'Test Event');
});

test('editing keeps inventory consistent with sales', async () => {
  const org = await s.signup('organizer');
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  assert.equal((await s.book(fan, ev, { General: 3 })).status, 201);
  const current = (await s.api('GET', `/organizer/events/${ev.id}`, { token: org.token })).body.event;
  const body = {
    ...current,
    title: 'Renamed Event',
    ticketTypes: current.ticketTypes.map((t) => ({ id: t.id, name: t.name, priceCents: t.priceCents, quantity: t.quantity })),
  };

  const tooLow = structuredClone(body);
  tooLow.ticketTypes[0].quantity = 2;
  assert.equal((await s.api('PUT', `/organizer/events/${ev.id}`, { token: org.token, body: tooLow })).status, 409);

  const removeSold = { ...body, ticketTypes: body.ticketTypes.filter((t) => t.name !== 'General') };
  assert.equal((await s.api('PUT', `/organizer/events/${ev.id}`, { token: org.token, body: removeSold })).status, 409);

  const ok = structuredClone(body);
  ok.ticketTypes[0].quantity = 3;
  ok.ticketTypes[0].priceCents = 99999;
  ok.ticketTypes.push({ name: 'Student', priceCents: 5000, quantity: 10 });
  const saved = await s.api('PUT', `/organizer/events/${ev.id}`, { token: org.token, body: ok });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.event.title, 'Renamed Event');
  const types = (await s.api('GET', `/events/${ev.id}`)).body.event.ticketTypes;
  assert.deepEqual(types.map((t) => [t.name, t.remaining]), [['Student', 10], ['VIP', 2], ['General', 0]]);

  // Existing tickets keep the price they were bought at.
  const booking = (await s.api('GET', '/bookings', { token: fan.token })).body.bookings[0];
  assert.equal(booking.totalCents, 30000);
});

test('search and filters run against real event data', async () => {
  const org = await s.signup('organizer', 'Filter Org');
  await s.createEvent(org, { title: 'Desert Jazz Evening', category: 'music', startsAt: s.future(3) });
  await s.createEvent(org, { title: 'Robotics Meetup', category: 'tech', startsAt: s.future(20), venue: 'Smart Village' });
  const titles = async (query) => (await s.api('GET', `/events?${query}`)).body.events.map((e) => e.title);

  assert.deepEqual(await titles('q=desert%20jazz'), ['Desert Jazz Evening']);
  assert.deepEqual(await titles('q=smart%20village'), ['Robotics Meetup']);
  assert.ok((await titles('category=tech')).includes('Robotics Meetup'));
  assert.ok(!(await titles('category=tech')).includes('Desert Jazz Evening'));
  const in10Days = new Date(Date.now() + 10 * 864e5).toISOString();
  const soon = await titles(`to=${encodeURIComponent(in10Days)}`);
  assert.ok(soon.includes('Desert Jazz Evening') && !soon.includes('Robotics Meetup'));
  assert.deepEqual(await titles('q=%25'), []); // LIKE wildcards are escaped
});

test('cancelling an event cancels its bookings and invalidates tickets', async () => {
  const org = await s.signup('organizer');
  const fan = await s.signup('attendee');
  const ev = await s.createEvent(org);
  await s.book(fan, ev, { General: 2 });

  const tooShort = await s.api('POST', `/organizer/events/${ev.id}/cancel`, { token: org.token, body: { reason: '' } });
  assert.equal(tooShort.status, 400);
  const res = await s.api('POST', `/organizer/events/${ev.id}/cancel`, { token: org.token, body: { reason: 'Venue flooded' } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.bookingsCancelled, res.body.ticketsCancelled], [1, 2]);

  const booking = (await s.api('GET', '/bookings', { token: fan.token })).body.bookings[0];
  assert.equal(booking.status, 'event_cancelled');
  assert.ok(booking.tickets.every((t) => t.status === 'cancelled'));
  const sold = async () => (await s.db.collection('ticket_types').findOne({ _id: ev.types.General })).sold;
  assert.equal(await sold(), 0, 'seats of the cancelled tickets are released');
  assert.equal((await s.book(fan, ev, { General: 1 })).status, 409);
  assert.equal((await s.api('POST', `/organizer/events/${ev.id}/cancel`, { token: org.token, body: { reason: 'Again please' } })).status, 409);
  assert.equal(await sold(), 0, 'a repeated cancel changes nothing');
  assert.ok(!(await s.api('GET', '/events')).body.events.some((e) => e.id === ev.id));
});

test('image upload accepts real images only', async () => {
  const org = await s.signup('organizer');
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  const ok = await s.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: `data:image/png;base64,${png}` } });
  assert.equal(ok.status, 201);
  assert.match(ok.body.url, /^\/uploads\/[a-f0-9]+\.png$/);
  const fake = Buffer.from('<svg onload="alert(1)"></svg>').toString('base64');
  assert.equal((await s.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: `data:image/png;base64,${fake}` } })).status, 400);

  // The stored URL is served as an image; anything outside the uploads folder is not.
  const served = await fetch(s.origin + ok.body.url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  writeFileSync(join(s.uploadDir, '..', '.env'), 'MONGODB_URI=decoy-secret');
  for (const path of ['/uploads/..%2f.env', '/uploads/%2e%2e%2f.env', '/uploads/../.env', '/.env']) {
    const res = await fetch(s.origin + path);
    assert.equal(res.status, 404, path);
    assert.ok(!(await res.text()).includes('decoy-secret'), path);
  }

  const big = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(3 * 1024 * 1024)]).toString('base64');
  const tooBig = await s.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: `data:image/png;base64,${big}` } });
  assert.equal(tooBig.status, 413);
  const attendee = await s.signup('attendee');
  assert.equal((await s.api('POST', '/organizer/uploads', { token: attendee.token, body: { dataUrl: `data:image/png;base64,${png}` } })).status, 403);
});

test('ticket types can swap names in one edit', async () => {
  const org = await s.signup('organizer');
  const ev = await s.createEvent(org);
  const current = (await s.api('GET', `/organizer/events/${ev.id}`, { token: org.token })).body.event;
  const [a, b] = current.ticketTypes;
  const save = (ticketTypes) => s.api('PUT', `/organizer/events/${ev.id}`, { token: org.token, body: { ...current, ticketTypes } });
  const saved = await save([{ ...a, name: b.name }, { ...b, name: a.name }]);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const names = async () => Object.fromEntries((await s.api('GET', `/events/${ev.id}`)).body.event.ticketTypes.map((t) => [t.id, t.name]));
  assert.deepEqual(await names(), { [a.id]: b.name, [b.id]: a.name });
  assert.equal((await save([{ ...a, name: 'Same' }, { ...b, name: 'same' }])).status, 400);
  assert.deepEqual(await names(), { [a.id]: b.name, [b.id]: a.name }, 'a refused edit changes nothing');
});

test('cancelling an event while people are booking leaves no live ticket behind', async () => {
  const org = await s.signup('organizer');
  const fans = await Promise.all(Array.from({ length: 6 }, () => s.signup('attendee')));
  const ev = await s.createEvent(org, { ticketTypes: [{ name: 'General', priceCents: 1000, quantity: 100 }] });
  const cancel = async () => {
    await new Promise((r) => setTimeout(r, 60)); // let some bookings through first
    return s.api('POST', `/organizer/events/${ev.id}/cancel`, { token: org.token, body: { reason: 'Storm warning' } });
  };
  const [cancelled, ...booked] = await Promise.all([cancel(), ...Array.from({ length: 24 }, (_, i) => s.book(fans[i % 6], ev, { General: 2 }))]);
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.ok(booked.every((r) => r.status === 201 || r.status === 409), booked.map((r) => r.status).join());
  assert.equal(cancelled.body.bookingsCancelled, booked.filter((r) => r.status === 201).length, 'every booking that got in was cancelled');
  assert.equal(await s.db.collection('booking').countDocuments({ eventId: ev.id, status: 'confirmed' }), 0);
  assert.equal(await s.db.collection('tickets').countDocuments({ eventId: ev.id, status: { $ne: 'cancelled' } }), 0);
  assert.equal((await s.db.collection('ticket_types').findOne({ _id: ev.types.General })).sold, 0);
});

test('malformed and out-of-folder addresses get a plain 4xx answer', async () => {
  for (const [path, status] of [['/api/events/%E0%A4%A', 400], ['/uploads/%E0%A4%A', 400], ['/uploads/..%2f..%2f.env', 404], ['/uploads/..%5c.ticket-secret', 404]]) {
    const res = await fetch(s.origin + path);
    assert.equal(res.status, status, path);
    assert.deepEqual(Object.keys(await res.json()), ['error']);
  }
});
