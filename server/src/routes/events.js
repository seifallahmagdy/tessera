import { Router } from 'express';
import { MAX_COMMENTS_IN_SUMMARY, MIN_COMMENTS_FOR_SUMMARY, ORGANIZER_FLAG_REASONS } from '@tessera/shared/constants.js';
import { limiter, requireRole, sha256 } from '../auth.js';
import { nextId, now } from '../db.js';
import { fail, idParam, integer, isoDate, isUniqueViolation, text } from '../http.js';
import { createFlag } from '../services/flags.js';

export const byId = (rows) => new Map(rows.map((r) => [r._id, r]));
const unique = (values) => [...new Set(values)];
// Same rounding as SQLite's ROUND(x, 1) for these positive averages (half away from zero).
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
// ratings and comments share the reviews collection; every query names its kind.
const RATING = { kind: 'rating' };
const COMMENT = { kind: 'comment' };
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const eventBase = (e) => ({
  id: e._id,
  title: e.title,
  description: e.description,
  category: e.category,
  startsAt: e.startsAt,
  venue: e.venue,
  imageUrl: e.imageUrl ?? null,
  status: e.status,
  cancelReason: e.cancelReason ?? null,
});

// Public event cards: one query per related collection, however many events there are.
async function withPublicStats(db, events) {
  const ids = events.map((e) => e._id);
  const [types, ratings, organizers] = await Promise.all([
    db
      .collection('ticket_types')
      .aggregate([
        { $match: { eventId: { $in: ids } } },
        { $group: { _id: '$eventId', minPriceCents: { $min: '$priceCents' }, capacity: { $sum: '$quantity' }, remaining: { $sum: { $subtract: ['$quantity', '$sold'] } } } },
      ])
      .toArray()
      .then(byId),
    db
      .collection('reviews')
      .aggregate([{ $match: { ...RATING, eventId: { $in: ids } } }, { $group: { _id: '$eventId', avg: { $avg: '$stars' }, n: { $sum: 1 } } }])
      .toArray()
      .then(byId),
    db
      .collection('users')
      .find({ _id: { $in: unique(events.map((e) => e.organizerId)) } }, { projection: { name: 1 } })
      .toArray()
      .then(byId),
  ]);
  return events.map((e) => ({
    ...eventBase(e),
    organizerId: e.organizerId,
    organizerName: organizers.get(e.organizerId)?.name,
    minPriceCents: types.get(e._id)?.minPriceCents ?? null,
    capacity: types.get(e._id)?.capacity ?? 0,
    remaining: types.get(e._id)?.remaining ?? 0,
    avgRating: round1(ratings.get(e._id)?.avg),
    ratingCount: ratings.get(e._id)?.n ?? 0,
  }));
}

// Comment author details: names, whether they attended, and their rating of the event.
async function shapeComments(db, comments, viewerId) {
  const authors = unique(comments.map((c) => c.userId));
  const eventIds = unique(comments.map((c) => c.eventId));
  const [users, attended, ratings] = await Promise.all([
    db.collection('users').find({ _id: { $in: authors } }, { projection: { name: 1 } }).toArray().then(byId),
    db.collection('tickets').find({ eventId: { $in: eventIds }, userId: { $in: authors }, status: 'used' }, { projection: { eventId: 1, userId: 1 } }).toArray(),
    db.collection('reviews').find({ ...RATING, eventId: { $in: eventIds }, userId: { $in: authors } }).toArray(),
  ]);
  const key = (x) => `${x.eventId}:${x.userId}`;
  const attendedKeys = new Set(attended.map(key));
  const stars = new Map(ratings.map((r) => [key(r), r.stars]));
  return comments.map((c) => ({
    id: c._id,
    body: c.body,
    createdAt: c.createdAt,
    authorName: users.get(c.userId)?.name,
    mine: c.userId === viewerId,
    attended: attendedKeys.has(key(c)),
    stars: stars.get(key(c)) ?? null,
  }));
}

export default function eventRoutes(db, { summarize }) {
  const r = Router();
  const events = db.collection('events');
  const reviews = db.collection('reviews');
  const requireEvent = async (id) => {
    const e = await events.findOne({ _id: id }, { projection: { title: 1, organizerId: 1 } });
    if (!e) fail(404, 'Event not found');
    return { id: e._id, title: e.title, organizerId: e.organizerId };
  };

  r.get('/events', async (req, res) => {
    const at = now();
    const from = req.query.from ? new Date(isoDate(req.query.from, 'from', 'Start date')) : null;
    const filter = { status: 'published', startsAt: { $gte: from && from > at ? from : at } };
    if (req.query.to) filter.startsAt.$lt = new Date(isoDate(req.query.to, 'to', 'End date'));
    if (req.query.category) filter.category = String(req.query.category);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (q) {
      // Plain-text search: the query is escaped, so regex characters match literally.
      const pattern = new RegExp(escapeRegex(q), 'i');
      const organizers = await db.collection('users').find({ role: 'organizer', name: pattern }, { projection: { _id: 1 } }).toArray();
      filter.$or = [{ title: pattern }, { description: pattern }, { venue: pattern }, { organizerId: { $in: organizers.map((u) => u._id) } }];
    }
    const found = await events.find(filter).sort({ startsAt: 1, _id: 1 }).limit(100).toArray();
    res.json({ events: await withPublicStats(db, found) });
  });

  r.get('/events/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const doc = await events.findOne({ _id: id });
    if (!doc) fail(404, 'Event not found');
    const [event] = await withPublicStats(db, [doc]);
    event.ticketTypes = (await db.collection('ticket_types').find({ eventId: id }).sort({ priceCents: 1, _id: 1 }).toArray()).map((t) => ({
      id: t._id,
      name: t.name,
      priceCents: t.priceCents,
      quantity: t.quantity,
      remaining: t.quantity - t.sold,
    }));
    event.organizerReports = (await db.collection('flags').distinct('reporterId', { targetId: event.organizerId })).length;
    event.viewer = null;
    if (req.user?.role === 'attendee') {
      const mine = { eventId: id, userId: req.user.id };
      const [activeTickets, booked, attended, rating, reported] = await Promise.all([
        db.collection('tickets').countDocuments({ ...mine, status: { $in: ['valid', 'used'] } }),
        db.collection('booking').countDocuments(mine, { limit: 1 }),
        db.collection('tickets').countDocuments({ ...mine, status: 'used' }, { limit: 1 }),
        db.collection('reviews').findOne({ ...RATING, ...mine }),
        db.collection('flags').countDocuments({ eventId: id, reporterId: req.user.id, targetId: event.organizerId }, { limit: 1 }),
      ]);
      event.viewer = { activeTickets, hasBooked: booked > 0, attended: attended > 0, myRating: rating?.stars ?? null, reportedOrganizer: reported > 0 };
    }
    res.json({ event });
  });

  r.get('/events/:id/comments', async (req, res) => {
    const id = idParam(req.params.id);
    await requireEvent(id);
    const list = await reviews.find({ ...COMMENT, eventId: id }).sort({ _id: -1 }).limit(200).toArray();
    res.json({ comments: await shapeComments(db, list, req.user?.id ?? 0) });
  });

  const posting = new Set(); // comments being saved right now, so a double-sent one is caught before the first is stored
  r.post('/events/:id/comments', requireRole('attendee'), async (req, res) => {
    const id = idParam(req.params.id);
    await requireEvent(id);
    const body = text(req.body?.body, 'body', 'Comment', { min: 2, max: 1000 });
    const key = `${id}:${req.user.id}:${body}`;
    if (posting.has(key)) fail(409, 'You just posted this comment');
    posting.add(key);
    try {
      if (await reviews.findOne({ ...COMMENT, eventId: id, userId: req.user.id, body, createdAt: { $gt: new Date(Date.now() - 60_000) } })) {
        fail(409, 'You just posted this comment');
      }
      const comment = { _id: await nextId(db, 'reviews'), ...COMMENT, eventId: id, userId: req.user.id, body, createdAt: now() };
      await reviews.insertOne(comment);
      res.status(201).json({ comment: (await shapeComments(db, [comment], req.user.id))[0] });
    } finally {
      posting.delete(key);
    }
  });

  // Rating policy: one 1-5 star rating per attendee per event, editable, and only once
  // the attendee actually attended (at least one of their tickets was checked in).
  r.put('/events/:id/rating', requireRole('attendee'), async (req, res) => {
    const id = idParam(req.params.id);
    await requireEvent(id);
    const stars = integer(req.body?.stars, 'stars', 'Rating', { min: 1, max: 5 });
    if (!(await db.collection('tickets').countDocuments({ eventId: id, userId: req.user.id, status: 'used' }, { limit: 1 }))) {
      fail(403, 'You can rate this event once your ticket has been checked in');
    }
    const at = now();
    const save = () =>
      reviews.updateOne({ ...RATING, userId: req.user.id, eventId: id }, { $set: { stars, updatedAt: at }, $setOnInsert: { createdAt: at } }, { upsert: true });
    // Two first ratings at the same moment: the unique index refuses the second insert, and trying again updates instead.
    await save().catch((err) => (isUniqueViolation(err) ? save() : Promise.reject(err)));
    const [summary] = await reviews.aggregate([{ $match: { ...RATING, eventId: id } }, { $group: { _id: null, avg: { $avg: '$stars' }, n: { $sum: 1 } } }]).toArray();
    res.json({ myRating: stars, avgRating: round1(summary.avg), ratingCount: summary.n });
  });

  r.post('/events/:id/flag-organizer', requireRole('attendee'), async (req, res) => {
    const id = idParam(req.params.id);
    const event = await requireEvent(id);
    if (!(await db.collection('booking').countDocuments({ eventId: id, userId: req.user.id }, { limit: 1 }))) {
      fail(403, "You can report an organizer after you've booked one of their events");
    }
    await createFlag(db, { reporterId: req.user.id, targetId: event.organizerId, eventId: id, body: req.body, reasons: ORGANIZER_FLAG_REASONS });
    res.status(201).json({ ok: true });
  });

  // ---- AI summary of the comments ----
  // GET only reads and never contacts the AI provider. POST may generate a summary, which uses the provider's quota.
  const summaries = db.collection('ai_summaries');
  const inflight = new Map();
  const spendGeneration = limiter(10, 60 * 60_000, "You've asked for a lot of new summaries. Please try again in an hour.");

  // What a summary is made from: the newest comments, up to the limit. The fingerprint changes when any of
  // them is added, edited or removed, so a stored summary counts as current only while it still matches.
  async function summaryInput(eventId) {
    const comments = await reviews.find({ ...COMMENT, eventId }, { projection: { body: 1 } }).sort({ _id: -1 }).limit(MAX_COMMENTS_IN_SUMMARY).toArray();
    const commentCount = comments.length < MAX_COMMENTS_IN_SUMMARY ? comments.length : await reviews.countDocuments({ ...COMMENT, eventId });
    return { comments, commentCount, fingerprint: sha256(JSON.stringify(comments.map((c) => [c._id, c.body]))) };
  }

  const ready = (doc, { comments, commentCount }, cached) => ({
    status: 'ready',
    ...doc.summary,
    model: doc.model,
    generatedAt: doc.createdAt,
    commentCount,
    summarizedCount: comments.length,
    cached,
  });

  // The answer when no AI call is needed; null when a summary still has to be generated.
  async function withoutGenerating(eventId, input) {
    const { commentCount, fingerprint } = input;
    if (commentCount < MIN_COMMENTS_FOR_SUMMARY) return { status: 'insufficient', commentCount, minimum: MIN_COMMENTS_FOR_SUMMARY };
    const stored = await summaries.findOne({ _id: eventId, fingerprint });
    if (stored) return ready(stored, input, true);
    return summarize ? null : { status: 'not_configured', commentCount };
  }

  async function generate(event, { comments, commentCount, fingerprint }) {
    const { model, ...summary } = await summarize(event, comments);
    const doc = { commentCount, lastCommentId: comments[0]._id, fingerprint, summary, model, createdAt: now() };
    await summaries.replaceOne({ _id: event.id }, doc, { upsert: true });
    return doc;
  }

  r.get('/events/:id/summary', requireRole(), async (req, res) => {
    const { id } = await requireEvent(idParam(req.params.id));
    const input = await summaryInput(id);
    res.json((await withoutGenerating(id, input)) ?? { status: 'not_generated', commentCount: input.commentCount });
  });

  r.post('/events/:id/summary', requireRole(), async (req, res) => {
    const event = await requireEvent(idParam(req.params.id));
    const input = await summaryInput(event.id);
    const answer = await withoutGenerating(event.id, input);
    if (answer) return res.json(answer);

    // Everyone asking about the same comments shares one call, including its save: there is no await
    // between looking in the map and adding to it, so two requests can't both start one.
    const key = `${event.id}:${input.fingerprint}`;
    if (!inflight.has(key)) {
      spendGeneration(req.user.id);
      inflight.set(key, generate(event, input).finally(() => inflight.delete(key)));
    }
    let doc;
    try {
      doc = await inflight.get(key);
    } catch (err) {
      console.error(`AI summary failed for event ${event.id}: ${err?.message}`);
      fail(502, 'The summary service is unavailable right now. Please try again in a moment.');
    }
    res.json(ready(doc, input, false));
  });

  return r;
}
