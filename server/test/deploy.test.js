// The deployed configuration: CORS for the Cloudflare Pages sites, the health check, images in ImageKit
// (with a fake ImageKit API, so nothing leaves this computer), the production settings checks and the
// image migration.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { checkProductionConfig, corsOrigins, imagekitConfig } from '../src/config.js';
import { migrateUploads } from '../src/migrate-uploads.js';
import { checkTicketSecret } from '../src/services/tickets.js';
import { imagekitStorage } from '../src/storage.js';
import { startServer } from './helpers.js';

const ATTENDEE = 'https://tessera-attendee.pages.dev';
const ORGANIZER = 'https://tessera-organizer.pages.dev';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const IK = { privateKey: 'private_test-only-key', urlEndpoint: 'https://ik.imagekit.io/testid' };
const dataUrl = (buf, type = 'png') => `data:image/${type};base64,${buf.toString('base64')}`;

// Stands in for ImageKit's upload API: records every request and answers the way ImageKit does.
function fakeImageKit({ status } = {}) {
  const requests = [];
  const files = new Map();
  async function fetch(url, init) {
    const req = new Request(url, { ...init, duplex: 'half' });
    const form = await req.formData();
    const fields = Object.fromEntries([...form].filter(([, v]) => typeof v === 'string'));
    requests.push({ url: req.url, method: req.method, authorization: req.headers.get('authorization'), fields });
    if (status) return Response.json({ message: 'Your account cannot be authenticated.' }, { status });
    const filePath = `${fields.folder}/${fields.fileName}`;
    files.set(filePath, Buffer.from(await form.get('file').arrayBuffer()));
    // ImageKit's own url uses the account's default endpoint; the API builds addresses from IMAGEKIT_URL_ENDPOINT.
    return Response.json({ fileId: `fileid${files.size}`, name: fields.fileName, filePath, url: `https://ik.imagekit.io/default${filePath}`, fileType: 'image' });
  }
  return { requests, files, fetch };
}
const ikStorage = (fake) => (db) => imagekitStorage(IK, db, { fetch: fake.fetch, maxRetries: 0 });

let s;
let ik;
before(async () => {
  ik = fakeImageKit();
  s = await startServer({ storage: ikStorage(ik), corsOrigins: [ATTENDEE, ORGANIZER] });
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

test('images go to ImageKit from the server, and events keep and return the ImageKit address', async () => {
  const org = await s.signup('organizer');
  const up = await s.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: dataUrl(PNG) } });
  assert.equal(up.status, 201);
  const name = up.body.url.match(/^https:\/\/ik\.imagekit\.io\/testid\/tessera\/events\/([a-f0-9]{24}\.png)$/)?.[1];
  assert.ok(name, up.body.url);
  assert.deepEqual(Object.keys(up.body), ['url']);

  // One server-side upload, signed with the private key, to the events folder under the route's own name.
  assert.equal(ik.requests.length, 1);
  const [req] = ik.requests;
  assert.equal(req.url, 'https://upload.imagekit.io/api/v1/files/upload');
  assert.equal(req.method, 'POST');
  assert.ok(Buffer.from(req.authorization.replace(/^Basic /, ''), 'base64').toString().startsWith(`${IK.privateKey}:`));
  assert.equal(req.fields.fileName, name);
  assert.equal(req.fields.folder, '/tessera/events');
  assert.equal(req.fields.useUniqueFileName, 'false');
  assert.equal(req.fields.publicKey, undefined); // server-side uploads need only the private key
  assert.deepEqual(ik.files.get(`/tessera/events/${name}`), PNG);
  assert.equal(existsSync(s.uploadDir), false, 'nothing is written to the local disk');
  assert.ok(!JSON.stringify(up.body).includes(IK.privateKey));

  // The file id and address are kept under the file's name.
  const record = await s.db.collection('images').findOne({ _id: name });
  assert.equal(record.fileId, 'fileid1');
  assert.equal(record.url, up.body.url);

  // An event saved with the address returns it to both apps unchanged.
  const event = await s.createEvent(org, { imageUrl: up.body.url });
  assert.equal((await s.api('GET', `/events/${event.id}`)).body.event.imageUrl, up.body.url);
  assert.equal((await s.api('GET', `/organizer/events/${event.id}`, { token: org.token })).body.event.imageUrl, up.body.url);
  const listed = (await s.api('GET', '/events')).body.events.find((e) => e.id === event.id);
  assert.equal(listed.imageUrl, up.body.url);

  // An address saved before the move (/uploads/<name>) leads to the same image, after a restart too.
  const fresh = await startServer({ storage: (db) => imagekitStorage(IK, db, { fetch: ik.fetch, maxRetries: 0 }) });
  try {
    await fresh.db.collection('images').insertOne(record);
    const old = await fetch(`${fresh.origin}/uploads/${name}`, { redirect: 'manual' });
    assert.equal(old.status, 301);
    assert.equal(old.headers.get('location'), up.body.url);
  } finally {
    await fresh.close();
  }
  for (const path of [`/uploads/${'0'.repeat(24)}.png`, '/uploads/..%2f.env', '/uploads/%2e%2e%2f.ticket-secret', '/uploads/nested/x.png', '/uploads/x.svg']) {
    assert.equal((await fetch(s.origin + path, { redirect: 'manual' })).status, 404, path);
  }
  assert.equal(ik.requests.length, 1, 'serving never calls ImageKit');
});

test('ImageKit uploads keep every upload check: invalid files never leave the server', async () => {
  const org = await s.signup('organizer');
  const attendee = await s.signup('attendee');
  const before = ik.requests.length;
  const tries = [
    [org, dataUrl(Buffer.from('not an image')), 400], // bytes are not an image
    [org, dataUrl(PNG, 'gif'), 400], // type not allowed
    [org, 'https://example.com/x.png', 400], // not a data URL
    [org, dataUrl(Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)])), 413], // over 3 MB
    [attendee, dataUrl(PNG), 403], // attendees can't upload
  ];
  for (const [user, body, status] of tries) {
    assert.equal((await s.api('POST', '/organizer/uploads', { token: user.token, body: { dataUrl: body } })).status, status, `${status} ${body.slice(0, 30)}`);
  }
  assert.equal((await s.api('POST', '/organizer/uploads', { body: { dataUrl: dataUrl(PNG) } })).status, 401);
  assert.equal(ik.requests.length, before);
});

test('an ImageKit failure is a clear 500, keeps no record and leaks no key', async () => {
  const broken = fakeImageKit({ status: 401 });
  const t = await startServer({ storage: ikStorage(broken) });
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : JSON.stringify(a))).join(' '));
  try {
    const org = await t.signup('organizer');
    const up = await t.api('POST', '/organizer/uploads', { token: org.token, body: { dataUrl: dataUrl(PNG) } });
    assert.equal(up.status, 500);
    assert.deepEqual(up.body, { error: 'Something went wrong on our side. Please try again.' });
    assert.equal(broken.requests.length, 1);
    assert.equal(await t.db.collection('images').countDocuments(), 0);
    assert.match(logged.join('\n'), /Uploading [a-f0-9]{24}\.png to ImageKit failed \(HTTP 401\)/);
    assert.ok(!logged.join('\n').includes(IK.privateKey), 'the key is not logged');
  } finally {
    console.error = original;
    await t.close();
  }
});

test('production refuses to start without its ticket secret, site origins and ImageKit settings', () => {
  const env = {
    NODE_ENV: 'production',
    TICKET_SECRET: 'test-only-secret',
    CORS_ORIGINS: `${ATTENDEE}, ${ORGANIZER}`,
    IMAGEKIT_PRIVATE_KEY: IK.privateKey,
    IMAGEKIT_URL_ENDPOINT: `${IK.urlEndpoint}/`,
  };
  assert.doesNotThrow(() => checkProductionConfig(env));
  assert.deepEqual(corsOrigins(env), [ATTENDEE, ORGANIZER]); // no localhost in production
  assert.deepEqual(imagekitConfig(env), IK); // trailing slash dropped
  assert.throws(() => checkProductionConfig({ ...env, TICKET_SECRET: '' }), /TICKET_SECRET must be set/);
  assert.throws(() => checkProductionConfig({ ...env, CORS_ORIGINS: '' }), /CORS_ORIGINS must list/);
  const noKey = (err) => !err.message.includes(IK.privateKey) && !err.message.includes('public_test');
  assert.throws(() => checkProductionConfig({ ...env, IMAGEKIT_URL_ENDPOINT: '' }), (err) => /only partly configured/.test(err.message) && noKey(err));
  assert.throws(() => checkProductionConfig({ ...env, IMAGEKIT_PRIVATE_KEY: 'public_test-only-key' }), (err) => /must be the ImageKit private key/.test(err.message) && noKey(err));
  assert.throws(() => checkProductionConfig({ ...env, IMAGEKIT_URL_ENDPOINT: 'http://ik.imagekit.io/testid' }), /must be an https address/);
  assert.throws(() => checkProductionConfig({ ...env, IMAGEKIT_PRIVATE_KEY: '', IMAGEKIT_URL_ENDPOINT: '' }), /must be set when NODE_ENV=production: uploaded images are kept in ImageKit/);

  for (const bad of ['*', 'https://*.pages.dev', `${ATTENDEE}/`, `${ATTENDEE}/login`, 'tessera-attendee.pages.dev', 'http://tessera-attendee.pages.dev']) {
    assert.throws(() => corsOrigins({ ...env, CORS_ORIGINS: bad }), /must be an exact https origin/, bad);
  }
  // Development keeps the Vite dev servers and images on disk, and needs nothing else.
  assert.deepEqual(corsOrigins({ NODE_ENV: 'development' }), ['http://localhost:5173', 'http://localhost:5174']);
  assert.equal(imagekitConfig({}), null);
});

test('the ImageKit private key setting is server-only: no front-end code reads it', () => {
  const files = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
  const front = ['attendee/src', 'organizer/src', 'shared/src'].flatMap((d) => files(join(import.meta.dirname, '..', '..', d)));
  front.push(...['attendee', 'organizer'].map((d) => join(import.meta.dirname, '..', '..', d, 'vite.config.js')));
  for (const file of front) assert.ok(!/IMAGEKIT|private_|imagekit\/nodejs/.test(readFileSync(file, 'utf8')), file);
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

test('the image migration is a dry run unless asked, then moves used images and updates only their events', async () => {
  const t = await startServer();
  const dir = mkdtempSync(join(tmpdir(), 'tessera-migrate-'));
  const files = { 'aaaa1111.png': PNG, 'bbbb2222.png': Buffer.from('text pretending to be a png'), 'cccc3333.png': PNG, 'notes.txt': Buffer.from('hello') };
  for (const [name, buf] of Object.entries(files)) writeFileSync(join(dir, name), buf);
  const fake = fakeImageKit();
  const storage = imagekitStorage(IK, t.db, { fetch: fake.fetch, maxRetries: 0 });
  const quiet = () => {};
  try {
    const org = await t.signup('organizer');
    const a1 = await t.createEvent(org, { imageUrl: '/uploads/aaaa1111.png' });
    const a2 = await t.createEvent(org, { imageUrl: '/uploads/aaaa1111.png' }); // two events, one image
    const b = await t.createEvent(org, { imageUrl: '/uploads/bbbb2222.png' }); // file isn't a real image
    const gone = await t.createEvent(org, { imageUrl: '/uploads/dddd4444.png' }); // file not on disk
    const web = await t.createEvent(org, { imageUrl: 'https://example.com/poster.jpg' });
    const imageOf = async (e) => (await t.db.collection('events').findOne({ _id: e.id })).imageUrl;
    const snapshot = async () => Promise.all([a1, a2, b, gone, web].map(imageOf));
    const original = await snapshot();

    const dry = await migrateUploads({ dir, db: t.db, storage: null, apply: false, log: quiet });
    assert.deepEqual(dry, {
      uploaded: [], toUpload: ['aaaa1111.png'], alreadyThere: [], unused: ['cccc3333.png', 'notes.txt'],
      invalid: ['bbbb2222.png'], missing: ['dddd4444.png'], eventsUpdated: 0, eventsToUpdate: 2,
    });
    assert.deepEqual(await snapshot(), original, 'a dry run changes no event');
    assert.equal(await t.db.collection('images').countDocuments(), 0);
    assert.equal(fake.requests.length, 0);

    const run = await migrateUploads({ dir, db: t.db, storage, apply: true, log: quiet });
    assert.deepEqual([run.uploaded, run.eventsUpdated], [['aaaa1111.png'], 2]);
    const url = `${IK.urlEndpoint}/tessera/events/aaaa1111.png`;
    assert.deepEqual(await snapshot(), [url, url, original[2], original[3], original[4]]);
    assert.deepEqual(fake.files.get('/tessera/events/aaaa1111.png'), PNG);
    assert.equal((await t.db.collection('images').findOne({ _id: 'aaaa1111.png' })).url, url);

    // A rerun uploads nothing again; an event still on the old address (an interrupted run) is fixed without a new upload.
    await t.db.collection('events').updateOne({ _id: a2.id }, { $set: { imageUrl: '/uploads/aaaa1111.png' } });
    const rerun = await migrateUploads({ dir, db: t.db, storage, apply: true, log: quiet });
    assert.deepEqual([rerun.uploaded, rerun.alreadyThere, rerun.eventsUpdated], [[], ['aaaa1111.png'], 1]);
    assert.equal(fake.requests.length, 1);
    assert.equal(await imageOf(a2), url);
    for (const [name, buf] of Object.entries(files)) assert.deepEqual(readFileSync(join(dir, name)), buf, name);
  } finally {
    await t.close();
  }
});

test('the migration command only ever opens tickets-system-dev', () => {
  const run = (env) => spawnSync(process.execPath, ['src/migrate-uploads.js'], {
    cwd: join(import.meta.dirname, '..'),
    env: { ...process.env, NODE_ENV: 'development', MONGODB_URI: 'mongodb://127.0.0.1:1/', ...env },
    encoding: 'utf8',
    timeout: 20_000,
  });
  for (const dbName of ['tickets-system', 'tickets-system-prod', 'admin']) {
    const r = run({ MONGODB_DB: dbName });
    assert.notEqual(r.status, 0, dbName);
    assert.match(r.stderr, /Refusing to start/, dbName);
  }
});
