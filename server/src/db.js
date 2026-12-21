import { MongoClient } from 'mongodb';

// ---- Which database a process may use --------------------------------------------------------
// Checked before every connection (server, seed, tests). There is deliberately no way to reach
// any other Atlas database: the shared team database is not a valid target for this code.
// This is a second line of defence; the Atlas user should also be limited to what it needs.

export const DEV_DB = 'tickets-system-dev';
const TEST_DB = /^tessera-test-[a-z0-9]{6,}$/;
const LOCAL_URI = /^mongodb:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?(\?.*)?$/i;

export function checkTarget({ uri, dbName, nodeEnv, expectedUser, expectedHost } = {}) {
  if (nodeEnv === 'test') {
    if (!uri || !TEST_DB.test(dbName ?? '') || !LOCAL_URI.test(uri)) {
      throw new Error('Tests may only use a disposable local database (tessera-test-*) on this computer, never Atlas.');
    }
    return { uri, dbName, nodeEnv };
  }
  if (nodeEnv !== 'development' && nodeEnv !== 'production') {
    throw new Error(`NODE_ENV must be "development" or "production" (got "${nodeEnv ?? ''}"). Refusing to start.`);
  }
  // Production (the deployed API) still uses the development database: it is a demo deployment.
  if (dbName !== DEV_DB) throw new Error(`MONGODB_DB must be exactly "${DEV_DB}" (got "${dbName ?? ''}"). Refusing to start.`);
  if (!uri) throw new Error('MONGODB_URI is not set. Put the connection string in server/.env (or the host\'s environment settings).');
  if (nodeEnv === 'production') checkProductionAccount(uri, expectedUser, expectedHost);
  return { uri, dbName, nodeEnv, expectedUser, expectedHost };
}

// The deployed API must also sign in as the restricted Atlas user on the expected cluster. Both are set
// apart from the secret connection string (MONGODB_EXPECTED_USER, MONGODB_EXPECTED_HOST), so a wrong
// string pasted into the host's settings can't start. Messages never repeat what the string contains.
function checkProductionAccount(uri, expectedUser, expectedHost) {
  if (!expectedUser || !expectedHost) {
    throw new Error('MONGODB_EXPECTED_USER and MONGODB_EXPECTED_HOST must be set when NODE_ENV=production. Refusing to start.');
  }
  let url = null;
  let user = null;
  try {
    url = new URL(uri);
    user = decodeURIComponent(url.username);
  } catch {
    // Reported below without echoing the string.
  }
  if (url?.protocol !== 'mongodb+srv:') throw new Error('MONGODB_URI must be an Atlas mongodb+srv:// connection string when NODE_ENV=production. Refusing to start.');
  if (user !== expectedUser) throw new Error(`MONGODB_URI must sign in as "${expectedUser}" (MONGODB_EXPECTED_USER). Refusing to start.`);
  if (url.hostname.toLowerCase() !== expectedHost.toLowerCase()) throw new Error('MONGODB_URI must point at the cluster in MONGODB_EXPECTED_HOST. Refusing to start.');
}

// From server/.env (see env.js) or the host's environment. No defaults and no fallback to the database named in the URI.
export const resolveDbTarget = (env = process.env) =>
  checkTarget({
    uri: env.MONGODB_URI?.trim(),
    dbName: env.MONGODB_DB?.trim(),
    nodeEnv: env.NODE_ENV?.trim(),
    expectedUser: env.MONGODB_EXPECTED_USER?.trim(),
    expectedHost: env.MONGODB_EXPECTED_HOST?.trim(),
  });

// ---- Connection --------------------------------------------------------------------------------
// One MongoClient (with its connection pool) per process, created at startup and reused by every request.

const clients = new WeakMap();

export async function connectDb(target) {
  const { uri, dbName } = checkTarget(target);
  const client = new MongoClient(uri, { appName: 'tessera', serverSelectionTimeoutMS: 15_000 });
  try {
    await client.connect();
    const db = client.db(dbName); // always the checked name, never the URI's default database
    await db.command({ ping: 1 }); // proves the connection and credentials before serving requests
    clients.set(db, client);
    return db;
  } catch (err) {
    await client.close().catch(() => {});
    // Driver messages don't include the password; strip any connection string anyway. The original
    // error is left out on purpose so a printed cause can't carry connection details.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Could not connect to MongoDB database "${dbName}": ${String(err?.message ?? err).replace(/mongodb(\+srv)?:\/\/\S+/gi, '<connection string>')}`);
  }
}

export const closeDb = (db) => clients.get(db)?.close();

// Runs fn(session) as one multi-document transaction; MongoDB retries it on write conflicts,
// so a conflicting booking, cancellation or check-in re-reads fresh data before it can commit.
export async function tx(db, fn) {
  const session = clients.get(db).startSession();
  try {
    return await session.withTransaction(() => fn(session), {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
      readPreference: 'primary',
    });
  } finally {
    await session.endSession();
  }
}

// Numeric ids, like the SQLite version, so URLs, saved tickets and the API stay the same.
// One atomic $inc per allocation, so concurrent requests never get the same id. It runs outside
// transactions on purpose: inside one, every concurrent booking would conflict on the counter
// document. An aborted transaction just leaves an unused number (a gap), never a duplicate.
export async function nextId(db, name, count = 1) {
  const { seq } = await db.collection('counters').findOneAndUpdate({ _id: name }, { $inc: { seq: count } }, { upsert: true, returnDocument: 'after' });
  return seq - count + 1;
}

export const now = () => new Date();
