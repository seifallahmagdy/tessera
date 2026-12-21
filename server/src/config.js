import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Uploaded images and the development ticket secret. (data/tessera.db is the old SQLite database,
// no longer used by the app and kept only as a rollback copy.)
export const DATA_DIR = process.env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url));
export const UPLOAD_DIR = join(DATA_DIR, 'uploads');
export const PORT = Number(process.env.PORT) || 4000;
export const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Front-end sites allowed to call the API from another origin: the two Cloudflare Pages apps, as exact
// origins in CORS_ORIGINS (comma-separated). Development also allows the Vite dev servers, which
// normally go through their proxy and don't need it.
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:5174'];

export function corsOrigins(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const listed = (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const origin of listed) {
    let parsed = null;
    try {
      parsed = new URL(origin);
    } catch {
      // Reported below.
    }
    if (origin.includes('*') || parsed?.origin !== origin || (production && parsed.protocol !== 'https:')) {
      throw new Error(`CORS_ORIGINS entry "${origin}" must be an exact ${production ? 'https ' : ''}origin such as https://tessera-attendee.pages.dev (no wildcard, path or trailing slash)`);
    }
  }
  return production ? listed : [...new Set([...listed, ...DEV_ORIGINS])];
}

// Cloudflare R2 bucket for uploaded images (S3-compatible API): all four settings, or none.
const R2_KEYS = ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'];

export function r2Config(env = process.env) {
  const missing = R2_KEYS.filter((key) => !env[key]?.trim());
  if (missing.length === R2_KEYS.length) return null;
  if (missing.length) throw new Error(`R2 is only partly configured: also set ${missing.join(', ')}`);
  const [accountId, bucket, accessKeyId, secretAccessKey] = R2_KEYS.map((key) => env[key].trim());
  return { accountId, bucket, accessKeyId, secretAccessKey };
}

// What the deployed API can't run without, checked at startup so a mistake fails the deploy, not a request.
export function checkProductionConfig(env = process.env) {
  // Every QR credential depends on this secret; a new one would invalidate every ticket already issued.
  if (!env.TICKET_SECRET?.trim()) throw new Error('TICKET_SECRET must be set when NODE_ENV=production (see server/.env.example)');
  if (!corsOrigins(env).length) throw new Error('CORS_ORIGINS must list the attendee and organizer site origins when NODE_ENV=production');
  // The host's disk is wiped on every restart, so images must go to R2.
  if (!r2Config(env)) throw new Error(`${R2_KEYS.join(', ')} must be set when NODE_ENV=production: uploaded images are kept in Cloudflare R2`);
}
