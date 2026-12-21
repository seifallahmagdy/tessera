// Adds demo data to the development database. Run with `npm run seed:dev`.
// Idempotent and non-destructive: each demo account and event is created only if it doesn't exist
// yet, and an event's bookings, check-ins, reviews and reports are added only when the event is
// created. Running it again adds nothing. It never deletes or overwrites anything.
// Every demo account uses the password below; these are test values for local use only.
import { hashPassword } from './auth.js';
import { closeDb, connectDb, nextId, resolveDbTarget } from './db.js';
import { ensureSchema } from './schema.js';
import { cancelBooking, createBooking } from './services/bookings.js';
import { cancelEvent, createEvent } from './services/events.js';
import { checkIn } from './services/tickets.js';

export const DEMO_PASSWORD = 'tessera-demo';

export async function seedDemoData(db) {
const passwordHash = await hashPassword(DEMO_PASSWORD);

const user = async (role, name, email) => {
  const existing = await db.collection('users').findOne({ email, role }, { projection: { _id: 1 } });
  if (existing) return existing._id;
  const id = await nextId(db, 'users');
  await db.collection('users').insertOne({ _id: id, role, name, email, passwordHash, createdAt: new Date() });
  return id;
};

const nileNights = await user('organizer', 'Nile Nights Collective', 'organizer@tessera.test');
const techHub = await user('organizer', 'Cairo Tech Hub', 'techhub@tessera.test');

const laila = await user('attendee', 'Laila Hassan', 'attendee@tessera.test');
const others = [];
for (const [name, email] of [
  ['Omar Farouk', 'omar@tessera.test'],
  ['Nour Adel', 'nour@tessera.test'],
  ['Karim Saleh', 'karim@tessera.test'],
  ['Mariam Youssef', 'mariam@tessera.test'],
  ['Youssef Amin', 'youssef@tessera.test'],
  ['Salma Ibrahim', 'salma@tessera.test'],
  ['Hassan Mostafa', 'hassan@tessera.test'],
]) others.push(await user('attendee', name, email));
const [omar, nour, karim, mariam, youssef, salma, hassan] = others;

function at(days, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}
const img = (id) => `https://images.unsplash.com/photo-${id}?w=1600&q=80&auto=format&fit=crop`;
const egp = (pounds) => pounds * 100;

async function event(organizerId, data) {
  const existing = await db.collection('events').findOne({ organizerId, title: data.title }, { projection: { _id: 1 } });
  if (existing) return { id: existing._id, created: false };
  const id = await createEvent(db, organizerId, { ...data, ticketTypes: data.ticketTypes.map(([name, price, quantity]) => ({ name, priceCents: egp(price), quantity })) });
  const types = Object.fromEntries((await db.collection('ticket_types').find({ eventId: id }).toArray()).map((t) => [t.name, t._id]));
  return { id, types, created: true };
}
// Only events created in this run get their demo bookings, so a second run books nothing twice.
const book = async (userId, ev, lines) =>
  ev.created ? (await createBooking(db, userId, ev.id, Object.entries(lines).map(([name, quantity]) => ({ ticketTypeId: ev.types[name], quantity })))).id : null;
const admit = async (organizerId, ev, bookingId) => {
  for (const t of await db.collection('tickets').find({ bookingId }).toArray()) await checkIn(db, organizerId, ev.id, t.reference);
};

// ---- Events ---------------------------------------------------------------------------------

const sunset = await event(nileNights, {
  title: 'Nile Sunset Sessions: Live on the Water',
  description:
    'An evening of live acoustic sets on a moored dahabiya as the sun drops behind the Cairo skyline. Three local acts, a small bar on deck and the best view in the city.\n\nDoors open 45 minutes before the first set. VIP includes reserved upper-deck seating and a welcome drink.',
  category: 'music',
  startsAt: at(6, 19, 30),
  venue: 'Felucca Dock, Corniche El Nil, Garden City',
  imageUrl: img('1470229722913-7c0e2dbbafd3'),
  ticketTypes: [['General Admission', 350, 200], ['VIP Deck', 900, 40]],
});

const oud = await event(nileNights, {
  title: 'Oud & Strings Under the Stars',
  description:
    'A candle-lit open-air concert pairing classical oud with a string quartet. Expect reimagined Arabic standards, two premieres and a short interval with mint tea.',
  category: 'music',
  startsAt: at(3, 21),
  venue: 'Al-Azhar Park Amphitheatre',
  imageUrl: img('1459749411175-04bf5292ceea'),
  ticketTypes: [['General', 250, 300], ['Front Row', 600, 50]],
});

const rooftop = await event(nileNights, {
  title: 'Rooftop Electronic Night',
  description:
    'Deep house and melodic techno on one of Zamalek’s highest rooftops, with a full lighting rig and a late finish. Early Bird tickets went fast — General Admission is still available.',
  category: 'music',
  startsAt: at(27, 22),
  venue: 'Sky Lounge, 26th of July Corridor, Zamalek',
  imageUrl: img('1492684223066-81342ee5ff30'),
  ticketTypes: [['Early Bird', 400, 100], ['General Admission', 550, 200]],
});

const comedy = await event(nileNights, {
  title: 'Stand-up Night: Laugh Out Cairo',
  description: 'Five comedians, one host and a room that holds 120 people. Mostly English with some Arabic sets. Recommended for ages 16+.',
  category: 'comedy',
  startsAt: at(5, 20),
  venue: 'Room Art Space, Garden City',
  imageUrl: img('1527224857830-43a7acc85260'),
  ticketTypes: [['General Admission', 200, 120]],
});

const hamlet = await event(nileNights, {
  title: 'Hamlet — A Modern Staging',
  description:
    'A stripped-back, modern-dress production of Shakespeare’s tragedy, performed in English with Arabic surtitles. Running time about 2 hours 40 minutes including one interval.',
  category: 'arts',
  startsAt: at(17, 19),
  venue: 'Cairo Opera House, Small Hall, Zamalek',
  imageUrl: img('1503095396549-807759245b35'),
  ticketTypes: [['Balcony', 180, 150], ['Stalls', 380, 200], ['VIP Box', 1500, 12]],
});

const food = await event(nileNights, {
  title: 'Downtown Street Food Festival',
  description:
    'Forty vendors, from koshary to Korean fried chicken, plus live music and a kids’ corner. The Tasting Pass includes eight dishes from a curated list.',
  category: 'food',
  startsAt: at(9, 13),
  venue: 'Cairo Festival City, New Cairo',
  imageUrl: img('1555939594-58d7cb561ad1'),
  ticketTypes: [['Day Pass', 120, 800], ['Tasting Pass', 450, 100]],
});

const books = await event(nileNights, {
  title: 'Community Book Swap & Coffee',
  description: 'Bring up to five books, leave with five new ones. Free entry, coffee at cost, and a short reading from a local author at noon.',
  category: 'community',
  startsAt: at(2, 11),
  venue: 'Diwan Bookstore, Zamalek',
  imageUrl: img('1529156069898-49953e39b3ac'),
  ticketTypes: [['Free Entry', 0, 60]],
});

const cinema = await event(nileNights, {
  title: 'Open-Air Cinema: Classics Night',
  description: 'A double bill of restored Egyptian classics on a big screen in the garden, with blankets and popcorn provided.',
  category: 'arts',
  startsAt: at(11, 20),
  venue: 'The Garden, Darb 1718, Old Cairo',
  imageUrl: img('1517457373958-b7bdd4587205'),
  ticketTypes: [['General Admission', 150, 150]],
});

const jazz = await event(nileNights, {
  title: 'Jazz at the Citadel',
  description:
    'An evening of jazz standards and Arabic jazz fusion in the courtyard of the Citadel, with the city lights below.',
  category: 'music',
  startsAt: at(1, 20),
  venue: 'Salah El Din Citadel, Mokattam',
  imageUrl: img('1511578314322-379afb476865'),
  ticketTypes: [['General Admission', 300, 300], ['VIP', 800, 30]],
});

const summit = await event(techHub, {
  title: 'Cairo Frontend Summit 2026',
  description:
    'A one-day conference on building fast, accessible web apps: 10 talks, 3 workshops and a hiring fair. Student tickets require a valid student ID at the door.',
  category: 'tech',
  startsAt: at(12, 10),
  venue: 'The Greek Campus, Downtown Cairo',
  imageUrl: img('1540575467063-178a50c2df87'),
  ticketTypes: [['Student', 150, 120], ['General', 400, 250], ['VIP', 1200, 30]],
});

const workshop = await event(techHub, {
  title: 'Intro to Product Design Workshop',
  description: 'A hands-on evening workshop covering user interviews, wireframes and quick prototyping in Figma. Bring a laptop. Limited to 25 seats.',
  category: 'workshops',
  startsAt: at(8, 17),
  venue: 'Cairo Tech Hub, Road 9, Maadi',
  imageUrl: img('1556761175-5973dc0f32e7'),
  ticketTypes: [['Seat', 250, 25]],
});

const run = await event(techHub, {
  title: 'Sunrise 10K by the Pyramids',
  description: 'A timed 10K route with the pyramids on the horizon. Includes a race bib, medal, water stations and breakfast at the finish.',
  category: 'sports',
  startsAt: at(21, 6),
  venue: 'Giza Plateau, Gate 2',
  imageUrl: img('1461896836934-ffe607ba8211'),
  ticketTypes: [['Runner', 300, 500]],
});

// ---- Bookings -----------------------------------------------------------------------------

await book(laila, sunset, { 'General Admission': 1, 'VIP Deck': 1 });
await book(laila, summit, { Student: 1 });
const lailaComedy = await book(laila, comedy, { 'General Admission': 2 });
if (lailaComedy) await cancelBooking(db, laila, lailaComedy);
await book(laila, cinema, { 'General Admission': 2 });

for (const [who, lines] of [
  [omar, { 'General Admission': 4 }],
  [nour, { 'VIP Deck': 2 }],
  [karim, { 'General Admission': 3 }],
  [mariam, { 'General Admission': 2, 'VIP Deck': 1 }],
]) await book(who, sunset, lines);
for (const who of others) await book(who, oud, { General: 2 });
await book(salma, oud, { 'Front Row': 2 });
for (let i = 0; i < 10; i++) await book(others[i % others.length], rooftop, { 'Early Bird': 10 });
await book(youssef, rooftop, { 'General Admission': 3 });
for (const [who, qty] of [[omar, 5], [nour, 4], [karim, 5], [mariam, 4], [salma, 4]]) await book(who, workshop, { Seat: qty });
await book(hassan, hamlet, { Stalls: 2 });
await book(karim, food, { 'Tasting Pass': 2 });
await book(mariam, books, { 'Free Entry': 1 });
await book(omar, cinema, { 'General Admission': 3 });
await book(youssef, summit, { General: 2 });
await book(hassan, run, { Runner: 1 });

if (cinema.created) {
  await cancelEvent(db, nileNights, cinema.id, 'The venue’s garden is closed for urgent repairs. All bookings have been cancelled and will not be charged.');
}

// Past event: bookings and check-ins happen while it is upcoming, then it moves into the past,
// followed by its ratings, comments and a report. All of it only when the event is new.
if (jazz.created) {
  const jazzBookings = [];
  for (const [who, lines] of [
    [laila, { 'General Admission': 1 }],
    [omar, { 'General Admission': 2 }],
    [nour, { VIP: 1 }],
    [karim, { 'General Admission': 1 }],
    [mariam, { 'General Admission': 2 }],
    [youssef, { VIP: 1 }],
    [salma, { 'General Admission': 1 }],
    [hassan, { 'General Admission': 1 }],
  ]) jazzBookings.push([who, await book(who, jazz, lines)]);
  for (const [who, bookingId] of jazzBookings) if (who !== hassan) await admit(nileNights, jazz, bookingId);
  await db.collection('events').updateOne({ _id: jazz.id }, { $set: { startsAt: new Date(at(-4, 20)) } });

  const rate = (who, stars) => db.collection('reviews').insertOne({ kind: 'rating', userId: who, eventId: jazz.id, stars, createdAt: new Date(), updatedAt: new Date() });
  for (const [who, stars] of [[omar, 5], [nour, 4], [karim, 3], [mariam, 5], [youssef, 4], [salma, 2]]) await rate(who, stars);

  const comment = async (who, body, minutesAgo) =>
    db.collection('reviews').insertOne({ _id: await nextId(db, 'reviews'), kind: 'comment', eventId: jazz.id, userId: who, body, createdAt: new Date(Date.now() - minutesAgo * 60_000) });
  await comment(omar, 'The setting was unreal — playing in the Citadel courtyard with the whole city lit up below. The quartet’s take on Fairuz was the highlight.', 5200);
  await comment(nour, 'VIP seating was worth it, great view of the stage. The sound was a bit muddy for the first set but they fixed it after the break.', 5100);
  await comment(karim, 'Great music but the queue at the entrance took almost 40 minutes. Scanning was fast once we got to the front, the bottleneck was the security check.', 4900);
  await comment(mariam, 'Loved every minute. The saxophonist was incredible and the crowd was really respectful. Would come again.', 4700);
  await comment(youssef, 'Good night overall. Drinks were overpriced and ran out of water by 10pm, which is not ok on a warm evening.', 4500);
  await comment(salma, 'Honestly a bit disappointing — the event started 50 minutes late with no announcement and we left before the encore. Music itself was fine.', 4300);
  await comment(laila, 'First time at the Citadel at night and it was magical. Easy entry with the QR ticket.', 4100);

  await db.collection('flags').insertOne({
    reporterId: nileNights, targetId: hassan, eventId: jazz.id, reason: 'no_show', details: 'Booked a ticket but did not attend and did not cancel.', createdAt: new Date(),
  });
}

const count = (name) => db.collection(name).countDocuments();
return { events: await count('events'), users: await count('users'), tickets: await count('tickets') };
}

// Command line: `npm run seed:dev`. Refuses to start unless NODE_ENV=development and MONGODB_DB=tickets-system-dev.
if (import.meta.main) {
  await import('./env.js'); // loaded here, not at import time, so tests never read server/.env
  const target = resolveDbTarget();
  const db = await connectDb(target);
  try {
    await ensureSchema(db);
    const before = await db.collection('events').countDocuments();
    const n = await seedDemoData(db);
    console.log(`${target.dbName}: ${n.events - before} demo events added (${n.events} events, ${n.users} users, ${n.tickets} tickets in total)`);
    console.log(`Demo password for every demo account: ${DEMO_PASSWORD}`);
    console.log('  Attendee:  attendee@tessera.test (Laila Hassan)');
    console.log('  Organizer: organizer@tessera.test (Nile Nights Collective), techhub@tessera.test (Cairo Tech Hub)');
  } finally {
    await closeDb(db);
  }
}
