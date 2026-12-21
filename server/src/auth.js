import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './http.js';

const scrypt = promisify(scryptCallback);
const SESSION_DAYS = 30;

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

// Opaque bearer tokens: the client holds the random token, the database only its hash,
// so a leaked database cannot be used to sign in and logout revokes immediately.
export async function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  await db.collection('sessions').insertOne({ _id: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) });
  return token;
}

export const publicUser = (u) => ({ id: u._id, role: u.role, name: u.name, email: u.email, createdAt: u.createdAt });
export const findUser = async (db, id) => publicUser(await db.collection('users').findOne({ _id: id }));

export function authenticate(db) {
  return async (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    req.user = null;
    if (header.startsWith('Bearer ')) {
      req.sessionHash = sha256(header.slice(7));
      const [user] = await db
        .collection('sessions')
        .aggregate([
          { $match: { _id: req.sessionHash, expiresAt: { $gt: new Date() } } },
          { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
          { $unwind: '$user' },
          { $replaceWith: '$user' },
        ])
        .toArray();
      req.user = user ? publicUser(user) : null;
    }
    next();
  };
}

// requireRole() = any signed-in user; requireRole('organizer') = organizers only.
export const requireRole = (role) => (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue'));
  if (role && req.user.role !== role) return next(new HttpError(403, `Only ${role}s can do this`));
  next();
};

// Slows password guessing: 8 failed logins per account in 15 minutes locks that account's login briefly.
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

export function loginThrottle(key) {
  const entry = failures.get(key);
  if (entry && entry.until > Date.now() && entry.count >= MAX_FAILURES) {
    throw new HttpError(429, 'Too many failed attempts. Please wait a few minutes and try again.');
  }
  return {
    attempt() {
      const current = failures.get(key);
      const fresh = !current || current.until <= Date.now();
      failures.set(key, { count: fresh ? 1 : current.count + 1, until: fresh ? Date.now() + WINDOW_MS : current.until });
    },
    succeeded: () => failures.delete(key),
  };
}

// Allows `max` calls per key in each window, then answers 429 until the window ends.
// shortcut: counted in this process's memory, use a shared store once several API processes run side by side.
export function limiter(max, windowMs, message) {
  const used = new Map();
  return (key) => {
    const at = Date.now();
    for (const [k, entry] of used) if (entry.until <= at) used.delete(k);
    const entry = used.get(key) ?? { count: 0, until: at + windowMs };
    if (entry.count >= max) throw new HttpError(429, message);
    entry.count += 1;
    used.set(key, entry);
  };
}
