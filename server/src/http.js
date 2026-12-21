// Errors and input validation for the trust boundary. Every client value passes through here.

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function fail(status, message, extra) {
  throw new HttpError(status, message, extra);
}

export function text(value, field, label, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (optional) return null;
    fail(400, `${label} is required`, { field });
  }
  if (typeof value !== 'string') fail(400, `${label} must be text`, { field });
  const s = value.trim();
  if (s.length < min) fail(400, `${label} must be at least ${min} characters`, { field });
  if (s.length > max) fail(400, `${label} must be at most ${max} characters`, { field });
  return s;
}

export function integer(value, field, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) {
    fail(400, `${label} must be a whole number from ${min} to ${max}`, { field });
  }
  return n;
}

export function oneOf(value, field, label, options) {
  if (!options.includes(value)) fail(400, `${label} is not valid`, { field });
  return value;
}

export const idParam = (value) => integer(value, 'id', 'Id', { min: 1 });

export function email(value) {
  const s = text(value, 'email', 'Email', { max: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'Enter a valid email address', { field: 'email' });
  return s;
}

export function isoDate(value, field, label) {
  const d = typeof value === 'string' ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) fail(400, `${label} must be a valid date and time`, { field });
  return d.toISOString();
}

export const isUniqueViolation = (err) => err?.code === 11000; // MongoDB duplicate key
