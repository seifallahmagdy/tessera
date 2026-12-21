// Copies the event images in server/data/uploads to the Cloudflare R2 bucket under the same names, so
// their stored /uploads/<name> addresses keep working on the deployed API. Local files are only read,
// never changed or deleted, and files already in the bucket are skipped, so it is safe to run again.
//   npm run migrate:uploads              dry run: checks every file and lists what would be copied
//   npm run migrate:uploads -- --apply   copies the files that are not in the bucket yet
// R2 settings come from server/.env (R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_IMAGE_BYTES, r2Storage, sniffImage, UPLOAD_NAME } from './storage.js';

// storage may be null for a dry run without R2 settings: files are then checked but not looked up.
export async function migrateUploads({ dir, storage, apply, log = console.log }) {
  const result = { copied: [], toCopy: [], alreadyThere: [], invalid: [] };
  const names = readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name).sort();
  for (const name of names) {
    const buf = readFileSync(join(dir, name));
    const ext = UPLOAD_NAME.exec(name)?.[1];
    if (!ext || buf.length > MAX_IMAGE_BYTES || sniffImage(buf) !== ext) {
      result.invalid.push(name);
      log(`skip    ${name} (not an image the upload route would have stored)`);
    } else if (storage && (await storage.has(name))) {
      result.alreadyThere.push(name);
      log(`exists  ${name}`);
    } else if (!apply) {
      result.toCopy.push(name);
      log(`to copy ${name} (${Math.ceil(buf.length / 1024)} KiB)`);
    } else {
      await storage.save(name, buf);
      result.copied.push(name);
      log(`copied  ${name}`);
    }
  }
  return result;
}

if (import.meta.main) {
  await import('./env.js');
  const { r2Config, UPLOAD_DIR } = await import('./config.js');
  const apply = process.argv.includes('--apply');
  const config = r2Config();
  if (apply && !config) {
    console.error('Set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in server/.env first.');
    process.exit(1);
  }
  console.log(apply ? `Copying ${UPLOAD_DIR} to R2 bucket "${config.bucket}"` : `DRY RUN: nothing is uploaded. Folder: ${UPLOAD_DIR}`);
  if (!apply && !config) console.log('R2 is not configured, so the bucket is not checked for files that are already there.');
  const r = await migrateUploads({ dir: UPLOAD_DIR, storage: config && r2Storage(config), apply });
  console.log(`\n${apply ? `${r.copied.length} copied` : `${r.toCopy.length} to copy`}, ${r.alreadyThere.length} already in the bucket, ${r.invalid.length} skipped.`);
  if (!apply && r.toCopy.length) console.log('Run again with --apply to copy them. Local files are never deleted.');
  if (r.invalid.length) process.exitCode = 1;
}
