import { now } from '../db.js';
import { fail, isUniqueViolation, oneOf, text } from '../http.js';

// One report per reporter, person and event. "Other" needs an explanation; the rest may add one.
export async function createFlag(db, { reporterId, targetId, eventId, body, reasons }) {
  const reason = oneOf(body?.reason, 'reason', 'Reason', reasons.map((r) => r.id));
  const details = text(body?.details, 'details', 'Details', { min: 5, max: 500, optional: reason !== 'other' });
  try {
    await db.collection('flags').insertOne({ reporterId, targetId, eventId, reason, details, createdAt: now() });
  } catch (err) {
    if (isUniqueViolation(err)) fail(409, 'You have already reported this person for this event');
    throw err;
  }
}
