// Where to go after signing in. Only a path inside this app is allowed. Browsers also read "/\host" and
// "/<tab>/host" as another site, so the value is resolved the way a browser would and must stay on this one.
const HERE = 'http://app.invalid';

export function safeNext(next, fallback = '/') {
  if (!next?.startsWith('/')) return fallback;
  try {
    const url = new URL(next, HERE);
    const path = url.pathname + url.search + url.hash;
    return url.origin === HERE && !path.startsWith('//') ? path : fallback;
  } catch {
    return fallback;
  }
}
