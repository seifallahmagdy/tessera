import { Router } from 'express';
import { createSession, findUser, hashPassword, loginThrottle, requireRole, verifyPassword } from '../auth.js';
import { nextId, now } from '../db.js';
import { email as emailField, fail, isUniqueViolation, oneOf, text } from '../http.js';

const ROLES = ['attendee', 'organizer'];

export default function authRoutes(db) {
  const r = Router();
  const users = db.collection('users');

  r.post('/register', async (req, res) => {
    const role = oneOf(req.body?.role, 'role', 'Account type', ROLES);
    const name = text(req.body?.name, 'name', 'Name', { min: 2, max: 80 });
    const email = emailField(req.body?.email);
    const password = text(req.body?.password, 'password', 'Password', { min: 8, max: 200 });
    const passwordHash = await hashPassword(password);
    const id = await nextId(db, 'users');
    try {
      await users.insertOne({ _id: id, role, name, email, passwordHash, createdAt: now() });
    } catch (err) {
      if (isUniqueViolation(err)) fail(409, 'An account with this email already exists. Try signing in.', { field: 'email' });
      throw err;
    }
    res.status(201).json({ token: await createSession(db, id), user: await findUser(db, id) });
  });

  r.post('/login', async (req, res) => {
    const role = oneOf(req.body?.role, 'role', 'Account type', ROLES);
    const email = emailField(req.body?.email);
    const password = text(req.body?.password, 'password', 'Password', { max: 200 });
    const throttle = loginThrottle(`${role}:${email}`);
    throttle.attempt(); // counted before the slow password check, so parallel guesses can't slip past the limit
    const row = await users.findOne({ email, role }, { projection: { passwordHash: 1 } });
    if (!row || !(await verifyPassword(password, row.passwordHash))) fail(401, 'Incorrect email or password');
    throttle.succeeded();
    res.json({ token: await createSession(db, row._id), user: await findUser(db, row._id) });
  });

  r.post('/logout', requireRole(), async (req, res) => {
    await db.collection('sessions').deleteOne({ _id: req.sessionHash });
    res.status(204).end();
  });

  r.get('/me', requireRole(), (req, res) => res.json({ user: req.user }));

  r.patch('/me', requireRole(), async (req, res) => {
    const name = text(req.body?.name, 'name', 'Name', { min: 2, max: 80 });
    await users.updateOne({ _id: req.user.id }, { $set: { name } });
    res.json({ user: await findUser(db, req.user.id) });
  });

  return r;
}
