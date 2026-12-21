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

// ImageKit, where the deployed API keeps uploaded images: both settings, or none. The private key stays on
// the server; it must never go into a VITE_ variable, which would put it in the front-end code.
export function imagekitConfig(env = process.env) {
  const privateKey = env.IMAGEKIT_PRIVATE_KEY?.trim();
  const urlEndpoint = env.IMAGEKIT_URL_ENDPOINT?.trim().replace(/\/+$/, '');
  if (!privateKey && !urlEndpoint) return null;
  if (!privateKey || !urlEndpoint) throw new Error('ImageKit is only partly configured: set both IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT');
  if (!privateKey.startsWith('private_')) throw new Error('IMAGEKIT_PRIVATE_KEY must be the ImageKit private key (it starts with "private_")');
  if (!/^https:\/\/[^\s/]+\/\S*$/.test(`${urlEndpoint}/`)) throw new Error('IMAGEKIT_URL_ENDPOINT must be an https address such as https://ik.imagekit.io/your_imagekit_id');
  return { privateKey, urlEndpoint };
}

// What the deployed API can't run without, checked at startup so a mistake fails the deploy, not a request.
export function checkProductionConfig(env = process.env) {
  // Every QR credential depends on this secret; a new one would invalidate every ticket already issued.
  if (!env.TICKET_SECRET?.trim()) throw new Error('TICKET_SECRET must be set when NODE_ENV=production (see server/.env.example)');
  if (!corsOrigins(env).length) throw new Error('CORS_ORIGINS must list the attendee and organizer site origins when NODE_ENV=production');
  // The host's disk is wiped on every restart, so images must go to ImageKit.
  if (!imagekitConfig(env)) throw new Error('IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT must be set when NODE_ENV=production: uploaded images are kept in ImageKit');
}
