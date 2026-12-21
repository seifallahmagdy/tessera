// Moves the event images that events still point at as /uploads/<name> (files in server/data/uploads) to
// ImageKit, then points those events at their ImageKit addresses. Database: tickets-system-dev only, through
// the same target check as the server (db.js). Local files are only read, never changed or deleted. Images
// already in ImageKit (recorded in the `images` collection) are not uploaded again, so it is safe to rerun.
//   npm run migrate:uploads              dry run: reads files and events, uploads and changes nothing
//   npm run migrate:uploads -- --apply   uploads the images events use, then updates those events
// ImageKit settings come from server/.env (IMAGEKIT_PRIVATE_KEY, IMAGEKIT_URL_ENDPOINT).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { imagekitStorage, MAX_IMAGE_BYTES, sniffImage, UPLOAD_NAME } from './storage.js';

// storage is only needed (and only used) with apply.
export async function migrateUploads({ dir, db, storage, apply, log = console.log }) {
  const result = { uploaded: [], toUpload: [], alreadyThere: [], unused: [], invalid: [], missing: [], eventsUpdated: 0, eventsToUpdate: 0 };
  const users = new Map(); // file name -> ids of the events that show it
  for (const e of await db.collection('events').find({ imageUrl: /^\/uploads\// }, { projection: { imageUrl: 1 } }).toArray()) {
    const name = e.imageUrl.slice('/uploads/'.length);
    users.set(name, [...(users.get(name) ?? []), e._id]);
  }
  const files = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name).sort() : [];
  for (const [name, ids] of users) {
    if (!files.includes(name)) {
      result.missing.push(name);
      log(`missing   ${name}: events ${ids.join(', ')} use it, but it isn't in ${dir}; those events are left as they are`);
    }
  }

  for (const name of files) {
    const ids = users.get(name);
    if (!ids) {
      result.unused.push(name);
      log(`unused    ${name} (no event shows it; stays on disk only)`);
      continue;
    }
    const buf = readFileSync(join(dir, name));
    const ext = UPLOAD_NAME.exec(name)?.[1];
    if (!ext || buf.length > MAX_IMAGE_BYTES || sniffImage(buf) !== ext) {
      result.invalid.push(name);
      log(`invalid   ${name} (not an image the upload route would have stored); events ${ids.join(', ')} are left as they are`);
      continue;
    }
    let url = (await db.collection('images').findOne({ _id: name }))?.url; // uploaded by an earlier run
    if (url) {
      result.alreadyThere.push(name);
      log(`in ImageKit ${name}`);
    } else if (!apply) {
      result.toUpload.push(name);
      log(`to upload ${name} (${Math.ceil(buf.length / 1024)} KiB), shown by events ${ids.join(', ')}`);
    } else {
      url = await storage.save(name, buf);
      result.uploaded.push(name);
      log(`uploaded  ${name} -> ${url}`);
    }
    if (!apply) {
      result.eventsToUpdate += ids.length;
      continue;
    }
    // Only the exact old address is replaced, so an event that changed its image meanwhile is left alone.
    const { modifiedCount } = await db.collection('events').updateMany({ imageUrl: `/uploads/${name}` }, { $set: { imageUrl: url } });
    result.eventsUpdated += modifiedCount;
    log(`          events ${ids.join(', ')} now use it`);
  }
  return result;
}

if (import.meta.main) {
  await import('./env.js');
  const { imagekitConfig, UPLOAD_DIR } = await import('./config.js');
  const { closeDb, connectDb, resolveDbTarget } = await import('./db.js');
  const { ensureSchema } = await import('./schema.js');
  const apply = process.argv.includes('--apply');
  const config = imagekitConfig();
  if (apply && !config) {
    console.error('Set IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT in server/.env first.');
    process.exit(1);
  }
  const target = resolveDbTarget(); // refuses anything but tickets-system-dev
  const db = await connectDb(target);
  try {
    if (apply) await ensureSchema(db); // creates the `images` collection if the deployed API hasn't yet
    console.log(apply
      ? `Moving images from ${UPLOAD_DIR} to ImageKit (${config.urlEndpoint}). Database: ${target.dbName}`
      : `DRY RUN: nothing is uploaded or changed. Folder: ${UPLOAD_DIR}. Database: ${target.dbName}`);
    const r = await migrateUploads({ dir: UPLOAD_DIR, db, storage: apply ? imagekitStorage(config, db) : null, apply });
    console.log(apply
      ? `\n${r.uploaded.length} uploaded, ${r.alreadyThere.length} already in ImageKit, ${r.eventsUpdated} events updated.`
      : `\n${r.toUpload.length} to upload, ${r.alreadyThere.length} already in ImageKit, ${r.eventsToUpdate} events to update.`);
    console.log(`${r.unused.length} files no event uses (left on disk), ${r.invalid.length} invalid, ${r.missing.length} missing. Local files are never deleted.`);
    if (!apply && r.eventsToUpdate) console.log('Run again with --apply to upload them and update those events.');
    if (r.invalid.length || r.missing.length) process.exitCode = 1;
  } finally {
    await closeDb(db);
  }
}
