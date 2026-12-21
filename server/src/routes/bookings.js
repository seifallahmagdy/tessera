import { Router } from 'express';
import { requireRole } from '../auth.js';
import { fail, idParam, integer, text } from '../http.js';
import { cancelBooking, createBooking, parseItems } from '../services/bookings.js';
import { tokenFor } from '../services/tickets.js';

const byId = (rows) => new Map(rows.map((r) => [r._id, r]));

export default function bookingRoutes(db) {
  const r = Router();
  r.use(['/bookings', '/tickets'], requireRole('attendee'));

  // Every query is scoped to the signed-in attendee, so other people's bookings are simply "not found".
  async function listBookings(userId, bookingId = null) {
    const rows = await db.collection('booking').find(bookingId == null ? { userId } : { userId, _id: bookingId }).toArray();
    if (!rows.length) return [];
    const [events, tickets] = await Promise.all([
      db.collection('events').find({ _id: { $in: [...new Set(rows.map((b) => b.eventId))] } }).toArray().then(byId),
      db.collection('tickets').find(bookingId == null ? { userId } : { userId, bookingId }).sort({ _id: 1 }).toArray(),
    ]);
    const typeNames = byId(
      await db.collection('ticket_types').find({ _id: { $in: [...new Set(tickets.map((t) => t.ticketTypeId))] } }, { projection: { name: 1 } }).toArray(),
    );
    rows.sort((a, b) => events.get(a.eventId).startsAt - events.get(b.eventId).startsAt || a._id - b._id);
    return rows.map((b) => {
      const e = events.get(b.eventId);
      return {
        id: b._id,
        reference: b.reference,
        status: b.status,
        totalCents: b.totalCents,
        createdAt: b.createdAt,
        cancelledAt: b.cancelledAt ?? null,
        eventId: e._id,
        eventTitle: e.title,
        startsAt: e.startsAt,
        venue: e.venue,
        imageUrl: e.imageUrl ?? null,
        category: e.category,
        eventStatus: e.status,
        cancelReason: e.cancelReason ?? null,
        tickets: tickets
          .filter((t) => t.bookingId === b._id)
          .map((t) => ({
            id: t._id,
            bookingId: t.bookingId,
            reference: t.reference,
            status: t.status,
            checkedInAt: t.checkedInAt ?? null,
            priceCents: t.priceCents,
            ticketType: typeNames.get(t.ticketTypeId)?.name,
          })),
      };
    });
  }
  const oneBooking = async (userId, id) => (await listBookings(userId, id))[0] ?? fail(404, 'Booking not found');

  r.post('/bookings', async (req, res) => {
    const eventId = integer(req.body?.eventId, 'eventId', 'Event', { min: 1 });
    const items = parseItems(req.body?.items);
    const key = req.get('idempotency-key');
    const idempotencyKey = key ? text(key, 'idempotencyKey', 'Idempotency key', { max: 100 }) : null;
    const { id, replayed } = await createBooking(db, req.user.id, eventId, items, idempotencyKey);
    res.status(replayed ? 200 : 201).json({ booking: await oneBooking(req.user.id, id) });
  });

  r.get('/bookings', async (req, res) => res.json({ bookings: await listBookings(req.user.id) }));

  r.get('/bookings/:id', async (req, res) => res.json({ booking: await oneBooking(req.user.id, idParam(req.params.id)) }));

  r.post('/bookings/:id/cancel', async (req, res) => {
    const id = idParam(req.params.id);
    await cancelBooking(db, req.user.id, id);
    res.json({ booking: await oneBooking(req.user.id, id) });
  });

  r.get('/tickets/:id', async (req, res) => {
    const t = await db.collection('tickets').findOne({ _id: idParam(req.params.id), userId: req.user.id });
    if (!t) fail(404, 'Ticket not found');
    const [type, attendee, booking, event, siblings] = await Promise.all([
      db.collection('ticket_types').findOne({ _id: t.ticketTypeId }),
      db.collection('users').findOne({ _id: t.userId }),
      db.collection('booking').findOne({ _id: t.bookingId }),
      db.collection('events').findOne({ _id: t.eventId }),
      db.collection('tickets').find({ bookingId: t.bookingId }, { projection: { _id: 1 } }).sort({ _id: 1 }).toArray(),
    ]);
    const organizer = await db.collection('users').findOne({ _id: event.organizerId }, { projection: { name: 1 } });
    const ticket = {
      id: t._id,
      reference: t.reference,
      status: t.status,
      checkedInAt: t.checkedInAt ?? null,
      priceCents: t.priceCents,
      ticketType: type.name,
      attendeeName: attendee.name,
      bookingId: booking._id,
      bookingReference: booking.reference,
      bookingStatus: booking.status,
      eventId: event._id,
      eventTitle: event.title,
      startsAt: event.startsAt,
      venue: event.venue,
      imageUrl: event.imageUrl ?? null,
      category: event.category,
      eventStatus: event.status,
      organizerName: organizer.name,
      // A cancelled ticket gets no QR at all, so it can't be shown at the door by mistake.
      qr: t.status === 'cancelled' ? null : tokenFor(t.tokenNonce),
      siblings: siblings.map((s) => s._id),
    };
    res.set('Cache-Control', 'no-store').json({ ticket });
  });

  return r;
}
