# Person 3 handbook: organizer event management

| | |
|---|---|
| **Feature** | The organizer's event list, the create/edit form (details, ticket types, prices, quantities, cover image upload), the organizer event page (header, figures, ticket inventory) and event cancellation |
| **Branch** | `feature/organizer-events` |
| **Reviewer** | Integration lead |
| **Team plan** | [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) · platform: [reference/PLATFORM.md](reference/PLATFORM.md) · data model: [reference/DATA-MODEL.md](reference/DATA-MODEL.md) |
| **Code as of** | 1 Dec 2026. Code blocks are copied from the repository with real line numbers; the repository is the source of truth. |

> **Status: your feature already works.** Verify, fix confirmed defects in your files, build only lead-approved improvements.

> **Before and after Step 0.**
> - **Today:**
>   - your six endpoints live in [`server/src/routes/organizer.js`](../../server/src/routes/organizer.js), mixed with Person 5's (dashboard, attendees, check-in) and Person 6's (report attendee);
>   - [`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx) also contains Person 5's roster and inline check-in, and Person 6's report dialog;
>   - `cancelEvent` in [`server/src/services/events.js`](../../server/src/services/events.js) contains the booking/ticket cancellation and seat release that belong to Person 4.
> - **Step 0 (integration lead):**
>   - moves your routes to `server/src/routes/organizer-events.js`;
>   - moves `CancelEventDialog` to its own file;
>   - extracts the roster (P5) and the report dialog (P6);
>   - moves the seat-release block into P4's `cancelEventBookings(db, eventId, at, session)`, which your `cancelEvent` then calls.
>
> Code below is quoted as it is **today**.

---

## A. Understanding your feature

**What it is.** Everything an organizer does to **put events on sale and look after them**:
- the **Events** list (Upcoming / Past / Cancelled);
- the **Create / Edit** form (title, description, category, date and time, venue, cover image, ticket types with price and quantity);
- the **event page** (status, key figures, inventory per ticket type, links to check-in and the public page);
- **cancelling** an event with a message to attendees.

**Why Tessera needs it.** Without events there is nothing to discover (P2), book (P4) or check in (P5). Your validation also guarantees the data quality everyone else relies on: future dates, valid categories, real images, sane prices and quantities, and unique ticket-type names.

**Who uses it.** Organizers only, in the organizer app (`/organizer/…`). Attendees see the result through Person 2's pages.

**Concrete example.** "[P3] Test Org":
1. Clicks **New event**, fills in "[P3] Demo Night", uploads a PNG and adds *General Admission* (EGP 150 × 5) and *VIP* (EGP 400 × 2).
2. Presses **Publish event**: the event is instantly visible on Discover (there are no drafts).
3. Two days later, after 2 General tickets sold, raises VIP to 4 and renames General → "Standing". Lowering General to 1 is refused ("General Admission has 2 tickets sold…").
4. Finally cancels with "Venue flooded": both bookings become "event cancelled", the tickets stop working, and the seats are released.

**A successful experience:**
- Instant form feedback, with the server repeating every rule.
- The image previews immediately.
- The inventory shows sold / left / checked in per type.
- Editing never breaks existing bookings.
- Cancelling is explained before it happens and reported after.
- Other organizers' events can't be seen or touched.

---

## Study guide: read the code in this order

1. **[`organizer/src/App.jsx`](../../organizer/src/App.jsx)** (lead): routes `/events`, `/events/new`, `/events/:id`, `/events/:id/edit`.
2. **[`organizer/src/pages/Events.jsx`](../../organizer/src/pages/Events.jsx)**: `Segmented`, tab logic, filtering, sorting.
   - *Checkpoint:* which function decides whether an event is "Past"? (`eventState` in `bits.jsx`, lead.)
3. **[`organizer/src/components/bits.jsx`](../../organizer/src/components/bits.jsx)** (lead): `eventState`, `EventStateBadge`, `Meter`, `StatTile`.
4. **[`organizer/src/pages/EventForm.jsx`](../../organizer/src/pages/EventForm.jsx)**: `toForm`, `validate`, `ImageField`, `submit`.
   - *Checkpoint:* how does "150" in the Price box become `15000`? (`Math.round(Number(t.price) * 100)` in `submit`.)
5. **[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx)**: lines 95–189 and 277–283, plus `CancelEventDialog` (lines 12–49), are yours; lines 51–93 and 191–275, the check-in `ConfirmDialog` and the `FlagDialog` are P5's and P6's.
6. **[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js)**: `withOrgStats`, `ownedEvent`, and your six routes. The image checks (`sniffImage`, the 3 MB limit) and where images are kept are in [`server/src/storage.js`](../../server/src/storage.js).
   - *Checkpoint:* what does another organizer get for your event id? (404 from `ownedEvent`.)
7. **[`server/src/services/events.js`](../../server/src/services/events.js)**: `parseTicketTypes`, `parseEventInput`, `createEvent`, `updateEvent`, `cancelEvent`.
   - *Checkpoint:* why can't a ticket type with tickets be removed? (The `issued > 0` check in `updateEvent`.)
8. **[`server/src/db.js`](../../server/src/db.js)** (lead): `tx`, `nextId`. **[`server/src/http.js`](../../server/src/http.js)** (lead): the validators.
9. **[`server/src/schema.js`](../../server/src/schema.js)** (lead): the `events` and `ticket_types` validators (`sold <= quantity`) and indexes.
10. **[`server/test/events.test.js`](../../server/test/events.test.js)**: your six tests.

---

## B. Complete user journeys

### B1. See my events

| Step | Code |
|---|---|
| Open **Events** | `Events` → `useAsync(() => api.get('/organizer/events').then(r => r.events), [])` |
| Server | `GET /api/organizer/events` → `requireRole('organizer')` (router-level) → `events.find({ organizerId: req.user.id }).sort({ startsAt: 1, _id: 1 })` → `withOrgStats` |
| React | rows split into tabs by `eventState(e).key` (`cancelled`, `past` = started, `upcoming` incl. sold out); local title/venue filter; upcoming sorted soonest first, others newest first |
| Empty / error | `EmptyState` ("No upcoming events" + Create an event); `ErrorState` with retry |

### B2. Create (publish) an event

```mermaid
sequenceDiagram
  actor O as Organizer
  participant F as EventForm.jsx
  participant I as ImageField (in EventForm.jsx)
  participant C as api.js
  participant R as routes/organizer.js
  participant S as services/events.js
  participant M as MongoDB
  O->>I: choose / drop an image
  I->>I: type & size check (PNG/JPEG/WebP, ≤3 MB) → FileReader data URL
  I->>C: post('/organizer/uploads', {dataUrl})
  C->>R: POST /api/organizer/uploads
  R->>R: regex data URL → base64 decode → size ≤3 MB → sniffImage(magic bytes)
  R->>R: storage.save(<24 hex>.<ext>): disk locally, ImageKit when deployed
  R-->>I: 201 {url:"/uploads/….png" or ImageKit address} → preview
  O->>F: fill fields, ticket types, press "Publish event"
  F->>F: validate(form) + future date check
  F->>C: post('/organizer/events', body with priceCents)
  C->>R: POST /api/organizer/events
  R->>S: createEvent(db, req.user.id, body)
  S->>S: parseEventInput (all rules)
  S->>M: nextId('events'), nextId('ticket_types', n)
  S->>M: tx: events.insertOne + ticket_types.insertMany
  R->>M: ownedEvent → events.findOne + withOrgStats
  R-->>F: 201 {event}
  F->>O: toast "Event published" → /events/:id
```

**Server-side error example.** The client checks the start date, but if the server still refuses it, the response is `400 { field: "startsAt" }`. `submit()` puts that message under the Date field (`setErrors({ [error.field]: error.message })`); ticket-type field errors that have no matching input show as an `Alert`.

### B3. Edit an event

| Step | Code |
|---|---|
| **Edit** on the event page | `/events/:id/edit` → `EventForm` with `editing = true` |
| Load | `GET /api/organizer/events/:id` → `toForm(event)` (local date and time, price in EGP, `sold`/`issued` kept per type) |
| Client rules | quantity ≥ sold; the remove button is disabled when `issued > 0` or only one type is left; the date may stay in the past when editing (no `min`) |
| Save | `PUT /api/organizer/events/:id` → `updateEvent` (transaction) → `ownedEvent` → `200 { event }` → toast "Changes saved" |
| Server refusals | 409 cancelled event; 409 removing a type with issued tickets; 409 quantity below sold; 400 duplicate names |

### B4. Look after an event (event page)

`EventManage` loads `GET /api/organizer/events/:id` (yours) and `GET /api/organizer/events/:id/attendees` (P5's). It shows:
- the header: state badge, category, date, venue; Check-in, Edit and Public page buttons (Check-in and Edit are hidden when cancelled);
- the cancelled alert;
- four `StatTile`s: sold/capacity, checked in, revenue (simulated), active bookings;
- **Ticket inventory** per type: price, left, a sold meter, sold of quantity, checked in.

The Attendees/Bookings tabs below are Person 5's roster.

### B5. Cancel an event

```mermaid
sequenceDiagram
  actor O as Organizer
  participant D as CancelEventDialog (EventManage.jsx)
  participant R as routes/organizer.js POST /events/:id/cancel
  participant S as cancelEvent (services/events.js)
  participant P4 as seat release (P4 logic, inline today, cancelEventBookings after Step 0)
  participant M as MongoDB (one transaction)
  O->>D: "Cancel this event…" → reason (≥5 chars) → "Cancel event"
  D->>R: POST {reason}
  R->>R: text(reason, 5–500)
  R->>S: cancelEvent(db, organizerId, id, reason)
  S->>M: tx start · events.findOne({_id, organizerId})
  S->>S: 404 not yours · 409 already cancelled · 409 already started
  S->>M: events.updateOne → status:"cancelled", cancelReason, cancelledAt, updatedAt
  S->>P4: booking confirmed→event_cancelled · tickets valid→cancelled · ticket_types.sold −= n
  P4->>M: updateMany booking / aggregate tickets / updateMany tickets / updateOne ticket_types
  S-->>R: {bookingsCancelled, ticketsCancelled}
  R-->>D: {bookingsCancelled, ticketsCancelled, event}
  D->>O: toast "Event cancelled · N bookings cancelled" → refresh()
```

### Trace one real operation: creating an event

1. **Button.** `EventForm.jsx` line 248: `<Button type="submit">Publish event</Button>` inside `<form onSubmit={submit}>` (line 180).
2. **Client check.** `submit()` (lines 142–175) runs `validate(form)` (lines 31–53) and checks that the start is in the future (line 147). Any problem is drawn at once, and the first wrong field is scrolled into view and focused.
3. **Body.** Lines 152–160: `startsAt` as UTC ISO, ticket types with `priceCents` (`Math.round(price * 100)`) and `quantity`.
4. **Request.** Line 163 sends `api.post('/organizer/events', body)` → `POST /api/organizer/events`.
5. **Middleware.** `app.js` → `authenticate` → `/api/organizer` router (`organizer.js` line 61) → `r.use(requireRole('organizer'))` (line 63).
6. **Route.** The handler at line 131 calls `createEvent(db, req.user.id, req.body)`.
7. **Service** (`services/events.js` lines 53–67):
   1. `parseEventInput` validates everything;
   2. `nextId(db, 'events')` and `nextId(db, 'ticket_types', n)` reserve ids;
   3. `tx()` inserts one `events` document and `n` `ticket_types` documents (`sold: 0`) together.
8. **Response.** The route reloads the event with `ownedEvent()` (organizer row + stats) → `201 { event }`.
9. **React.** `toast('Event published')` → `navigate('/events/<id>', { replace: true })` → `EventManage` loads it.
10. **Database.** `events._id = N`, `status: "published"`, `cancelReason: null`, `cancelledAt: null`; `ticket_types` with consecutive ids.

---

## C. Front-end code walkthrough

### Component hierarchy

```mermaid
flowchart TD
  L["Layout (lead) + RequireAuth (P1)"] --> EV["Events (P3) /events"]
  EV --> SEG["Segmented (P3 today, bits.jsx after Step 0)"]
  EV --> ESB["EventStateBadge / Meter (lead, bits.jsx)"]
  L --> EF["EventForm (P3) /events/new, /events/:id/edit"]
  EF --> IF["ImageField (P3, inside EventForm.jsx)"]
  L --> EM["EventManage (P3) /events/:id"]
  EM --> ST["StatTile ×4, Meter (lead)"]
  EM --> CED["CancelEventDialog (P3)"]
  EM --> ROS["Attendees/Bookings roster + AttendeeRow + check-in ConfirmDialog (P5 → AttendeeRoster)"]
  EM --> RAD["FlagDialog report attendee (P6 → ReportAttendeeDialog)"]
```

### `organizer/src/pages/Events.jsx`

<!-- excerpt: organizer/src/pages/Events.jsx 10-47 -->
[`organizer/src/pages/Events.jsx`](../../organizer/src/pages/Events.jsx#L10-L47), lines 10–47

```jsx
const TABS = [
  ['upcoming', 'Upcoming'],
  ['past', 'Past'],
  ['cancelled', 'Cancelled'],
];

export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-xl border border-line bg-surface p-1">
      {options.map(([id, text, count]) => (
        <button
          key={id}
          role="tab"
          type="button"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cx('h-9 rounded-lg px-3.5 text-sm font-semibold transition-colors', value === id ? 'bg-primary/10 text-primary-ink' : 'text-muted hover:text-ink')}
        >
          {text}
          {count != null && <span className="ml-1.5 tabular-nums opacity-70">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export default function Events() {
  useDocumentTitle('Events · Tessera Organizer');
  const { data, error, loading, reload } = useAsync(() => api.get('/organizer/events').then((r) => r.events), []);
  const [tab, setTab] = useState('upcoming');
  const [query, setQuery] = useState('');

  const all = data ?? [];
  const byTab = (key) => all.filter((e) => eventState(e).key === key);
  const q = query.trim().toLowerCase();
  const list = byTab(tab)
    .filter((e) => !q || `${e.title} ${e.venue}`.toLowerCase().includes(q))
    .sort((a, b) => (tab === 'upcoming' ? a.startsAt.localeCompare(b.startsAt) : b.startsAt.localeCompare(a.startsAt)));
```

- **`Segmented`** (lines 16–34): an accessible tab list `role="tablist"`. **P5's roster also imports it**, which is why Step 0 moves it to `bits.jsx`.
- **State:** `tab`, `query`. **Data:** `useAsync(GET /organizer/events)`.
- **`byTab(key)`:** uses the lead's `eventState()` (cancelled → `cancelled`; started → `past`; otherwise `upcoming`, including sold out).
- **Rendering** (lines 69–116): a skeleton, error, empty state with "Create an event", or rows linking to `/events/:id` with sold/capacity `Meter`, checked in, and revenue.

### `organizer/src/pages/EventForm.jsx`

<!-- excerpt: organizer/src/pages/EventForm.jsx 11-54 -->
[`organizer/src/pages/EventForm.jsx`](../../organizer/src/pages/EventForm.jsx#L11-L54), lines 11–54

```jsx
const MAX_IMAGE = 3 * 1024 * 1024;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const blankType = (name = '') => ({ key: Math.random(), name, price: '', quantity: '', sold: 0 });

function toForm(event) {
  const d = new Date(event.startsAt);
  return {
    title: event.title,
    description: event.description,
    category: event.category,
    date: localDate(d),
    time: localTime(d),
    venue: event.venue,
    imageUrl: event.imageUrl,
    ticketTypes: event.ticketTypes.map((t) => ({ key: t.id, id: t.id, name: t.name, price: String(t.priceCents / 100), quantity: String(t.quantity), sold: t.sold, issued: t.issued })),
  };
}

// Checks the form before it is sent; the server repeats every check, this just gives instant feedback.
function validate(form) {
  const errors = {};
  if (form.title.trim().length < 3) errors.title = 'Give the event a title (at least 3 characters)';
  if (form.description.trim().length < 20) errors.description = 'Describe the event in at least 20 characters';
  if (!form.category) errors.category = 'Choose a category';
  if (!form.date || !form.time) errors.startsAt = 'Choose a date and time';
  if (form.venue.trim().length < 3) errors.venue = 'Add the venue';
  if (!form.imageUrl) errors.imageUrl = 'Upload an image for the event';
  if (!form.ticketTypes.length) errors.ticketTypes = 'Add at least one ticket type';
  form.ticketTypes.forEach((t, i) => {
    if (!t.name.trim()) errors[`ticketTypes.${i}.name`] = 'Name required';
    const price = Number(t.price);
    if (t.price === '' || !Number.isFinite(price) || price < 0) errors[`ticketTypes.${i}.priceCents`] = 'Enter 0 or more';
    const qty = Number(t.quantity);
    if (!Number.isInteger(qty) || qty < 1) errors[`ticketTypes.${i}.quantity`] = 'At least 1';
    else if (qty < t.sold) errors[`ticketTypes.${i}.quantity`] = `${t.sold} already sold`;
  });
  const names = form.ticketTypes.map((t) => t.name.trim().toLowerCase());
  names.forEach((n, i) => {
    if (n && names.indexOf(n) !== i) errors[`ticketTypes.${i}.name`] = 'Names must differ';
  });
  return errors;
}
```

- **`toForm(event)`:** converts an API event into form state:
  - `startsAt` becomes a **local** date and time;
  - `priceCents` becomes EGP text;
  - each ticket type keeps `id`, `sold` and `issued`, so the client can block unsafe edits.
- **`validate(form)`:** instant feedback, keyed with the **same field names as the server** (`ticketTypes.0.priceCents`), so server errors land in the same place.

<!-- excerpt: organizer/src/pages/EventForm.jsx 56-117 -->
[`organizer/src/pages/EventForm.jsx`](../../organizer/src/pages/EventForm.jsx#L56-L117), lines 56–117

```jsx
function ImageField({ value, onChange, error }) {
  const input = useRef(null);
  const [state, setState] = useState({ uploading: false, error: null });

  async function upload(file) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return setState({ uploading: false, error: 'Choose a PNG, JPEG or WebP image' });
    if (file.size > MAX_IMAGE) return setState({ uploading: false, error: 'Images must be 3 MB or smaller' });
    setState({ uploading: true, error: null });
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read that file'));
        reader.readAsDataURL(file);
      });
      const { url } = await api.post('/organizer/uploads', { dataUrl });
      onChange(url);
      setState({ uploading: false, error: null });
    } catch (err) {
      setState({ uploading: false, error: err.message });
    }
  }

  const shownError = state.error || error;
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium" id="image-label">Event image</p>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          upload(e.dataTransfer.files[0]);
        }}
        className={cx('relative overflow-hidden rounded-2xl border-2 border-dashed transition-colors', shownError ? 'border-danger' : 'border-line hover:border-primary/50', value && 'border-solid')}
      >
        {value ? (
          <img src={assetUrl(value)} alt="Event image preview" className="aspect-[16/9] w-full object-cover" />
        ) : (
          <button type="button" onClick={() => input.current.click()} className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 text-muted" aria-labelledby="image-label" aria-describedby="image-help">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary-ink"><ImagePlus className="size-6" aria-hidden="true" /></span>
            <span className="font-semibold text-ink">Upload an image</span>
            <span id="image-help" className="text-sm">PNG, JPEG or WebP, up to 3 MB. Landscape works best.</span>
          </button>
        )}
        {state.uploading && (
          <div className="absolute inset-0 grid place-items-center bg-surface/80" role="status" aria-label="Uploading image">
            <LoaderCircle className="size-8 animate-spin text-primary" />
          </div>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files[0])} />
      {value && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => input.current.click()} disabled={state.uploading}>Replace image</Button>
          <Button size="sm" variant="ghost" onClick={() => onChange('')}>Remove</Button>
        </div>
      )}
      {shownError && <p className="mt-1.5 text-sm text-danger" role="alert">{shownError}</p>}
    </div>
  );
}
```

**`ImageField`** (`value`, `onChange`, `error`):
- It checks the type and size in the browser, reads the file as a data URL, and posts it to `POST /api/organizer/uploads`.
- It previews the returned `/uploads/<name>` URL, and supports drag-and-drop, Replace and Remove.
- **The server re-checks everything.**

<!-- excerpt: organizer/src/pages/EventForm.jsx 119-176 -->
[`organizer/src/pages/EventForm.jsx`](../../organizer/src/pages/EventForm.jsx#L119-L176), lines 119–176

```jsx
export default function EventForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  useDocumentTitle(`${editing ? 'Edit event' : 'New event'} · Tessera Organizer`);
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState(editing ? null : { title: '', description: '', category: '', date: '', time: '19:00', venue: '', imageUrl: '', ticketTypes: [blankType('General Admission')] });
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    api.get(`/organizer/events/${id}`).then(({ event }) => setForm(toForm(event)), setLoadError);
  }, [editing, id]);

  if (loadError) return <ErrorState error={loadError} />;
  if (!form) return <PageSpinner />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setType = (i, key) => (e) => setForm((f) => ({ ...f, ticketTypes: f.ticketTypes.map((t, j) => (j === i ? { ...t, [key]: e.target.value } : t)) }));
  const err = (key) => errors[key];

  async function submit(e) {
    e.preventDefault();
    setServerError(null);
    const found = validate(form);
    const startsAt = form.date && form.time ? new Date(`${form.date}T${form.time}`) : null;
    if (startsAt && !editing && startsAt <= new Date()) found.startsAt = 'Choose a date and time in the future';
    // Draw the messages now, so the first one can be found and shown below.
    flushSync(() => setErrors(found));
    if (Object.keys(found).length) {
      const first = document.querySelector('[aria-invalid="true"], [role="alert"]');
      first?.scrollIntoView({ block: 'center' }); // not smooth: the page growing with messages cancels a smooth scroll
      first?.focus({ preventScroll: true });
      return;
    }
    const body = {
      title: form.title,
      description: form.description,
      category: form.category,
      startsAt: startsAt.toISOString(),
      venue: form.venue,
      imageUrl: form.imageUrl,
      ticketTypes: form.ticketTypes.map((t) => ({ ...(t.id && { id: t.id }), name: t.name.trim(), priceCents: Math.round(Number(t.price) * 100), quantity: Number(t.quantity) })),
    };
    setSaving(true);
    try {
      const { event } = editing ? await api.put(`/organizer/events/${id}`, body) : await api.post('/organizer/events', body);
      toast(editing ? 'Changes saved' : 'Event published');
      navigate(`/events/${event.id}`, { replace: true });
    } catch (error) {
      setSaving(false);
      if (error.field) setErrors({ [error.field]: error.message });
      setServerError(error);
    }
  }
```

| Item | Detail |
|---|---|
| Routes | `/events/new` (create), `/events/:id/edit` (edit) |
| State | `form` (null until loaded when editing), `loadError`, `errors`, `serverError`, `saving` |
| Load | edit: `GET /organizer/events/:id` → `toForm` |
| Handlers | `set(key)`, `setType(i, key)`, `submit` |
| Success | toast, then `navigate('/events/<id>', { replace: true })` |
| Errors | field errors (client and server), a general `Alert` (lines 243–244) |

<!-- excerpt: organizer/src/pages/EventForm.jsx 204-242 -->
[`organizer/src/pages/EventForm.jsx`](../../organizer/src/pages/EventForm.jsx#L204-L242), lines 204–242

```jsx
      <Card className="mt-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Ticket types</h2>
            <p className="text-sm text-muted">Total capacity: <span className="font-semibold text-ink tabular-nums">{totalCapacity}</span> tickets</p>
          </div>
          <div className="flex gap-2">
            {!form.ticketTypes.some((t) => /vip/i.test(t.name)) && (
              <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, ticketTypes: [...f.ticketTypes, blankType('VIP')] }))}>+ VIP</Button>
            )}
            <Button size="sm" variant="secondary" icon={Plus} disabled={form.ticketTypes.length >= 10} onClick={() => setForm((f) => ({ ...f, ticketTypes: [...f.ticketTypes, blankType()] }))}>Add type</Button>
          </div>
        </div>
        {err('ticketTypes') && <Alert className="mt-3">{err('ticketTypes')}</Alert>}
        <ul className="mt-4 space-y-3">
          {form.ticketTypes.map((t, i) => (
            <li key={t.key} className="rounded-2xl border border-line bg-raised/40 p-3 sm:p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
                <Input className="col-span-2 sm:col-span-1" label="Name" value={t.name} onChange={setType(i, 'name')} error={err(`ticketTypes.${i}.name`)} maxLength={40} placeholder="e.g. General" />
                <Input label="Price (EGP)" type="number" inputMode="decimal" min="0" step="0.01" value={t.price} onChange={setType(i, 'price')} error={err(`ticketTypes.${i}.priceCents`)} placeholder="0 = free" />
                <Input label="Quantity" type="number" inputMode="numeric" min={Math.max(1, t.sold)} step="1" value={t.quantity} onChange={setType(i, 'quantity')} error={err(`ticketTypes.${i}.quantity`)} />
                <Button
                  variant="ghost"
                  size="icon"
                  className="col-span-2 w-full text-danger sm:col-span-1 sm:mt-7 sm:w-11"
                  onClick={() => setForm((f) => ({ ...f, ticketTypes: f.ticketTypes.filter((_, j) => j !== i) }))}
                  disabled={t.issued > 0 || form.ticketTypes.length === 1}
                  aria-label={`Remove ${t.name || 'ticket type'}`}
                  title={t.issued > 0 ? 'Ticket types with bookings cannot be removed' : undefined}
                >
                  <Trash2 className="size-5" />
                  <span className="sm:hidden">Remove</span>
                </Button>
              </div>
              {t.sold > 0 && <p className="mt-2 text-sm text-muted">{t.sold} sold. Quantity can't go below that.</p>}
            </li>
          ))}
        </ul>
      </Card>
```

Ticket-type rows:
- "+ VIP" appears only if no VIP type exists yet; "Add type" is disabled at 10 types;
- `min={Math.max(1, t.sold)}` on quantity;
- the remove button is disabled for types with issued tickets;
- the "N sold. Quantity can't go below that." hint.

### `organizer/src/pages/EventManage.jsx` (your parts)

<!-- excerpt: organizer/src/pages/EventManage.jsx 12-49 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L12-L49), lines 12–49

```jsx
function CancelEventDialog({ open, onClose, event, onCancelled }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api.post(`/organizer/events/${event.id}/cancel`, { reason });
      onCancelled(result);
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} title="Cancel this event?" description="This can't be undone.">
      <form onSubmit={submit} className="space-y-4">
        <Alert tone="warning" title="What happens next">
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>{plural(event.activeBookings, 'active booking')} and {plural(event.sold - event.checkedIn, 'unused ticket')} will be cancelled immediately.</li>
            <li>Cancelled tickets stop working at check-in.</li>
            <li>Ticket sales stop and attendees see your reason on their bookings.</li>
          </ul>
        </Alert>
        <Textarea label="Message to attendees" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} error={error?.field === 'reason' ? error.message : undefined} placeholder="e.g. The venue had to close for repairs. We're sorry for the inconvenience." maxLength={500} required />
        {error && error.field !== 'reason' && <Alert>{error.message}</Alert>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Keep event</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={reason.trim().length < 5}>Cancel event</Button>
        </div>
      </form>
    </Dialog>
  );
}
```

**`CancelEventDialog`** (`open`, `onClose`, `event`, `onCancelled`):
- It explains the consequences using `activeBookings` and `sold − checkedIn` (the unused tickets).
- It posts the reason and passes the result up.
- The Cancel button is disabled until the reason has 5 or more characters.

Step 0 moves it unchanged to `organizer/src/components/CancelEventDialog.jsx`.

<!-- excerpt: organizer/src/pages/EventManage.jsx 95-189 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L95-L189), lines 95–189

```jsx
export default function EventManage() {
  const { id } = useParams();
  const toast = useToast();
  const eventQuery = useAsync(() => api.get(`/organizer/events/${id}`).then((r) => r.event), [id]);
  const roster = useAsync(() => api.get(`/organizer/events/${id}/attendees`), [id]);
  const [tab, setTab] = useState('attendees');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [checking, setChecking] = useState(null);
  const [flagging, setFlagging] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const event = eventQuery.data;
  useDocumentTitle(event ? `${event.title} · Tessera Organizer` : 'Event · Tessera Organizer');

  if (eventQuery.loading && !event) return <PageSpinner />;
  if (eventQuery.error && !event) return <ErrorState error={eventQuery.error} onRetry={eventQuery.error.status === 404 ? undefined : eventQuery.reload} title={eventQuery.error.status === 404 ? 'Event not found' : undefined} />;

  const cancelled = event.status === 'cancelled';
  const started = new Date(event.startsAt) <= new Date();
  const tickets = roster.data?.tickets ?? [];
  const bookings = roster.data?.bookings ?? [];
  const q = query.trim().toLowerCase();
  const shown = tickets.filter(
    (t) =>
      (!status || t.status === status) &&
      (!type || t.ticketType === type) &&
      (!q || `${t.attendeeName} ${t.attendeeEmail} ${t.reference} ${t.bookingReference}`.toLowerCase().includes(q.replace(/\s/g, ' '))),
  );
  const refresh = () => {
    eventQuery.reload();
    roster.reload();
  };

  return (
    <div>
      <Link to="/events" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> Events
      </Link>

      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 gap-4">
          <EventImage src={event.imageUrl} category={event.category} className="hidden size-20 shrink-0 rounded-2xl sm:block" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <EventStateBadge event={event} />
              <Badge>{categoryLabel(event.category)}</Badge>
            </div>
            <h1 className="mt-2 text-2xl font-bold leading-tight sm:text-3xl">{event.title}</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-muted">
              <span className="flex items-center gap-1.5"><CalendarDays className="size-4" aria-hidden="true" />{formatDateTime(event.startsAt)}</span>
              <span className="flex min-w-0 items-center gap-1.5"><MapPin className="size-4 shrink-0" aria-hidden="true" /><span className="truncate">{event.venue}</span></span>
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:justify-end">
          {!cancelled && <Button as={Link} to={`/events/${event.id}/check-in`} icon={ScanLine} className="col-span-2 sm:col-span-1">Check-in</Button>}
          {!cancelled && <Button as={Link} to={`/events/${event.id}/edit`} variant="secondary" icon={Pencil}>Edit</Button>}
          <Button as="a" href={`${ATTENDEE_URL}/events/${event.id}`} target="_blank" rel="noreferrer" variant="secondary" icon={ExternalLink}>Public page</Button>
        </div>
      </div>

      {cancelled && (
        <Alert className="mt-5" title="This event was cancelled">
          {event.cancelReason} All bookings were cancelled and their tickets were invalidated.
        </Alert>
      )}

      <section aria-label="Event figures" className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile icon={Ticket} label="Tickets sold" value={`${event.sold} / ${event.capacity}`} meter={{ value: event.sold, max: event.capacity, label: 'Tickets sold of capacity' }} detail={`${event.capacity - event.sold} remaining`} />
        <StatTile icon={ScanLine} label="Checked in" value={`${event.checkedIn} / ${event.sold}`} meter={{ value: event.checkedIn, max: event.sold, label: 'Tickets checked in' }} detail={event.sold ? `${Math.round((event.checkedIn / event.sold) * 100)}% arrived` : 'No tickets sold yet'} />
        <StatTile icon={CircleDollarSign} label="Revenue (simulated)" value={money(event.revenueCents, { free: 'EGP 0' })} />
        <StatTile icon={Users} label="Active bookings" value={event.activeBookings} />
      </section>

      <section aria-labelledby="inventory-title" className="mt-8">
        <h2 id="inventory-title" className="mb-3 text-lg font-semibold">Ticket inventory</h2>
        <Card className="divide-y divide-line">
          {event.ticketTypes.map((t) => (
            <div key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 p-3.5 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,2fr)_auto] sm:px-4">
              <div className="min-w-0">
                <p className="truncate font-semibold">{t.name}</p>
                <p className="text-sm text-muted">{money(t.priceCents)}</p>
              </div>
              <p className="text-right text-sm tabular-nums sm:order-last">
                <span className="font-semibold">{t.remaining}</span> <span className="text-muted">left</span>
              </p>
              <div className="col-span-2 sm:col-span-1">
                <Meter value={t.sold} max={t.quantity} label={`${t.name}: sold`} />
                <p className="mt-1 text-xs text-muted tabular-nums">{t.sold} sold of {t.quantity} · {t.checkedIn} checked in</p>
              </div>
            </div>
          ))}
        </Card>
      </section>
```

| Item | Detail |
|---|---|
| Data | `eventQuery` (yours: `GET /organizer/events/:id`), `roster` (P5: `GET …/attendees`) |
| State | `tab`, `query`, `status`, `type` (P5's roster filters), `checking` (P5), `flagging` (P6), `cancelling` (yours) |
| `refresh()` | reloads both after a check-in or cancellation |
| Header | Check-in and Edit hidden when cancelled; Public page opens the attendee app |
| Figures | `StatTile`s from your organizer row fields |
| Inventory | per ticket type: `remaining`, `sold`/`quantity` meter, `checkedIn` |

<!-- excerpt: organizer/src/pages/EventManage.jsx 277-283 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L277-L283), lines 277–283

```jsx
      {!cancelled && !started && (
        <section className="mt-10 rounded-card border border-danger/25 bg-danger-soft/40 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-danger"><Ban className="size-5" aria-hidden="true" /> Cancel event</h2>
          <p className="mt-1 text-[15px] text-muted">Stops sales, cancels every booking and invalidates all unused tickets. Attendees see your message.</p>
          <Button variant="danger-soft" className="mt-3" onClick={() => setCancelling(true)}>Cancel this event…</Button>
        </section>
      )}
```

<!-- excerpt: organizer/src/pages/EventManage.jsx 320-331 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L320-L331), lines 320–331

```jsx
      <CancelEventDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        event={event}
        onCancelled={(r) => {
          toast(`Event cancelled · ${plural(r.bookingsCancelled, 'booking')} cancelled`);
          refresh();
        }}
      />
    </div>
  );
}
```

The cancel section only shows for events that are neither cancelled nor started. `onCancelled` shows a toast and refreshes.

**Not yours inside this file today:**
- lines 51–93 (`AttendeeRow`), 191–275 (roster) and 285–305 (inline check-in) are Person 5's;
- lines 307–318 (report attendee) are Person 6's.

Leave them as they are; Step 0 extracts them, and you then render `<AttendeeRoster event onReport onChanged />` and `<ReportAttendeeDialog event attendee onClose onReported />`.

---

## D. Back-end code walkthrough

### Router setup and shared helpers (`server/src/routes/organizer.js`)

<!-- excerpt: server/src/routes/organizer.js 19-59 -->
[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js#L19-L59), lines 19–59

```js

// Organizer event rows: capacity, sales, check-ins, revenue and active bookings per event.
async function withOrgStats(db, events) {
  const ids = events.map((e) => e._id);
  const [types, sales, active] = await Promise.all([
    db.collection('ticket_types').aggregate([{ $match: { eventId: { $in: ids } } }, { $group: { _id: '$eventId', capacity: { $sum: '$quantity' } } }]).toArray().then(byId),
    db
      .collection('tickets')
      .aggregate([
        { $match: { eventId: { $in: ids }, status: { $in: LIVE } } },
        { $group: { _id: '$eventId', sold: { $sum: 1 }, checkedIn: countUsed, revenueCents: { $sum: '$priceCents' } } },
      ])
      .toArray()
      .then(byId),
    db
      .collection('booking')
      .aggregate([{ $match: { eventId: { $in: ids }, status: 'confirmed' } }, { $group: { _id: '$eventId', n: { $sum: 1 } } }])
      .toArray()
      .then(byId),
  ]);
  return events.map((e) => ({
    ...eventBase(e),
    cancelledAt: e.cancelledAt ?? null,
    capacity: types.get(e._id)?.capacity ?? 0,
    sold: sales.get(e._id)?.sold ?? 0,
    checkedIn: sales.get(e._id)?.checkedIn ?? 0,
    revenueCents: sales.get(e._id)?.revenueCents ?? 0,
    activeBookings: active.get(e._id)?.n ?? 0,
  }));
}

export default function organizerRoutes(db, { storage }) {
  const r = Router();
  r.use(requireRole('organizer'));
  const events = db.collection('events');

  const ownedEvent = async (id, organizerId) => {
    const doc = await events.findOne({ _id: id, organizerId });
    if (!doc) fail(404, 'Event not found');
    return (await withOrgStats(db, [doc]))[0];
  };
```

- **`sniffImage(buf)`** (in `storage.js`): trusts the **bytes**, not the declared type: the PNG signature, the JPEG `FF D8 FF` start, or `RIFF…WEBP`.
- **`withOrgStats(db, events)`:** three aggregations for any number of events:
  - `ticket_types` → capacity;
  - live tickets (`valid` + `used`) → sold, checked in, revenue;
  - confirmed `booking` → active bookings.

  Joined with `byId` (imported from `routes/events.js` today, from `views.js` after Step 0).
- **`r.use(requireRole('organizer'))`:** every route in this router is organizer-only (401 / 403).
- **`ownedEvent(id, organizerId)`:** `events.findOne({ _id: id, organizerId })` → **404 if missing or someone else's**, then `withOrgStats`. Every one of your routes that touches a single event goes through it or through a service that filters by `organizerId`.

### Your six routes

<!-- excerpt: server/src/routes/organizer.js 115-159 -->
[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js#L115-L159), lines 115–159

```js
  r.get('/events', async (req, res) => {
    const mine = await events.find({ organizerId: req.user.id }).sort({ startsAt: 1, _id: 1 }).toArray();
    res.json({ events: await withOrgStats(db, mine), now: now() });
  });

  r.post('/events', async (req, res) => {
    const id = await createEvent(db, req.user.id, req.body);
    res.status(201).json({ event: await ownedEvent(id, req.user.id) });
  });

  r.get('/events/:id', async (req, res) => {
    const event = await ownedEvent(idParam(req.params.id), req.user.id);
    const [types, counts] = await Promise.all([
      db.collection('ticket_types').find({ eventId: event.id }).sort({ priceCents: 1, _id: 1 }).toArray(),
      db
        .collection('tickets')
        .aggregate([{ $match: { eventId: event.id } }, { $group: { _id: '$ticketTypeId', issued: { $sum: 1 }, checkedIn: countUsed } }])
        .toArray()
        .then(byId),
    ]);
    event.ticketTypes = types.map((t) => ({
      id: t._id,
      name: t.name,
      priceCents: t.priceCents,
      quantity: t.quantity,
      sold: t.sold,
      remaining: t.quantity - t.sold,
      issued: counts.get(t._id)?.issued ?? 0,
      checkedIn: counts.get(t._id)?.checkedIn ?? 0,
    }));
    res.json({ event });
  });

  r.put('/events/:id', async (req, res) => {
    const id = idParam(req.params.id);
    await updateEvent(db, req.user.id, id, req.body);
    res.json({ event: await ownedEvent(id, req.user.id) });
  });

  r.post('/events/:id/cancel', async (req, res) => {
    const id = idParam(req.params.id);
    const reason = text(req.body?.reason, 'reason', 'Reason for attendees', { min: 5, max: 500 });
    const impact = await cancelEvent(db, req.user.id, id, reason);
    res.json({ ...impact, event: await ownedEvent(id, req.user.id) });
  });
```

<!-- excerpt: server/src/routes/organizer.js 237-247 -->
[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js#L237-L247), lines 237–247

```js
  r.post('/uploads', async (req, res) => {
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(req.body?.dataUrl ?? '');
    if (!match) fail(400, 'Choose a PNG, JPEG or WebP image', { field: 'imageUrl' });
    const buf = Buffer.from(match[1], 'base64');
    if (buf.length > MAX_IMAGE_BYTES) fail(413, 'Images must be 3 MB or smaller', { field: 'imageUrl' });
    const ext = sniffImage(buf);
    if (!ext) fail(400, "That file isn't a valid PNG, JPEG or WebP image", { field: 'imageUrl' });
    const name = `${randomBytes(12).toString('hex')}.${ext}`;
    const url = await storage.save(name, buf); // /uploads/<name> on disk in development, an ImageKit address in production
    res.status(201).json({ url });
  });
```

| Endpoint | Lines | Validation | Service / DB | Response |
|---|---|---|---|---|
| `GET /api/organizer/events` | 115–118 | n/a | `events.find({ organizerId })` + `withOrgStats` | `{ events, now }` |
| `POST /api/organizer/events` | 120–123 | `parseEventInput` (in service) | `createEvent` | 201 `{ event }` |
| `GET /api/organizer/events/:id` | 125–146 | `idParam` | `ownedEvent` + `ticket_types.find` + ticket aggregation (`issued`, `checkedIn` per type) | `{ event + ticketTypes }` |
| `PUT /api/organizer/events/:id` | 148–152 | `idParam` + `parseEventInput` | `updateEvent` | `{ event }` |
| `POST /api/organizer/events/:id/cancel` | 154–159 | `idParam`, `text(reason 5–500)` | `cancelEvent` | `{ bookingsCancelled, ticketsCancelled, event }` |
| `POST /api/organizer/uploads` | 237–247 | data-URL regex, size ≤ 3 MB, `sniffImage` | `storage.save(<24 hex>.<ext>)`: `server/data/uploads/`, or ImageKit when deployed | 201 `{ url }` |

### `server/src/services/events.js`

<!-- excerpt: server/src/services/events.js 1-51 -->
[`server/src/services/events.js`](../../server/src/services/events.js#L1-L51), lines 1–51

```js
import { CATEGORIES } from '@tessera/shared/constants.js';
import { nextId, now, tx } from '../db.js';
import { fail, integer, isUniqueViolation, isoDate, oneOf, text } from '../http.js';

const MAX_TICKET_TYPES = 10;

function parseTicketTypes(list) {
  if (!Array.isArray(list) || list.length === 0) fail(400, 'Add at least one ticket type', { field: 'ticketTypes' });
  if (list.length > MAX_TICKET_TYPES) fail(400, `Up to ${MAX_TICKET_TYPES} ticket types per event`, { field: 'ticketTypes' });
  const names = new Set();
  return list.map((t, i) => {
    const field = (name) => `ticketTypes.${i}.${name}`;
    const name = text(t?.name, field('name'), 'Ticket name', { max: 40 });
    if (names.has(name.toLowerCase())) fail(400, 'Each ticket type needs a different name', { field: field('name') });
    names.add(name.toLowerCase());
    return {
      id: t?.id == null ? null : integer(t.id, field('id'), 'Ticket type', { min: 1 }),
      name,
      priceCents: integer(t?.priceCents, field('priceCents'), 'Price', { min: 0, max: 10_000_000 }),
      quantity: integer(t?.quantity, field('quantity'), 'Quantity', { min: 1, max: 100_000 }),
    };
  });
}

// existingStartsAt: the event's current start (ISO string), which may stay as it is even once past.
export function parseEventInput(body, existingStartsAt = null) {
  const startsAt = isoDate(body?.startsAt, 'startsAt', 'Date and time');
  if (startsAt !== existingStartsAt && startsAt <= now().toISOString()) fail(400, 'Choose a date and time in the future', { field: 'startsAt' });
  const imageUrl = text(body?.imageUrl, 'imageUrl', 'Event image', { max: 500 });
  if (!/^\/uploads\/[\w-]+\.(png|jpg|webp)$/.test(imageUrl) && !/^https:\/\/\S+$/.test(imageUrl)) {
    fail(400, 'Upload an image for the event', { field: 'imageUrl' });
  }
  return {
    title: text(body?.title, 'title', 'Title', { min: 3, max: 120 }),
    description: text(body?.description, 'description', 'Description', { min: 20, max: 5000 }),
    category: oneOf(body?.category, 'category', 'Category', CATEGORIES.map((c) => c.id)),
    startsAt,
    venue: text(body?.venue, 'venue', 'Venue', { min: 3, max: 160 }),
    imageUrl,
    ticketTypes: parseTicketTypes(body?.ticketTypes),
  };
}

const eventFields = (input) => ({
  title: input.title,
  description: input.description,
  category: input.category,
  startsAt: new Date(input.startsAt),
  venue: input.venue,
  imageUrl: input.imageUrl,
});
```

- **`parseTicketTypes`:** 1–10 types; name ≤ 40 characters and **unique, ignoring case**; optional `id` (editing); `priceCents` 0–10,000,000; `quantity` 1–100,000. Field names like `ticketTypes.1.name` let the form highlight the exact input.
- **`parseEventInput(body, existingStartsAt)`:**
  - The start must be in the future, **unless it's unchanged** while editing (so a past event can still get a description fix).
  - The image must be `/uploads/<name>.png|jpg|webp` or an `https://` URL.
  - Category must be in `CATEGORIES`.
  - Title 3–120, description 20–5000, venue 3–160.
- **`eventFields`:** converts the validated input to stored fields (`startsAt` as a BSON `Date`).

<!-- excerpt: server/src/services/events.js 53-67 -->
[`server/src/services/events.js`](../../server/src/services/events.js#L53-L67), lines 53–67

```js
export async function createEvent(db, organizerId, body) {
  const input = parseEventInput(body);
  const id = await nextId(db, 'events');
  const firstTypeId = await nextId(db, 'ticket_types', input.ticketTypes.length);
  const at = now();
  await tx(db, async (session) => {
    await db
      .collection('events')
      .insertOne({ _id: id, organizerId, ...eventFields(input), status: 'published', cancelReason: null, cancelledAt: null, createdAt: at, updatedAt: at }, { session });
    await db
      .collection('ticket_types')
      .insertMany(input.ticketTypes.map((t, i) => ({ _id: firstTypeId + i, eventId: id, name: t.name, priceCents: t.priceCents, quantity: t.quantity, sold: 0 })), { session });
  });
  return id;
}
```

**`createEvent`:**
- It validates **before** reserving ids.
- One transaction inserts the event and all its ticket types: a crash can never leave an event without tickets.
- New events are `published` immediately.

<!-- excerpt: server/src/services/events.js 69-113 -->
[`server/src/services/events.js`](../../server/src/services/events.js#L69-L113), lines 69–113

```js
// Price edits apply to future bookings only; issued tickets keep the price they were bought at.
export function updateEvent(db, organizerId, eventId, body) {
  return tx(db, async (session) => {
    const events = db.collection('events');
    const ticketTypes = db.collection('ticket_types');
    const event = await events.findOne({ _id: eventId, organizerId }, { session });
    if (!event) fail(404, 'Event not found');
    if (event.status === 'cancelled') fail(409, 'Cancelled events cannot be edited');
    const input = parseEventInput(body, event.startsAt.toISOString());

    await events.updateOne({ _id: eventId }, { $set: { ...eventFields(input), updatedAt: now() } }, { session });

    const issued = new Map(
      (await db.collection('tickets').aggregate([{ $match: { eventId } }, { $group: { _id: '$ticketTypeId', n: { $sum: 1 } } }], { session }).toArray()).map((r) => [r._id, r.n]),
    );
    const existing = new Map((await ticketTypes.find({ eventId }, { session }).toArray()).map((t) => [t._id, { ...t, issued: issued.get(t._id) ?? 0 }]));
    const kept = new Set(input.ticketTypes.filter((t) => t.id).map((t) => t.id));
    for (const [id, t] of existing) {
      if (kept.has(id)) continue;
      if (t.issued > 0) fail(409, `${t.name} already has bookings, so it can't be removed`, { field: 'ticketTypes' });
      await ticketTypes.deleteOne({ _id: id }, { session });
    }
    // Park the remaining types under temporary names, so types can swap names without tripping the unique index.
    await ticketTypes.updateMany({ eventId }, [{ $set: { name: { $concat: ['\u0000', { $toString: '$_id' }] } } }], { session });
    const added = input.ticketTypes.filter((t) => !t.id).length;
    let newId = added ? await nextId(db, 'ticket_types', added) : 0;
    try {
      for (const t of input.ticketTypes) {
        if (!t.id) {
          await ticketTypes.insertOne({ _id: newId++, eventId, name: t.name, priceCents: t.priceCents, quantity: t.quantity, sold: 0 }, { session });
          continue;
        }
        const current = existing.get(t.id);
        if (!current) fail(400, 'Unknown ticket type', { field: 'ticketTypes' });
        if (t.quantity < current.sold) {
          fail(409, `${current.name} has ${current.sold} tickets sold, so quantity can't be lower than that`, { field: 'ticketTypes' });
        }
        await ticketTypes.updateOne({ _id: t.id }, { $set: { name: t.name, priceCents: t.priceCents, quantity: t.quantity } }, { session });
      }
    } catch (err) {
      if (isUniqueViolation(err)) fail(400, 'Each ticket type needs a different name', { field: 'ticketTypes' });
      throw err;
    }
  });
}
```

**`updateEvent`**, all in one transaction:
1. Owner check, and refuse cancelled events.
2. Validate, allowing an unchanged past start.
3. Update the event fields.
4. Count **issued** tickets per type (any status) and delete types that weren't kept, but only if nothing was issued.
5. Insert new types (fresh ids).
6. Update kept types, refusing `quantity < sold`.
7. A duplicate name hits the unique `{eventId, name}` index, which becomes a 400.

**Price changes only affect future bookings:** tickets store their own `priceCents`. Concurrent bookings touch the same `ticket_types` documents, so MongoDB serialises them, and the validator `sold <= quantity` is the last line of defence.

<!-- excerpt: server/src/services/events.js 115-138 -->
[`server/src/services/events.js`](../../server/src/services/events.js#L115-L138), lines 115–138

```js
// Cancelling an event cancels every confirmed booking and invalidates every unused ticket.
export function cancelEvent(db, organizerId, eventId, reason) {
  return tx(db, async (session) => {
    const events = db.collection('events');
    const event = await events.findOne({ _id: eventId, organizerId }, { session, projection: { status: 1, startsAt: 1 } });
    if (!event) fail(404, 'Event not found');
    if (event.status === 'cancelled') fail(409, 'This event is already cancelled');
    if (event.startsAt <= now()) fail(409, 'Events that have already started cannot be cancelled');
    const at = now();
    await events.updateOne({ _id: eventId }, { $set: { status: 'cancelled', cancelReason: reason, cancelledAt: at, updatedAt: at } }, { session });
    const bookings = await db
      .collection('booking')
      .updateMany({ eventId, status: 'confirmed' }, { $set: { status: 'event_cancelled', cancelledAt: at } }, { session });
    // Release the seats of the tickets cancelled here. The status check above makes this run once:
    // a second cancel of the same event is refused before anything changes.
    const perType = await db
      .collection('tickets')
      .aggregate([{ $match: { eventId, status: 'valid' } }, { $group: { _id: '$ticketTypeId', n: { $sum: 1 } } }], { session })
      .toArray();
    const tickets = await db.collection('tickets').updateMany({ eventId, status: 'valid' }, { $set: { status: 'cancelled' } }, { session });
    for (const { _id, n } of perType) await db.collection('ticket_types').updateOne({ _id }, { $inc: { sold: -n } }, { session });
    return { bookingsCancelled: bookings.modifiedCount, ticketsCancelled: tickets.modifiedCount };
  });
}
```

**`cancelEvent`**, in one transaction:
1. Owner check; refuse if already cancelled (409) or started (409).
2. Mark the event `cancelled` with the reason and time.
3. Set confirmed bookings to `event_cancelled`.
4. Count valid tickets per type, cancel them, and decrement each type's `sold` by that count.

Because step 1 refuses a second cancel, the seats are released **exactly once**.

**Lines 125–136 are Person 4's logic** (bookings, tickets, `sold`). In Step 0 they move to `cancelEventBookings(db, eventId, at, session)` in `services/bookings.js`; your `cancelEvent` keeps the checks and the event update, then calls it with the same `session`. Releasing seats on event cancellation was added on 28 Nov 2026 at the project owner's request; the SQLite version didn't do it.

---

## E. API reference (your six endpoints)

**For every endpoint:**
- **Auth:** an organizer Bearer token (401 without a token, 403 for an attendee).
- **Another organizer's event id → 404.**
- **Example data is fake.**

The **organizer event row** (`orgEvent`) returned by these endpoints:
`{ id, title, description, category, startsAt, venue, imageUrl, status, cancelReason, cancelledAt, capacity, sold, checkedIn, revenueCents, activeBookings }`

- `sold` = tickets with status `valid` or `used`;
- `revenueCents` = their `priceCents` sum;
- `activeBookings` = `confirmed` bookings.

### `GET /api/organizer/events`
- **Success:** `200 { "events": [orgEvent…], "now": "<ISO>" }`, sorted by `startsAt`.
- **Reads:** `events`, `ticket_types`, `tickets`, `booking`.
- **Consumers:** `Events.jsx`; P5's `ScanPicker.jsx`.

### `POST /api/organizer/events`

```json
{
  "title": "[P3] Demo Night", "description": "A test event for the Person 3 demo, safe to ignore.",
  "category": "music", "startsAt": "2026-12-20T17:30:00.000Z", "venue": "Test Hall, Zamalek",
  "imageUrl": "/uploads/0a1b2c3d4e5f60718293a4b5.png",
  "ticketTypes": [ { "name": "General Admission", "priceCents": 15000, "quantity": 5 },
                   { "name": "VIP", "priceCents": 40000, "quantity": 2 } ]
}
```

- **Success:** `201 { "event": orgEvent }` with `sold: 0`, `capacity: 7`.
- **Writes:** `counters`, `events`, `ticket_types` (one transaction).
- **Consumer:** `EventForm.jsx`.

| Error | Example |
|---|---|
| 400 | `{ "error": "Choose a date and time in the future", "field": "startsAt" }`; also `title`, `description`, `category`, `venue`, `imageUrl` ("Upload an image for the event"), `ticketTypes`, `ticketTypes.<i>.name` / `.priceCents` / `.quantity` |

### `GET /api/organizer/events/:id`
- **Success:** `200 { "event": orgEvent + "ticketTypes": [ { "id", "name", "priceCents", "quantity", "sold", "remaining", "issued", "checkedIn" } ] }`.
  - `issued` = all tickets of that type, including cancelled ones;
  - `checkedIn` = `used` ones.
- **Consumers:** `EventManage.jsx`, `EventForm.jsx` (edit); P5's `CheckIn.jsx` (title, date, `checkedIn`, `sold`).

### `PUT /api/organizer/events/:id`
- **Body:** like POST; existing ticket types include their `id`.
- **Success:** `200 { "event": orgEvent }`.
- **Writes:** `events`, `ticket_types` (insert, update, delete unsold), in one transaction.

| Error | When |
|---|---|
| 400 | validation; "Unknown ticket type"; "Each ticket type needs a different name" |
| 409 | "Cancelled events cannot be edited"; "\<name> already has bookings, so it can't be removed"; "\<name> has N tickets sold, so quantity can't be lower than that" |

### `POST /api/organizer/events/:id/cancel`
- **Body:** `{ "reason": 5–500 chars }`.
- **Success:** `200 { "bookingsCancelled": 1, "ticketsCancelled": 2, "event": orgEvent }`.
- **Writes (one transaction):** `events`; `booking` (confirmed → event_cancelled, `cancelledAt`); `tickets` (valid → cancelled); `ticket_types.sold`.

| Error | When |
|---|---|
| 400 | reason too short |
| 409 | "This event is already cancelled"; "Events that have already started cannot be cancelled" |

### `POST /api/organizer/uploads`
- **Body:** `{ "dataUrl": "data:image/png;base64,iVBORw0…" }`.
- **Success:** `201 { "url": "/uploads/<24 hex>.png" }`.
- **Side effect:** a file in `server/data/uploads/` on the API's computer. It isn't in Git and isn't in MongoDB; only the URL is saved, in `events.imageUrl`. The file is served by the lead's `app.js` at `/uploads/…`. On the deployed API it goes to ImageKit instead: the route returns the ImageKit address (`https://ik.imagekit.io/…`), the event stores that, and the `images` collection keeps ImageKit's file id ([DEPLOYMENT.md](../DEPLOYMENT.md)).

| Error | When |
|---|---|
| 400 | "Choose a PNG, JPEG or WebP image" (bad data URL); "That file isn't a valid PNG, JPEG or WebP image" (bytes don't match) |
| 413 | "Images must be 3 MB or smaller" |

---

## F. MongoDB walkthrough

### `events` (you own it; you write all fields except `bookingSeq`)

| Field | Type | Meaning |
|---|---|---|
| `_id` | int | event id (`nextId('events')`) |
| `organizerId` | int | → `users._id` (the owner) |
| `title`, `description`, `category`, `venue` | string | validated by `parseEventInput` |
| `startsAt` | date | start time (UTC) |
| `imageUrl` | string or null | `/uploads/…` or `https://…` |
| `status` | `"published"` \| `"cancelled"` | no drafts |
| `cancelReason`, `cancelledAt` | string/date or null | set by `cancelEvent` |
| `createdAt`, `updatedAt` | date | timestamps |
| `bookingSeq` | int (optional) | **P4 increments it in every booking transaction**, so a booking and your cancellation of the same event conflict and only one commits first. Never remove or reuse it |

### `ticket_types` (you write `name`, `priceCents`, `quantity`; create; delete unsold; never write `sold`)

| Field | Type | Meaning |
|---|---|---|
| `_id` | int | `nextId('ticket_types')` |
| `eventId` | int | → `events._id` |
| `name` | string | unique per event (index) |
| `priceCents` | int ≥ 0 | piastres (EGP × 100) |
| `quantity` | int ≥ 1 | capacity |
| `sold` | int, 0 ≤ sold ≤ quantity | **maintained by P4** (bookings, cancellations, and the seat release inside your `cancelEvent`) |

```json
// Illustrative (fake)
{ "_id": 21, "organizerId": 4, "title": "[P3] Demo Night", "description": "...", "category": "music",
  "startsAt": { "$date": "2026-12-20T17:30:00Z" }, "venue": "Test Hall, Zamalek", "imageUrl": "/uploads/0a1b…png",
  "status": "published", "cancelReason": null, "cancelledAt": null,
  "createdAt": { "$date": "2026-12-01T09:00:00Z" }, "updatedAt": { "$date": "2026-12-01T09:00:00Z" } }
{ "_id": 41, "eventId": 21, "name": "General Admission", "priceCents": 15000, "quantity": 5, "sold": 0 }
```

**Validators** (lead's `schema.js`): all event fields are typed, `status` is restricted to the two values, and `bookingSeq` is optional. For `ticket_types`: `priceCents ≥ 0`, `quantity ≥ 1`, `sold ≥ 0`, **and `$expr: sold <= quantity`**.

**Indexes:**
- `events`: `by_status_start {status, startsAt}`, `by_organizer {organizerId, startsAt}`;
- `ticket_types`: `event_name_unique {eventId, name}` (unique).

**Also read:**
- `tickets` (counts for `withOrgStats`, and `issued`/`checkedIn` per type);
- `booking` (`activeBookings`);
- `users` (nothing directly).

**Transactions:** `createEvent`, `updateEvent` and `cancelEvent` each run as **one** `tx()`.

```mermaid
erDiagram
  users ||--o{ events : "organizerId"
  events ||--o{ ticket_types : "eventId"
  ticket_types ||--o{ tickets : "ticketTypeId (P4)"
  events ||--o{ booking : "eventId (P4)"
```

---

## G. How the feature works internally

1. **Creating:**
   1. The client validates, then sends prices in piastres.
   2. The server validates again (`parseEventInput`).
   3. It reserves ids, then inserts the event and its ticket types in one transaction.
   4. The response comes from `ownedEvent`, so it includes the computed figures.
2. **Ownership:**
   - The router requires the organizer role.
   - Every single-event read or write filters by `{ _id, organizerId: req.user.id }`.
   - "Not yours" and "doesn't exist" both return 404, so nobody can probe other organizers' events.
3. **Ticket-type rules:**
   - Names are unique ignoring case (client and `parseTicketTypes`) and exactly (database index).
   - 1–10 types per event.
   - Quantity can never go below `sold`, both in `updateEvent` and in the database validator.
   - A type with any issued ticket, even a cancelled one, can't be deleted, because tickets reference it.
4. **Images:**
   - The browser checks type and size, then sends a base64 data URL.
   - The server re-checks the format, decodes, enforces 3 MB, verifies the magic bytes, and writes a random-named file.
   - Only the URL is stored.
   - Express serves `/uploads` with `../` attempts answered 404 (lead's `app.js`).
5. **Cancellation:**
   - One transaction: refuse if cancelled or started, mark the event, then (P4 logic) cancel bookings and valid tickets and release their seats.
   - Concurrent bookings of the same event conflict on the event document (`bookingSeq`), so a booking can't sneak in during the cancellation.
6. **Figures on screen:** `withOrgStats` aggregates live tickets and bookings at request time; nothing is cached, so the numbers are always current.

---

## H. Dependency map

```mermaid
flowchart LR
  subgraph Organizer app
    EV[Events.jsx] --> API["api.js (lead)"]
    EF[EventForm.jsx] --> API
    EM[EventManage.jsx] --> API
    EM --> BITS["bits.jsx Meter/StatTile/badges (lead)"]
    EV --> BITS
    EM --> ROS["roster (P5)"]
    EM --> RAD["report dialog (P6)"]
  end
  API -->|"/api/organizer/events*, /uploads"| RO["routes/organizer.js → organizer-events.js"]
  RO --> RR["requireRole (P1)"]
  RO --> SV[services/events.js]
  RO --> UP["uploads folder (disk)"]
  SV --> TX["db.js tx/nextId (lead)"]
  SV --> HT["http.js validators (lead)"]
  SV --> CEB["cancelEventBookings (P4, after Step 0)"]
  SV --> EVc[(events)]
  SV --> TTc[(ticket_types)]
  CEB --> BKc[(booking)]
  CEB --> TKc[(tickets)]
  RO --> WOS["withOrgStats/ownedEvent → views.js (lead)"]
```

| You rely on | Owner | Why |
|---|---|---|
| `requireRole('organizer')`, `req.user.id` | P1 | role and owner |
| `tx`, `nextId`, `now`; validators; `CATEGORIES` | Lead | transactions, ids, validation, categories |
| `ownedEvent`, `withOrgStats`, `eventBase`, `byId` | Lead (after Step 0) | shared organizer views |
| seat release / `cancelEventBookings` | P4 | one seat-release algorithm |
| `Meter`, `StatTile`, `EventStateBadge`, `eventState`, `Segmented` | Lead | shared organizer widgets |
| `/uploads` static serving, the JSON body limit (5 MB) | Lead (`app.js`) | image delivery and upload size |

---

## I. File ownership and source access

| File | Status | Main exports / parts | You may | You must not |
|---|---|---|---|---|
| [`server/src/routes/organizer.js`](../../server/src/routes/organizer.js) → `server/src/routes/organizer-events.js` | **Today** mixed: yours are lines 21–30 (upload helpers) and 126–170 and 248–259; shared with the lead are lines 32–70 (`withOrgStats`, router setup, `ownedEvent`). **After Step 0:** `organizer-events.js` is all yours | default router | change your handlers within section E | edit P5's (72–124, 172–236) or P6's (238–246) routes |
| [`server/src/services/events.js`](../../server/src/services/events.js) | existing; lines 125–136 are P4's logic until Step 0 | `parseEventInput`, `createEvent`, `updateEvent`, `cancelEvent` | everything except the seat-release block | write a second seat-release algorithm; write `sold` |
| [`organizer/src/pages/Events.jsx`](../../organizer/src/pages/Events.jsx) | existing | default `Events`, `Segmented` (moves to `bits.jsx`) | anything, keeping the design | change `Segmented` props (P5 uses them) |
| [`organizer/src/pages/EventForm.jsx`](../../organizer/src/pages/EventForm.jsx) | existing | default `EventForm` | anything | n/a |
| [`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx) | existing; P5/P6 parts until Step 0 | default `EventManage` | the page, header, figures, inventory, cancel | change P5's roster or P6's report logic |
| `organizer/src/components/CancelEventDialog.jsx` | **new in Step 0** | default | anything | n/a |
| [`server/test/events.test.js`](../../server/test/events.test.js) | existing (9 tests after the search test moves to P2) | n/a | add and adjust tests | delete safety assertions |

**Read, don't modify:**
- `organizer/src/components/bits.jsx`, `App.jsx`, `Layout.jsx` (lead);
- `server/src/db.js`, `schema.js`, `http.js`, `app.js` (lead);
- `services/bookings.js` (P4);
- P5's and P6's files.

---

## J. Cross-feature integration

| Other person | Interface | Inputs → outputs | Keep compatible | Change process |
|---|---|---|---|---|
| P4 Bookings | `cancelEventBookings(db, eventId, at, session) → { bookingsCancelled, ticketsCancelled }` (after Step 0) | called inside your transaction | the same `session`; you never write `booking`, `tickets` or `sold` | contract-change PR |
| P4 Bookings | reads `events.status` and `startsAt`, ticket types; writes `sold`, `bookingSeq` | n/a | keep `bookingSeq`; keep `quantity ≥ sold` | n/a |
| P2 Discovery | reads your event and ticket-type fields publicly | n/a | field names and types (section F) | contract-change PR |
| P5 Operations | `GET /api/organizer/events` (scan picker), `GET /api/organizer/events/:id` (check-in header); roster embedded in your page via `AttendeeRoster { event, onReport, onChanged }` | n/a | `orgEvent` fields, `ticketTypes` fields | agree in PRs |
| P6 Reviews | `ReportAttendeeDialog { event, attendee, onClose, onReported }` embedded in your page | n/a | open it when the roster calls `onReport(row)` | n/a |
| P1 Auth | `requireRole('organizer')`, `req.user.id` | n/a | n/a | n/a |

---

## K. Existing implementation status

| Requirement | Status | Evidence |
|---|---|---|
| Only organizers create events | **IMPLEMENTED AND VERIFIED** | "only organizers can create events" |
| Every field validated, with field names | **IMPLEMENTED AND VERIFIED** | "event creation validates every field" (13 cases) |
| Ownership: other organizers get 404 | **IMPLEMENTED AND VERIFIED** | "organizers cannot see or change another organizer's event" |
| Edit keeps inventory consistent (quantity ≥ sold, can't remove sold type, prices only for new bookings) | **IMPLEMENTED AND VERIFIED** | "editing keeps inventory consistent with sales" |
| Cancel: bookings → event_cancelled, tickets → cancelled, seats released once, second cancel refused | **IMPLEMENTED AND VERIFIED** | "cancelling an event cancels its bookings and invalidates tickets" (asserts `sold` 0 twice) |
| Image upload: real images only, served, `../` blocked, 3 MB limit, attendee refused | **IMPLEMENTED AND VERIFIED** | "image upload accepts real images only" |
| Event list tabs, search, empty and error states | **IMPLEMENTED, NOT AUTOMATICALLY TESTED** | `Events.jsx`; no front-end tests |
| Browser create/edit/cancel on Atlas dev | **IMPLEMENTED AND VERIFIED** | smoke test 28 Nov 2026 (created event #1 with image and two types) |
| Seat release lives in P4's service | **REQUIRES INTEGRATION-LEAD STEP 0** | today it's inline in `cancelEvent` (lines 125–136) |
| Orphaned upload cleanup (images no longer used) | **MISSING (optional, lead approval)** | no cleanup code |
| Drafts, deleting events | **MISSING, OUT OF SCOPE** unless approved | `status` enum has no draft |
| Unsaved-changes warning on the form | **OPTIONAL IMPROVEMENT** | none today |

**Mandatory work:** none known; keep everything above working through Step 0.

---

## L. Testing and debugging handbook

| Test (`server/test/events.test.js`) | Setup and input | Key assertions | Protects against |
|---|---|---|---|
| only organizers can create events | attendee posts | 403 | role bypass |
| event creation validates every field | 13 invalid variants of a valid body | 400 and the exact `field`; the valid body → 201 | bad data; wrong field mapping |
| organizers cannot see or change another organizer's event | an intruder organizer calls GET/PUT/cancel/attendees/check-in | all 404; the public title unchanged | data leaks; hijacking |
| editing keeps inventory consistent with sales | book 3 General; quantity 2; remove General; valid edit + new "Student" type | 409, 409, 200; public order and remaining; old booking keeps its price | overselling through edits; price rewriting |
| cancelling an event cancels its bookings and invalidates tickets | book 2; empty reason; cancel; cancel again | 400; counts `[1, 2]`; booking `event_cancelled`, tickets cancelled; `sold` 0; rebook 409; second cancel 409; `sold` still 0; gone from the public list | half-cancelled events; double release |
| image upload accepts real images only | tiny PNG; SVG posing as PNG; `../` paths; a 3 MB+ PNG; attendee | 201 + served as `image/png`; 400; 404 ×4 without leaking a decoy `.env`; 413; 403 | malicious uploads; path traversal |

**Commands** (single files from `server/`):

```powershell
cd server; node --test --test-concurrency=1 test/events.test.js
```

```powershell
cd server; node --test --test-concurrency=1 --test-name-pattern="cancelling an event" test/events.test.js
```

```powershell
npm test
```

```powershell
npm run lint; npm run build -w organizer
```

**Browser workflow:**
1. Create `[P3] Demo Night` with an image and two types.
2. Check the list tabs and the search box.
3. Edit: rename, change a price, add a type.
4. As an attendee (other tab), book; back as the organizer, try lowering the quantity below sold and removing that type (both refused).
5. Cancel with a reason (toast, alert, inventory updated).
6. Open another organizer's event URL ("Event not found").

**Debugging:**

| Symptom | Look at |
|---|---|
| 400 with an unexpected field | the response `field` and `services/events.js` |
| Upload fails | the browser console; the server log; `server/data/uploads` exists and is writable |
| Figures look wrong | `withOrgStats` counts only `valid` and `used` tickets; `activeBookings` counts only `confirmed` bookings |

---

## M. Complete task list

| Phase | Task | Files | Acceptance / proof |
|---|---|---|---|
| 1 Understand | Study guide, sections A–J | this file | explain B1–B5 |
| 2 Verify | Tests and browser workflow | section L | all green; behaviour as documented |
| 3 Fix | Confirmed defects only, each with a test | your files | red → green |
| 4 Improve (approved) | Unused-image cleanup | `organizer-events.js` (or a lead-approved script), tests | lead approval; never delete an image referenced by any event; dry-run listing first |
| 4 Improve (approved) | Unsaved-changes warning | `EventForm.jsx` | leaving a changed form asks for confirmation |
| 4 Integrate | After Step 0, check that `cancelEvent` calls P4's `cancelEventBookings` and that `EventManage` renders the extracted components | `services/events.js`, `EventManage.jsx` | `events.test.js` and `organizer.test.js` green |
| 5 Test | `npm test` 3×, lint, organizer build, browser workflow | n/a | all green |
| 6 Handoff | PR + demo (section N) | n/a | lead sign-off |

---

## N. Step-by-step demonstration

**Prepare:** organizer `p3-org@example.test`, attendee `p3-fan@example.test` (test passwords of your choice), and a small PNG.

| # | Do | Expect | Show |
|---|---|---|---|
| 1 | New event → fill in → upload PNG → General 150 × 5, VIP 400 × 2 → Publish | toast "Event published"; event page with 0/7 | Network `POST /organizer/uploads` 201, `POST /organizer/events` 201 |
| 2 | Attendee app → the event is on Discover | price "From EGP 150" | n/a |
| 3 | The attendee books 2 General | n/a | n/a |
| 4 | Organizer → Edit → General quantity 1 → Save | refused: "…2 tickets sold…" | 409 |
| 5 | Remove General | the button is disabled; a forced request gets 409 | n/a |
| 6 | Change the VIP price to 450, add "Student" 50 × 10 → Save | saved; inventory shows 3 types | the attendee's booking keeps its old total |
| 7 | Cancel the event: "[P3] demo cancellation" | toast "Event cancelled · 1 booking cancelled"; the attendee's booking shows "event cancelled"; inventory sold back to 0 | the response counts |
| 8 | Second organizer opens `/organizer/events/<id>` | "Event not found" | n/a |
| 9 | `npm test` | green | n/a |

---

## O. Git, environment and handoff

```powershell
git clone https://github.com/<lead-account>/tessera.git tessera-p3; cd tessera-p3; git switch -c feature/organizer-events team-baseline
```

```powershell
npm install; Copy-Item server\.env.example server\.env
```

1. **Fill in `server/.env`** privately: `NODE_ENV=development`, `PORT=4000`, your own `MONGODB_URI`, `MONGODB_DB=tickets-system-dev`, the team `TICKET_SECRET`.
2. **Uploads:** they are written to your own `server/data/uploads/` (not shared, not in Git).
3. **Run:** `npm run dev`.
4. **Test:** `npm test`.
5. **Push and PR:** commit only your files; `git push -u origin feature/organizer-events`; open a PR into `main`.
6. **Update from `main`:** `git fetch origin; git rebase origin/main`. Resolve conflicts only in your files; ask the lead about any other file.

**PR handoff:** files changed, what was implemented, how to run it, tests with counts, browser checks, remaining issues, API contract changes.

---

## Rules for everyone (from overview section 9)

- **Database:** only `tickets-system-dev`; never `tickets-system`; no seed/reset/drop on Atlas.
- **Data access:** `server/src/db.js` only (`tx` for multi-document changes). No Mongoose, numeric ids.
- **Secrets:** never commit `server/.env` or share secrets.
- **Boundaries:** no edits to others' files or contracts without approval. No redesign. Tests only on the local throwaway MongoDB.
- **Test data:** prefix it with `[P3]` / `p3-`.

## Copy-paste prompt for Claude Code

```text
You are helping Person 3 on the Tessera project, working in this clone on branch
feature/organizer-events. Tessera: React 19 + Vite + Tailwind attendee app (attendee/) and
organizer app (organizer/), Express 5 API (server/) on MongoDB Atlas through the native driver,
shared code in shared/. Everything already works; my job is to own ORGANIZER EVENT MANAGEMENT end
to end: event list, create/edit form, ticket types, image upload, the organizer event page and
event cancellation (the event's state change).

First:
1. Read docs/team-assignments/README.md, TEAM-DISTRIBUTION-OVERVIEW.md and
   03-PERSON-3-ORGANIZER-EVENTS.md completely (and reference/PLATFORM.md sections 3-6).
2. Run `graphify query "organizer events create update cancel ticket types upload"`, then read the
   files in the handbook's study-guide order. Check whether Step 0 has happened (does
   server/src/routes/organizer-events.js exist?) and use the matching locations from section I.

Tasks:
- Phase 2 (verify): run section L's commands and browser workflow; compare with section E.
- Phase 3 (fix): confirmed defects only, inside my files, each with a test.
- Phase 4 (approved improvements only): <<LEAD: list approved items, or write
  "verification and hardening only">>.

Hard rules:
- Keep the six endpoints in section E exactly (paths, fields, status codes, validation limits).
- Every query is scoped to the signed-in organizer (ownedEvent / organizerId); others get 404.
- Never write ticket_types.sold, booking documents or ticket statuses myself. Event cancellation
  keeps one transaction; after Step 0 it calls cancelEventBookings(db, eventId, at, session) from
  services/bookings.js (Person 4). Never write a second seat-release algorithm.
- Keep quantity >= sold and "no removing a type with issued tickets". Keep events.bookingSeq.
- Uploads: keep byte sniffing, the 3 MB limit, random names, server/data/uploads only.
- No drafts or event deletion unless the lead approved it.
- Use server/src/db.js; no new connection, no Mongoose, no new npm packages.
- Only edit my files (section I). Person 5's roster, Person 6's report dialog, Person 4's
  services, bits.jsx, shared/src/*, App.jsx, Layout.jsx, schema.js and platform files are not
  mine: write a proposal instead.
- Never print or paste server/.env, the MongoDB URI or secrets. Only tickets-system-dev; never run
  seed/reset/drop on Atlas. Tests use the local throwaway MongoDB (run single files from server/).
- Don't change the visual design; reuse shared/src/ui.jsx and bits.jsx components.

Testing: add tests to server/test/events.test.js for each change (s.db for database assertions),
run `npm test` three times and `npm run lint`, then the browser workflow with "[P3]" test data.

Finish with a handoff report: files changed, what was implemented, how to run it, test results
with counts, browser checks done, remaining issues, and API contract changes ("none" or details).
```
