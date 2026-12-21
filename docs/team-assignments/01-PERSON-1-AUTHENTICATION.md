# Person 1 handbook: authentication and user accounts

| | |
|---|---|
| **Feature** | Sign up, sign in, staying signed in, sign out, profile, route protection, in both apps |
| **Branch** | `feature/auth-accounts` |
| **Reviewer** | Integration lead |
| **Team plan** | [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) · shared platform: [reference/PLATFORM.md](reference/PLATFORM.md) · data model: [reference/DATA-MODEL.md](reference/DATA-MODEL.md) |
| **Code as of** | 1 Dec 2026. Every code block below is copied from the repository with real line numbers. The repository is the source of truth: click a file link to see the full, editable file. |

> **Status of your feature: it already works.** You are not rebuilding it. You take ownership, verify it, fix confirmed defects inside your files, and build only improvements the integration lead approves.

---

## A. Understanding your feature

**What it is.** Tessera has two kinds of users:
- **attendees**, who book tickets in the attendee app (http://localhost:5173);
- **organizers**, who run events in the organizer app (http://localhost:5174/organizer/).

Your feature lets each of them create an account, sign in, stay signed in across page reloads, edit their display name, and sign out. Every other feature then knows **who** is calling and **which role** they have.

**Why Tessera needs it.** Bookings, tickets, QR codes, check-in rights and event ownership all belong to a specific person:
- an attendee must only see their own tickets;
- an organizer must only manage their own events.

All of that rests on two things you provide: `req.user` on the server and `useAuth()` in React.

**Who uses it.** Both kinds of users, in both apps. The same email address may have **one attendee account and one organizer account**. They are separate accounts with separate passwords, and each app only accepts its own kind.

**Concrete example.** Mona registers in the attendee app as `p1-mona@example.test`:
1. She is signed in immediately and sent back to the event page she came from.
2. She closes the tab, comes back tomorrow, and is still signed in: her browser keeps a random session token, and the server keeps only its SHA-256 hash.
3. She renames herself to "Mona A." on the Account page, and the header and her ticket passes show the new name.
4. She signs out; opening `/tickets` now sends her to the sign-in page with `?next=/tickets`.

**Where it fits.**

| Part | Attendee app | Organizer app | Server |
|---|---|---|---|
| Sign-in / register screen | `/login`, `/register` | `/organizer/login`, `/organizer/register` | `POST /api/auth/login`, `/register` |
| Staying signed in | `AuthProvider` checks `GET /api/auth/me` on load | same | `authenticate` middleware on **every** request |
| Account page | `/account` | `/organizer/account` | `PATCH /api/auth/me` |
| Sign out | Account page button | Account page and sidebar button | `POST /api/auth/logout` |
| Protected pages | checkout, bookings, tickets, account | everything except sign-in/register | `requireRole()` on routes |

**A successful experience:**
- Registering takes a few seconds, with clear field errors ("Enter a valid email address", "Password must be at least 8 characters").
- After signing in you land exactly where you wanted to go.
- A refresh never signs you out.
- Signing in with the wrong account type says "Incorrect email or password" (it doesn't reveal which accounts exist).
- After signing out, nothing private is reachable.

---

## Study guide: read the code in this order

1. **[`shared/src/auth.jsx`](../../shared/src/auth.jsx)**: the React side.
   - Look for: `AuthProvider` (state, `login`, `register`, `logout`, `setUser`), `RequireAuth`. `safeNext` is next to it in `shared/src/safeNext.js`.
   - *Checkpoint:* what happens on page load if a token is stored but the server says 401? (Answer: `createApi` clears the token on 401, the `onToken` listener resets `user` to `null`, and `RequireAuth` redirects.)
2. **[`shared/src/api.js`](../../shared/src/api.js)** (lead-owned; read only): how the token is stored and sent.
   - Look for: `createApi(storageKey)`, the `Authorization` header, `setToken(null)` on 401, `ApiError.field`.
   - *Checkpoint:* why can one browser be signed in to both apps at once? (Each app uses a different `localStorage` key.)
3. **[`shared/src/AuthScreen.jsx`](../../shared/src/AuthScreen.jsx)**: the form for both apps. Look for `submit()`, `fieldError()`, the `next` redirect, the demo-account buttons.
4. **[`attendee/src/pages/AuthPage.jsx`](../../attendee/src/pages/AuthPage.jsx)** and **[`organizer/src/pages/AuthPage.jsx`](../../organizer/src/pages/AuthPage.jsx)**: per-app texts, side panels and demo accounts passed to `AuthScreen`.
5. **[`shared/src/ProfileForm.jsx`](../../shared/src/ProfileForm.jsx)**, **[`attendee/src/pages/Account.jsx`](../../attendee/src/pages/Account.jsx)** and **[`organizer/src/pages/Account.jsx`](../../organizer/src/pages/Account.jsx)**: the profile and sign out.
   - *Checkpoint:* why is the Save button disabled when you haven't changed the name?
6. **[`server/src/app.js`](../../server/src/app.js)** (lead-owned): where `authenticate(db)` and your router are mounted.
7. **[`server/src/routes/auth.js`](../../server/src/routes/auth.js)**: your five endpoints.
8. **[`server/src/auth.js`](../../server/src/auth.js)**: `hashPassword`, `verifyPassword`, `createSession`, `authenticate`, `requireRole`, `loginThrottle`.
   - *Checkpoint:* where exactly is an expired session refused? (In the `$match` of `authenticate`: `expiresAt: { $gt: new Date() }`.)
9. **[`server/src/http.js`](../../server/src/http.js)** (lead-owned): `text`, `email`, `oneOf`, `fail`, `isUniqueViolation`.
10. **[`server/src/schema.js`](../../server/src/schema.js)** (lead-owned): the `users` and `sessions` validators and indexes.
11. **[`server/test/auth.test.js`](../../server/test/auth.test.js)**: how every rule above is proved.

---

## B. Complete user journeys

### B1. Register

| Step | What happens | Code |
|---|---|---|
| 1 | The user sees "Create your account" with name, email and password | `AuthScreen` with `mode="register"`, texts from `COPY` in `attendee/src/pages/AuthPage.jsx` |
| 2 | They type; editing a field clears its error | `set(key)` in `AuthScreen.jsx` |
| 3 | They press **Create account** | `submit(e)` → `register(form.name, form.email, form.password)` from `useAuth()` |
| 4 | Request | `api.post('/auth/register', { name, email, password, role })`; `role` comes from `<AuthProvider role="attendee">` in `App.jsx`, never from user input |
| 5 | Route | `POST /api/auth/register` in `server/src/routes/auth.js`; `authenticate` has already run (no token, so `req.user = null`) |
| 6 | Validation | `oneOf(role)`, `text(name, 2–80)`, `email()` (lower-cases), `text(password, 8–200)` |
| 7 | Database | `hashPassword()` → `nextId(db, 'users')` → `users.insertOne(...)`; a duplicate `{email, role}` hits the unique index → 409 |
| 8 | Session | `createSession(db, id)` inserts `{ _id: sha256(token), userId, expiresAt }` into `sessions` |
| 9 | Response | `201 { token, user }` |
| 10 | React | `signIn()` stores the token (`api.setToken`) and the profile (`tessera.attendee.user`), then sets `user` |
| 11 | Navigation | `navigate(next, { replace: true })`: back to `?next=` or `/` |

```mermaid
sequenceDiagram
  actor U as Attendee
  participant S as AuthScreen.jsx
  participant A as auth.jsx (AuthProvider)
  participant C as api.js (createApi)
  participant R as routes/auth.js
  participant X as auth.js (server)
  participant M as MongoDB
  U->>S: fill form, press "Create account"
  S->>A: register(name, email, password)
  A->>C: post('/auth/register', {name, email, password, role})
  C->>R: POST /api/auth/register
  R->>R: oneOf / text / email validation
  R->>X: hashPassword(password)
  R->>M: counters $inc users, then users.insertOne
  alt email+role already exists
    M-->>R: E11000 duplicate key
    R-->>C: 409 {error, field:"email"}
    C-->>S: ApiError → red message under Email
  else new account
    R->>X: createSession(db, id)
    X->>M: sessions.insertOne({_id: sha256(token), userId, expiresAt})
    R-->>C: 201 {token, user}
    C-->>A: signIn(): setToken, cache user
    A-->>S: user set → navigate(next)
  end
```

### B2. Sign in

The same path as register, through `login(email, password)` → `POST /api/auth/login`. On the server:
1. `loginThrottle(\`${role}:${email}\`)` throws 429 if that account has 8 recent failures.
2. `users.findOne({ email, role })`, then `verifyPassword()`.
3. `throttle.attempt()` counts the try **before** the password is checked, so many guesses sent at once can't all get through. A wrong password or unknown account answers **401 "Incorrect email or password"**, the same message for both, so the response never reveals whether an account exists.
4. Success calls `throttle.succeeded()` and returns `{ token, user }`.

### B3. Coming back later (page load)

1. `AuthProvider` starts with `loading: true` if a token is stored.
2. Its `useEffect` calls `api.get('/auth/me')`:
   - **success with the right role:** cache the user, set the state;
   - **success with the wrong role:** `api.setToken(null)`, which signs out of this app (a token from the other app can never be used here);
   - **network failure (status 0):** use the cached profile, so saved tickets open offline;
   - **401:** `createApi` already cleared the token, and the user stays `null`.
3. While `loading`, `RequireAuth` shows `<PageSpinner />`; then it renders the page or redirects.

```mermaid
sequenceDiagram
  participant A as AuthProvider
  participant C as createApi
  participant M as authenticate (server)
  A->>C: getToken()? yes → get('/auth/me')
  C->>M: GET /api/auth/me (Bearer token)
  M->>M: sessions $match {_id: sha256(token), expiresAt > now} → $lookup users
  alt valid session
    M-->>A: 200 {user}
    A->>A: user.role === role ? cache + set : setToken(null)
  else unknown/expired
    M-->>C: 401
    C->>C: setToken(null) → onToken listeners
    C-->>A: listener sets {user: null}
  else offline
    C-->>A: ApiError status 0 → use cached user
  end
```

### B4. Visiting a protected page while signed out

`RequireAuth` returns `<Navigate to="/login?next=<current path>" replace />`. After signing in, `AuthScreen` sends the user to `safeNext(next)`. `safeNext` resolves the address the way a browser does and only accepts one that stays on the same site, so a crafted link (`//evil.example`, `/\evil.example`) goes to the home page instead.

### B5. Edit profile

| Step | Code |
|---|---|
| The user edits the name on the Account page | `ProfileForm` state `name`; Save is disabled while unchanged or shorter than 2 characters |
| **Save changes** | `save(e)` → `api.patch('/auth/me', { name })` |
| Server | `PATCH /api/auth/me` → `requireRole()` → `text(name, 2–80)` → `users.updateOne({ _id: req.user.id }, { $set: { name } })` → `findUser()` |
| Response | `200 { user }` |
| React | `setUser(updated)` updates the context **and** the cached profile; toast "Profile saved" |

Only `name` is read from the body. Sending `email`, `role` or `id` is ignored (proved by a test).

### B6. Sign out

| Step | Code |
|---|---|
| **Sign out** (Account page, or the organizer sidebar button in the lead-owned `organizer/src/Layout.jsx`) | `logout()` from `useAuth()` |
| Request | `api.post('/auth/logout')`; errors are ignored so sign-out always works locally |
| Server | `POST /api/auth/logout` → `requireRole()` → `sessions.deleteOne({ _id: req.sessionHash })` → `204` |
| React | `api.setToken(null)` → listener clears the cached profile and `user` |
| Navigation | attendee Account → `/`; organizer Account and sidebar → `/login` |

### Trace one real operation: a sign-in, from button to database and back

1. **Button.** `AuthScreen.jsx` line 82 renders `<Button type="submit">Sign in</Button>`; the form's `onSubmit={submit}` (line 56) runs `submit()` (lines 31–43).
2. **Context.** `submit` calls `login(form.email, form.password)`, defined in `auth.jsx` line 59 as `api.post('/auth/login', { email, password, role }).then(signIn)`.
3. **HTTP.** `createApi.request` (`shared/src/api.js` lines 34–53) sends `POST /api/auth/login` with a JSON body; Vite forwards it to port 4000.
4. **Express.** `app.js` runs the security headers, `express.json`, then `authenticate(db)` (no Bearer header, so `req.user = null`), then the router mounted at `/api/auth` (line 21).
5. **Handler.** `routes/auth.js` `r.post('/login', …)` validates, calls `loginThrottle`, `users.findOne({ email, role }, { projection: { passwordHash: 1 } })`, and `verifyPassword`.
6. **MongoDB.** On success, `createSession` inserts one `sessions` document; `findUser` reads the user.
7. **Response.** `res.json({ token, user })` → `200`.
8. **React.** `signIn` stores the token in `localStorage["tessera.attendee.session"]` and the profile in `localStorage["tessera.attendee.user"]`, then sets the state; `submit` calls `navigate(next, { replace: true })`.
9. **Every later request** carries `Authorization: Bearer <token>`, and `authenticate` turns it back into `req.user`.

---

## C. Front-end code walkthrough

### Component hierarchy

```mermaid
flowchart TD
  AppA["attendee/src/App.jsx (lead)"] --> AP["AuthProvider role=attendee (auth.jsx)"]
  AP --> RA["RouterProvider"]
  RA --> LoginA["/login, /register → AuthPage (attendee)"]
  LoginA --> AS1["AuthScreen (shared)"]
  RA --> LayA["Layout (lead)"]
  LayA --> Guard["RequireAuth (auth.jsx)"]
  Guard --> AccA["Account (attendee)"] --> PF1["ProfileForm (shared)"]
  AppO["organizer/src/App.jsx (lead)"] --> AO["AuthProvider role=organizer"]
  AO --> RO["RouterProvider basename=/organizer"]
  RO --> LoginO["/login, /register → AuthPage (organizer)"] --> AS2["AuthScreen"]
  RO --> GuardO["RequireAuth"] --> LayO["Layout (lead, sign-out button)"] --> AccO["Account (organizer)"] --> PF2["ProfileForm"]
```

`AuthProvider` sits **above** the router in both `App.jsx` files, so every page and the `Layout` can call `useAuth()`.

### `shared/src/auth.jsx`: auth state for both apps

<!-- excerpt: shared/src/auth.jsx 1-80 -->
[`shared/src/auth.jsx`](../../shared/src/auth.jsx#L1-L80), lines 1–80

```jsx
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

```

| Part | Lines | What it does |
|---|---|---|
| `AuthContext`, `useAuth` | 5–6 | React context; `useAuth()` returns the value built at lines 57–69 |
| `storage` | 8–24 | Safe `localStorage` JSON read/write (private mode won't crash) |
| `AuthProvider({ api, role, children })` | 28–71 | `cacheKey = tessera.<role>.user`; state `{ user, loading }`; `loading` starts true only if a token exists |
| effect | 32–49 | Subscribes to token changes (a cleared token → signed out); verifies the stored token with `GET /auth/me`; rejects a user of the wrong role; falls back to the cached profile when offline (`err.status === 0`) |
| `signIn` | 51–56 | Shared by login and register: store the token, cache the user, set the state |
| `value` | 57–69 | `login`, `register` (both add `role`), `logout` (server call errors ignored, then clear the token), `setUser` (used by `ProfileForm`) |
| `RequireAuth` | 73–79 | Spinner while loading; redirect to `/login?next=…` when signed out |
| `safeNext` | `shared/src/safeNext.js` | Only same-site addresses; blocks `//evil.example`, `/\evil.example` and absolute URLs |

**Contract warning:** every page in both apps uses `useAuth()`, so the shape at lines 57–69 is a platform contract. Changing it needs a contract-change PR (overview section E).

### `shared/src/AuthScreen.jsx`: the sign-in / register form

<!-- excerpt: shared/src/AuthScreen.jsx 11-45 -->
[`shared/src/AuthScreen.jsx`](../../shared/src/AuthScreen.jsx#L11-L45), lines 11–45

```jsx
export default function AuthScreen({ mode, appName, logoSuffix, copy, aside, demoAccounts, otherApp }) {
  const isLogin = mode === 'login';
  useDocumentTitle(`${isLogin ? 'Sign in' : 'Create account'} · ${appName}`);
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (user) return <Navigate to={next} replace />;

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    if (error?.field === key) setError(null);
  };
  const fieldError = (name) => (error?.field === name ? error.message : undefined);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isLogin) await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const switchTo = `${isLogin ? '/register' : '/login'}${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`;
```

- **Props:** `mode` (`'login'` or `'register'`), `appName`, `logoSuffix`, `copy` (texts), `aside` (left panel), `demoAccounts` (development only), `otherApp` (link to the other app).
- **State:** `form` (`name`, `email`, `password`), `showPassword`, `busy`, `error` (an `ApiError` or `null`).
- **Line 22:** already signed in → redirect straight to `next`.
- **`set(key)`:** updates one field and clears that field's error.
- **`fieldError(name)`:** shows the server's message under the input whose name matches `error.field`. Errors without a field show in an `<Alert>` (line 81), for example "Incorrect email or password" or the 429 throttle message.
- **`submit`:** on failure it keeps the form filled and re-enables the button (`setBusy(false)`); on success it navigates.
- **`switchTo`:** the "Create an account / Sign in" link keeps `?next=`.

<!-- excerpt: shared/src/AuthScreen.jsx 89-109 -->
[`shared/src/AuthScreen.jsx`](../../shared/src/AuthScreen.jsx#L89-L109), lines 89–109

```jsx
          {isLogin && demoAccounts?.length > 0 && (
            <div className="mt-8 rounded-2xl border border-dashed border-line p-4">
              <p className="text-sm font-semibold">Demo accounts <span className="font-normal text-muted">· development only</span></p>
              <p className="mt-0.5 text-sm text-muted">Tap one to fill in its email and password, then press Sign in.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {demoAccounts.map((a) => (
                  <Button
                    key={a.email}
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setForm((f) => ({ ...f, email: a.email, password: a.password }));
                      setError(null);
                    }}
                  >
                    {a.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
```

The demo buttons only fill the form; they don't sign in. The lists come from the `DEMO` constants in each `AuthPage.jsx`, which are `null` in production builds (`import.meta.env.DEV`). **The demo accounts exist only after someone runs `npm run seed:dev`;** `tickets-system-dev` started empty on 28 Nov 2026.

### `attendee/src/pages/AuthPage.jsx` and `organizer/src/pages/AuthPage.jsx`

Lines 18–24 of [`attendee/src/pages/AuthPage.jsx`](../../attendee/src/pages/AuthPage.jsx#L18-L24) define `DEMO`: in development builds (`import.meta.env.DEV`) a list of `{ label, email, password }` for the seeded accounts `attendee@tessera.test` (Laila) and `omar@tessera.test` (Omar); in production builds it is `null`. **Those lines are not reproduced here because they contain the shared demo password**, which is set in `server/src/seed.js`: read it in your own clone and never copy it into documents, chats or screenshots. The rest of the file:

<!-- excerpt: attendee/src/pages/AuthPage.jsx 26-43 -->
[`attendee/src/pages/AuthPage.jsx`](../../attendee/src/pages/AuthPage.jsx#L26-L43), lines 26–43

```jsx
const ASIDE = (
  <>
    <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-3 p-3">
      {COLLAGE.map((src, i) => (
        <img key={src} src={src} alt="" className={`size-full rounded-3xl object-cover ${i === 0 ? 'row-span-2' : ''}`} />
      ))}
    </div>
    <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-bg/10" />
    <div className="absolute inset-x-10 bottom-12">
      <p className="max-w-md font-display text-4xl font-bold leading-tight">Every ticket, one tap from the door.</p>
      <p className="mt-3 max-w-sm text-muted">Book concerts, talks and nights out across Cairo. Your QR tickets live on your phone.</p>
    </div>
  </>
);

export default function AuthPage({ mode }) {
  return <AuthScreen mode={mode} appName="Tessera" copy={COPY} aside={ASIDE} demoAccounts={DEMO} otherApp={{ text: 'Organizing an event?', label: 'Open the organizer app', href: ORGANIZER_URL }} />;
}
```

The organizer version has the same structure, organizer texts, and a decorative "Checked in tonight 212 / 240" card (static artwork, not real data). Its `DEMO` list (lines 15–21, not reproduced for the same reason) holds `organizer@tessera.test` (Nile Nights Collective) and `techhub@tessera.test` (Cairo Tech Hub). The rest of the file:

<!-- excerpt: organizer/src/pages/AuthPage.jsx 23-43 -->
[`organizer/src/pages/AuthPage.jsx`](../../organizer/src/pages/AuthPage.jsx#L23-L43), lines 23–43

```jsx
const POINTS = ['Publish events with General, VIP or any ticket types', 'Overselling is blocked, even when the last seats go at once', 'Scan QR tickets at the door from any phone or laptop'];

const ASIDE = (
  <div className="absolute inset-0 flex flex-col justify-end bg-[radial-gradient(120%_90%_at_0%_0%,#4f46e5_0%,#1e1b6b_45%,#0b1226_100%)] p-12 text-white">
    <div className="absolute right-12 top-12 w-72 rotate-3 rounded-3xl bg-white/10 p-5 ring-1 ring-white/20 backdrop-blur">
      <p className="text-sm text-white/70">Checked in tonight</p>
      <p className="mt-1 text-4xl font-semibold">212 <span className="text-lg text-white/60">/ 240</span></p>
      <div className="mt-3 h-2 rounded-full bg-white/20"><div className="h-full w-[88%] rounded-full bg-white" /></div>
    </div>
    <p className="max-w-md font-display text-4xl font-bold leading-tight">Run the door, not the spreadsheet.</p>
    <ul className="mt-6 space-y-3 text-white/85">
      {POINTS.map((p) => (
        <li key={p} className="flex gap-3"><CircleCheck className="size-5 shrink-0 text-cyan-300" />{p}</li>
      ))}
    </ul>
  </div>
);

export default function AuthPage({ mode }) {
  return <AuthScreen mode={mode} appName="Tessera Organizer" logoSuffix="Organizer" copy={COPY} aside={ASIDE} demoAccounts={DEMO} otherApp={{ text: 'Looking for tickets?', label: 'Open the attendee app', href: `${ATTENDEE_URL}/` }} />;
}
```

`ORGANIZER_URL` and `ATTENDEE_URL` come from each app's lead-owned `api.js` and point to the other app.

### `shared/src/ProfileForm.jsx`

<!-- excerpt: shared/src/ProfileForm.jsx 1-32 -->
[`shared/src/ProfileForm.jsx`](../../shared/src/ProfileForm.jsx#L1-L32), lines 1–32

```jsx
import { useState } from 'react';
import { useAuth } from './auth.jsx';
import { Button, Input, useToast } from './ui.jsx';

export default function ProfileForm({ api, nameLabel = 'Name', nameHint }) {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user: updated } = await api.patch('/auth/me', { name });
      setUser(updated);
      toast('Profile saved');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <Input label={nameLabel} value={name} onChange={(e) => setName(e.target.value)} error={error?.message} autoComplete="name" hint={nameHint} />
      <Input label="Email" value={user.email} disabled hint="Email can't be changed in this version." />
      <Button type="submit" loading={busy} disabled={name.trim() === user.name || name.trim().length < 2}>Save changes</Button>
    </form>
  );
}
```

- **Props:** `api` (that app's client), `nameLabel`, `nameHint`.
- **Behaviour:** Save is disabled until the trimmed name differs and has at least 2 characters (line 29). The email field is read-only ("Email can't be changed in this version"). On success, `setUser` refreshes the header and the cached profile without a reload.

### `attendee/src/pages/Account.jsx`

<!-- excerpt: attendee/src/pages/Account.jsx 10-48 -->
[`attendee/src/pages/Account.jsx`](../../attendee/src/pages/Account.jsx#L10-L48), lines 10–48

```jsx
export default function Account() {
  useDocumentTitle('Account · Tessera');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-xl">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} className="size-16 text-xl" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold">{user.name}</h1>
          <p className="text-sm text-muted">Member since {formatLongDate(user.createdAt)}</p>
        </div>
      </div>

      <Card as={Link} to="/tickets" className="mt-6 flex items-center gap-3 p-4 transition-colors hover:border-primary/40">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary-ink"><Ticket className="size-5" aria-hidden="true" /></span>
        <span className="flex-1 font-semibold">My tickets</span>
        <ChevronRight className="size-5 text-muted" aria-hidden="true" />
      </Card>

      <Card className="mt-4 p-4 sm:p-5">
        <h2 className="mb-4 text-lg font-semibold">Profile</h2>
        <ProfileForm api={api} nameHint="Shown on your tickets and comments." />
      </Card>

      <Button
        variant="secondary"
        icon={LogOut}
        className="mt-6 w-full sm:w-auto"
        onClick={async () => {
          await logout();
          navigate('/', { replace: true });
        }}
      >
        Sign out
      </Button>
    </div>
  );
}
```

`RequireAuth` guards the route (`App.jsx`), so `user` is never `null` here. The page shows the avatar, name and "Member since" (`formatLongDate(user.createdAt)`), a link card to My tickets, `ProfileForm`, and Sign out (then navigate to `/`).

### `organizer/src/pages/Account.jsx`

<!-- excerpt: organizer/src/pages/Account.jsx 10-42 -->
[`organizer/src/pages/Account.jsx`](../../organizer/src/pages/Account.jsx#L10-L42), lines 10–42

```jsx
export default function Account() {
  useDocumentTitle('Account · Tessera Organizer');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-xl">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} className="size-16 text-xl" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold">{user.name}</h1>
          <p className="text-sm text-muted">Organizer since {formatLongDate(user.createdAt)}</p>
        </div>
      </div>
      <Card className="mt-6 p-4 sm:p-5">
        <h2 className="mb-4 text-lg font-semibold">Organizer profile</h2>
        <ProfileForm api={api} nameLabel="Organization or display name" nameHint="Shown to attendees on your event pages." />
      </Card>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <Button as="a" href={`${ATTENDEE_URL}/`} target="_blank" rel="noreferrer" variant="secondary" icon={ExternalLink}>Open attendee site</Button>
        <Button
          variant="secondary"
          icon={LogOut}
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          Sign out
        </Button>
      </div>
    </div>
  );
}
```

Same pattern, with "Organizer since", a link to the attendee site, and sign out to `/login`.

### Not yours, but part of the journey

- **Sign out in the organizer sidebar** ([`organizer/src/Layout.jsx`](../../organizer/src/Layout.jsx) lines 37–54, lead-owned) calls the same `logout()`.
- **The attendee header** ([`attendee/src/Layout.jsx`](../../attendee/src/Layout.jsx), lead-owned) shows the avatar or a Sign in button from `useAuth().user`.
- **The token itself** is handled by [`shared/src/api.js`](../../shared/src/api.js) (lead-owned); see [PLATFORM.md section 7](reference/PLATFORM.md#7-front-end-platform).

---

## D. Back-end code walkthrough

### Where your router is mounted

`server/src/app.js` line 19 runs `authenticate(db)` for **every** request; line 21 mounts your router at `/api/auth` (lead-owned file; see [PLATFORM.md section 6](reference/PLATFORM.md#6-the-express-app-serversrcappjs)).

### `server/src/routes/auth.js`

<!-- excerpt: server/src/routes/auth.js 1-54 -->
[`server/src/routes/auth.js`](../../server/src/routes/auth.js#L1-L54), lines 1–54

```js
import { Router } from 'express';
import { createSession, findUser, hashPassword, loginThrottle, requireRole, verifyPassword } from '../auth.js';
import { nextId, now } from '../db.js';
import { email as emailField, fail, isUniqueViolation, oneOf, text } from '../http.js';

const ROLES = ['attendee', 'organizer'];

export default function authRoutes(db) {
  const r = Router();
  const users = db.collection('users');

  r.post('/register', async (req, res) => {
    const role = oneOf(req.body?.role, 'role', 'Account type', ROLES);
    const name = text(req.body?.name, 'name', 'Name', { min: 2, max: 80 });
    const email = emailField(req.body?.email);
    const password = text(req.body?.password, 'password', 'Password', { min: 8, max: 200 });
    const passwordHash = await hashPassword(password);
    const id = await nextId(db, 'users');
    try {
      await users.insertOne({ _id: id, role, name, email, passwordHash, createdAt: now() });
    } catch (err) {
      if (isUniqueViolation(err)) fail(409, 'An account with this email already exists. Try signing in.', { field: 'email' });
      throw err;
    }
    res.status(201).json({ token: await createSession(db, id), user: await findUser(db, id) });
  });

  r.post('/login', async (req, res) => {
    const role = oneOf(req.body?.role, 'role', 'Account type', ROLES);
    const email = emailField(req.body?.email);
    const password = text(req.body?.password, 'password', 'Password', { max: 200 });
    const throttle = loginThrottle(`${role}:${email}`);
    throttle.attempt(); // counted before the slow password check, so parallel guesses can't slip past the limit
    const row = await users.findOne({ email, role }, { projection: { passwordHash: 1 } });
    if (!row || !(await verifyPassword(password, row.passwordHash))) fail(401, 'Incorrect email or password');
    throttle.succeeded();
    res.json({ token: await createSession(db, row._id), user: await findUser(db, row._id) });
  });

  r.post('/logout', requireRole(), async (req, res) => {
    await db.collection('sessions').deleteOne({ _id: req.sessionHash });
    res.status(204).end();
  });

  r.get('/me', requireRole(), (req, res) => res.json({ user: req.user }));

  r.patch('/me', requireRole(), async (req, res) => {
    const name = text(req.body?.name, 'name', 'Name', { min: 2, max: 80 });
    await users.updateOne({ _id: req.user.id }, { $set: { name } });
    res.json({ user: await findUser(db, req.user.id) });
  });

  return r;
}
```

| Endpoint | Lines | Middleware | Validation | Database | Result |
|---|---|---|---|---|---|
| `POST /register` | 12–26 | none (public) | `oneOf(role)`, `text(name 2–80)`, `email()`, `text(password 8–200)` | `nextId('users')`, `users.insertOne`, `sessions.insertOne`, `users.findOne` | 201 `{ token, user }`; 409 duplicate |
| `POST /login` | 28–38 | none (public) | `oneOf(role)`, `email()`, `text(password ≤200)` | `users.findOne({email, role})`, `sessions.insertOne`, `users.findOne` | 200 `{ token, user }`; 401; 429 |
| `POST /logout` | 40–43 | `requireRole()` | none | `sessions.deleteOne({ _id: req.sessionHash })` | 204 |
| `GET /me` | 45 | `requireRole()` | none | none (uses `req.user` from `authenticate`) | 200 `{ user }` |
| `PATCH /me` | 47–51 | `requireRole()` | `text(name 2–80)` | `users.updateOne`, `users.findOne` | 200 `{ user }` |

Details worth knowing:
- **Ids before inserts.** `register` reserves the id with `nextId` before inserting, so a duplicate email wastes one number. That's harmless; ids only need to be unique.
- **Duplicates.** `isUniqueViolation(err)` (`err.code === 11000`) turns the unique `{ email, role }` index error into a friendly 409 with `field: 'email'`.
- **Login projection.** `login` reads only `passwordHash` (projection), then builds the response with `findUser()`, so the hash never reaches the response.
- **Errors without try/catch.** Errors thrown with `fail()` or by the helpers become `HttpError` responses through the lead's error handler (`app.js` lines 35–45). Express 5 forwards errors from `async` handlers.

### `server/src/auth.js`

<!-- excerpt: server/src/auth.js 1-32 -->
[`server/src/auth.js`](../../server/src/auth.js#L1-L32), lines 1–32

```js
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './http.js';

const scrypt = promisify(scryptCallback);
const SESSION_DAYS = 30;

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

// Opaque bearer tokens: the client holds the random token, the database only its hash,
// so a leaked database cannot be used to sign in and logout revokes immediately.
export async function createSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  await db.collection('sessions').insertOne({ _id: sha256(token), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) });
  return token;
}

export const publicUser = (u) => ({ id: u._id, role: u.role, name: u.name, email: u.email, createdAt: u.createdAt });
export const findUser = async (db, id) => publicUser(await db.collection('users').findOne({ _id: id }));
```

- **`sha256`:** a hex SHA-256, also used by P4 and P5 to hash QR credentials.
- **`hashPassword`:**
  - a random 16-byte salt;
  - `scrypt(password, salt, 64)`, a deliberately slow, memory-hard key derivation, so stolen hashes are expensive to guess;
  - stored as `scrypt$<salt base64>$<key base64>`.
- **`verifyPassword`:** re-derives the key with the stored salt and compares with `timingSafeEqual`, so a timing difference can't reveal how many bytes matched.
- **`createSession`:** a 32-byte random token (base64url) goes to the client; the database stores only `sha256(token)` and an expiry 30 days ahead. A stolen database copy can't be used to sign in, and logout revokes the token immediately by deleting that document.
- **`publicUser` / `findUser`:** the only user shape the API ever returns: `{ id, role, name, email, createdAt }`.

<!-- excerpt: server/src/auth.js 34-60 -->
[`server/src/auth.js`](../../server/src/auth.js#L34-L60), lines 34–60

```js
export function authenticate(db) {
  return async (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    req.user = null;
    if (header.startsWith('Bearer ')) {
      req.sessionHash = sha256(header.slice(7));
      const [user] = await db
        .collection('sessions')
        .aggregate([
          { $match: { _id: req.sessionHash, expiresAt: { $gt: new Date() } } },
          { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'user' } },
          { $unwind: '$user' },
          { $replaceWith: '$user' },
        ])
        .toArray();
      req.user = user ? publicUser(user) : null;
    }
    next();
  };
}

// requireRole() = any signed-in user; requireRole('organizer') = organizers only.
export const requireRole = (role) => (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue'));
  if (role && req.user.role !== role) return next(new HttpError(403, `Only ${role}s can do this`));
  next();
};
```

- **`authenticate(db)`:**
  - runs for every request (mounted by the lead in `app.js`);
  - for a `Bearer` header it hashes the token, keeps it as `req.sessionHash` (logout needs it), and runs **one** aggregation: match a session with that hash that hasn't expired, join the user, and return the user document;
  - an unknown or expired token simply leaves `req.user = null`; it never throws.
- **`requireRole(role)`:**
  - no user → 401 "Please sign in to continue";
  - a role given and different → 403 "Only organizers can do this";
  - used by every protected route in the API.

<!-- excerpt: server/src/auth.js 62-80 -->
[`server/src/auth.js`](../../server/src/auth.js#L62-L80), lines 62–80

```js
// Slows password guessing: 8 failed logins per account in 15 minutes locks that account's login briefly.
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

export function loginThrottle(key) {
  const entry = failures.get(key);
  if (entry && entry.until > Date.now() && entry.count >= MAX_FAILURES) {
    throw new HttpError(429, 'Too many failed attempts. Please wait a few minutes and try again.');
  }
  return {
    attempt() {
      const current = failures.get(key);
      const fresh = !current || current.until <= Date.now();
      failures.set(key, { count: fresh ? 1 : current.count + 1, until: fresh ? Date.now() + WINDOW_MS : current.until });
    },
    succeeded: () => failures.delete(key),
  };
}
```

**`loginThrottle(key)`:**
- It keeps a `Map` in the server process's memory: `key → { count, until }`.
- After 8 failures inside the 15-minute window, the 9th attempt is refused with 429, **even with the right password**, until the window ends.
- `attempt()` runs before the (slow) password check, so parallel guesses are all counted. A successful sign-in deletes the entry.

**Limitation:** the map lives in one process, so it resets when the server restarts, and two server processes would each have their own. Documented in section K.

---

## E. API reference (your five endpoints)

All paths are under `/api/auth`. Bodies are JSON. Example data is fake.

### `POST /api/auth/register`
- **Auth:** none. **Role:** none (the `role` field picks the account type).
- **Body:** `{ "role": "attendee" | "organizer", "name": 2–80 chars, "email": valid, ≤254, "password": 8–200 chars }`.
- **Success:** `201`.
- **Side effects:** inserts into `users` (and increments `counters.users`) and `sessions`.
- **Consumer:** `register()` in `shared/src/auth.jsx`.

```http
POST /api/auth/register
Content-Type: application/json

{ "role": "attendee", "name": "Test Person", "email": "P1-Test@Example.test", "password": "test-password-1" }
```
```json
{
  "token": "<opaque 43-character token>",
  "user": { "id": 7, "role": "attendee", "name": "Test Person", "email": "p1-test@example.test", "createdAt": "2026-12-01T10:00:00.000Z" }
}
```

| Error | When | Body |
|---|---|---|
| 400 | missing or invalid field | `{ "error": "Password must be at least 8 characters", "field": "password" }` (also `role`, `name`, `email`) |
| 409 | same email and role already registered | `{ "error": "An account with this email already exists. Try signing in.", "field": "email" }` |

### `POST /api/auth/login`
- **Auth:** none. **Body:** `{ "role", "email", "password" }`.
- **Success:** `200 { token, user }`.
- **Side effects:** inserts one `sessions` document; updates the in-memory throttle.
- **Consumer:** `login()` in `auth.jsx`.

| Error | When |
|---|---|
| 400 | invalid email format, missing password, bad role |
| 401 | `{ "error": "Incorrect email or password" }` (unknown email, wrong password, or an account of the other role) |
| 429 | `{ "error": "Too many failed attempts. Please wait a few minutes and try again." }` |

### `POST /api/auth/logout`
- **Auth:** Bearer token, any role.
- **Success:** `204`, no body.
- **Side effect:** deletes this session only (other devices stay signed in).
- **Errors:** 401 if not signed in.
- **Consumer:** `logout()`.

### `GET /api/auth/me`
- **Auth:** Bearer token, any role.
- **Success:** `200 { "user": { "id", "role", "name", "email", "createdAt" } }`.
- **Reads:** `sessions` + `users` (inside `authenticate`).
- **Errors:** 401.
- **Consumer:** the `AuthProvider` effect.

### `PATCH /api/auth/me`
- **Auth:** Bearer token, any role.
- **Body:** `{ "name": 2–80 chars }`. Any other field is ignored.
- **Success:** `200 { user }`.
- **Side effect:** `users.updateOne({ _id }, { $set: { name } })`.
- **Errors:** 400 (`field: "name"`), 401.
- **Consumer:** `ProfileForm`.

### Platform contract (not an endpoint, but you own it)
- `authenticate(db)` sets `req.user` to the user shape above, or `null`.
- `requireRole()` / `requireRole('attendee' | 'organizer')` behave as in section D.
- `sha256(value)` stays exported (P4 and P5 use it).

Changing any of these is a contract change.

---

## F. MongoDB walkthrough

### `users` (you own its behaviour; you write it)

| Field | Type | Meaning |
|---|---|---|
| `_id` | int | user id (from `nextId(db, 'users')`); exposed as `id` |
| `role` | `"attendee"` \| `"organizer"` | account type |
| `name` | string | display name (shown on tickets, comments, organizer pages) |
| `email` | string | lower-cased by `email()` before saving |
| `passwordHash` | string | `scrypt$<salt>$<key>`; never returned by the API |
| `createdAt` | date | registration time |

```json
// Illustrative document (fake data)
{ "_id": 7, "role": "attendee", "name": "Test Person", "email": "p1-test@example.test",
  "passwordHash": "scrypt$<base64 salt>$<base64 key>", "createdAt": { "$date": "2026-12-01T10:00:00.000Z" } }
```

- **Index:** `email_role_unique` on `{ email: 1, role: 1 }`, unique. This is what allows the same email once per role. It's case-insensitive in practice because emails are stored lower-case.
- **Validator:** all six fields are required with these types, and `role` is restricted to the two values.
- **Who reads `users`:** almost everyone, for names. P5's attendee roster also shows attendee emails to the event's own organizer.

### `sessions` (you write it)

| Field | Type | Meaning |
|---|---|---|
| `_id` | string | `sha256(token)` in hex; the raw token is never stored |
| `userId` | int | → `users._id` |
| `expiresAt` | date | creation + 30 days |

```json
// Illustrative document
{ "_id": "<64 hex characters>", "userId": 7, "expiresAt": { "$date": "2026-12-31T10:00:00.000Z" } }
```

- **Indexes:**
  - `expire_sessions` on `{ expiresAt: 1 }` with `expireAfterSeconds: 0`: MongoDB's TTL monitor deletes expired sessions in the background (roughly once a minute);
  - `by_user` on `{ userId: 1 }`.
- **Expiry is still checked in code** (`authenticate`'s `$match`), so an expired session is refused even before MongoDB removes it.

### `counters`
`{ _id: "users", seq: <last id> }`, changed only through `nextId()` (lead).

### Relationships

```mermaid
erDiagram
  users ||--o{ sessions : "userId"
  users ||--o{ events : "organizerId (P3)"
  users ||--o{ booking : "userId (P4)"
  users ||--o{ tickets : "userId (P4)"
  users ||--o{ reviews : "userId (P6)"
  users ||--o{ flags : "reporterId / targetId (P6)"
```

There are no transactions in your feature: every write is a single-document operation.

---

## G. How the feature works internally

1. **Password hashing (scrypt).**
   - Register: a fresh random salt each time, so two users with the same password get different hashes.
   - Sign in: the salt is read back from the stored string and the key re-derived with the same parameters, then compared in constant time.
   - The output length is taken from the stored key (`expected.length`, 64 bytes).
2. **Session tokens.**
   - 32 random bytes give 256 bits of entropy, encoded base64url (43 characters).
   - Only `sha256(token)` goes in the database. The server can recognise a token, but nobody who reads the database can recreate one.
3. **Authenticating a request.**
   - `authenticate` hashes the presented token and looks it up together with its user in one aggregation (`$match` → `$lookup` → `$unwind` → `$replaceWith`), then shapes it with `publicUser`.
   - It never fails a request itself; it only sets `req.user`.
4. **Authorization.** Routes declare what they need with `requireRole()`:
   - any signed-in user → otherwise 401;
   - a specific role → otherwise 403.

   Ownership checks (for example "my booking", "my event") are done by the other features using `req.user.id`.
5. **One role per app.**
   - Server: login and register take `role`, and `{ email, role }` is the unique identity.
   - Client: each app's `AuthProvider` has a fixed `role` and rejects a `/me` user of another role.
6. **Throttle.** Failures are counted per `role:email` in memory for 15 minutes, with the 9th attempt refused (see the limitation in section K).
7. **Client token life cycle.**
   - The token lives in `localStorage` (the key is set in each app's `api.js`).
   - Any 401 clears it.
   - Logout deletes the server session, then clears it locally.
   - The cached profile lets passes open offline.

---

## H. Dependency map

```mermaid
flowchart LR
  subgraph React
    ASc[AuthScreen.jsx] --> AuthCtx[auth.jsx useAuth]
    PF[ProfileForm.jsx] --> AuthCtx
    Acc[Account.jsx ×2] --> AuthCtx
    AuthCtx --> Api["shared/src/api.js createApi (lead)"]
    Pages["every other page (P2–P6)"] -. "useAuth / RequireAuth" .-> AuthCtx
  end
  Api -->|/api/auth/*| RA[routes/auth.js]
  RA --> H["http.js validators (lead)"]
  RA --> SA[auth.js hashPassword · createSession · loginThrottle]
  RA --> DBJ["db.js nextId (lead)"]
  APP["app.js (lead)"] --> AUTHN[auth.js authenticate]
  AUTHN --> SES[(sessions)]
  AUTHN --> USR[(users)]
  SA --> SES
  RA --> USR
  Other["routes of P2–P6"] -. "requireRole / req.user" .-> AUTHN
  TK["services/tickets.js (P4), checkin (P5)"] -. "sha256" .-> SA
```

| You rely on | Owner | Why |
|---|---|---|
| `createApi`, `ApiError` (`shared/src/api.js`) | Lead | token storage, Bearer header, 401 handling |
| `text`, `email`, `oneOf`, `fail`, `isUniqueViolation` (`server/src/http.js`) | Lead | validation and error shape |
| `nextId`, `now` (`server/src/db.js`) | Lead | user ids, timestamps |
| `users` / `sessions` validators and indexes (`server/src/schema.js`) | Lead | uniqueness and TTL |
| `ui.jsx` (`Input`, `Button`, `Alert`, `Logo`, `Card`, `Avatar`, `PageSpinner`, `useToast`) | Lead | consistent look |
| route registration (`App.jsx` ×2), sign-out button (`organizer/src/Layout.jsx`) | Lead | app shell |

---

## I. File ownership and source access

The Markdown explains and links to the code; the editable code is in the repository you clone.

| File | Status | Main exports | Responsibility | You may | You must not |
|---|---|---|---|---|---|
| [`server/src/auth.js`](../../server/src/auth.js) | existing | `sha256`, `hashPassword`, `verifyPassword`, `createSession`, `publicUser`, `findUser`, `authenticate`, `requireRole`, `loginThrottle` | hashing, sessions, middleware, throttle | fix and harden internals; add exports | change the signatures or behaviour of `authenticate`, `requireRole` or `sha256` without a contract change |
| [`server/src/routes/auth.js`](../../server/src/routes/auth.js) | existing | default `authRoutes(db)` | the five endpoints | everything inside, within the section E contract | change paths or response fields without approval |
| [`shared/src/auth.jsx`](../../shared/src/auth.jsx) | existing | `useAuth`, `AuthProvider`, `RequireAuth`, `safeNext` | client auth state | internals | change the `useAuth()` value shape or the `AuthProvider` props |
| [`shared/src/AuthScreen.jsx`](../../shared/src/AuthScreen.jsx) | existing | default `AuthScreen` | sign-in/register form | anything, keeping the design | restyle the design system |
| [`shared/src/ProfileForm.jsx`](../../shared/src/ProfileForm.jsx) | existing | default `ProfileForm` | profile form | anything | n/a |
| [`attendee/src/pages/AuthPage.jsx`](../../attendee/src/pages/AuthPage.jsx), [`attendee/src/pages/Account.jsx`](../../attendee/src/pages/Account.jsx) | existing | default components | attendee sign-in page, account page | anything | n/a |
| [`organizer/src/pages/AuthPage.jsx`](../../organizer/src/pages/AuthPage.jsx), [`organizer/src/pages/Account.jsx`](../../organizer/src/pages/Account.jsx) | existing | default components | organizer sign-in page, account page | anything | n/a |
| [`server/test/auth.test.js`](../../server/test/auth.test.js) | existing | 10 tests | proves the rules | add and adjust tests | delete security assertions |

**Read, don't modify:**
- lead-owned: `shared/src/api.js`, `shared/src/ui.jsx`, `shared/src/hooks.js`, `shared/src/format.js`, `attendee/src/App.jsx`, `organizer/src/App.jsx`, both `Layout.jsx` files, `server/src/app.js`, `db.js`, `schema.js`, `http.js`, `server/test/helpers.js`;
- every file of P2–P6.

---

## J. Cross-feature integration

| Other person | What they consume from you | Inputs → outputs | Must stay compatible | If you need a change |
|---|---|---|---|---|
| P2 Discovery | `req.user` (role, id) for the event page `viewer` block; `useAuth()` for the "your next event" banner | token → `req.user` / `{ user, loading }` | user shape; `null` when signed out | contract-change PR |
| P3 Organizer events | `requireRole('organizer')`, `req.user.id` as the event owner | token → 401/403 or `req.user` | statuses 401/403 | contract-change PR |
| P4 Bookings | `requireRole('attendee')`, `req.user.id` scopes bookings; `sha256` hashes QR credentials; **offline ticket copies** `localStorage["tessera.ticket.<id>"]` are written by `TicketPass.jsx` and removed by `attendee/src/api.js` when the token is cleared | n/a | `sha256` output (hex) | tell P4 before changing the key prefix (`TICKET_CACHE`) |
| P5 Operations | `requireRole('organizer')`, `req.user.id` for ownership and `checkedInBy`; `sha256` | n/a | n/a | n/a |
| P6 Reviews | `requireRole('attendee' \| 'organizer')`, `useAuth().user` for "You" badges | n/a | n/a | n/a |
| Lead | mounts your router and middleware, provides `createApi` | n/a | n/a | propose in the PR description |

**Integrate, don't re-implement:** never write another token check or role check in another file. Everyone uses yours.

---

## K. Existing implementation status

| Requirement | Status | Evidence |
|---|---|---|
| Register both roles; same email once per role | **IMPLEMENTED AND VERIFIED** | `auth.test.js` "registration validates input and rejects duplicate emails"; browser smoke test 28 Nov 2026 |
| Field validation (name, email, password, role) | **IMPLEMENTED AND VERIFIED** | same test; `http.js` validators |
| Login checks password and account type | **IMPLEMENTED AND VERIFIED** | "login checks the password and the account type" |
| Stay signed in after refresh | **IMPLEMENTED AND VERIFIED** | `auth.jsx` lines 32–49; API restart in the 28 Nov smoke test kept the session |
| Logout revokes the session | **IMPLEMENTED AND VERIFIED** | "register, read profile, log out" (`/me` → 401 after logout) |
| Protected routes redirect when signed out | **IMPLEMENTED, NOT AUTOMATICALLY TESTED** | `RequireAuth` (`auth.jsx` lines 73–79); no front-end test runner exists; checked by hand in the browser |
| Role enforcement on the API | **IMPLEMENTED AND VERIFIED** | "protected endpoints require the right role" |
| Hashed passwords and tokens, 30-day expiry | **IMPLEMENTED AND VERIFIED** | "passwords and session tokens are stored only as hashes" |
| Expired sessions refused | **IMPLEMENTED AND VERIFIED** | "expired sessions are refused even before MongoDB removes them" |
| Expired sessions deleted by MongoDB (TTL) | **IMPLEMENTED, NOT FULLY VERIFIED** | index `expire_sessions` in `schema.js`; the background deletion is not tested (it runs about once a minute) |
| Profile edit changes the name only | **IMPLEMENTED AND VERIFIED** | "profile editing changes the name only" |
| Login throttle | **IMPLEMENTED AND VERIFIED** | "repeated failed logins are throttled", "parallel password guesses cannot slip past the throttle"; **limitation:** in-memory, per process, reset on restart |
| Offline profile when the network is down | **IMPLEMENTED, NOT VERIFIED** | `auth.jsx` line 45; no test |
| Sign-out clears offline ticket copies | **IMPLEMENTED**, checked in the browser (20 Dec 2026) | `attendee/src/api.js` removes `tessera.ticket.*` when the token is cleared |
| Password change while signed in | **MISSING (optional, needs lead approval)** | no endpoint |
| Password reset by email, email verification, account deletion | **MISSING, OUT OF SCOPE** unless approved | no email sending exists |
| Rate limit on registration | **MISSING (optional, needs lead approval)** | none |
| Tokens in `localStorage`, no Content-Security-Policy header | **REQUIRES LEAD APPROVAL** | the headers live in lead-owned `app.js` |

**You inherit and must maintain:** everything marked IMPLEMENTED. **Mandatory fixes:** none known today; fix anything you find failing. **Optional backlog:** only items the lead approves.

---

## L. Testing and debugging handbook

**Test database.** `startServer()` in `server/test/helpers.js` (lead-owned) starts a throwaway local MongoDB replica set and a fresh `tessera-test-<random>` database per test file. It never touches Atlas ([PLATFORM.md section 8](reference/PLATFORM.md#8-test-infrastructure-servertesthelpersjs)).

| Test (`server/test/auth.test.js`) | Setup and input | Key assertions | Protects against |
|---|---|---|---|
| register, read profile, log out | register `Amira@Example.com` | 201; email lower-cased; `/me` 200; logout 204; `/me` 401 after | case bugs; logout not revoking |
| login checks the password and the account type | organizer account; wrong password; login as attendee; upper-case email | 401, 401, 200; token ≥ 40 chars | cross-role sign-in; case-sensitive email |
| registration validates input and rejects duplicate emails | duplicate body; same email as organizer; short password; bad email; role `admin` | 409 `field: email`; 201 for the other role; 400 with `field` | duplicate accounts; weak validation |
| protected endpoints require the right role | no token, fake token, wrong role, right role | 401, 401, 403, 403, 200 | broken authorization |
| passwords and session tokens are stored only as hashes | register, read `s.db` | `passwordHash` matches `scrypt$…$…`; session `_id === sha256(token)`; no raw token stored; 30-day expiry; no `passwordHash` in responses | plain-text storage; token leaks |
| expired sessions are refused even before MongoDB removes them | set `expiresAt` in the past | `/me` 401, `/bookings` 401, user kept | relying only on TTL |
| profile editing changes the name only | PATCH with extra fields | only the name changes (trimmed); 400 for 1 char; 401 without a token | privilege escalation through PATCH |
| repeated failed logins are throttled | 8 wrong passwords, then the right one | 8 × 401, then 429 | password guessing |
| parallel password guesses cannot slip past the throttle | many wrong passwords at the same moment | 8 × 401, the rest 429 | guessing in parallel |
| after signing in, only paths inside the app are followed | good and crafted `next` values | same-site paths kept, everything else becomes `/` | open redirects, a crashed page |

**Commands:**

```powershell
cd C:\Users\<you>\tessera-p1\server; node --test --test-concurrency=1 test/auth.test.js
```

```powershell
cd C:\Users\<you>\tessera-p1\server; node --test --test-concurrency=1 --test-name-pattern="throttled" test/auth.test.js
```

```powershell
cd C:\Users\<you>\tessera-p1; npm test
```

```powershell
npm run lint; npm run build
```

Run single files from `server/`; that's where the pinned test MongoDB version is configured.

**Browser checks** (`npm run dev`):
- Register in each app with `p1-…@example.test` and refresh (still signed in).
- Edit the name (header and Account update).
- Sign out, then open `/tickets` or `/organizer/` (redirect with `?next=`).
- Sign in (back to that page).
- Use an organizer email in the attendee app ("Incorrect email or password").
- Nine wrong passwords (throttle message).

**Debugging tips:**

| Symptom | Where to look |
|---|---|
| Always 401 | DevTools → Network → the request's `Authorization` header. Application → Local Storage → `tessera.attendee.session`. Server: is the session in `sessions` and not expired? |
| Signed out on every reload | `/auth/me` returned 401, or the role didn't match (`auth.jsx` line 41) |
| "Something went wrong on our side" | the server terminal shows the logged error (`app.js` line 43) |
| Red error under the wrong field | the response `field` value (`http.js`) |

**Never** point tests at Atlas, and never paste tokens or passwords into issues or chat.

---

## M. Complete task list

### Phase 1: Understand
| Task | Files | Done when |
|---|---|---|
| Read sections A–J and the study guide | this file, [PLATFORM.md](reference/PLATFORM.md) | you can explain B1–B6 without looking |
| Read every file in the study-guide order | section I files | you can answer each checkpoint |

### Phase 2: Verify
| Task | How | Done when |
|---|---|---|
| Run `auth.test.js` and the full suite | section L commands | 10/10 and the full suite green |
| Browser checks | section L list, both apps | every check behaves as described |
| Compare the API with section E | DevTools Network | fields and status codes match |

### Phase 3: Fix (only confirmed defects, only your files)
- For each defect: reproduce it, add a failing test to `auth.test.js`, fix it in your file, and prove the test now passes.
- If the fix needs a lead-owned file (`api.js`, `Layout.jsx`, `app.js`), write the exact change in your PR description instead.

### Phase 4: Improve (only lead-approved items)
| Candidate | Files | How (existing architecture) | Depends on | Acceptance |
|---|---|---|---|---|
| Change password while signed in | `routes/auth.js`, `auth.js`, a new `shared/src/ChangePasswordForm.jsx`, both `Account.jsx`, `auth.test.js` | new `PATCH /api/auth/password` with `{ currentPassword, newPassword }`: `verifyPassword`, then `hashPassword`, then `users.updateOne`; optionally delete the user's other sessions | contract-change PR (new endpoint) | test: wrong current → 401, new < 8 → 400, success lets you log in with the new password only |
| Registration rate limit | `auth.js`, `routes/auth.js` | reuse `limiter()` from `auth.js`, keyed by client IP | lead approval | test: N registrations in a window → 429 |

### Phase 5: Test
`npm test` three times in a row, `npm run lint` (0 errors), `npm run build`, plus the browser checks in both apps.

### Phase 6: Handoff
Open the PR with the section O handoff, and demo with section N.

---

## N. Step-by-step demonstration (for the integration lead)

**Prepare:** `npm run dev`; two fresh accounts `p1-demo@example.test`, attendee and organizer, with a test password you choose. Never use real personal data.

| # | Do | Expect | Show |
|---|---|---|---|
| 1 | Attendee app → Create account | signed in, lands on Discover | the header avatar |
| 2 | Organizer app → Create account with the **same email** | succeeds (separate account) | the organizer dashboard |
| 3 | Refresh both tabs | still signed in | DevTools → Local Storage keys `tessera.attendee.session` and `tessera.organizer.session` (don't reveal the values) |
| 4 | Attendee Account → change the name → Save | toast "Profile saved", the header updates | Network: `PATCH /api/auth/me` 200 |
| 5 | Sign out, then open http://localhost:5173/tickets | redirect to `/login?next=%2Ftickets` | the URL |
| 6 | Sign in | back on `/tickets` | n/a |
| 7 | In the attendee app, sign in with the organizer-only email of another account | "Incorrect email or password" | n/a |
| 8 | Nine wrong passwords for one account | throttle message | n/a |
| 9 | `npm test` | `auth.test.js` 10/10 and all green | the terminal |
| 10 | Optional | in a local test run, `s.db` shows `passwordHash` starting with `scrypt$` and the session `_id` is a hash | the test file assertions |

---

## O. Git, environment and handoff

```powershell
git clone https://github.com/<lead-account>/tessera.git tessera-p1; cd tessera-p1; git switch -c feature/auth-accounts team-baseline
```

```powershell
npm install; Copy-Item server\.env.example server\.env
```

1. **Fill in `server/.env`** privately:
   - `NODE_ENV=development`, `PORT=4000`;
   - `MONGODB_URI=` your own Atlas user's string, from the lead;
   - `MONGODB_DB=tickets-system-dev`;
   - `TICKET_SECRET=` the team value, from the lead.

   Never commit it or paste it anywhere.
2. **Start:** `npm run dev`. The API log must say `MongoDB database: tickets-system-dev`.
3. **Test:** `npm test`. The first run downloads a local MongoDB (about 640 MB) once.
4. **Commit** small, focused changes to your files only.
5. **Push:** `git push -u origin feature/auth-accounts`, then open a PR into `main`.
6. **Update from `main`:** `git fetch origin; git rebase origin/main`.
   - Resolve conflicts only in your own files.
   - A conflict in a lead-owned file: stop and ask the lead.
   - Re-run `npm test` afterwards.
7. **Never** push to `main`, edit shared platform files, or run seed/reset/drop on Atlas.

**PR description (handoff):**
- Files created / modified / deleted.
- What was implemented.
- How to run it.
- Tests run, with counts.
- Browser checks.
- Remaining issues.
- API contract changes ("none" or details).

---

## Rules for everyone (from overview section 9)

- **Database:** only `tickets-system-dev`; never connect to `tickets-system`; no seed/reset/drop on Atlas.
- **Data access:** `server/src/db.js` only. No second connection, no Mongoose, numeric ids.
- **Secrets:** never commit `server/.env`; never share connection strings, passwords, tokens or the ticket secret.
- **Boundaries:** no edits to other people's files and no contract changes without approval. No visual redesign. Tests only on the local throwaway MongoDB.
- **Test data:** prefix it with `p1-` / `[P1]`.

## Copy-paste prompt for Claude Code

```text
You are helping Person 1 on the Tessera project, working in this clone on branch
feature/auth-accounts. Tessera: React 19 + Vite + Tailwind attendee app (attendee/) and organizer
app (organizer/), Express 5 API (server/) on MongoDB Atlas through the native driver, shared code in
shared/. Everything already works; my job is to own AUTHENTICATION AND USER ACCOUNTS end to end.

First:
1. Read docs/team-assignments/README.md, TEAM-DISTRIBUTION-OVERVIEW.md and
   01-PERSON-1-AUTHENTICATION.md completely (and reference/PLATFORM.md sections 3, 5, 6, 7).
2. Run `graphify query "authentication sessions login register profile"`, then read the files in
   the handbook's "read the code in this order" list.

Tasks:
- Phase 2 (verify): run the commands in section L and the browser checks; compare responses with
  section E. Report anything that differs from the handbook.
- Phase 3 (fix): fix confirmed defects inside my files only (section I), each with a test.
- Phase 4 (approved improvements only): <<LEAD: list approved items, or write
  "verification and hardening only">>.

Hard rules:
- Only edit the files listed as mine in section I. If a fix needs shared/src/api.js, a Layout.jsx,
  an App.jsx, server/src/app.js, db.js, schema.js, http.js or another person's file, stop and
  write the exact change I should propose to the lead instead.
- Keep the API in section E exactly: same paths, fields, status codes. Keep scrypt hashing,
  SHA-256-only token storage, 30-day sessions, role pinning, safeNext and the throttle at least as
  strict as they are. Never return passwordHash.
- Keep the useAuth() shape and the authenticate/requireRole/sha256 exports unchanged: every other
  feature depends on them.
- Use server/src/db.js (nextId, now) for data access; no new connection, no Mongoose, no new
  npm packages.
- Never print, log or paste server/.env, the MongoDB URI, passwords, tokens or the ticket secret.
  Never connect to any database except tickets-system-dev, and never run seed/reset/drop/bulk-delete
  on Atlas. Automated tests use the local throwaway MongoDB only (run single files from server/).
- Don't change the visual design; reuse components from shared/src/ui.jsx.

Testing: add or update tests in server/test/auth.test.js for every change (use s.db for database
assertions); run `npm test` three times and `npm run lint`; then do the browser checks in section L
with test accounts named p1-...@example.test.

Finish with a handoff report: files changed, what was implemented, how to run it, test results
with counts, browser checks done, remaining issues, and "API contract changes: none" (or exactly
what changed and why).
```
