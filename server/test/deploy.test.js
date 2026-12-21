// The deployed configuration: CORS for the Cloudflare Pages sites, the health check, images in R2
// (with a fake R2, so nothing leaves this computer), the production settings checks and the image migration.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { checkProductionConfig, corsOrigins, r2Config } from '../src/config.js';
import { migrateUploads } from '../src/migrate-uploads.js';
import { checkTicketSecret } from '../src/services/tickets.js';
import { r2Storage } from '../src/storage.js';
import { startServer } from './helpers.js';

const ATTENDEE = 'https://tessera-attendee.pages.dev';
const ORGANIZER = 'https://tessera-organizer.pages.dev';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const R2 = { accountId: 'acct0123', bucket: 'tessera-uploads-test', accessKeyId: 'TESTKEYID', secretAccessKey: 'test-only-r2-secret' };

// Stands in for R2's S3 API: keeps objects in memory and records every signed request.
function fakeR2({ status } = {}) {
  const objects = new Map();
  const requests = [];
  async function fetchFn(req) {
    requests.push({ method: req.method, url: req.url, headers: Object.fromEntries(req.headers) });
    if (status) return new Response(null, { status });
    const key = new URL(req.url).pathname;
    if (req.method === 'PUT') {
      objects.set(key, Buffer.from(await req.arrayBuffer()));
      return new Response(null, { status: 200 });
    }
    if (!objects.has(key)) return new Response(null, { status: 404 });
    return new Response(req.method === 'HEAD' ? null : objects.get(key), { status: 200 });
  }
  return { objects, requests, fetchFn };
}

let s;
let r2;
before(async () => {
  r2 = fakeR2();
  s = await startServer({ storage: r2Storage(R2, r2.fetchFn), corsOrigins: [ATTENDEE, ORGANIZER] });
});
after(() => s.close());

test('the health check answers without signing in', async () => {
  const res = await fetch(`${s.origin}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('CORS: only the two front-end sites may call the API, with the Authorization header', async () => {
  const preflight = (origin, path = '/api/bookings') =>
    fetch(s.origin + path, {
      method: 'OPTIONS',
      headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization, content-type, idempotency-key' },
    });
  for (const origin of [ATTENDEE, ORGANIZER]) {
    const res = await preflight(origin);
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    assert.match(res.headers.get('access-control-allow-methods'), /\bPOST\b.*\bPUT\b.*\bPATCH\b/);
    assert.match(res.headers.get('access-control-allow-headers'), /Authorization.*Content-Type.*Idempotency-Key/);
    assert.match(res.headers.get('vary'), /Origin/);
    assert.equal(res.headers.get('access-control-allow-credentials'), null); // bearer tokens, no cookies
  }
  for (const origin of ['https://evil.example', `${ATTENDEE}.evil.example`, 'null', 'http://localhost:5173']) {
    const res = await preflight(origin);
    assert.equal(res.headers.get('access-control-allow-origin'), null, origin);
  }

  // A signed-in call from each site works and carries the CORS header.
  const attendee = await s.signup('attendee');
  const organizer = await s.signup('organizer');
  for (const [origin, token, path] of [[ATTENDEE, attendee.token, '/api/bookings'], [ORGANIZER, organizer.token, '/api/organizer/events']]) {
    const res = await fetch(s.origin + path, { headers: { origin, authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
  }
  const anonymous = await fetch(`${s.origin}/api/bookings`, { headers: { origin: ATTENDEE } });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get('access-control-allow-origin'), ATTENDEE); // so the site can read the error
});

test('images go to R2 through signed requests and are served back at /uploads/<name>', async () => {
  const org = await s.signup('organizer');
  const up = await s.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: `data:image/png;base64,${PNG.toString('base64')}` } });
  assert.equal(up.status, 201);
  const name = up.body.url.match(/^\/uploads\/([a-f0-9]+\.png)$/)?.[1];
  assert.ok(name, up.body.url);

  const put = r2.requests.find((r) => r.method === 'PUT');
  assert.equal(put.url, `https://${R2.accountId}.r2.cloudflarestorage.com/${R2.bucket}/${name}`);
  assert.match(put.headers.authorization, /^AWS4-HMAC-SHA256 Credential=TESTKEYID\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=.*, Signature=[a-f0-9]{64}$/);
  assert.equal(put.headers['content-type'], 'image/png');
  assert.ok(!JSON.stringify(r2.requests).includes(R2.secretAccessKey), 'the secret key itself is never sent');
  assert.deepEqual(r2.objects.get(`/${R2.bucket}/${name}`), PNG);
  assert.equal(existsSync(s.uploadDir), false, 'nothing is written to the local disk');

  // Served after a restart too: the API reads it from the bucket, not from memory or disk.
  const fresh = await startServer({ storage: r2Storage(R2, r2.fetchFn) });
  try {
    const img = await fetch(`${fresh.origin}/uploads/${name}`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.match(img.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  } finally {
    await fresh.close();
  }

  // Unknown or malformed names are answered locally, never forwarded to the bucket.
  const before = r2.requests.length;
  assert.equal((await fetch(`${s.origin}/uploads/${'0'.repeat(24)}.png`)).status, 404);
  assert.equal(r2.requests.length, before + 1);
  for (const path of ['/uploads/..%2f.env', '/uploads/%2e%2e%2f.ticket-secret', '/uploads/nested/x.png', '/uploads/x.svg']) {
    assert.equal((await fetch(s.origin + path)).status, 404, path);
  }
  assert.equal(r2.requests.length, before + 1);

  // The existing upload checks still run first.
  const fake = Buffer.from('not an image').toString('base64');
  assert.equal((await s.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: `data:image/png;base64,${fake}` } })).status, 400);
});

test('an R2 failure is a clear 500 and leaks nothing', async () => {
  const broken = fakeR2({ status: 403 });
  const t = await startServer({ storage: r2Storage(R2, broken.fetchFn) });
  try {
    const org = await t.signup('organizer');
    const up = await t.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: `data:image/png;base64,${PNG.toString('base64')}` } });
    assert.equal(up.status, 500);
    assert.deepEqual(up.body, { error: 'Something went wrong on our side. Please try again.' });
  } finally {
    await t.close();
  }
});

test('production refuses to start without its ticket secret, site origins and R2 settings', () => {
  const env = {
    NODE_ENV: 'production',
    TICKET_SECRET: 'test-only-secret',
    CORS_ORIGINS: `${ATTENDEE}, ${ORGANIZER}`,
    R2_ACCOUNT_ID: R2.accountId,
    R2_BUCKET: R2.bucket,
    R2_ACCESS_KEY_ID: R2.accessKeyId,
    R2_SECRET_ACCESS_KEY: R2.secretAccessKey,
  };
  assert.doesNotThrow(() => checkProductionConfig(env));
  assert.deepEqual(corsOrigins(env), [ATTENDEE, ORGANIZER]); // no localhost in production
  assert.deepEqual(r2Config(env), R2);
  assert.throws(() => checkProductionConfig({ ...env, TICKET_SECRET: '' }), /TICKET_SECRET must be set/);
  assert.throws(() => checkProductionConfig({ ...env, CORS_ORIGINS: '' }), /CORS_ORIGINS must list/);
  assert.throws(() => checkProductionConfig({ ...env, R2_BUCKET: undefined }), (err) => /R2 is only partly configured: also set R2_BUCKET$/.test(err.message) && !err.message.includes(R2.secretAccessKey));
  const noR2 = { ...env, R2_ACCOUNT_ID: '', R2_BUCKET: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '' };
  assert.throws(() => checkProductionConfig(noR2), /must be set when NODE_ENV=production: uploaded images are kept in Cloudflare R2/);

  for (const bad of ['*', 'https://*.pages.dev', `${ATTENDEE}/`, `${ATTENDEE}/login`, 'tessera-attendee.pages.dev', 'http://tessera-attendee.pages.dev']) {
    assert.throws(() => corsOrigins({ ...env, CORS_ORIGINS: bad }), /must be an exact https origin/, bad);
  }
  // Development keeps the Vite dev servers and needs nothing else.
  assert.deepEqual(corsOrigins({ NODE_ENV: 'development' }), ['http://localhost:5173', 'http://localhost:5174']);
  assert.equal(r2Config({}), null);
});

test('the startup ticket-secret check passes for issued tickets and catches a different secret', async () => {
  const t = await startServer();
  try {
    assert.deepEqual(await checkTicketSecret(t.db), { checked: 0, matched: 0 });
    const org = await t.signup('organizer');
    const fan = await t.signup('attendee');
    const event = await t.createEvent(org);
    assert.equal((await t.book(fan, event, { General: 3 })).status, 201);
    assert.deepEqual(await checkTicketSecret(t.db), { checked: 3, matched: 3 });
    // A ticket whose stored hash came from another secret no longer verifies.
    await t.db.collection('tickets').updateOne({}, { $set: { tokenHash: 'f'.repeat(64) } });
    assert.deepEqual(await checkTicketSecret(t.db), { checked: 3, matched: 2 });
  } finally {
    await t.close();
  }
});

test('the image migration is a dry run unless asked, skips copies already made and never touches the originals', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tessera-migrate-'));
  const files = { 'aaaa1111.png': PNG, 'bbbb2222.png': Buffer.from('text pretending to be a png'), 'notes.txt': Buffer.from('hello') };
  for (const [name, buf] of Object.entries(files)) writeFileSync(join(dir, name), buf);
  const fake = fakeR2();
  const storage = r2Storage(R2, fake.fetchFn);
  const quiet = () => {};

  const dry = await migrateUploads({ dir, storage, apply: false, log: quiet });
  assert.deepEqual(dry, { copied: [], toCopy: ['aaaa1111.png'], alreadyThere: [], invalid: ['bbbb2222.png', 'notes.txt'] });
  assert.equal(fake.requests.filter((r) => r.method === 'PUT').length, 0);
  assert.deepEqual((await migrateUploads({ dir, storage: null, apply: false, log: quiet })).toCopy, ['aaaa1111.png']); // no R2 settings yet

  assert.deepEqual((await migrateUploads({ dir, storage, apply: true, log: quiet })).copied, ['aaaa1111.png']);
  assert.deepEqual(fake.objects.get(`/${R2.bucket}/aaaa1111.png`), PNG);
  assert.deepEqual((await migrateUploads({ dir, storage, apply: true, log: quiet })).alreadyThere, ['aaaa1111.png']);
  assert.equal(fake.requests.filter((r) => r.method === 'PUT').length, 1);
  for (const [name, buf] of Object.entries(files)) assert.deepEqual(readFileSync(join(dir, name)), buf, name);
});
