import { createApi } from '@tessera/shared/api.js';

export const api = createApi('tessera.attendee.session');

// Tickets saved for offline use hold a working QR code, so signing out (or an expired session) removes
// them: the next person to use this device must not find them.
export const TICKET_CACHE = 'tessera.ticket.';
api.onToken((token) => {
  if (token) return;
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(TICKET_CACHE)) localStorage.removeItem(key);
  } catch {
    // Storage unavailable: nothing was saved.
  }
});

// In development each app has its own Vite server. In production one server hosts both, unless the apps
// are deployed as separate sites (Cloudflare Pages): then VITE_ORGANIZER_URL names the organizer site.
export const ORGANIZER_URL = import.meta.env.DEV ? 'http://localhost:5174/organizer/' : import.meta.env.VITE_ORGANIZER_URL || '/organizer/';
