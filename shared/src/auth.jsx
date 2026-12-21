import { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { PageSpinner } from './ui.jsx';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

const storage = {
  read(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  },
  write(key, value) {
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
    } catch {
      // Storage unavailable: nothing to cache.
    }
  },
};

// `role` pins the app to one account type: the attendee app never signs in an organizer and vice versa.
// The last known profile is cached so saved tickets still open when the phone has no signal.
export function AuthProvider({ api, role, children }) {
  const cacheKey = `tessera.${role}.user`;
  const [state, setState] = useState({ user: null, loading: Boolean(api.getToken()) });

  useEffect(() => {
    const stop = api.onToken((token) => {
      if (token) return;
      storage.write(cacheKey, null);
      setState({ user: null, loading: false });
    });
    if (api.getToken()) {
      api.get('/auth/me').then(
        ({ user }) => {
          if (user.role !== role) return api.setToken(null);
          storage.write(cacheKey, user);
          setState({ user, loading: false });
        },
        (err) => setState({ user: err.status === 0 ? storage.read(cacheKey) : null, loading: false }),
      );
    }
    return stop;
  }, [api, role, cacheKey]);

  const signIn = ({ token, user }) => {
    api.setToken(token);
    storage.write(cacheKey, user);
    setState({ user, loading: false });
    return user;
  };
  const value = {
    ...state,
    login: (email, password) => api.post('/auth/login', { email, password, role }).then(signIn),
    register: (name, email, password) => api.post('/auth/register', { name, email, password, role }).then(signIn),
    logout: async () => {
      await api.post('/auth/logout').catch(() => {});
      api.setToken(null);
    },
    setUser: (user) => {
      storage.write(cacheKey, user);
      setState((s) => ({ ...s, user }));
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageSpinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
}
