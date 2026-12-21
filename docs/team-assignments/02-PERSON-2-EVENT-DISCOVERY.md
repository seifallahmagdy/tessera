# Person 2 handbook: event discovery and event details

| | |
|---|---|
| **Feature** | Discover page (search, category and date filters, event cards, "your next ticket" banner) and the attendee event detail page, plus the two public read-only endpoints behind them |
| **Branch** | `feature/event-discovery` |
| **Reviewer** | Integration lead |
| **Team plan** | [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) · platform: [reference/PLATFORM.md](reference/PLATFORM.md) · data model: [reference/DATA-MODEL.md](reference/DATA-MODEL.md) |
| **Code as of** | 1 Dec 2026. Every code block is copied from the repository with real line numbers; the repository is the source of truth. |

> **Status: your feature already works.** You own it, verify it, fix confirmed defects inside your files, and build only lead-approved improvements.

> **Before and after Step 0.**
> - **Today:** your two endpoints live in [`server/src/routes/events.js`](../../server/src/routes/events.js) lines 1–140, next to Person 6's review endpoints (lines 142–265). Your page [`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx) also contains Person 6's "Report organizer" dialog.
> - **After Step 0:** the integration lead moves Person 6's parts out (into `server/src/routes/reviews.js` and `attendee/src/components/ReportOrganizer.jsx`) and the shared helpers into `server/src/views.js`. The code in this handbook is quoted as it is **today**.

---

## A. Understanding your feature

**What it is.** The attendee app's front door:
- **Discover** (`/`) lists upcoming events, and lets visitors search, filter by category and date, and see what's cheap, popular or nearly sold out;
- clicking a card opens the **event detail page** (`/events/:id`) with everything needed to decide and buy.

**Why Tessera needs it.** People can't book what they can't find. Discovery turns the organizers' events (Person 3) into something attendees can browse, and passes the visitor to checkout (Person 4).

**Who uses it.** Anyone: **no sign-in is needed** to browse. Signed-in attendees get extra, personal information:
- a "Your next ticket" banner on Discover;
- "You're going · 2 tickets" on the event page;
- their own rating;
- a report-organizer button, if they booked.

**Concrete example.** A visitor:
1. types "jazz" → after 300 ms the list shows only events whose title, description, venue or organizer name contains "jazz" (any case);
2. taps **Music** and **This weekend** → the list narrows to Friday–Saturday music events;
3. opens "[P2] Desert Jazz Evening" and sees the date, venue (with a Maps link), description, organizer, ticket types with prices and seats left, ratings and comments (Person 6), and a ticket selector (Person 4);
4. picks 2 General → **Continue** → `/events/12/checkout?items=31x2` (Person 4's page).

**Attendee vs organizer.** All of your feature is in the **attendee** app. Organizers see their own events in the organizer app (Person 3), not through your pages.

**A successful experience:**
- Fast results with skeleton loading.
- Filters remembered in the URL (shareable, survive refresh).
- Clear empty and error states.
- Accurate prices and "Only 3 left" / "Sold out" labels.
- A cancelled or past event still opens from an old link, with a clear explanation.

---

## Study guide: read the code in this order

1. **[`attendee/src/pages/Discover.jsx`](../../attendee/src/pages/Discover.jsx)**: `dateRange`, `Chip`, `NextTicket`, `Discover`.
   - Look for how the URL parameters become an API query.
   - *Checkpoint:* why is `range` wrapped in `useMemo`? (Presets start at "now"; without the memo the query string would change every render and refetch forever.)
2. **[`attendee/src/components/EventCard.jsx`](../../attendee/src/components/EventCard.jsx)**: `availability()`, `EventCard`, `EventCardSkeleton`.
   - *Checkpoint:* when does a card show "Only N left"? (When `remaining / capacity ≤ 15%`.)
3. **[`shared/src/hooks.js`](../../shared/src/hooks.js)** (lead): `useAsync`, `useDebounced`. **[`shared/src/api.js`](../../shared/src/api.js)** (lead): `api.get`.
4. **[`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx)**: loading, error and 404 states, the `started` / `cancelled` / `bookable` flags, the ticket panel, `checkout()`, the hosted components.
   - *Checkpoint:* why does the page reload when the user signs in? (`useAsync` deps include `user?.id`, so the `viewer` block appears.)
5. **[`server/src/app.js`](../../server/src/app.js)** (lead): your router is mounted at `/api` (line 23).
6. **[`server/src/routes/events.js`](../../server/src/routes/events.js)** lines 1–140: `escapeRegex`, `eventBase`, `withPublicStats`, `GET /events`, `GET /events/:id`.
   - *Checkpoint:* which collections does `GET /events/:id` read for an attendee? (`events`, `ticket_types`, `reviews`, `users`, `flags`, `tickets`, `booking`.)
7. **[`server/src/http.js`](../../server/src/http.js)** (lead): `idParam`, `isoDate`, `fail`.
8. **[`server/src/schema.js`](../../server/src/schema.js)** (lead): the `events {status, startsAt}` index that your list query uses.
9. **[`server/test/events.test.js`](../../server/test/events.test.js)** lines 102–116, "search and filters run against real event data". It moves to `server/test/discovery.test.js` (yours) in Step 0.

---

## B. Complete user journeys

### B1. Browse and filter on Discover

| Step | What happens | Code |
|---|---|---|
| 1 | The visitor opens `/`; skeleton cards appear | `Discover` → `useAsync(() => api.get('/events?…'), [query])`; `loading && !data` → six `EventCardSkeleton` |
| 2 | Types in the search box | `setSearch` → `useDebounced(search.trim(), 300)` → after 300 ms `q` changes → effect writes `q` to the URL (`update({ q })`) |
| 3 | Taps a category or date chip | `update({ category })` / `update({ when, day: '' })` → the URL changes → `category`, `when` and `picked` re-read from `useSearchParams` |
| 4 | The query is built | `range = dateRange(when, picked)` (memoized) → `URLSearchParams({ q, category, from, to })` |
| 5 | Request | `GET /api/events?q=jazz&category=music&from=…&to=…` (public; `authenticate` sets `req.user` if a token exists, but your list doesn't use it) |
| 6 | Server | validate `from`/`to` (`isoDate`), build the filter, escape `q`, find organizers whose name matches, `events.find(filter).sort({startsAt:1,_id:1}).limit(100)` → `withPublicStats` |
| 7 | MongoDB reads | `events`, `users` (organizer names), `ticket_types` (price/capacity/remaining), `reviews` (ratings only) |
| 8 | Response | `200 { events: [card…] }` |
| 9 | React | a grid of `EventCard`s; the heading becomes "N events found"; "Clear filters" appears; old results stay at 60% opacity while new ones load |
| 10 | Empty or error | `EmptyState "No events match"` with Clear filters; `ErrorState` with Retry |

```mermaid
sequenceDiagram
  actor V as Visitor
  participant D as Discover.jsx
  participant H as useAsync / useDebounced
  participant C as api.js
  participant R as routes/events.js GET /events
  participant M as MongoDB
  V->>D: type "jazz", tap Music
  D->>H: search → q (300 ms), URL params → query string
  H->>C: get('/events?q=jazz&category=music')
  C->>R: GET /api/events?...
  R->>R: isoDate(from/to), escapeRegex(q)
  R->>M: users.find({role:'organizer', name:/jazz/i})
  R->>M: events.find({status:'published', startsAt≥now, category, $or:[title, description, venue, organizerId]}).sort.limit(100)
  R->>M: withPublicStats: aggregate ticket_types, aggregate reviews(kind:rating), find users
  R-->>C: 200 {events:[...]}
  C-->>D: data.events → EventCard grid
```

### B2. "Your next ticket" banner

`NextTicket` (signed-in attendees only):
1. Calls `GET /api/bookings` (Person 4's endpoint).
2. Picks the first `confirmed` booking whose event started less than 6 hours ago or later and that has a `valid` ticket. Bookings come back sorted by event start, so this is the next upcoming one.
3. Renders a link to `/tickets/<first valid ticket id>`.

If not signed in, or there's no such booking, it renders nothing.

### B3. Open an event

| Step | What happens | Code |
|---|---|---|
| 1 | The visitor taps a card | `EventCard` `<Link to={/events/${event.id}}>` |
| 2 | Skeleton | `EventDetail` → `useAsync(() => api.get(/events/${id}).then(r => r.event), [id, user?.id])`; `DetailSkeleton` |
| 3 | Request | `GET /api/events/:id` (public; `req.user` set if signed in) |
| 4 | Server | `idParam` → `events.findOne` → 404 if missing → `withPublicStats([doc])` → ticket types → `organizerReports` → the `viewer` block if `req.user.role === 'attendee'` |
| 5 | React | Computes `started`, `cancelled`, `bookable`; renders the header, alerts ("cancelled", "already started", "You're going", "Sold out"), the ticket panel (P4's `TicketSelector`), about, the organizer card with P6's report button, and P6's `Reviews` |
| 6 | 404 | `ErrorState` titled "Event not found", without Retry |

### B4. From selection to checkout (hand-off to Person 4)

`TicketSelector` (P4) changes `quantities` (your state, `{ [ticketTypeId]: qty }`). Then:
1. Your `checkout()` builds `items` as `"<typeId>x<qty>"` joined by commas.
2. It navigates to `/events/:id/checkout?items=…`.
3. Person 4's `Checkout.jsx` parses that string.

The total you show is a preview (`priceCents × qty`); **the server recalculates prices** at booking time.

### B5. After rating or reporting (Person 6 components on your page)

- `Reviews` calls `onRated(r)`; you merge `avgRating`, `ratingCount` and `viewer.myRating` into your copy of the event with `setData`, so there's no refetch.
- The report dialog (today inline in your file; after Step 0 `ReportOrganizer`) sets `viewer.reportedOrganizer = true`.

### Trace one real operation: one Discover search, all the way down

1. `Discover.jsx` line 152: `onChange={(e) => setSearch(e.target.value)}`.
2. Line 104: `q = useDebounced(search.trim(), 300)`; lines 114–117 copy `q` into the URL.
3. Lines 120–126: `range` and `query`, then `useAsync(() => api.get(`/events?${query}`), [query])`.
4. `shared/src/api.js` `request('GET', '/events?q=jazz')` → `fetch('/api/events?q=jazz')`, through the Vite proxy to port 4000.
5. `app.js` → `authenticate` → `/api` router → `routes/events.js` line 97 `r.get('/events', …)`.
6. Lines 103–109: `q` trimmed to 100 characters, `escapeRegex`, `new RegExp(…, 'i')`, organizer-name lookup, `$or` filter.
7. Line 110: `events.find(filter).sort({ startsAt: 1, _id: 1 }).limit(100)` (uses the `by_status_start` index).
8. Line 111: `withPublicStats(db, found)` (lines 30–62) adds `organizerName`, `minPriceCents`, `capacity`, `remaining`, `avgRating`, `ratingCount`.
9. JSON → `useAsync` sets `data` → line 217 maps each event to `<EventCard event={e} index={i} />`.
10. `EventCard` shows `money(event.minPriceCents)`, `availability(event)` or `Stars`, and `relativeDay`/`formatTime`.

---

## C. Front-end code walkthrough

### Component hierarchy

```mermaid
flowchart TD
  L["Layout (lead)"] --> DIS["Discover (P2) — route /"]
  DIS --> NT["NextTicket (P2, inside Discover.jsx)"]
  DIS --> CH["Chip ×N (P2, inside Discover.jsx)"]
  DIS --> EC["EventCard ×N (P2)"]
  DIS --> ECS["EventCardSkeleton (P2)"]
  L --> ED["EventDetail (P2) — route /events/:id"]
  ED --> DS["DetailSkeleton (P2)"]
  ED --> TS["TicketSelector (P4)"]
  ED --> RV["Reviews (P6)"]
  ED --> FD["FlagDialog report organizer (P6; becomes ReportOrganizer in Step 0)"]
  ED -. navigate .-> CO["Checkout (P4) /events/:id/checkout?items="]
```

### `attendee/src/pages/Discover.jsx`

**Date presets.** `dateRange(when, picked)` turns a chip into a `[from, to)` window computed in the visitor's local time:
- today = now until midnight;
- the weekend is **Friday–Saturday** (Egypt);
- 7 or 30 days from now;
- or one picked day.

<!-- excerpt: attendee/src/pages/Discover.jsx 12-47 -->
[`attendee/src/pages/Discover.jsx`](../../attendee/src/pages/Discover.jsx#L12-L47), lines 12–47

```jsx
const WHEN = [
  { id: '', label: 'Any time' },
  { id: 'today', label: 'Today' },
  { id: 'weekend', label: 'This weekend' },
  { id: 'week', label: 'Next 7 days' },
  { id: 'month', label: 'Next 30 days' },
];

const day = (d, plus = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus);

// Date presets are computed in the visitor's local time, then sent to the API as UTC instants.
export function dateRange(when, picked) {
  const now = new Date();
  const today = day(now);
  switch (when) {
    case 'today':
      return [now, day(now, 1)];
    case 'weekend': {
      // Egypt's weekend: Friday and Saturday.
      const dow = today.getDay();
      const friday = dow === 6 ? day(today, -1) : day(today, (5 - dow + 7) % 7);
      return [friday > now ? friday : now, day(friday, 2)];
    }
    case 'week':
      return [now, day(now, 7)];
    case 'month':
      return [now, day(now, 30)];
    case 'date': {
      if (!picked) return null;
      const start = new Date(`${picked}T00:00`);
      return [start, day(start, 1)];
    }
    default:
      return null;
  }
}
```

**Banner.** `NextTicket` reads Person 4's `GET /api/bookings`:

<!-- excerpt: attendee/src/pages/Discover.jsx 66-95 -->
[`attendee/src/pages/Discover.jsx`](../../attendee/src/pages/Discover.jsx#L66-L95), lines 66–95

```jsx
function NextTicket() {
  const { user } = useAuth();
  const { data: booking } = useAsync(async () => {
    if (!user) return null;
    const { bookings } = await api.get('/bookings');
    const cutoff = Date.now() - 6 * 3600e3;
    return bookings.find((b) => b.status === 'confirmed' && new Date(b.startsAt) > cutoff && b.tickets.some((t) => t.status === 'valid')) ?? null;
  }, [user?.id]);
  if (!booking) return null;
  const ticket = booking.tickets.find((t) => t.status === 'valid');
  return (
    <Link
      to={`/tickets/${ticket.id}`}
      className="group mb-6 flex animate-rise items-center gap-3 rounded-2xl border border-primary/30 bg-gradient-to-r from-primary/20 via-primary/10 to-transparent p-3 pr-4 transition-colors hover:border-primary/60"
    >
      <EventImage src={booking.imageUrl} category={booking.category} className="size-14 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary-ink">Your next ticket</p>
        <p className="truncate font-semibold">{booking.eventTitle}</p>
        <p className="text-sm text-muted">
          {relativeDay(booking.startsAt) ?? formatDate(booking.startsAt)} · {formatTime(booking.startsAt)}
        </p>
      </div>
      <span className="flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-2 text-sm font-semibold text-on-primary">
        <QrCode className="size-4" aria-hidden="true" />
        <span className="hidden min-[400px]:inline">Show</span>
      </span>
    </Link>
  );
}
```

**Page state and query.** The URL is the source of truth for `category`, `when` and `day`. The search text is local state, debounced, then mirrored into the URL (`q`).

<!-- excerpt: attendee/src/pages/Discover.jsx 97-133 -->
[`attendee/src/pages/Discover.jsx`](../../attendee/src/pages/Discover.jsx#L97-L133), lines 97–133

```jsx
export default function Discover() {
  useDocumentTitle('Discover events · Tessera');
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const when = params.get('when') ?? '';
  const picked = params.get('day') ?? '';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const q = useDebounced(search.trim(), 300);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) update({ q });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Computed once per selection: presets start at "now", which would otherwise change on every render and refetch forever.
  const range = useMemo(() => dateRange(when, picked), [when, picked]);
  const query = new URLSearchParams({
    ...(q && { q }),
    ...(category && { category }),
    ...(range && { from: range[0].toISOString(), to: range[1].toISOString() }),
  }).toString();
  const { data, error, loading, reload } = useAsync(() => api.get(`/events?${query}`), [query]);
  const events = data?.events ?? [];
  const filtered = Boolean(q || category || when);

  function clearAll() {
    setSearch('');
    setParams(new URLSearchParams(), { replace: true });
  }
```

| Item | Detail |
|---|---|
| State | `search` (input text); `params` (URL) |
| Hooks | `useDocumentTitle`, `useSearchParams`, `useDebounced`, `useMemo`, `useAsync` |
| API | `GET /api/events?{q,category,from,to}`; `GET /api/bookings` (banner, signed in only) |
| Handlers | `update(changes)` merges URL params (`replace: true`, so no history spam); `clearAll()` |
| Rendering | lines 194–225: heading text, error / skeleton / empty / grid branches, the "Sell tickets with Tessera" link to the organizer app when unfiltered |
| Loading | first load: skeletons; refetch: old cards at 60% opacity (line 216) |
| Errors | `ErrorState` with `onRetry={reload}` only when no data has loaded yet |

<!-- excerpt: attendee/src/pages/Discover.jsx 194-227 -->
[`attendee/src/pages/Discover.jsx`](../../attendee/src/pages/Discover.jsx#L194-L227), lines 194–227

```jsx
      <div className="mb-4 mt-7 flex items-center justify-between gap-4">
        <h2 className="text-xl font-semibold" aria-live="polite">
          {loading && !data ? 'Loading events…' : filtered ? plural(events.length, 'event') + ' found' : 'Upcoming events'}
        </h2>
        {filtered && (
          <button type="button" onClick={clearAll} className="text-sm font-semibold text-primary-ink hover:underline">
            Clear filters
          </button>
        )}
      </div>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <EventCardSkeleton key={i} />)}
        </div>
      ) : events.length === 0 ? (
        <EmptyState icon={CalendarX} title="No events match" action={filtered && <Button variant="secondary" onClick={clearAll}>Clear filters</Button>}>
          Try a different search, category or date.
        </EmptyState>
      ) : (
        <div className={cx('grid gap-4 transition-opacity sm:grid-cols-2 lg:grid-cols-3 lg:gap-5', loading && 'opacity-60')}>
          {events.map((e, i) => <EventCard key={e.id} event={e} index={i} />)}
        </div>
      )}

      {!filtered && events.length > 0 && (
        <p className="mt-10 flex items-center justify-center gap-1.5 text-sm text-muted">
          Running an event? <a href={ORGANIZER_URL} className="inline-flex items-center gap-1 font-semibold text-primary-ink hover:underline">Sell tickets with Tessera <ArrowRight className="size-4" aria-hidden="true" /></a>
        </p>
      )}
    </div>
  );
```

### `attendee/src/components/EventCard.jsx`

<!-- excerpt: attendee/src/components/EventCard.jsx 1-61 -->
[`attendee/src/components/EventCard.jsx`](../../attendee/src/components/EventCard.jsx#L1-L61), lines 1–61

```jsx
import { Link } from 'react-router';
import { Clock, MapPin } from 'lucide-react';
import { categoryLabel } from '@tessera/shared/constants.js';
import { dateParts, formatDate, formatTime, money, relativeDay } from '@tessera/shared/format.js';
import { Badge, EventImage, Stars } from '@tessera/shared/ui.jsx';

export function availability(event) {
  if (event.remaining === 0) return { tone: 'danger', label: 'Sold out' };
  if (event.capacity > 0 && event.remaining / event.capacity <= 0.15) return { tone: 'warning', label: `Only ${event.remaining} left` };
  return null;
}

export default function EventCard({ event, index = 0 }) {
  const { day, month } = dateParts(event.startsAt);
  const status = availability(event);
  return (
    <Link to={`/events/${event.id}`} className="group block rounded-card" style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}>
      <article className="flex h-full animate-rise flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition-[transform,border-color] duration-300 group-hover:-translate-y-1 group-hover:border-primary/40">
        <div className="relative aspect-[16/10] overflow-hidden">
          <EventImage src={event.imageUrl} category={event.category} className="size-full transition-transform duration-500 group-hover:scale-[1.04]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/10" />
          <div className="absolute left-3 top-3 rounded-xl bg-bg/85 px-2.5 pb-1.5 pt-1 text-center leading-none ring-1 ring-white/10 backdrop-blur" aria-hidden="true">
            <div className="text-[10px] font-bold tracking-[0.14em] text-primary-ink">{month}</div>
            <div className="font-display text-[22px] font-bold">{day}</div>
          </div>
          <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">
            {categoryLabel(event.category)}
          </span>
        </div>
        <div className="flex flex-1 flex-col p-4">
          <h3 className="line-clamp-2 text-[17px] font-semibold leading-snug">{event.title}</h3>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
            <Clock className="size-4 shrink-0" aria-hidden="true" />
            {relativeDay(event.startsAt) ?? formatDate(event.startsAt)} · {formatTime(event.startsAt)}
          </p>
          <p className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{event.venue}</span>
          </p>
          <div className="mt-auto flex items-center justify-between gap-2 pt-4">
            <span className="text-[15px]">
              {event.minPriceCents === 0 ? (
                <span className="font-semibold text-success">Free entry</span>
              ) : (
                <>
                  <span className="text-muted">From </span>
                  <span className="font-semibold">{money(event.minPriceCents)}</span>
                </>
              )}
            </span>
            {status ? (
              <Badge tone={status.tone}>{status.label}</Badge>
            ) : (
              event.avgRating != null && <Stars value={event.avgRating} size="size-3.5" />
            )}
          </div>
        </div>
      </article>
    </Link>
  );
}
```

- **Props:** `event` (a public card), `index` (staggered animation delay, capped at 8).
- **`availability(event)`:** "Sold out" when `remaining === 0`; "Only N left" when 15% or less remains; otherwise `null`.
- **Badge vs stars:** the card shows the availability badge if there is one, otherwise the stars when `avgRating != null`.
- **Price:** `minPriceCents === 0` → "Free entry", else "From EGP …".
- **No API calls:** the card only renders data.

### `attendee/src/pages/EventDetail.jsx`

<!-- excerpt: attendee/src/pages/EventDetail.jsx 26-80 -->
[`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx#L26-L80), lines 26–80

```jsx
export default function EventDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: event, error, loading, reload, setData } = useAsync(() => api.get(`/events/${id}`).then((r) => r.event), [id, user?.id]);
  const [quantities, setQuantities] = useState({});
  const [reporting, setReporting] = useState(false);
  useDocumentTitle(event ? `${event.title} · Tessera` : 'Event · Tessera');

  if (loading && !event) return <DetailSkeleton />;
  if (error && !event) {
    return (
      <div className="px-4 pt-8">
        <ErrorState error={error} onRetry={error.status === 404 ? undefined : reload} title={error.status === 404 ? 'Event not found' : undefined} />
      </div>
    );
  }

  const started = new Date(event.startsAt) <= new Date();
  const cancelled = event.status === 'cancelled';
  const bookable = !started && !cancelled && event.remaining > 0;
  const selected = event.ticketTypes.filter((t) => quantities[t.id] > 0);
  const count = selected.reduce((n, t) => n + quantities[t.id], 0);
  const total = selected.reduce((sum, t) => sum + t.priceCents * quantities[t.id], 0);
  const viewer = event.viewer;

  function checkout() {
    const items = selected.map((t) => `${t.id}x${quantities[t.id]}`).join(',');
    navigate(`/events/${event.id}/checkout?items=${items}`);
  }

  const ticketPanel = (
    <Card id="tickets" className="scroll-mt-24 p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Ticket className="size-5 text-primary-ink" aria-hidden="true" /> Tickets
      </h2>
      {cancelled ? (
        <p className="text-[15px] text-muted">Ticket sales have stopped because this event was cancelled.</p>
      ) : started ? (
        <p className="text-[15px] text-muted">Ticket sales have closed for this event.</p>
      ) : (
        <TicketSelector types={event.ticketTypes} quantities={quantities} onChange={setQuantities} disabled={!bookable} />
      )}
      {bookable && (
        <div className="mt-4 hidden items-center justify-between gap-4 border-t border-line pt-4 lg:flex">
          <div>
            <p className="text-sm text-muted">{count ? plural(count, 'ticket') : 'Select tickets'}</p>
            <p className="text-xl font-bold">{count ? money(total) : '—'}</p>
          </div>
          <Button size="lg" onClick={checkout} disabled={!count}>Continue</Button>
        </div>
      )}
    </Card>
  );
```

| Item | Detail |
|---|---|
| Route | `/events/:id` (public; `App.jsx`, lead) |
| State | `quantities` (`{ typeId: qty }`, filled by `TicketSelector`); `reporting` (dialog open: P6 logic, moves out in Step 0) |
| Data | `useAsync(…, [id, user?.id])` → `event`; `setData` updates the local copy after P6 actions |
| Derived | `started` (start ≤ now), `cancelled`, `bookable` (neither, and `remaining > 0`), `selected`, `count`, `total`, `viewer` |
| Loading / error | `DetailSkeleton`; `ErrorState` (404 → "Event not found", no retry) |
| Navigation | back button (`navigate(-1)` or `/`), `checkout()` → P4, "Open my tickets" → `/tickets` |

<!-- excerpt: attendee/src/pages/EventDetail.jsx 82-163 -->
[`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx#L82-L163), lines 82–163

```jsx
  return (
    <div className="lg:px-6 lg:pt-6">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-x-10">
        <div className="lg:col-start-1">
          <div className="relative overflow-hidden lg:rounded-3xl">
            <EventImage src={event.imageUrl} category={event.category} alt="" loading="eager" className="aspect-[4/3] max-h-[56vh] w-full sm:aspect-[21/9]" />
            <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/10 to-transparent lg:from-black/40" />
            <button
              type="button"
              onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
              className="absolute left-4 top-4 grid size-11 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
              aria-label="Back"
            >
              <ArrowLeft className="size-5" />
            </button>
            <span className="absolute right-4 top-4 rounded-full bg-black/50 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md">{categoryLabel(event.category)}</span>
          </div>

          <div className="relative -mt-10 px-4 sm:px-6 lg:mt-6 lg:px-0">
            <h1 className="text-[1.75rem] font-bold leading-tight sm:text-4xl">{event.title}</h1>
            <ul className="mt-4 space-y-3 text-[15px]">
              <li className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised text-primary-ink"><CalendarDays className="size-5" aria-hidden="true" /></span>
                <span>
                  <span className="block font-semibold">{formatLongDate(event.startsAt)}</span>
                  <span className="text-muted">Starts at {formatTime(event.startsAt)}</span>
                </span>
              </li>
              <li className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised text-primary-ink"><MapPin className="size-5" aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="block font-semibold">{event.venue}</span>
                  <a className="text-sm text-primary-ink hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue)}`} target="_blank" rel="noreferrer">
                    Open in Maps
                  </a>
                </span>
              </li>
            </ul>

            <div className="mt-5 space-y-3">
              {cancelled && (
                <Alert title="This event has been cancelled">
                  {event.cancelReason} All bookings were cancelled automatically and their tickets no longer work.
                </Alert>
              )}
              {!cancelled && started && <Alert tone="neutral" title="This event has already started">Bookings are closed.</Alert>}
              {viewer?.activeTickets > 0 && (
                <Alert
                  tone="success"
                  title={`You're going · ${plural(viewer.activeTickets, 'ticket')}`}
                  action={<Button as={Link} to="/tickets" size="sm" variant="secondary" icon={Ticket}>Open my tickets</Button>}
                />
              )}
              {!cancelled && !started && event.remaining === 0 && <Alert tone="warning" title="Sold out">Every ticket for this event has been booked.</Alert>}
            </div>
          </div>
        </div>

        <aside className="mt-6 px-4 sm:px-6 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:px-0">{ticketPanel}</aside>

        <div className="px-4 sm:px-6 lg:col-start-1 lg:px-0">
          <section className="mt-8" aria-labelledby="about-title">
            <h2 id="about-title" className="text-xl font-semibold">About this event</h2>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink/85 sm:text-base">{event.description}</p>
          </section>

          <Card className="mt-6 flex flex-wrap items-center gap-3 p-4">
            <Avatar name={event.organizerName} className="size-11" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-muted">Organized by</p>
              <p className="truncate font-semibold">{event.organizerName}</p>
            </div>
            {viewer?.hasBooked &&
              (viewer.reportedOrganizer ? (
                <span className="text-sm text-muted">You reported this organizer</span>
              ) : (
                <Button variant="ghost" size="sm" icon={Flag} onClick={() => setReporting(true)}>Report organizer</Button>
              ))}
          </Card>

          <Reviews key={event.id} event={event} onRated={(r) => setData((e) => ({ ...e, avgRating: r.avgRating, ratingCount: r.ratingCount, viewer: { ...e.viewer, myRating: r.myRating } }))} />
        </div>
```

- **Alerts (lines 121–136):** cancelled (shows `cancelReason`), already started, "You're going · N tickets" (`viewer.activeTickets`), sold out.
- **The ticket panel (`ticketPanel`, lines 58–80) is placed twice:** a sticky side column on wide screens, and a fixed bottom bar on phones (lines 166–180). The bar shows "From EGP …" or the selected total.
- **Organizer card (lines 148–160):** the "Report organizer" button only appears if `viewer.hasBooked`; after a report it reads "You reported this organizer". Person 6's behaviour, moved to `ReportOrganizer` in Step 0.
- **`<Reviews>` (line 162):** Person 6's component. You pass `event`, an `onRated` callback that patches your copy, and `key={event.id}` so it starts fresh for each event.

<!-- excerpt: attendee/src/pages/EventDetail.jsx 166-201 -->
[`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx#L166-L201), lines 166–201

```jsx
      {bookable && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-muted">{count ? plural(count, 'ticket') : event.minPriceCents === 0 ? 'Free entry' : 'From'}</p>
              <p className="truncate text-lg font-bold">{count ? money(total) : money(event.minPriceCents)}</p>
            </div>
            {count ? (
              <Button size="lg" onClick={checkout}>Continue</Button>
            ) : (
              <Button size="lg" onClick={() => document.getElementById('tickets').scrollIntoView({ behavior: 'smooth', block: 'center' })}>Get tickets</Button>
            )}
          </div>
        </div>
      )}
      {cancelled && (
        <p className="mt-8 flex items-center justify-center gap-2 text-sm text-muted">
          <Ban className="size-4" aria-hidden="true" /> Cancelled events stay visible so ticket holders can see what happened.
        </p>
      )}

      <FlagDialog
        open={reporting}
        onClose={() => setReporting(false)}
        title="Report organizer"
        description={`Tell us what went wrong with ${event.organizerName}.`}
        reasons={ORGANIZER_FLAG_REASONS}
        onSubmit={async (body) => {
          await api.post(`/events/${event.id}/flag-organizer`, body);
          setData((e) => ({ ...e, viewer: { ...e.viewer, reportedOrganizer: true } }));
          toast('Report sent. Thank you for letting us know.');
        }}
      />
    </div>
  );
}
```

Lines 187–198 (`FlagDialog` and `POST /events/:id/flag-organizer`) are **Person 6's logic living in your file today**. Leave them as they are; the lead extracts them in Step 0.

---

## D. Back-end code walkthrough

### Mounting

`server/src/app.js` line 23: `app.use('/api', eventRoutes(db, { summarize }))`. The router is public; individual Person 6 routes add `requireRole`.

### Shared helpers at the top of `routes/events.js`

<!-- excerpt: server/src/routes/events.js 1-27 -->
[`server/src/routes/events.js`](../../server/src/routes/events.js#L1-L27), lines 1–27

```js
import { Router } from 'express';
import { MAX_COMMENTS_IN_SUMMARY, MIN_COMMENTS_FOR_SUMMARY, ORGANIZER_FLAG_REASONS } from '@tessera/shared/constants.js';
import { limiter, requireRole, sha256 } from '../auth.js';
import { nextId, now } from '../db.js';
import { fail, idParam, integer, isoDate, isUniqueViolation, text } from '../http.js';
import { createFlag } from '../services/flags.js';

export const byId = (rows) => new Map(rows.map((r) => [r._id, r]));
const unique = (values) => [...new Set(values)];
// Same rounding as SQLite's ROUND(x, 1) for these positive averages (half away from zero).
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
// ratings and comments share the reviews collection; every query names its kind.
const RATING = { kind: 'rating' };
const COMMENT = { kind: 'comment' };
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const eventBase = (e) => ({
  id: e._id,
  title: e.title,
  description: e.description,
  category: e.category,
  startsAt: e.startsAt,
  venue: e.venue,
  imageUrl: e.imageUrl ?? null,
  status: e.status,
  cancelReason: e.cancelReason ?? null,
});
```

- **`byId(rows)`:** `Map` from `_id` to row; used to join aggregation results in memory.
- **`round1`:** one-decimal rounding matching the SQLite version (`4.25` → `4.3`).
- **`RATING` / `COMMENT`:** `reviews` discriminators. **Always** include `RATING` when you read ratings.
- **`escapeRegex`:** turns a user's search into a literal pattern (`%`, `.`, `*` match themselves).
- **`eventBase(e)`:** the fields every event view shares. It's exported and also used by `routes/organizer.js` (Person 3 and 5 views); in Step 0 it moves to `server/src/views.js` (lead).

### `withPublicStats(db, events)`: three queries total, whatever the number of events

<!-- excerpt: server/src/routes/events.js 29-62 -->
[`server/src/routes/events.js`](../../server/src/routes/events.js#L29-L62), lines 29–62

```js
// Public event cards: one query per related collection, however many events there are.
async function withPublicStats(db, events) {
  const ids = events.map((e) => e._id);
  const [types, ratings, organizers] = await Promise.all([
    db
      .collection('ticket_types')
      .aggregate([
        { $match: { eventId: { $in: ids } } },
        { $group: { _id: '$eventId', minPriceCents: { $min: '$priceCents' }, capacity: { $sum: '$quantity' }, remaining: { $sum: { $subtract: ['$quantity', '$sold'] } } } },
      ])
      .toArray()
      .then(byId),
    db
      .collection('reviews')
      .aggregate([{ $match: { ...RATING, eventId: { $in: ids } } }, { $group: { _id: '$eventId', avg: { $avg: '$stars' }, n: { $sum: 1 } } }])
      .toArray()
      .then(byId),
    db
      .collection('users')
      .find({ _id: { $in: unique(events.map((e) => e.organizerId)) } }, { projection: { name: 1 } })
      .toArray()
      .then(byId),
  ]);
  return events.map((e) => ({
    ...eventBase(e),
    organizerId: e.organizerId,
    organizerName: organizers.get(e.organizerId)?.name,
    minPriceCents: types.get(e._id)?.minPriceCents ?? null,
    capacity: types.get(e._id)?.capacity ?? 0,
    remaining: types.get(e._id)?.remaining ?? 0,
    avgRating: round1(ratings.get(e._id)?.avg),
    ratingCount: ratings.get(e._id)?.n ?? 0,
  }));
}
```

1. **`ticket_types` aggregation per event:** `minPriceCents = $min(priceCents)`, `capacity = $sum(quantity)`, `remaining = $sum(quantity − sold)`.
2. **`reviews` aggregation, ratings only:** `avg = $avg(stars)`, `n = count`.
3. **`users`:** organizer names (only `name` is projected, so no emails).

The three run in parallel (`Promise.all`) and are joined in memory with `byId`. **No per-event queries**: this is why the list stays fast with 100 events.

### `GET /api/events`

<!-- excerpt: server/src/routes/events.js 97-112 -->
[`server/src/routes/events.js`](../../server/src/routes/events.js#L97-L112), lines 97–112

```js
  r.get('/events', async (req, res) => {
    const at = now();
    const from = req.query.from ? new Date(isoDate(req.query.from, 'from', 'Start date')) : null;
    const filter = { status: 'published', startsAt: { $gte: from && from > at ? from : at } };
    if (req.query.to) filter.startsAt.$lt = new Date(isoDate(req.query.to, 'to', 'End date'));
    if (req.query.category) filter.category = String(req.query.category);
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    if (q) {
      // Plain-text search: the query is escaped, so regex characters match literally.
      const pattern = new RegExp(escapeRegex(q), 'i');
      const organizers = await db.collection('users').find({ role: 'organizer', name: pattern }, { projection: { _id: 1 } }).toArray();
      filter.$or = [{ title: pattern }, { description: pattern }, { venue: pattern }, { organizerId: { $in: organizers.map((u) => u._id) } }];
    }
    const found = await events.find(filter).sort({ startsAt: 1, _id: 1 }).limit(100).toArray();
    res.json({ events: await withPublicStats(db, found) });
  });
```

| Concern | Implementation |
|---|---|
| Auth / role | none (public) |
| `from` / `to` | `isoDate()` → 400 with `field: "from"` / `"to"` if invalid; the start bound is `max(from, now)`, so past events never appear |
| `category` | exact match on any string (an unknown category simply returns no events) |
| `q` | ≤100 characters after trim, escaped, case-insensitive `$or` over title, description, venue, or `organizerId ∈ organizers whose name matches` |
| Visibility | `status: 'published'` only |
| Order / limit | `startsAt` ascending, then `_id`; at most 100 (no pagination exists) |
| Response | `200 { events: [card] }` |

### `GET /api/events/:id`

<!-- excerpt: server/src/routes/events.js 114-140 -->
[`server/src/routes/events.js`](../../server/src/routes/events.js#L114-L140), lines 114–140

```js
  r.get('/events/:id', async (req, res) => {
    const id = idParam(req.params.id);
    const doc = await events.findOne({ _id: id });
    if (!doc) fail(404, 'Event not found');
    const [event] = await withPublicStats(db, [doc]);
    event.ticketTypes = (await db.collection('ticket_types').find({ eventId: id }).sort({ priceCents: 1, _id: 1 }).toArray()).map((t) => ({
      id: t._id,
      name: t.name,
      priceCents: t.priceCents,
      quantity: t.quantity,
      remaining: t.quantity - t.sold,
    }));
    event.organizerReports = (await db.collection('flags').distinct('reporterId', { targetId: event.organizerId })).length;
    event.viewer = null;
    if (req.user?.role === 'attendee') {
      const mine = { eventId: id, userId: req.user.id };
      const [activeTickets, booked, attended, rating, reported] = await Promise.all([
        db.collection('tickets').countDocuments({ ...mine, status: { $in: ['valid', 'used'] } }),
        db.collection('booking').countDocuments(mine, { limit: 1 }),
        db.collection('tickets').countDocuments({ ...mine, status: 'used' }, { limit: 1 }),
        db.collection('reviews').findOne({ ...RATING, ...mine }),
        db.collection('flags').countDocuments({ eventId: id, reporterId: req.user.id, targetId: event.organizerId }, { limit: 1 }),
      ]);
      event.viewer = { activeTickets, hasBooked: booked > 0, attended: attended > 0, myRating: rating?.stars ?? null, reportedOrganizer: reported > 0 };
    }
    res.json({ event });
  });
```

| Concern | Implementation |
|---|---|
| Path | `idParam()` → 400 for anything but a positive integer |
| Visibility | **any** status or date (old links keep working; the page explains cancellations) |
| Ticket types | sorted by price then id; `remaining = quantity − sold` |
| `organizerReports` | number of **distinct** reporters who flagged this organizer (any event) |
| `viewer` | `null` unless `req.user.role === 'attendee'`. Then five parallel queries about **that** attendee only: `activeTickets` (valid + used), `hasBooked`, `attended` (any `used` ticket), `myRating` (rating document only), `reportedOrganizer` |
| Errors | 404 "Event not found" |

`countDocuments(…, { limit: 1 })` answers yes/no questions without counting every match.

---

## E. API reference (your two endpoints)

### `GET /api/events`
- **Auth:** none. **Role:** none.
- **Query:**
  - `q` (text, optional, trimmed, max 100 used);
  - `category` (a `CATEGORIES` id, optional);
  - `from`, `to` (ISO-8601, optional).
- **Success:** `200`.
- **Reads:** `events`, `users`, `ticket_types`, `reviews`.
- **Consumers:** `Discover.jsx`.

```http
GET /api/events?q=jazz&category=music&from=2026-12-04T22:00:00.000Z&to=2026-12-06T22:00:00.000Z
```
```json
{
  "events": [
    {
      "id": 12, "title": "[P2] Desert Jazz Evening", "description": "An evening of jazz under the stars...",
      "category": "music", "startsAt": "2026-12-05T18:30:00.000Z", "venue": "Test Hall, Zamalek",
      "imageUrl": "/uploads/3f2a9c1d0e4b5a6978c1d2e3.png", "status": "published", "cancelReason": null,
      "organizerId": 4, "organizerName": "[P2] Test Org", "minPriceCents": 15000, "capacity": 7,
      "remaining": 5, "avgRating": null, "ratingCount": 0
    }
  ]
}
```

| Error | When |
|---|---|
| 400 `{ "error": "Start date must be a valid date and time", "field": "from" }` | bad `from` (same for `to`, "End date") |

### `GET /api/events/:id`
- **Auth:** none; a Bearer token adds `viewer` for attendees.
- **Path:** `id` (positive integer).
- **Success:** `200`.
- **Reads:** `events`, `users`, `ticket_types`, `reviews`, `flags`; for attendees also `tickets`, `booking`.
- **Consumers:** `EventDetail.jsx`, and Person 4's `Checkout.jsx` (for prices and types).

```json
{
  "event": {
    "id": 12, "title": "[P2] Desert Jazz Evening", "description": "...", "category": "music",
    "startsAt": "2026-12-05T18:30:00.000Z", "venue": "Test Hall, Zamalek", "imageUrl": "/uploads/...png",
    "status": "published", "cancelReason": null, "organizerId": 4, "organizerName": "[P2] Test Org",
    "minPriceCents": 15000, "capacity": 7, "remaining": 5, "avgRating": 4.5, "ratingCount": 2,
    "ticketTypes": [
      { "id": 31, "name": "General", "priceCents": 15000, "quantity": 5, "remaining": 3 },
      { "id": 32, "name": "VIP", "priceCents": 40000, "quantity": 2, "remaining": 2 }
    ],
    "organizerReports": 0,
    "viewer": { "activeTickets": 2, "hasBooked": true, "attended": false, "myRating": null, "reportedOrganizer": false }
  }
}
```

`viewer` is `null` for anonymous visitors and organizers.

| Error | When |
|---|---|
| 400 `{ "error": "Id must be a whole number from 1 to …", "field": "id" }` | non-numeric id |
| 404 `{ "error": "Event not found" }` | no such event |

**Field rules:** money is integer piastres; dates are ISO-8601 UTC; `avgRating` is `null` or rounded to 1 decimal; `minPriceCents` is `null` only if an event has no ticket types (P3's validation prevents that). Any change is a **contract change**.

---

## F. MongoDB walkthrough (you only read)

| Collection | Logical owner | Fields you read | For |
|---|---|---|---|
| `events` | P3 | `_id`, `organizerId`, `title`, `description`, `category`, `startsAt`, `venue`, `imageUrl`, `status`, `cancelReason` | cards, detail |
| `ticket_types` | P3 (P4 maintains `sold`) | `eventId`, `name`, `priceCents`, `quantity`, `sold` | price, capacity, remaining |
| `users` | P1 | `name` (organizers, by `_id` or name regex with `role: 'organizer'`) | organizer name, search |
| `reviews` | P6 | `kind: 'rating'` documents: `eventId`, `userId`, `stars` | `avgRating`, `ratingCount`, `myRating` |
| `flags` | P6 | `reporterId`, `targetId`, `eventId` | `organizerReports`, `viewer.reportedOrganizer` |
| `tickets` | P4 (P5 sets `used`) | `eventId`, `userId`, `status` | `activeTickets`, `attended` |
| `booking` | P4 | `eventId`, `userId` | `hasBooked` |

**Illustrative documents** (fake data):

```json
// events
{ "_id": 12, "organizerId": 4, "title": "[P2] Desert Jazz Evening", "description": "...", "category": "music",
  "startsAt": { "$date": "2026-12-05T18:30:00Z" }, "venue": "Test Hall, Zamalek", "imageUrl": "/uploads/...png",
  "status": "published", "cancelReason": null, "cancelledAt": null,
  "createdAt": { "$date": "2026-12-01T09:00:00Z" }, "updatedAt": { "$date": "2026-12-01T09:00:00Z" }, "bookingSeq": 3 }
// ticket_types
{ "_id": 31, "eventId": 12, "name": "General", "priceCents": 15000, "quantity": 5, "sold": 2 }
// reviews (rating; comments have kind "comment" and must be excluded)
{ "_id": { "$oid": "..." }, "kind": "rating", "userId": 9, "eventId": 12, "stars": 5,
  "createdAt": { "$date": "..." }, "updatedAt": { "$date": "..." } }
```

**Indexes your queries rely on** (lead's `schema.js`):
- `events.by_status_start {status, startsAt}`: the list;
- `ticket_types.event_name_unique {eventId, name}`: prefix `eventId`;
- `reviews.one_rating_unique {eventId, userId}` partial on ratings, and `by_event_kind_newest`;
- `tickets.by_event_status {eventId, status}`;
- `booking.by_event`;
- `flags.by_target`.

```mermaid
erDiagram
  users ||--o{ events : "organizerId"
  events ||--o{ ticket_types : "eventId"
  events ||--o{ booking : "eventId"
  events ||--o{ tickets : "eventId"
  events ||--o{ reviews : "eventId"
  events ||--o{ flags : "eventId"
```

**No writes, no transactions.** Your endpoints must stay read-only.

---

## G. How the feature works internally

1. **Search text → query.**
   - Trim, cut to 100 characters, escape regex metacharacters, and build a case-insensitive `RegExp`.
   - Match it against title, description, venue and organizer names; organizer names need a separate `users` query, because events store only `organizerId`.
   - Because the input is escaped, `q=%` or `q=.*` match those characters literally (the test checks `%`).
2. **Dates.**
   - The browser computes local-time windows (`dateRange`) and sends UTC ISO strings.
   - The server enforces `startsAt ≥ max(from, now)` and `startsAt < to`.
3. **Category.** Exact match; the chips come from `CATEGORIES` (shared with the server's event validation).
4. **Availability and price.** Aggregated from ticket types:
   - `remaining = Σ(quantity − sold)`;
   - `minPriceCents = min(priceCents)`.

   `sold` is maintained by Person 4's booking transaction, so availability is always the database's real count at that moment.
5. **Ratings.** The average of rating documents only (never comments), rounded to 1 decimal.
6. **Anonymous vs signed-in.**
   - The list is identical for everyone.
   - The detail adds `viewer` only for attendees, computed from the caller's own documents; organizers and anonymous visitors get `viewer: null`.
   - The page reloads its data when `user?.id` changes.
7. **Hand-off to checkout.** Quantities stay in the URL (`items=`), so Person 4's checkout can rebuild the order after a refresh. The final price comes from the server.

---

## H. Dependency map

```mermaid
flowchart LR
  subgraph Attendee app
    DIS[Discover.jsx] --> EC[EventCard.jsx]
    DIS --> HK["useAsync/useDebounced (lead)"]
    ED[EventDetail.jsx] --> HK
    ED --> TS["TicketSelector (P4)"]
    ED --> RV["Reviews (P6)"]
    ED --> FD["FlagDialog/ReportOrganizer (P6)"]
    HK --> API["api.js (lead)"]
    DIS --> AU["useAuth (P1)"]
    ED --> AU
  end
  API -->|"GET /api/events, /api/events/:id"| RE["routes/events.js (P2 part)"]
  API -->|"GET /api/bookings (banner)"| RB["routes/bookings.js (P4)"]
  RE --> HT["http.js idParam/isoDate (lead)"]
  RE --> EV[(events)]
  RE --> TT[(ticket_types)]
  RE --> US[(users)]
  RE --> RVW[(reviews kind:rating)]
  RE --> FL[(flags)]
  RE --> TK[(tickets)]
  RE --> BK[(booking)]
```

| Dependency | Owner | Why |
|---|---|---|
| `TicketSelector` props `{ types, quantities, onChange, disabled }` | P4 | ticket choice UI on your page |
| checkout URL `?items=<typeId>x<qty>,…` | P4 (parser) / you (builder) | hand-off to checkout |
| `GET /api/bookings` | P4 | "Your next ticket" banner |
| `Reviews` props `{ event, onRated }`; report-organizer dialog | P6 | community features on your page |
| `useAuth()` | P1 | personalise and reload on sign-in |
| `useAsync`, `useDebounced`, `api`, UI kit, `format.js`, `CATEGORIES` | Lead | platform |
| `eventBase`/`byId` exports | you today → lead after Step 0 | also used by P3/P5 organizer views |

---

## I. File ownership and source access

| File | Status | Main exports | You may | You must not |
|---|---|---|---|---|
| [`server/src/routes/events.js`](../../server/src/routes/events.js) | existing. **Today:** lines 1–140 are yours; 142–265 are P6's (leave them). **After Step 0:** the whole file is yours | default `eventRoutes`; `byId`, `eventBase` (moving to `views.js`) | change your two handlers and `withPublicStats` within the section E contract | edit P6's routes; change `eventBase` output (P3/P5 depend on it) |
| [`attendee/src/pages/Discover.jsx`](../../attendee/src/pages/Discover.jsx) | existing | default `Discover`, `dateRange` | anything, keeping the design | n/a |
| [`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx) | existing. Lines 187–198 and the `reporting` state are P6's until Step 0 | default `EventDetail` | the page and layout; how you host P4 and P6 components | change P6's report logic; change the props you pass to `TicketSelector` and `Reviews` without agreement |
| [`attendee/src/components/EventCard.jsx`](../../attendee/src/components/EventCard.jsx) | existing | default `EventCard`, `availability`, `EventCardSkeleton` | anything | n/a |
| `server/test/discovery.test.js` | **new in Step 0** (holds the moved search test) | n/a | add tests | n/a |

**Read, don't modify:**
- `attendee/src/components/TicketSelector.jsx` (P4);
- `attendee/src/components/Reviews.jsx` (P6);
- lead-owned: `shared/src/*` (except you may read everything), `attendee/src/App.jsx`, `Layout.jsx`, `api.js`, `server/src/app.js`, `db.js`, `schema.js`, `http.js`, `server/test/helpers.js`.

---

## J. Cross-feature integration

| Other person | They give you | You give them | Keep compatible | If a change is needed |
|---|---|---|---|---|
| P3 Organizer events | event and ticket-type documents; there are no drafts, so every event is `published` until cancelled | public visibility of their events | read the fields as in section F | contract-change PR (for example a new event field) |
| P4 Bookings | `TicketSelector`; checkout parser; `GET /api/bookings`; correct `sold` | `event.ticketTypes` (id, name, priceCents, quantity, remaining), `remaining`, the `items` URL | `ticketTypes` shape; `items` format | agree in the PR, update the overview contract |
| P5 Operations | `tickets.status = 'used'` = attended | `viewer.attended` | n/a | n/a |
| P6 Reviews | `Reviews`, report dialog, rating and flag documents | a host page; `avgRating`, `ratingCount`, `organizerReports`, `viewer.myRating`/`reportedOrganizer` | always filter `kind: 'rating'`; distinct reporters | contract-change PR |
| P1 Auth | `useAuth()`, `req.user` | n/a | n/a | n/a |

**Integrate, don't re-implement:** never build your own ticket selector, review list or report form. Host theirs.

---

## K. Existing implementation status

| Requirement | Status | Evidence |
|---|---|---|
| Public list of published, future events | **IMPLEMENTED AND VERIFIED** | `routes/events.js` lines 97–112; "search and filters run against real event data"; `events.test.js` "cancelling an event…" checks cancelled events disappear |
| Search (title, venue, description, organizer), escaped | **IMPLEMENTED AND VERIFIED** for title, venue and `%` | the same test. Description and organizer-name matches are **implemented but not tested** |
| Category and date filters | **IMPLEMENTED AND VERIFIED** for `category` and `to` | same test. `from` is **not tested** |
| Filters kept in the URL (shareable) | **IMPLEMENTED** | `Discover.jsx` lines 99–117. **Correction:** the earlier handbook listed this as future backlog; it already exists |
| Event detail with ticket types and remaining | **IMPLEMENTED AND VERIFIED** | `bookings.test.js` "sold-out ticket types…" and `events.test.js` "editing keeps inventory…" read `remaining` from it |
| `viewer` block for attendees | **IMPLEMENTED AND VERIFIED** | `social.test.js` rating test (`viewer.attended`, `myRating`); organizer report count in the flag test |
| Rating average and count on cards and detail | **IMPLEMENTED AND VERIFIED** | `social.test.js` rating test (`avgRating`, `ratingCount`) |
| Loading, empty and error states | **IMPLEMENTED, NOT AUTOMATICALLY TESTED** | `Discover.jsx` lines 205–219; `EventDetail.jsx` lines 36–43; no front-end test runner |
| "Your next ticket" banner | **IMPLEMENTED, NOT VERIFIED** in the current round | `Discover.jsx` lines 66–95 |
| More than 100 results / pagination | **MISSING** (optional; needs a contract change) | `.limit(100)` |
| Dedicated `discovery.test.js` coverage | **INCOMPLETE** | only one test today |

**Mandatory work:** none known. Add the missing tests (section L). Everything else is optional backlog the lead must approve.

---

## L. Testing and debugging handbook

**Test database:** a throwaway local MongoDB per test file (`startServer()`, [PLATFORM.md section 8](reference/PLATFORM.md#8-test-infrastructure-servertesthelpersjs)). Never Atlas.

| Existing test | File | What it proves | Protects against |
|---|---|---|---|
| search and filters run against real event data | `events.test.js` lines 102–116 (moves to `discovery.test.js`) | `q` matches title and venue; category filter; `to` filter; `q=%` returns nothing | broken search; regex injection |
| sold-out ticket types are refused… | `bookings.test.js` | detail shows `remaining: 0` after selling out | stale availability |
| editing keeps inventory consistent with sales | `events.test.js` | public detail lists types sorted with the right `remaining` | wrong order or count |
| only attendees who checked in can rate… | `social.test.js` | `viewer.attended`, `viewer.myRating`, `avgRating`, `ratingCount` | wrong viewer or rating data |
| attendees can flag an organizer… | `social.test.js` | `organizerReports` = 1 after a report | wrong report count |
| responses never expose QR secrets… | `organizer.test.js` | `GET /events/:id` contains no hashes or `_id` | data leaks |

**Tests to add to `discovery.test.js`** (Phase 5):
- only `published` and future events are listed (a past event via `s.db` `updateOne` on `startsAt`; a cancelled event via P3's endpoint);
- description and organizer-name matches;
- `from` filter;
- invalid `from`/`to` → 400 with `field`;
- the 100-result cap;
- detail of a cancelled event → 200;
- `viewer === null` for anonymous visitors and organizers;
- `minPriceCents`/`remaining` after a booking (`s.book`);
- `.*` and `[` in `q` don't crash or match everything.

**Commands:**

```powershell
cd server; node --test --test-concurrency=1 test/events.test.js
```

```powershell
cd server; node --test --test-concurrency=1 --test-name-pattern="search and filters" test/events.test.js
```

```powershell
npm test
```

```powershell
npm run lint; npm run build -w attendee
```

After Step 0, use `test/discovery.test.js`. Always run single files from `server/`.

**Browser workflow:** `npm run dev` → http://localhost:5173.
- Search by title, venue and organizer.
- Each category chip and date chip, plus Pick a date.
- Clear filters.
- Refresh (filters persist).
- Open an event; select tickets (the total updates); Continue (correct `items` in the URL).
- Open a cancelled event and a past event.
- Stop the API (Discover shows the error state; Retry works after restarting).

**Debugging:**

| Symptom | Look at |
|---|---|
| Nothing listed | DevTools Network → the `/api/events?…` query string; is `from` in the future? Are the events `published`? |
| Wrong "remaining" | `ticket_types.sold` (read-only check) vs tickets with `status` valid/used; that's a P4 matter if they differ |
| Infinite refetch | anything recomputed every render inside `query` (keep `useMemo` on `range`) |

---

## M. Complete task list

| Phase | Task | Files | Why | Acceptance / proof |
|---|---|---|---|---|
| 1 Understand | Study guide + sections A–J | this file | know the flow | explain B1–B5 |
| 2 Verify | Run the tests and the browser workflow | section L | baseline | everything behaves as documented |
| 2 Verify | Compare live responses with section E | DevTools | contract check | fields match |
| 3 Fix | Confirmed defects only, each with a test | your files | quality | red → green test |
| 4 Improve (approved only) | Pagination / "Load more" | `routes/events.js`, `Discover.jsx`, `discovery.test.js` | lists over 100 | contract-change PR first (for example `cursor`/`limit` params, response `{ events, next }`); tests for page 2 |
| 4 Improve (approved only) | Show "Free entry" or "Sold out" counts in the heading | `Discover.jsx` | UX | lead approval; no API change |
| 5 Test | Add the `discovery.test.js` tests from section L | `server/test/discovery.test.js` | coverage | all green 3× |
| 6 Handoff | PR + demo (section N) | n/a | n/a | lead sign-off |

---

## N. Step-by-step demonstration

**Prepare.** An organizer account `p2-org@example.test` (or ask P3) with two events through the organizer app:
- `[P2] Desert Jazz Evening`: music, in 3 days, venue "Test Hall";
- `[P2] Robotics Meetup`: tech, in 20 days, venue "Smart Village".

Plus an attendee `p2-fan@example.test`.

| # | Do | Expect | Show |
|---|---|---|---|
| 1 | Open Discover signed out | both events listed with price and date | the cards |
| 2 | Search "desert", then "smart village", then the organizer's name | the right event each time | the URL has `q=` |
| 3 | Tap Tech; then Next 7 days | category filter; then the date window | no Jazz in Tech; Robotics outside 7 days |
| 4 | Refresh | filters kept | n/a |
| 5 | Open Desert Jazz | ticket types, seats left, About, Organizer | n/a |
| 6 | Sign in as the attendee, book 1 ticket (P4 flow), go back | "You're going · 1 ticket"; `remaining` down by 1; banner on Discover | Network `GET /api/events/:id` → `viewer` |
| 7 | (with P3) Cancel the Robotics event | it leaves Discover; its old link shows the cancelled alert | n/a |
| 8 | `npm test` | green | the terminal |

---

## O. Git, environment and handoff

```powershell
git clone https://github.com/<lead-account>/tessera.git tessera-p2; cd tessera-p2; git switch -c feature/event-discovery team-baseline
```

```powershell
npm install; Copy-Item server\.env.example server\.env
```

1. **Fill in `server/.env`:** `NODE_ENV=development`, `PORT=4000`, your own `MONGODB_URI` (from the lead, privately), `MONGODB_DB=tickets-system-dev`, the team `TICKET_SECRET`. Never commit it.
2. **Start:** `npm run dev` (or only `npm run dev -w server` and `npm run dev -w attendee`).
3. **Test:** `npm test` (the first run downloads a local MongoDB once).
4. **Commit and push:** small commits to your files, then `git push -u origin feature/event-discovery` and open a PR into `main`.
5. **Update from `main`:** `git fetch origin; git rebase origin/main`. Resolve conflicts only in your files; for lead or other people's files, ask. Re-run tests.

**PR handoff:** files changed, what was implemented, how to run it, tests with counts, browser checks, remaining issues, API contract changes ("none" or details).

---

## Rules for everyone (from overview section 9)

- **Database:** only `tickets-system-dev`; never `tickets-system`; no seed/reset/drop on Atlas.
- **Data access:** `server/src/db.js` only. No second connection, no Mongoose, numeric ids.
- **Secrets:** never commit `server/.env`; never share connection strings, passwords, tokens or the ticket secret.
- **Boundaries:** no edits to other people's files or contracts without approval. No visual redesign. Tests only on the local throwaway MongoDB.
- **Test data:** prefix it with `[P2]` / `p2-`.

## Copy-paste prompt for Claude Code

```text
You are helping Person 2 on the Tessera project, working in this clone on branch
feature/event-discovery. Tessera: React 19 + Vite + Tailwind attendee app (attendee/) and organizer
app (organizer/), Express 5 API (server/) on MongoDB Atlas through the native driver, shared code in
shared/. Everything already works; my job is to own EVENT DISCOVERY AND EVENT DETAILS end to end.

First:
1. Read docs/team-assignments/README.md, TEAM-DISTRIBUTION-OVERVIEW.md and
   02-PERSON-2-EVENT-DISCOVERY.md completely (and reference/PLATFORM.md sections 6-8).
2. Run `graphify query "event listing search filters event detail"`, then read the files in the
   handbook's "read the code in this order" list. Check whether Step 0 has happened (does
   server/src/routes/reviews.js exist?) and use the matching file locations from the handbook.

Tasks:
- Phase 2 (verify): run section L's commands and browser workflow; compare responses with section E.
- Phase 3 (fix): confirmed defects only, inside my files (section I), each with a test.
- Phase 5: add the discovery tests listed in section L.
- Phase 4 (approved improvements only): <<LEAD: list approved items, or write
  "verification and hardening only">>.

Hard rules:
- My API is read-only: never write to MongoDB from my routes. Keep GET /api/events and
  GET /api/events/:id exactly as in section E (fields, types, sorting, limits, statuses).
- Only published, future events in the list; keep the regex escaping and the 100-character /
  100-result limits; never expose organizer emails.
- Every reviews query filters on kind ("rating" for averages and viewer.myRating).
- Use server/src/db.js; keep one aggregation per related collection (no per-event loops); no new
  connection, no Mongoose, no new npm packages.
- Only edit my files (section I). Person 6's routes/UI (even while they live in my files before
  Step 0), TicketSelector (Person 4), Reviews (Person 6), shared/src/*, App.jsx, Layout.jsx and
  server platform files are not mine: write a proposal for the owner or the lead instead.
- Never print or paste server/.env, the MongoDB URI or secrets. Only tickets-system-dev; never run
  seed/reset/drop on Atlas. Tests use the local throwaway MongoDB only (run single files from server/).
- Don't change the visual design; reuse shared/src/ui.jsx components.

Testing: `npm test` three times, `npm run lint`, then the browser workflow with "[P2]" test events.

Finish with a handoff report: files changed, what was implemented, how to run it, test results
with counts, browser checks done, remaining issues, and API contract changes ("none" or details).
```
