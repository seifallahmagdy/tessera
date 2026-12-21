import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startServer } from './helpers.js';

let s;
let org;
let fan;
before(async () => {
  s = await startServer();
  org = await s.signup('organizer');
  fan = await s.signup('attendee');
});
after(() => s.close());

async function attend(attendee, ev) {
  const { booking } = (await s.book(attendee, ev, { General: 1 })).body;
  const res = await s.api('POST', `/organizer/events/${ev.id}/check-in`, { token: org.token, body: { code: booking.tickets[0].reference } });
  assert.equal(res.status, 200);
}

test('only attendees who checked in can rate, with 1-5 stars, once per event', async () => {
  const ev = await s.createEvent(org);
  const rate = (stars, who = fan) => s.api('PUT', `/events/${ev.id}/rating`, { token: who.token, body: { stars } });

  assert.equal((await rate(5)).status, 403);
  await s.book(fan, ev, { General: 1 });
  assert.equal((await rate(5)).status, 403, 'booking alone is not attending');
  await attend(fan, ev);

  assert.equal((await rate(0)).status, 400);
  assert.equal((await rate(6)).status, 400);
  assert.equal((await rate(4.5)).status, 400);
  const ok = await rate(4);
  assert.equal(ok.status, 200);
  assert.deepEqual([ok.body.avgRating, ok.body.ratingCount], [4, 1]);
  const changed = await rate(2);
  assert.deepEqual([changed.body.myRating, changed.body.ratingCount], [2, 1]);
  assert.equal((await s.api('PUT', `/events/${ev.id}/rating`, { token: org.token, body: { stars: 5 } })).status, 403);

  const detail = await s.api('GET', `/events/${ev.id}`, { token: fan.token });
  assert.equal(detail.body.event.viewer.attended, true);
  assert.equal(detail.body.event.viewer.myRating, 2);
  assert.deepEqual([detail.body.event.avgRating, detail.body.event.ratingCount], [2, 1]);

  // Ratings and comments share the reviews collection, but a rating is never a comment.
  assert.deepEqual((await s.api('GET', `/events/${ev.id}/comments`)).body.comments, []);
  assert.equal((await s.api('GET', `/events/${ev.id}/summary`, { token: fan.token })).body.commentCount, 0);
  assert.equal(await s.db.collection('reviews').countDocuments({ eventId: ev.id, kind: 'rating' }), 1, 'updating a rating does not add a second one');
});

test('comments are validated, stored and listed newest first', async () => {
  const ev = await s.createEvent(org);
  const post = (body, who = fan) => s.api('POST', `/events/${ev.id}/comments`, { token: who.token, body: { body } });
  assert.equal((await post('')).status, 400);
  assert.equal((await post('x'.repeat(1001))).status, 400);
  assert.equal((await s.api('POST', `/events/${ev.id}/comments`, { body: { body: 'anonymous' } })).status, 401);
  assert.equal((await post('First!')).status, 201);
  assert.equal((await post('First!')).status, 409, 'accidental double submit');
  const second = await post('Second comment');
  assert.equal(second.body.comment.mine, true);
  assert.equal(second.body.comment.attended, false);

  const list = (await s.api('GET', `/events/${ev.id}/comments`)).body.comments;
  assert.deepEqual(list.map((c) => c.body), ['Second comment', 'First!']);
  assert.equal(list[0].mine, false, 'anonymous viewers own nothing');
  assert.equal((await post('Organizers do not comment', org)).status, 403, 'only attendees can comment');
  assert.equal((await s.api('GET', `/events/${ev.id}`)).body.event.ratingCount, 0, 'comments are not ratings');
  assert.equal((await s.api('GET', '/events/999999/comments')).status, 404);
});

test('attendees can flag an organizer only after booking with them, once per event', async () => {
  const ev = await s.createEvent(org);
  const flag = (body) => s.api('POST', `/events/${ev.id}/flag-organizer`, { token: fan.token, body });
  assert.equal((await flag({ reason: 'misrepresented' })).status, 403);
  await s.book(fan, ev, { General: 1 });
  assert.equal((await flag({ reason: 'made_up' })).status, 400);
  assert.equal((await flag({ reason: 'other' })).status, 400, '"other" needs details');
  assert.equal((await flag({ reason: 'misrepresented', details: 'The venue was different.' })).status, 201);
  assert.equal((await flag({ reason: 'unsafe' })).status, 409);
  const row = await s.db.collection('flags').findOne({ reporterId: fan.user.id }, { projection: { _id: 0, reporterId: 1, targetId: 1, eventId: 1, reason: 1 } });
  assert.deepEqual({ ...row }, { reporterId: fan.user.id, targetId: org.user.id, eventId: ev.id, reason: 'misrepresented' });
  assert.equal((await s.api('GET', `/events/${ev.id}`)).body.event.organizerReports, 1);
});

test('organizers can flag attendees of their own events only', async () => {
  const ev = await s.createEvent(org);
  const bystander = await s.signup('attendee');
  const otherOrg = await s.signup('organizer');
  await s.book(fan, ev, { General: 1 });
  const flag = (attendeeId, token = org.token) =>
    s.api('POST', `/organizer/events/${ev.id}/flags`, { token, body: { attendeeId, reason: 'no_show' } });

  assert.equal((await flag(bystander.user.id)).status, 404);
  assert.equal((await flag(fan.user.id, otherOrg.token)).status, 404);
  assert.equal((await flag(fan.user.id)).status, 201);
  assert.equal((await flag(fan.user.id)).status, 409);
  const roster = (await s.api('GET', `/organizer/events/${ev.id}/attendees`, { token: org.token })).body.tickets;
  assert.equal(roster[0].flaggedByMe, true);
  assert.equal(roster[0].attendeeReports >= 1, true);
});

test('simultaneous first ratings store one rating, and a double-sent comment is stored once', async () => {
  const ev = await s.createEvent(org);
  const person = await s.signup('attendee');
  await attend(person, ev);
  const many = (method, path, body) => Promise.all(Array.from({ length: 10 }, () => s.api(method, `/events/${ev.id}/${path}`, { token: person.token, body })));
  const ratings = await many('PUT', 'rating', { stars: 4 });
  assert.deepEqual([...new Set(ratings.map((r) => r.status))], [200], JSON.stringify(ratings.map((r) => r.status)));
  assert.equal(await s.db.collection('reviews').countDocuments({ eventId: ev.id, kind: 'rating' }), 1);
  const comments = await many('POST', 'comments', { body: 'Sent twice' });
  assert.deepEqual(comments.map((r) => r.status).sort(), [201, ...Array(9).fill(409)]);
  assert.equal(await s.db.collection('reviews').countDocuments({ eventId: ev.id, kind: 'comment' }), 1);
});
