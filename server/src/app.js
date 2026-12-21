import express from 'express';
import { join } from 'node:path';
import { authenticate } from './auth.js';
import { HttpError } from './http.js';
import authRoutes from './routes/auth.js';
import bookingRoutes from './routes/bookings.js';
import eventRoutes from './routes/events.js';
import organizerRoutes from './routes/organizer.js';
import { diskStorage } from './storage.js';

// The Cloudflare Pages front-ends call this API from other origins. Only the listed origins get CORS
// headers, so the browser refuses every other site. Sign-in uses a bearer token, never cookies, so
// credentials mode stays off.
function cors(origins) {
  const allowed = new Set(origins);
  return (req, res, next) => {
    res.vary('Origin');
    const origin = req.get('origin');
    if (!allowed.has(origin)) return next();
    res.set('Access-Control-Allow-Origin', origin);
    if (req.method !== 'OPTIONS') return next();
    res.set({
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key',
      'Access-Control-Max-Age': '600',
    });
    res.sendStatus(204);
  };
}

// storage: where uploaded images live (storage.js); defaults to uploadDir on disk.
// corsOrigins: other sites allowed to call the API (config.js). staticDirs (optional): built
// front-ends to serve, so one process can run the whole product.
export function createApp({ db, summarize = null, uploadDir, storage = diskStorage(uploadDir), corsOrigins = [], staticDirs = null }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    next();
  });
  if (corsOrigins.length) app.use(cors(corsOrigins));
  // For the host's health checks: answers without touching the database or the session.
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use(express.json({ limit: '5mb' }));
  app.use(authenticate(db));

  app.use('/api/auth', authRoutes(db));
  app.use('/api/organizer', organizerRoutes(db, { storage }));
  app.use('/api', eventRoutes(db, { summarize }));
  app.use('/api', bookingRoutes(db));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/uploads', storage.serve);

  if (staticDirs) {
    app.use('/organizer', express.static(staticDirs.organizer));
    app.get('/organizer/{*path}', (_req, res) => res.sendFile(join(staticDirs.organizer, 'index.html')));
    app.use(express.static(staticDirs.attendee));
    app.get('/{*path}', (_req, res) => res.sendFile(join(staticDirs.attendee, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too large' });
    // 403 comes from the static file server refusing a "../" path: answer as if nothing is there.
    if (err.status === 404 || err.status === 403) return res.status(404).json({ error: 'Not found' });
    // Any other client mistake Express reports itself, such as a malformed %-escape in the address.
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'The request could not be understood' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  });
  return app;
}
