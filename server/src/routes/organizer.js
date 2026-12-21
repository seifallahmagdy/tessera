import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { ATTENDEE_FLAG_REASONS } from '@tessera/shared/constants.js';
import { requireRole } from '../auth.js';
import { now } from '../db.js';
import { fail, idParam, integer, text } from '../http.js';
import { cancelEvent, createEvent, updateEvent } from '../services/events.js';
import { createFlag } from '../services/flags.js';
import { checkIn } from '../services/tickets.js';
import { MAX_IMAGE_BYTES, sniffImage } from '../storage.js';
import { byId, eventBase } from './events.js';

const LIVE = ['valid', 'used'];
const countUsed = { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } };
const unique = (values) => [...new Set(values)];
// Like SQLite's COLLATE NOCASE: ASCII letters fold, everything else compares as-is.
const nocase = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// Organizer event rows: capacity, sales, check-ins, revenue and active bookings per event.
async function withOrgStats(db, events) {
  const ids = events.map((e) => e._id);
  const [types, sales, active] = await Promise.all([
    db.collection('ticket_types').aggregate([{ $match: { eventId: { $in: ids } } }, { $group: { _id: '$eventId', capacity: { $sum: '$quantity' } } }]).toArray().then(byId),
    db
      .collection('tickets')
      .aggregate([
        { $match: { eventId: { $in: ids }, status: { $in: LIVE } } },
        { $group: { _id: '$eventId', sold: { $sum: 1 }, checkedIn: countUsed, revenueCents: { $sum: '$priceCents' } } },
      ])
      .toArray()
      .then(byId),
    db
      .collection('booking')
      .aggregate([{ $match: { eventId: { $in: ids }, status: 'confirmed' } }, { $group: { _id: '$eventId', n: { $sum: 1 } } }])
      .toArray()
      .then(byId),
  ]);
  return events.map((e) => ({
    ...eventBase(e),
    cancelledAt: e.cancelledAt ?? null,
    capacity: types.get(e._id)?.capacity ?? 0,
    sold: sales.get(e._id)?.sold ?? 0,
    checkedIn: sales.get(e._id)?.checkedIn ?? 0,
    revenueCents: sales.get(e._id)?.revenueCents ?? 0,
    activeBookings: active.get(e._id)?.n ?? 0,
  }));
}

export default function organizerRoutes(db, { storage }) {
  const r = Router();
  r.use(requireRole('organizer'));
  const events = db.collection('events');

  const ownedEvent = async (id, organizerId) => {
    const doc = await events.findOne({ _id: id, organizerId });
    if (!doc) fail(404, 'Event not found');
    return (await withOrgStats(db, [doc]))[0];
  };

  r.get('/dashboard', async (req, res) => {
    const at = now();
    const mine = await events.find({ organizerId: req.user.id }).sort({ startsAt: 1, _id: 1 }).toArray();
    const ids = mine.map((e) => e._id);
    const upcoming = mine.filter((e) => e.status === 'published' && e.startsAt >= at);
    const [[sales], bookings, [stock], recent] = await Promise.all([
      db
        .collection('tickets')
        .aggregate([
          { $match: { eventId: { $in: ids }, status: { $in: LIVE } } },
          { $group: { _id: null, ticketsSold: { $sum: 1 }, checkedIn: countUsed, revenueCents: { $sum: '$priceCents' } } },
        ])
        .toArray(),
      db.collection('booking').countDocuments({ eventId: { $in: ids }, status: 'confirmed' }),
      db
        .collection('ticket_types')
        .aggregate([{ $match: { eventId: { $in: upcoming.map((e) => e._id) } } }, { $group: { _id: null, remaining: { $sum: { $subtract: ['$quantity', '$sold'] } } } }])
        .toArray(),
      db.collection('booking').find({ eventId: { $in: ids } }).sort({ _id: -1 }).limit(8).toArray(),
    ]);
    const [attendees, ticketCounts] = await Promise.all([
      db.collection('users').find({ _id: { $in: unique(recent.map((b) => b.userId)) } }, { projection: { name: 1 } }).toArray().then(byId),
      db
        .collection('tickets')
        .aggregate([{ $match: { bookingId: { $in: recent.map((b) => b._id) } } }, { $group: { _id: '$bookingId', n: { $sum: 1 } } }])
        .toArray()
        .then(byId),
    ]);
    const titles = byId(mine);
    res.json({
      totals: {
        events: mine.length,
        upcomingEvents: upcoming.length,
        bookings,
        ticketsSold: sales?.ticketsSold ?? 0,
        checkedIn: sales?.checkedIn ?? 0,
        revenueCents: sales?.revenueCents ?? 0,
        remaining: stock?.remaining ?? 0,
      },
      upcoming: await withOrgStats(db, upcoming.slice(0, 5)),
      recentBookings: recent.map((b) => ({
        id: b._id,
        reference: b.reference,
        status: b.status,
        totalCents: b.totalCents,
        createdAt: b.createdAt,
        attendeeName: attendees.get(b.userId)?.name,
        eventId: b.eventId,
        eventTitle: titles.get(b.eventId).title,
        tickets: ticketCounts.get(b._id)?.n ?? 0,
      })),
    });
  });

  r.get('/events', async (req, res) => {
    const mine = await events.find({ organizerId: req.user.id }).sort({ startsAt: 1, _id: 1 }).toArray();
    res.json({ events: await withOrgStats(db, mine), now: now() });
  });

  r.post('/events', async (req, res) => {
    const id = await createEvent(db, req.user.id, req.body);
    res.status(201).json({ event: await ownedEvent(id, req.user.id) });
  });

  r.get('/events/:id', async (req, res) => {
    const event = await ownedEvent(idParam(req.params.id), req.user.id);
    const [types, counts] = await Promise.all([
      db.collection('ticket_types').find({ eventId: event.id }).sort({ priceCents: 1, _id: 1 }).toArray(),
      db
        .collection('tickets')
        .aggregate([{ $match: { eventId: event.id } }, { $group: { _id: '$ticketTypeId', issued: { $sum: 1 }, checkedIn: countUsed } }])
        .toArray()
        .then(byId),
    ]);
    event.ticketTypes = types.map((t) => ({
      id: t._id,
      name: t.name,
      priceCents: t.priceCents,
      quantity: t.quantity,
      sold: t.sold,
      remaining: t.quantity - t.sold,
      issued: counts.get(t._id)?.issued ?? 0,
      checkedIn: counts.get(t._id)?.checkedIn ?? 0,
    }));
    res.json({ event });
  });

  r.put('/events/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await updateEvent(db, req.user.id, id, req.body);
    res.json({ event: await ownedEvent(id, req.user.id) });
  });

  r.post('/events/:id/cancel', async (req, res) => {
    const id = idParam(req.params.id);
    const reason = text(req.body?.reason, 'reason', 'Reason for attendees', { min: 5, max: 500 });
    const impact = await cancelEvent(db, req.user.id, id, reason);
    res.json({ ...impact, event: await ownedEvent(id, req.user.id) });
  });

  r.get('/events/:id/attendees', async (req, res) => {
    const event = await ownedEvent(idParam(req.params.id), req.user.id);
    const [ticketRows, bookingRows] = await Promise.all([
      db.collection('tickets').find({ eventId: event.id }).toArray(),
      db.collection('booking').find({ eventId: event.id }).sort({ _id: -1 }).toArray(),
    ]);
    const userIds = unique([...ticketRows, ...bookingRows].map((x) => x.userId));
    const [users, types, reports, myFlags] = await Promise.all([
      db.collection('users').find({ _id: { $in: userIds } }, { projection: { name: 1, email: 1 } }).toArray().then(byId),
      db.collection('ticket_types').find({ eventId: event.id }, { projection: { name: 1 } }).toArray().then(byId),
      db
        .collection('flags')
        .aggregate([{ $match: { targetId: { $in: userIds } } }, { $group: { _id: '$targetId', reporters: { $addToSet: '$reporterId' } } }])
        .toArray()
        .then(byId),
      db.collection('flags').distinct('targetId', { targetId: { $in: userIds }, reporterId: req.user.id, eventId: event.id }),
    ]);
    const bookingsById = byId(bookingRows);
    const tickets = ticketRows
      .map((t) => {
        const u = users.get(t.userId);
        const b = bookingsById.get(t.bookingId);
        return {
          id: t._id,
          reference: t.reference,
          status: t.status,
          checkedInAt: t.checkedInAt ?? null,
          ticketType: types.get(t.ticketTypeId)?.name,
          bookingReference: b.reference,
          bookingStatus: b.status,
          bookedAt: b.createdAt,
          attendeeId: u._id,
          attendeeName: u.name,
          attendeeEmail: u.email,
          attendeeReports: reports.get(u._id)?.reporters.length ?? 0,
          flaggedByMe: myFlags.includes(u._id),
        };
      })
      .sort((a, b) => compare(nocase(a.attendeeName), nocase(b.attendeeName)) || a.id - b.id);
    const bookings = bookingRows
      .map((b) => {
        const own = ticketRows.filter((t) => t.bookingId === b._id);
        const u = users.get(b.userId);
        return {
          id: b._id,
          reference: b.reference,
          status: b.status,
          totalCents: b.totalCents,
          createdAt: b.createdAt,
          attendeeId: u._id,
          attendeeName: u.name,
          attendeeEmail: u.email,
          tickets: own.length,
          checkedIn: own.filter((t) => t.status === 'used').length,
        };
      })
      .filter((b) => b.tickets > 0);
    res.json({ tickets, bookings });
  });

  r.post('/events/:id/check-in', async (req, res) => {
    const code = text(req.body?.code, 'code', 'Ticket code or reference', { max: 200 });
    const { status, body } = await checkIn(db, req.user.id, idParam(req.params.id), code);
    res.status(status).json(body);
  });

  r.post('/events/:id/flags', async (req, res) => {
    const event = await ownedEvent(idParam(req.params.id), req.user.id);
    const attendeeId = integer(req.body?.attendeeId, 'attendeeId', 'Attendee', { min: 1 });
    if (!(await db.collection('booking').countDocuments({ eventId: event.id, userId: attendeeId }, { limit: 1 }))) {
      fail(404, 'This person has not booked this event');
    }
    await createFlag(db, { reporterId: req.user.id, targetId: attendeeId, eventId: event.id, body: req.body, reasons: ATTENDEE_FLAG_REASONS });
    res.status(201).json({ ok: true });
  });

  r.post('/uploads', async (req, res) => {
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(req.body?.dataUrl ?? '');
    if (!match) fail(400, 'Choose a PNG, JPEG or WebP image', { field: 'imageUrl' });
    const buf = Buffer.from(match[1], 'base64');
    if (buf.length > MAX_IMAGE_BYTES) fail(413, 'Images must be 3 MB or smaller', { field: 'imageUrl' });
    const ext = sniffImage(buf);
    if (!ext) fail(400, "That file isn't a valid PNG, JPEG or WebP image", { field: 'imageUrl' });
    const name = `${randomBytes(12).toString('hex')}.${ext}`;
    const url = await storage.save(name, buf); // /uploads/<name> on disk in development, an ImageKit address in production
    res.status(201).json({ url });
  });

  return r;
}
