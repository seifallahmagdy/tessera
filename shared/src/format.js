const whole = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-EG', { style: 'currency', currency: 'EGP', minimumFractionDigits: 2 });

export const money = (cents, { free = 'Free' } = {}) =>
  cents === 0 ? free : (cents % 100 === 0 ? whole : exact).format(cents / 100);

const fmt = (options, locale = 'en-GB') => new Intl.DateTimeFormat(locale, options);
const shortDate = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
const longDate = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const clock = fmt({ hour: 'numeric', minute: '2-digit' }, 'en-US');
const monthShort = fmt({ month: 'short' });

export const formatDate = (iso) => shortDate.format(new Date(iso));
export const formatLongDate = (iso) => longDate.format(new Date(iso));
export const formatTime = (iso) => clock.format(new Date(iso));
export const formatDateTime = (iso) => `${formatDate(iso)} · ${formatTime(iso)}`;
export const dateParts = (iso) => {
  const d = new Date(iso);
  return { day: d.getDate(), month: monthShort.format(d).toUpperCase() };
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function relativeDay(iso) {
  const days = Math.round((startOfDay(new Date(iso)) - startOfDay(new Date())) / 864e5);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1 && days < 7) return `In ${days} days`;
  if (days === -1) return 'Yesterday';
  return null;
}

export function timeAgo(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  if (minutes < 60 * 24 * 7) return `${Math.round(minutes / 1440)}d ago`;
  return formatDate(iso);
}

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
