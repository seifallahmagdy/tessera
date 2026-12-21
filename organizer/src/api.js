import { createApi } from '@tessera/shared/api.js';

export const api = createApi('tessera.organizer.session');

// In development each app has its own Vite server. In production one server hosts both, unless the apps
// are deployed as separate sites (Cloudflare Pages): then VITE_ATTENDEE_URL names the attendee site.
export const ATTENDEE_URL = import.meta.env.DEV ? 'http://localhost:5173' : (import.meta.env.VITE_ATTENDEE_URL ?? '').replace(/\/+$/, '');
