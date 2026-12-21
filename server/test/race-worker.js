// Worker thread for the concurrency tests: its own database connection, calling the real services.
import { parentPort, workerData } from 'node:worker_threads';
import { closeDb, connectDb } from '../src/db.js';
import { createBooking } from '../src/services/bookings.js';
import { checkIn } from '../src/services/tickets.js';

process.env.TICKET_SECRET = 'test-only-secret';
const db = await connectDb(workerData.target);
parentPort.postMessage('ready');
Atomics.wait(new Int32Array(workerData.gate), 0, 0);

let ok = 0;
let rejected = 0;
for (let i = 0; i < workerData.attempts; i++) {
  if (workerData.op === 'book') {
    try {
      await createBooking(db, workerData.userId, workerData.eventId, [{ ticketTypeId: workerData.typeId, quantity: workerData.quantity }]);
      ok++;
    } catch (err) {
      if (err.status !== 409) throw err;
      rejected++;
    }
  } else {
    const { status } = await checkIn(db, workerData.organizerId, workerData.eventId, workerData.code);
    if (status === 200) ok++;
    else rejected++;
  }
}
await closeDb(db);
parentPort.postMessage({ ok, rejected });
