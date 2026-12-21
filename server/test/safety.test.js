// Database safety rules: which database each mode may use, and that nothing can wipe data.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { checkTarget, DEV_DB, resolveDbTarget } from '../src/db.js';
import { seedDemoData } from '../src/seed.js';
import { startServer } from './helpers.js';

const ATLAS = 'mongodb+srv://USERNAME:PASSWORD@cluster.example.mongodb.net/'; // placeholder, never contacted
const LOCAL = 'mongodb://127.0.0.1:27017/?replicaSet=testset';
const SHARED = 'tickets-system';

test('only NODE_ENV=development with MONGODB_DB=tickets-system-dev is accepted', () => {
  assert.equal(resolveDbTarget({ MONGODB_URI: ATLAS, MONGODB_DB: DEV_DB, NODE_ENV: 'development' }).dbName, DEV_DB);
  for (const name of [SHARED, 'tickets-system-dev2', 'TICKETS-SYSTEM-DEV', 'admin', 'test', '', undefined]) {
    assert.throws(() => resolveDbTarget({ MONGODB_URI: ATLAS, MONGODB_DB: name, NODE_ENV: 'development' }), /MONGODB_DB must be exactly "tickets-system-dev".*Refusing to start/);
  }
  for (const NODE_ENV of [undefined, '', 'production', 'staging', 'test']) {
    assert.throws(() => resolveDbTarget({ MONGODB_URI: ATLAS, MONGODB_DB: DEV_DB, NODE_ENV }), /Refusing to start|never Atlas/, `NODE_ENV=${NODE_ENV}`);
  }
  // There is no switch or mode that reaches the shared database.
  for (const NODE_ENV of ['production', 'development']) {
    assert.throws(() => resolveDbTarget({ MONGODB_URI: ATLAS, MONGODB_DB: SHARED, NODE_ENV, ALLOW_SHARED_DB: SHARED }), /Refusing to start/);
  }
  assert.throws(() => resolveDbTarget({ MONGODB_DB: DEV_DB, NODE_ENV: 'development' }), /MONGODB_URI is not set/);
});

test('production only accepts the restricted Atlas user on the expected cluster', () => {
  const USER = 'tessera-dev-app-2026';
  const env = {
    MONGODB_URI: `mongodb+srv://${USER}:PASSWORD@cluster.example.mongodb.net/?retryWrites=true`, // placeholder, never contacted
    MONGODB_DB: DEV_DB,
    NODE_ENV: 'production',
    MONGODB_EXPECTED_USER: USER,
    MONGODB_EXPECTED_HOST: 'cluster.example.mongodb.net',
  };
  assert.equal(resolveDbTarget(env).dbName, DEV_DB);
  assert.equal(resolveDbTarget({ ...env, MONGODB_EXPECTED_HOST: 'Cluster.Example.mongodb.net' }).dbName, DEV_DB);
  const refused = (changes, pattern) => assert.throws(() => resolveDbTarget({ ...env, ...changes }), pattern, JSON.stringify(Object.keys(changes)));
  refused({ MONGODB_DB: SHARED }, /MONGODB_DB must be exactly "tickets-system-dev"/);
  refused({ MONGODB_DB: undefined }, /MONGODB_DB must be exactly/);
  refused({ MONGODB_EXPECTED_USER: undefined }, /MONGODB_EXPECTED_USER and MONGODB_EXPECTED_HOST must be set/);
  refused({ MONGODB_EXPECTED_HOST: ' ' }, /must be set/);
  refused({ MONGODB_URI: env.MONGODB_URI.replace(USER, 'atlas-admin') }, /must sign in as "tessera-dev-app-2026"/);
  refused({ MONGODB_URI: env.MONGODB_URI.replace('cluster.example', 'other-cluster.example') }, /cluster in MONGODB_EXPECTED_HOST/);
  refused({ MONGODB_URI: `mongodb://${USER}:PASSWORD@127.0.0.1:27017/` }, /mongodb\+srv/);
  refused({ MONGODB_URI: 'not a connection string' }, /mongodb\+srv/);
  refused({ MONGODB_URI: undefined }, /MONGODB_URI is not set/);
  // Refusals never repeat what the secret connection string contains.
  for (const uri of [env.MONGODB_URI.replace('cluster.example', 'other-cluster.example'), env.MONGODB_URI.replace(USER, 'intruder')]) {
    assert.throws(() => resolveDbTarget({ ...env, MONGODB_URI: uri }), (err) => !/PASSWORD|other-cluster|intruder/.test(err.message));
  }
});

test('tests only accept a disposable local database', () => {
  assert.throws(() => checkTarget({ uri: ATLAS, dbName: 'tessera-test-abc123', nodeEnv: 'test' }), /never Atlas/);
  assert.throws(() => checkTarget({ uri: LOCAL, dbName: DEV_DB, nodeEnv: 'test' }), /never Atlas/);
  assert.throws(() => checkTarget({ uri: LOCAL, dbName: SHARED, nodeEnv: 'test' }), /never Atlas/);
  assert.doesNotThrow(() => checkTarget({ uri: LOCAL, dbName: 'tessera-test-abc123', nodeEnv: 'test' }));
});

test('no code drops, renames or empties a database or collection, and only db.js connects', () => {
  const dir = new URL('../src/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js'));
  assert.ok(files.length > 10);
  for (const file of files) {
    const src = readFileSync(new URL(file.replaceAll('\\', '/'), dir), 'utf8');
    assert.doesNotMatch(src, /\.dropDatabase\(|\.drop\(|dropCollection|renameCollection|deleteMany\(\s*\{\s*\}|\.db\(\s*\)/, file);
    assert.doesNotMatch(src, /['"]tickets-system['"]/, `${file} must not name the shared database`);
    if (file !== 'db.js') assert.doesNotMatch(src, /\bclient\.db\(|new MongoClient/, `${file} must connect through db.js`);
  }
});

let s;
before(async () => (s = await startServer()));
after(() => s.close());

test('the seed is idempotent: a second run adds nothing', async () => {
  const first = await seedDemoData(s.db);
  assert.deepEqual(first, { events: 12, users: 10, tickets: 181 });
  const counts = async () =>
    Object.fromEntries(await Promise.all(['users', 'events', 'ticket_types', 'booking', 'tickets', 'reviews', 'flags'].map(async (c) => [c, await s.db.collection(c).countDocuments()])));
  const before = await counts();
  assert.deepEqual(await seedDemoData(s.db), first);
  assert.deepEqual(await counts(), before);

  // The seed books through the real services, so stock matches the tickets issued.
  for (const t of await s.db.collection('ticket_types').find().toArray()) {
    assert.equal(t.sold, await s.db.collection('tickets').countDocuments({ ticketTypeId: t._id, status: { $in: ['valid', 'used'] } }), t.name);
  }
  assert.equal(await s.db.collection('reviews').countDocuments({ kind: 'rating' }), 6);
  assert.equal(await s.db.collection('reviews').countDocuments({ kind: 'comment' }), 7);
  const demo = await s.api('POST', '/auth/login', { body: { role: 'attendee', email: 'attendee@tessera.test', password: 'tessera-demo' } });
  assert.equal(demo.status, 200);
});
