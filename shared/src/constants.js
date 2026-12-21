// Shared by the API (validation) and both apps (labels), so the lists can never drift apart.

export const CATEGORIES = [
  { id: 'music', label: 'Music' },
  { id: 'tech', label: 'Tech' },
  { id: 'arts', label: 'Arts & Theatre' },
  { id: 'sports', label: 'Sports' },
  { id: 'food', label: 'Food & Drink' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'workshops', label: 'Workshops' },
  { id: 'community', label: 'Community' },
];

export const ATTENDEE_FLAG_REASONS = [
  { id: 'no_show', label: 'Booked but did not show up' },
  { id: 'disruptive', label: 'Disruptive or inappropriate behaviour' },
  { id: 'ticket_misuse', label: 'Ticket misuse or resale' },
  { id: 'other', label: 'Something else' },
];

export const ORGANIZER_FLAG_REASONS = [
  { id: 'cancelled_without_notice', label: 'Cancelled without proper notice' },
  { id: 'misrepresented', label: 'Event was misrepresented' },
  { id: 'unsafe', label: 'Unsafe or badly run event' },
  { id: 'other', label: 'Something else' },
];

export const MAX_TICKETS_PER_BOOKING = 10;
export const MIN_COMMENTS_FOR_SUMMARY = 3;
export const MAX_COMMENTS_IN_SUMMARY = 200; // the newest ones; the rest are left out and the UI says so

export const categoryLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
