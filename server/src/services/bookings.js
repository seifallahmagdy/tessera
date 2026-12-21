import { MAX_TICKETS_PER_BOOKING } from '@tessera/shared/constants.js';
import { nextId, now, tx } from '../db.js';
import { fail, integer, isUniqueViolation } from '../http.js';
import { newBookingReference, newCredential, newTicketReferences } from './tickets.js';

// Normalises the client's order. Prices are never taken from the client.
export function parseItems(items) {
  if (!Array.isArray(items) || items.length === 0) fail(400, 'Choose at least one ticket', { field: 'items' });
  const merged = new Map();
  for (const item of items) {
    const typeId = integer(item?.ticketTypeId, 'items', 'Ticket type', { min: 1 });
    const qty = integer(item?.quantity, 'items', 'Quantity', { min: 1, max: MAX_TICKETS_PER_BOOKING });
    merged.set(typeId, (merged.get(typeId) ?? 0) + qty);
  }
  const total = [...merged.values()].reduce((a, b) => a + b, 0);
  if (total > MAX_TICKETS_PER_BOOKING) fail(400, `You can book up to ${MAX_TICKETS_PER_BOOKING} tickets at a time`, { field: 'items' });
  return [...merged].map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }));
}

// Allocates tickets atomically. Either every requested ticket is reserved and issued,
// or nothing changes (any failure aborts the whole transaction).
export async function createBooking(db, userId, eventId, items, idempotencyKey = null) {
  const bookings = db.collection('booking');
  const replay = async (session) => {
    const previous = idempotencyKey && (await bookings.findOne({ userId, idempotencyKey }, { session, projection: { _id: 1 } }));
    return previous ? { id: previous._id, replayed: true } : null;
  };
  try {
    return await tx(db, async (session) => {
      const previous = await replay(session);
      if (previous) return previous;

      const events = db.collection('events');
      const event = await events.findOne({ _id: eventId }, { session, projection: { status: 1, startsAt: 1 } });
      if (!event) fail(404, 'Event not found');
      if (event.status !== 'published') fail(409, 'This event has been cancelled');
      if (event.startsAt <= now()) fail(409, 'Booking has closed because this event has started');
      // Writing the event document makes this booking and a concurrent cancellation of the same
      // event conflict, so MongoDB lets only one of them commit and retries the other.
      await events.updateOne({ _id: eventId }, { $inc: { bookingSeq: 1 } }, { session });

      const ticketTypes = db.collection('ticket_types');
      const types = new Map(
        (await ticketTypes.find({ _id: { $in: items.map((i) => i.ticketTypeId) }, eventId }, { session }).toArray()).map((t) => [t._id, t]),
      );
      const lines = [];
      for (const { ticketTypeId, quantity } of items) {
        const type = types.get(ticketTypeId);
        if (!type) fail(400, 'That ticket type is not part of this event', { field: 'items' });
        // The guard `sold + quantity <= quantity available` makes the check and the reservation one operation.
        const { modifiedCount } = await ticketTypes.updateOne(
          { _id: type._id, $expr: { $lte: [{ $add: ['$sold', quantity] }, '$quantity'] } },
          { $inc: { sold: quantity } },
          { session },
        );
        if (modifiedCount !== 1) {
          const remaining = type.quantity - type.sold;
          fail(409, remaining === 0 ? `${type.name} tickets are sold out` : `Only ${remaining} ${type.name} ticket${remaining === 1 ? '' : 's'} left`, {
            code: 'insufficient_inventory',
            ticketTypeId: type._id,
            remaining,
          });
        }
        lines.push({ type, quantity });
      }

      const count = lines.reduce((n, l) => n + l.quantity, 0);
      const bookingId = await nextId(db, 'booking');
      const firstTicketId = await nextId(db, 'tickets', count);
      const [reference, ticketRefs] = [await newBookingReference(db, session), await newTicketReferences(db, count, session)];
      await bookings.insertOne(
        {
          _id: bookingId,
          reference,
          userId,
          eventId,
          status: 'confirmed',
          totalCents: lines.reduce((sum, l) => sum + l.type.priceCents * l.quantity, 0),
          ...(idempotencyKey && { idempotencyKey }),
          createdAt: now(),
          cancelledAt: null,
        },
        { session },
      );
      const tickets = lines.flatMap(({ type, quantity }) => Array.from({ length: quantity }, () => type));
      await db.collection('tickets').insertMany(
        tickets.map((type, i) => {
          const { nonce, tokenHash } = newCredential();
          return {
            _id: firstTicketId + i,
            bookingId,
            eventId,
            ticketTypeId: type._id,
            userId,
            reference: ticketRefs[i],
            tokenNonce: nonce,
            tokenHash,
            priceCents: type.priceCents,
            status: 'valid',
            checkedInAt: null,
            checkedInBy: null,
          };
        }),
        { session },
      );
      return { id: bookingId, replayed: false };
    });
  } catch (err) {
    // Two identical retries in flight: the unique index admits one booking and the other replays it.
    if (isUniqueViolation(err) && err.keyPattern?.idempotencyKey) {
      const previous = await replay();
      if (previous) return previous;
    }
    throw err;
  }
}

// Cancels a whole booking. The conditional status update is the "exactly once" gate:
// a repeated or concurrent cancel matches nothing and restores nothing.
export function cancelBooking(db, userId, bookingId) {
  return tx(db, async (session) => {
    const bookings = db.collection('booking');
    const tickets = db.collection('tickets');
    const booking = await bookings.findOne({ _id: bookingId, userId }, { session });
    if (!booking) fail(404, 'Booking not found');
    if (booking.status !== 'confirmed') fail(409, 'This booking is already cancelled');
    const event = await db.collection('events').findOne({ _id: booking.eventId }, { session, projection: { startsAt: 1 } });
    if (event.startsAt <= now()) fail(409, 'Bookings cannot be cancelled after the event has started');
    if (await tickets.countDocuments({ bookingId, status: 'used' }, { session })) {
      fail(409, 'A ticket in this booking has already been used, so it cannot be cancelled');
    }

    const gate = await bookings.updateOne({ _id: bookingId, status: 'confirmed' }, { $set: { status: 'cancelled', cancelledAt: now() } }, { session });
    if (gate.modifiedCount !== 1) fail(409, 'This booking is already cancelled');

    const perType = await tickets
      .aggregate([{ $match: { bookingId, status: 'valid' } }, { $group: { _id: '$ticketTypeId', n: { $sum: 1 } } }], { session })
      .toArray();
    await tickets.updateMany({ bookingId, status: 'valid' }, { $set: { status: 'cancelled' } }, { session });
    for (const { _id, n } of perType) await db.collection('ticket_types').updateOne({ _id }, { $inc: { sold: -n } }, { session });
  });
}
