import { CATEGORIES } from '@tessera/shared/constants.js';
import { nextId, now, tx } from '../db.js';
import { fail, integer, isUniqueViolation, isoDate, oneOf, text } from '../http.js';

const MAX_TICKET_TYPES = 10;

function parseTicketTypes(list) {
  if (!Array.isArray(list) || list.length === 0) fail(400, 'Add at least one ticket type', { field: 'ticketTypes' });
  if (list.length > MAX_TICKET_TYPES) fail(400, `Up to ${MAX_TICKET_TYPES} ticket types per event`, { field: 'ticketTypes' });
  const names = new Set();
  return list.map((t, i) => {
    const field = (name) => `ticketTypes.${i}.${name}`;
    const name = text(t?.name, field('name'), 'Ticket name', { max: 40 });
    if (names.has(name.toLowerCase())) fail(400, 'Each ticket type needs a different name', { field: field('name') });
    names.add(name.toLowerCase());
    return {
      id: t?.id == null ? null : integer(t.id, field('id'), 'Ticket type', { min: 1 }),
      name,
      priceCents: integer(t?.priceCents, field('priceCents'), 'Price', { min: 0, max: 10_000_000 }),
      quantity: integer(t?.quantity, field('quantity'), 'Quantity', { min: 1, max: 100_000 }),
    };
  });
}

// existingStartsAt: the event's current start (ISO string), which may stay as it is even once past.
export function parseEventInput(body, existingStartsAt = null) {
  const startsAt = isoDate(body?.startsAt, 'startsAt', 'Date and time');
  if (startsAt !== existingStartsAt && startsAt <= now().toISOString()) fail(400, 'Choose a date and time in the future', { field: 'startsAt' });
  const imageUrl = text(body?.imageUrl, 'imageUrl', 'Event image', { max: 500 });
  if (!/^\/uploads\/[\w-]+\.(png|jpg|webp)$/.test(imageUrl) && !/^https:\/\/\S+$/.test(imageUrl)) {
    fail(400, 'Upload an image for the event', { field: 'imageUrl' });
  }
  return {
    title: text(body?.title, 'title', 'Title', { min: 3, max: 120 }),
    description: text(body?.description, 'description', 'Description', { min: 20, max: 5000 }),
    category: oneOf(body?.category, 'category', 'Category', CATEGORIES.map((c) => c.id)),
    startsAt,
    venue: text(body?.venue, 'venue', 'Venue', { min: 3, max: 160 }),
    imageUrl,
    ticketTypes: parseTicketTypes(body?.ticketTypes),
  };
}

const eventFields = (input) => ({
  title: input.title,
  description: input.description,
  category: input.category,
  startsAt: new Date(input.startsAt),
  venue: input.venue,
  imageUrl: input.imageUrl,
});

export async function createEvent(db, organizerId, body) {
  const input = parseEventInput(body);
  const id = await nextId(db, 'events');
  const firstTypeId = await nextId(db, 'ticket_types', input.ticketTypes.length);
  const at = now();
  await tx(db, async (session) => {
    await db
      .collection('events')
      .insertOne({ _id: id, organizerId, ...eventFields(input), status: 'published', cancelReason: null, cancelledAt: null, createdAt: at, updatedAt: at }, { session });
    await db
      .collection('ticket_types')
      .insertMany(input.ticketTypes.map((t, i) => ({ _id: firstTypeId + i, eventId: id, name: t.name, priceCents: t.priceCents, quantity: t.quantity, sold: 0 })), { session });
  });
  return id;
}

// Price edits apply to future bookings only; issued tickets keep the price they were bought at.
export function updateEvent(db, organizerId, eventId, body) {
  return tx(db, async (session) => {
    const events = db.collection('events');
    const ticketTypes = db.collection('ticket_types');
    const event = await events.findOne({ _id: eventId, organizerId }, { session });
    if (!event) fail(404, 'Event not found');
    if (event.status === 'cancelled') fail(409, 'Cancelled events cannot be edited');
    const input = parseEventInput(body, event.startsAt.toISOString());

    await events.updateOne({ _id: eventId }, { $set: { ...eventFields(input), updatedAt: now() } }, { session });

    const issued = new Map(
      (await db.collection('tickets').aggregate([{ $match: { eventId } }, { $group: { _id: '$ticketTypeId', n: { $sum: 1 } } }], { session }).toArray()).map((r) => [r._id, r.n]),
    );
    const existing = new Map((await ticketTypes.find({ eventId }, { session }).toArray()).map((t) => [t._id, { ...t, issued: issued.get(t._id) ?? 0 }]));
    const kept = new Set(input.ticketTypes.filter((t) => t.id).map((t) => t.id));
    for (const [id, t] of existing) {
      if (kept.has(id)) continue;
      if (t.issued > 0) fail(409, `${t.name} already has bookings, so it can't be removed`, { field: 'ticketTypes' });
      await ticketTypes.deleteOne({ _id: id }, { session });
    }
    // Park the remaining types under temporary names, so types can swap names without tripping the unique index.
    await ticketTypes.updateMany({ eventId }, [{ $set: { name: { $concat: ['\u0000', { $toString: '$_id' }] } } }], { session });
    const added = input.ticketTypes.filter((t) => !t.id).length;
    let newId = added ? await nextId(db, 'ticket_types', added) : 0;
    try {
      for (const t of input.ticketTypes) {
        if (!t.id) {
          await ticketTypes.insertOne({ _id: newId++, eventId, name: t.name, priceCents: t.priceCents, quantity: t.quantity, sold: 0 }, { session });
          continue;
        }
        const current = existing.get(t.id);
        if (!current) fail(400, 'Unknown ticket type', { field: 'ticketTypes' });
        if (t.quantity < current.sold) {
          fail(409, `${current.name} has ${current.sold} tickets sold, so quantity can't be lower than that`, { field: 'ticketTypes' });
        }
        await ticketTypes.updateOne({ _id: t.id }, { $set: { name: t.name, priceCents: t.priceCents, quantity: t.quantity } }, { session });
      }
    } catch (err) {
      if (isUniqueViolation(err)) fail(400, 'Each ticket type needs a different name', { field: 'ticketTypes' });
      throw err;
    }
  });
}

// Cancelling an event cancels every confirmed booking and invalidates every unused ticket.
export function cancelEvent(db, organizerId, eventId, reason) {
  return tx(db, async (session) => {
    const events = db.collection('events');
    const event = await events.findOne({ _id: eventId, organizerId }, { session, projection: { status: 1, startsAt: 1 } });
    if (!event) fail(404, 'Event not found');
    if (event.status === 'cancelled') fail(409, 'This event is already cancelled');
    if (event.startsAt <= now()) fail(409, 'Events that have already started cannot be cancelled');
    const at = now();
    await events.updateOne({ _id: eventId }, { $set: { status: 'cancelled', cancelReason: reason, cancelledAt: at, updatedAt: at } }, { session });
    const bookings = await db
      .collection('booking')
      .updateMany({ eventId, status: 'confirmed' }, { $set: { status: 'event_cancelled', cancelledAt: at } }, { session });
    // Release the seats of the tickets cancelled here. The status check above makes this run once:
    // a second cancel of the same event is refused before anything changes.
    const perType = await db
      .collection('tickets')
      .aggregate([{ $match: { eventId, status: 'valid' } }, { $group: { _id: '$ticketTypeId', n: { $sum: 1 } } }], { session })
      .toArray();
    const tickets = await db.collection('tickets').updateMany({ eventId, status: 'valid' }, { $set: { status: 'cancelled' } }, { session });
    for (const { _id, n } of perType) await db.collection('ticket_types').updateOne({ _id }, { $inc: { sold: -n } }, { session });
    return { bookingsCancelled: bookings.modifiedCount, ticketsCancelled: tickets.modifiedCount };
  });
}
