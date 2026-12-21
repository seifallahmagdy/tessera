import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { createApp } from '../src/app.js';
import { closeDb, connectDb } from '../src/db.js';
import { ensureSchema } from '../src/schema.js';

process.env.TICKET_SECRET = 'test-only-secret';

// One throwaway MongoDB replica set on 127.0.0.1 per test file (transactions need a replica set).
// It lives in a temp folder and is deleted when the last server closes: tests never touch Atlas.
let replSet = null;
let open = 0;

export async function testTarget() {
  replSet ??= MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  return { uri: (await replSet).getUri(), dbName: `tessera-test-${randomBytes(6).toString('hex')}`, nodeEnv: 'test' };
}

async function release() {
  if (--open === 0 && replSet) {
    const rs = await replSet;
    replSet = null;
    await rs.stop();
  }
}

// A real HTTP server on a random port, backed by a fresh database per call. Other options go to createApp.
// storage may also be a function of the database (ImageKit storage keeps its records there).
export async function startServer({ summarize = null, storage, ...appOptions } = {}) {
  open += 1;
  const target = await testTarget();
  const db = await connectDb(target);
  await ensureSchema(db);
  const dir = mkdtempSync(join(tmpdir(), 'tessera-test-'));
  const app = createApp({ db, summarize, uploadDir: join(dir, 'uploads'), storage: typeof storage === 'function' ? storage(db) : storage, ...appOptions });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api`;

  async function api(method, path, { token, body, headers } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  let n = 0;
  async function signup(role, name = `${role} ${n + 1}`) {
    n += 1;
    const res = await api('POST', '/auth/register', { body: { role, name, email: `${role}${n}@test.dev`, password: 'password123' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { token: res.body.token, user: res.body.user };
  }

  const future = (days = 7) => new Date(Date.now() + days * 864e5).toISOString();

  async function createEvent(org, overrides = {}) {
    const res = await api('POST', '/organizer/events', {
      token: org.token,
      body: {
        title: 'Test Event',
        description: 'A test event with a description long enough to pass validation.',
        category: 'music',
        startsAt: future(),
        venue: 'Test Venue',
        imageUrl: 'https://example.com/poster.jpg',
        ticketTypes: [
          { name: 'General', priceCents: 10000, quantity: 5 },
          { name: 'VIP', priceCents: 50000, quantity: 2 },
        ],
        ...overrides,
      },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const detail = await api('GET', `/events/${res.body.event.id}`);
    const types = Object.fromEntries(detail.body.event.ticketTypes.map((t) => [t.name, t.id]));
    return { ...res.body.event, types };
  }

  const book = (attendee, event, lines, headers) =>
    api('POST', '/bookings', {
      token: attendee.token,
      headers,
      body: { eventId: event.id, items: Object.entries(lines).map(([name, quantity]) => ({ ticketTypeId: event.types[name], quantity })) },
    });

  async function close() {
    await new Promise((r) => server.close(r));
    await closeDb(db);
    await release();
  }

  return { api, db, target, origin, uploadDir: join(dir, 'uploads'), signup, createEvent, book, future, close };
}

// Runs `count` worker threads, each with its own MongoDB connection, released at the same instant.
export async function raceWorkers(count, data) {
  const gate = new SharedArrayBuffer(4);
  let ready = 0;
  const results = Array.from({ length: count }, () => {
    const worker = new Worker(new URL('./race-worker.js', import.meta.url), { workerData: { ...data, gate } });
    return new Promise((resolve, reject) => {
      worker.on('message', (msg) => {
        if (msg === 'ready' && ++ready === count) {
          Atomics.store(new Int32Array(gate), 0, 1);
          Atomics.notify(new Int32Array(gate), 0);
        } else if (msg !== 'ready') resolve(msg);
      });
      worker.on('error', reject);
    });
  });
  return Promise.all(results);
}
