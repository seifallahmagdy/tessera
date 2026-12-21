import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { safeNext } from '@tessera/shared/safeNext.js';
import { sha256 } from '../src/auth.js';
import { startServer } from './helpers.js';

let s;
before(async () => (s = await startServer()));
after(() => s.close());

test('register, read profile, log out', async () => {
  const reg = await s.api('POST', '/auth/register', { body: { role: 'attendee', name: 'Amira', email: 'Amira@Example.com', password: 'password123' } });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.email, 'amira@example.com');
  assert.equal(reg.body.user.role, 'attendee');
  assert.equal(reg.body.user.passwordHash, undefined);

  const me = await s.api('GET', '/auth/me', { token: reg.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.name, 'Amira');

  assert.equal((await s.api('POST', '/auth/logout', { token: reg.body.token })).status, 204);
  assert.equal((await s.api('GET', '/auth/me', { token: reg.body.token })).status, 401);
});

test('login checks the password and the account type', async () => {
  await s.api('POST', '/auth/register', { body: { role: 'organizer', name: 'Org', email: 'org@example.com', password: 'password123' } });
  const wrong = await s.api('POST', '/auth/login', { body: { role: 'organizer', email: 'org@example.com', password: 'nope-nope' } });
  assert.equal(wrong.status, 401);
  const otherRole = await s.api('POST', '/auth/login', { body: { role: 'attendee', email: 'org@example.com', password: 'password123' } });
  assert.equal(otherRole.status, 401);
  const ok = await s.api('POST', '/auth/login', { body: { role: 'organizer', email: 'ORG@example.com', password: 'password123' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token.length >= 40);
});

test('registration validates input and rejects duplicate emails', async () => {
  const body = { role: 'attendee', name: 'Dup', email: 'dup@example.com', password: 'password123' };
  assert.equal((await s.api('POST', '/auth/register', { body })).status, 201);
  const dup = await s.api('POST', '/auth/register', { body });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.field, 'email');
  // Same email may hold one account per role.
  assert.equal((await s.api('POST', '/auth/register', { body: { ...body, role: 'organizer' } })).status, 201);

  const short = await s.api('POST', '/auth/register', { body: { ...body, email: 'x@example.com', password: 'short' } });
  assert.equal(short.status, 400);
  assert.equal(short.body.field, 'password');
  const badEmail = await s.api('POST', '/auth/register', { body: { ...body, email: 'not-an-email' } });
  assert.equal(badEmail.body.field, 'email');
  const badRole = await s.api('POST', '/auth/register', { body: { ...body, email: 'y@example.com', role: 'admin' } });
  assert.equal(badRole.status, 400);
});

test('protected endpoints require the right role', async () => {
  const attendee = await s.signup('attendee');
  const organizer = await s.signup('organizer');
  assert.equal((await s.api('GET', '/bookings')).status, 401);
  assert.equal((await s.api('GET', '/bookings', { token: 'made-up-token' })).status, 401);
  assert.equal((await s.api('GET', '/organizer/dashboard', { token: attendee.token })).status, 403);
  assert.equal((await s.api('GET', '/bookings', { token: organizer.token })).status, 403);
  assert.equal((await s.api('GET', '/organizer/dashboard', { token: organizer.token })).status, 200);
});

test('passwords and session tokens are stored only as hashes', async () => {
  const reg = await s.api('POST', '/auth/register', { body: { role: 'organizer', name: 'Hash Check', email: 'hash@example.com', password: 'correct-horse-9' } });
  assert.equal(reg.status, 201);
  const user = await s.db.collection('users').findOne({ _id: reg.body.user.id });
  assert.match(user.passwordHash, /^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.ok(!user.passwordHash.includes('correct-horse-9'));
  const sessions = await s.db.collection('sessions').find({ userId: user._id }).toArray();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0]._id, sha256(reg.body.token), 'only the SHA-256 of the token is stored');
  assert.ok(!JSON.stringify(sessions).includes(reg.body.token));
  const days = (sessions[0].expiresAt - Date.now()) / 864e5;
  assert.ok(days > 29.9 && days <= 30, 'sessions last 30 days');
  for (const res of [reg, await s.api('GET', '/auth/me', { token: reg.body.token })]) assert.equal(res.body.user.passwordHash, undefined);
});

test('expired sessions are refused even before MongoDB removes them', async () => {
  const { token, user } = await s.signup('attendee');
  assert.equal((await s.api('GET', '/auth/me', { token })).status, 200);
  await s.db.collection('sessions').updateOne({ _id: sha256(token) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await s.api('GET', '/auth/me', { token })).status, 401);
  assert.equal((await s.api('GET', '/bookings', { token })).status, 401);
  assert.ok(await s.db.collection('users').findOne({ _id: user.id }), 'the account itself is untouched');
});

test('profile editing changes the name only', async () => {
  const { token, user } = await s.signup('attendee', 'Old Name');
  const res = await s.api('PATCH', '/auth/me', { token, body: { name: '  New Name  ', email: 'evil@example.com', role: 'organizer', id: 999 } });
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.user.name, res.body.user.email, res.body.user.role, res.body.user.id], ['New Name', user.email, 'attendee', user.id]);
  assert.equal((await s.api('GET', '/auth/me', { token })).body.user.name, 'New Name');
  assert.equal((await s.api('PATCH', '/auth/me', { token, body: { name: 'x' } })).status, 400);
  assert.equal((await s.api('PATCH', '/auth/me', { body: { name: 'Nobody' } })).status, 401);
});

test('repeated failed logins are throttled', async () => {
  await s.api('POST', '/auth/register', { body: { role: 'attendee', name: 'T', email: 'throttle@example.com', password: 'password123' } });
  const attempt = (password) => s.api('POST', '/auth/login', { body: { role: 'attendee', email: 'throttle@example.com', password } });
  for (let i = 0; i < 8; i++) assert.equal((await attempt('wrong-password')).status, 401);
  assert.equal((await attempt('password123')).status, 429);
});

test('parallel password guesses cannot slip past the throttle', async () => {
  const { user } = await s.signup('attendee');
  const guess = (password) => s.api('POST', '/auth/login', { body: { role: 'attendee', email: user.email, password } });
  const statuses = (await Promise.all(Array.from({ length: 30 }, () => guess('wrong-password')))).map((r) => r.status);
  assert.equal(statuses.filter((x) => x === 401).length, 8);
  assert.equal(statuses.filter((x) => x === 429).length, 22);

  // A correct password clears the count, so normal use is never locked out.
  const other = await s.signup('attendee');
  for (let i = 0; i < 12; i++) {
    assert.equal((await s.api('POST', '/auth/login', { body: { role: 'attendee', email: other.user.email, password: 'password123' } })).status, 200);
  }
});

test('after signing in, only paths inside the app are followed', () => {
  for (const ok of ['/', '/events/1', '/events/1/checkout?items=2x1,3x2', '/tickets#top']) assert.equal(safeNext(ok), ok);
  for (const bad of [null, undefined, '', 'events', 'https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', '/.//evil.example', 'javascript:alert(1)']) {
    assert.equal(safeNext(bad), '/', String(bad));
  }
});
