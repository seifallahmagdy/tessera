import './env.js';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { checkProductionConfig, corsOrigins, imagekitConfig, IS_PRODUCTION, PORT, UPLOAD_DIR } from './config.js';
import { closeDb, connectDb, resolveDbTarget } from './db.js';
import { ensureSchema } from './schema.js';
import { createSummarizer, SUMMARY_MODEL } from './services/summary.js';
import { checkTicketSecret } from './services/tickets.js';
import { diskStorage, imagekitStorage } from './storage.js';

// Fail at startup, not at the first booking or upload: TICKET_SECRET, CORS_ORIGINS and ImageKit (config.js).
if (IS_PRODUCTION) checkProductionConfig();

// Throws before connecting unless MONGODB_DB=tickets-system-dev and NODE_ENV is development, or
// production with the restricted Atlas user on the expected cluster (db.js).
const target = resolveDbTarget();
const db = await connectDb(target);
await ensureSchema(db); // creates missing collections, validators and indexes; never seeds or deletes
const tickets = IS_PRODUCTION ? await checkTicketSecret(db) : null;
if (tickets && tickets.matched < tickets.checked) {
  await closeDb(db);
  throw new Error(`TICKET_SECRET does not match the tickets already issued (${tickets.matched} of ${tickets.checked} recent tickets verify). Use the existing secret; a new one would invalidate every QR code.`);
}

const attendee = fileURLToPath(new URL('../../attendee/dist', import.meta.url));
const organizer = fileURLToPath(new URL('../../organizer/dist', import.meta.url));
const built = existsSync(attendee) && existsSync(organizer);

const summarize = createSummarizer();
const imagekit = IS_PRODUCTION ? imagekitConfig() : null; // development keeps images on disk even if ImageKit is set for the migration script
const storage = imagekit ? imagekitStorage(imagekit, db) : diskStorage(UPLOAD_DIR);
const app = createApp({ db, summarize, storage, corsOrigins: corsOrigins(), staticDirs: built ? { attendee, organizer } : null });

const server = app.listen(PORT, () => {
  console.log(`Tessera API on http://localhost:${PORT}  (MongoDB database: ${target.dbName})`);
  console.log(summarize ? `AI summaries: enabled (${SUMMARY_MODEL})` : 'AI summaries: not configured (set GEMINI_API_KEY to enable)');
  console.log(imagekit ? `Uploaded images: ImageKit (${imagekit.urlEndpoint})` : `Uploaded images: ${UPLOAD_DIR}`);
  if (tickets) console.log(`Ticket secret: verified against ${tickets.checked} existing tickets`);
  if (built) console.log(`Attendee app: http://localhost:${PORT}/   Organizer app: http://localhost:${PORT}/organizer/`);
});

// Graceful shutdown: stop accepting requests, let running ones finish, then close the connection pool.
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: shutting down`);
    server.close(async () => {
      await closeDb(db);
      process.exit(0);
    });
    server.closeIdleConnections();
    setTimeout(() => process.exit(1), 10_000).unref(); // don't hang on a stuck connection
  });
}
