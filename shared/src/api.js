// Address of the API. Empty (the default) means this site's own origin, as in development and
// one-process mode; separately hosted builds (Cloudflare Pages) set VITE_API_BASE_URL at build time.
export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

// Uploaded images are served by the API, so their stored /uploads/ paths need the API's address.
export const assetUrl = (url) => (url?.startsWith('/uploads/') ? API_BASE + url : url);

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || 'Something went wrong. Please try again.');
    this.status = status;
    this.body = body ?? {};
    this.field = body?.field;
  }
}

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

// Each app keeps its own session token, so one browser can be signed in to both apps at once.
export function createApi(storageKey) {
  let token = read(storageKey);
  const listeners = new Set();

  function setToken(next) {
    token = next;
    try {
      if (next) localStorage.setItem(storageKey, next);
      else localStorage.removeItem(storageKey);
    } catch {
      // Private mode or blocked storage: the session simply lasts for this tab.
    }
    listeners.forEach((fn) => fn(next));
  }

  async function request(method, path, body, headers = {}) {
    let res;
    try {
      res = await fetch(`${API_BASE}/api${path}`, {
        method,
        headers: {
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...(token && { authorization: `Bearer ${token}` }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, { error: "Can't reach Tessera right now. Check your connection and try again." });
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.status === 401 && token) setToken(null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body = {}, headers) => request('POST', path, body, headers),
    put: (path, body) => request('PUT', path, body),
    patch: (path, body) => request('PATCH', path, body),
    getToken: () => token,
    setToken,
    onToken(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
