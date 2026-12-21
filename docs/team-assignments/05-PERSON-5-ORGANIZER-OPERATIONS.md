# Person 5 handbook: organizer dashboard, attendee management and check-in

| | |
|---|---|
| **Feature** | The organizer dashboard, the scan picker, the check-in screen (camera QR scanning and manual reference entry), the attendee roster of an event (with inline check-in), and the API behind them: dashboard aggregation, attendee retrieval, QR verification and the atomic `valid → used` check-in |
| **Branch** | `feature/organizer-operations-checkin` |
| **Reviewer** | Integration lead |
| **Team plan** | [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) · platform: [reference/PLATFORM.md](reference/PLATFORM.md) · data model: [reference/DATA-MODEL.md](reference/DATA-MODEL.md) |
| **Code as of** | 1 Dec 2026. Code blocks are copied from the repository with real line numbers; the repository is the source of truth. |

> **Status: your feature already works.** Verify, fix confirmed defects in your files, build only lead-approved improvements.

> **Before and after Step 0.**
> - **Today:**
>   - your three endpoints are inside [`server/src/routes/organizer.js`](../../server/src/routes/organizer.js) (lines 72–124 and 172–236), next to Person 3's and Person 6's routes;
>   - `checkIn` and `normalizeReference` are at the bottom of Person 4's [`server/src/services/tickets.js`](../../server/src/services/tickets.js) (lines 66–143);
>   - the roster and inline check-in are inside Person 3's [`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx).
> - **Step 0 (integration lead)** moves them into your own files:
>   - `server/src/routes/organizer-operations.js`;
>   - `server/src/services/checkin.js`;
>   - `organizer/src/components/AttendeeRoster.jsx` (props `{ event, onReport, onChanged }`).
>
> Code below is quoted as it is **today**.

---

## A. Understanding your feature

**What it is.** The organizer's **operations** view:
- the **Overview** dashboard: tickets sold, simulated revenue, check-ins, remaining stock, the next 5 events, the latest 8 bookings;
- the **Check-in** picker and scanner: a phone or laptop camera reads the attendee's QR, or staff type the ticket reference;
- the **attendee roster** on an event page: search, filter, check someone in by hand, report someone (Person 6's dialog).

**Why Tessera needs it.** It's how a night actually runs: staff must admit each valid ticket **once**, refuse fakes, cancelled tickets and other events' tickets, and see the numbers live.

**Who uses it.** Organizers and their door staff, in the organizer app. Attendees only see the effect: their pass flips to "Checked in" (Person 4 polls for it).

**Concrete example.** At "[P5] Demo Night":
1. The organizer opens **Check-in → [P5] Demo Night → Start camera**.
2. Sara's phone shows her pass; the scan returns "Checked in" in green with her name and ticket type, and the counter goes 0/3 → 1/3.
3. Her friend shows a screenshot of Sara's pass: the server answers "Already checked in" (amber), with the time of the first check-in.
4. Someone else types `ts 4ebc 7da0` (lower case, spaces): it's normalised to `TS-4EBC-7DA0` and works.
5. A ticket from another of the organizer's events gets "Wrong event: This ticket is for "[P5] Other Night"". A made-up code gets "Not a valid ticket", without revealing any name.

**A successful experience:**
- Instant, big, colour-coded results with vibration.
- Duplicate camera reads are ignored for 4 seconds.
- Counters update live.
- The camera explains its failures (HTTPS, permissions, no camera).
- Manual entry always works.
- The dashboard numbers match reality.

---

## Study guide: read the code in this order

1. **[`organizer/src/App.jsx`](../../organizer/src/App.jsx)** (lead): `/` (Dashboard), `/check-in` (ScanPicker), `/events/:id/check-in` (CheckIn), `/events/:id` (EventManage, P3).
2. **[`organizer/src/pages/Dashboard.jsx`](../../organizer/src/pages/Dashboard.jsx)**: one `useAsync` call, tiles, upcoming list, recent bookings.
3. **[`organizer/src/pages/ScanPicker.jsx`](../../organizer/src/pages/ScanPicker.jsx)**: the `scannable()` rule.
   - *Checkpoint:* which events can you scan? (Published events that started less than 12 hours ago or later.)
4. **[`organizer/src/pages/CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx)**: `submit(code, source)`, `inFlight`, `lastCode`, `startCamera`, `ResultPanel`, history.
   - *Checkpoint:* why does `submitRef` exist? (The scanner keeps the first callback it's given; the ref forwards to the latest `submit`.)
5. **[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx)** lines 51–93 (`AttendeeRow`), 191–275 (roster), 285–305 (inline check-in): your parts inside P3's page.
6. **[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js)** lines 14–19 (helpers), 32–70 (shared `withOrgStats` and `ownedEvent`, lead after Step 0), 72–124 (dashboard), 172–236 (attendees, check-in).
7. **[`server/src/services/tickets.js`](../../server/src/services/tickets.js)** lines 66–143: `normalizeReference`, `RESULT_MESSAGES`, `checkIn`. Lines 1–64 are P4's credential code you depend on (`TOKEN_PREFIX`, `tokenFor`).
   - *Checkpoint:* where exactly is "only once" enforced? (`updateOne({ _id, status: 'valid' }, …)` and `modifiedCount === 1`.)
8. **[`server/src/schema.js`](../../server/src/schema.js)** (lead): `tickets` indexes `token_unique`, `reference_unique`, `by_event_status`.
9. **[`server/test/checkin.test.js`](../../server/test/checkin.test.js)** and **[`server/test/organizer.test.js`](../../server/test/organizer.test.js)**: your proof, including two concurrency tests.

---

## B. Complete user journeys

### B1. Open the dashboard

| Step | Code |
|---|---|
| Sign in → Overview | `Dashboard` → `useAsync(() => api.get('/organizer/dashboard'), [])` |
| Route | `GET /api/organizer/dashboard` → `requireRole('organizer')` (router-level) |
| Database | the organizer's events (one find) → in parallel: live-ticket aggregation (sold, checked in, revenue), confirmed-booking count, remaining stock of upcoming published events, the latest 8 bookings → then attendee names and ticket counts for those 8 → `withOrgStats` for up to 5 upcoming events |
| Response | `{ totals, upcoming, recentBookings }` |
| UI | greeting with `user.name`; 4 `StatTile`s (compact numbers, % checked in); upcoming events with sold meters and **Check-in** buttons; recent bookings with `BookingBadge` and "4m ago"; skeletons while loading; `ErrorState` with Retry |

### B2. Choose an event to scan

`ScanPicker` → `GET /api/organizer/events` (Person 3's endpoint) → filtered by `scannable(e)` → cards with a checked-in meter and **Open scanner** (`/events/:id/check-in`).

### B3. Scan a QR code

```mermaid
sequenceDiagram
  actor S as Door staff
  participant CI as CheckIn.jsx
  participant QS as qr-scanner (camera)
  participant RO as routes/organizer.js POST /events/:id/check-in
  participant CK as checkIn (services/tickets.js → checkin.js)
  participant M as MongoDB
  S->>CI: Start camera
  CI->>QS: new QrScanner(video, cb, {preferredCamera:'environment', maxScansPerSecond:8})
  QS-->>CI: decoded "TSR1.…"
  CI->>CI: submit(code,'camera'): skip if inFlight or same code < 4 s
  CI->>RO: POST {code}
  RO->>RO: requireRole('organizer') · text(code ≤200) · idParam
  RO->>CK: checkIn(db, organizerId, eventId, code)
  CK->>M: events.findOne({_id, organizerId}) → not_found 404 if not yours
  CK->>M: tickets.findOne({tokenHash: sha256(code)}) (or {reference})
  alt unknown / forged
    CK-->>RO: 404 invalid (no ticket details)
  else other event
    CK->>M: events.findOne({_id: ticket.eventId, organizerId})
    CK-->>RO: 409 wrong_event (names it only if yours) / 404 invalid
  else this event
    CK->>M: ticket_types.findOne, users.findOne (names)
    CK->>M: tickets.updateOne({_id, status:'valid'} → used, checkedInAt, checkedInBy)
    alt modifiedCount = 1
      CK-->>RO: 200 success + stats
    else already changed
      CK->>M: tickets.findOne → status
      CK-->>RO: 409 already_used / cancelled + stats
    end
  end
  RO-->>CI: {result, message, ticket?, stats}
  CI->>S: ResultPanel colour + vibration · counter · history
```

### B4. Manual reference entry

1. The form's `onSubmit` → `submit(manual, 'manual')`. The button is enabled at 8 or more characters.
2. On success the input is cleared.
3. The server's `normalizeReference` accepts `ts 4ebc 7da0`, `4EBC7DA0` and `TS-4EBC-7DA0`, and maps the look-alike letters O→0 and I/L→1.

### B5. Roster and inline check-in (on Person 3's event page)

1. `EventManage` loads `GET /api/organizer/events/:id/attendees` → `{ tickets, bookings }`.
2. **Attendees tab:**
   - search by name, email or ticket/booking reference; filter by status and ticket type;
   - each row has the attendee, a report-count badge, type, reference, status (and check-in time), and the actions **Check in** (valid tickets only) and **Report** (Person 6's dialog).
3. **Bookings tab:** the reference, "4m ago", the total, ticket and check-in counts, `BookingBadge`.
4. **Inline check-in:**
   - **Check in** opens a `ConfirmDialog` that posts `{ code: <reference> }` to your check-in endpoint;
   - on success: a toast "\<name> checked in" and `refresh()` (the event figures and the roster reload);
   - on failure: the dialog shows the server's message.

### Trace one real operation: one camera scan

1. **Camera.** `CheckIn.jsx` line 129 creates the `QrScanner`. Each decode calls `submitRef.current(r.data, 'camera')`.
2. **Client guards.** `submit()` (lines 95–116): if a request is in flight (`inFlight`), stop; if the camera saw the same code less than 4 seconds ago, stop. Then line 104 posts `/organizer/events/${id}/check-in` with `{ code }`.
3. **Express.** `app.js` → `authenticate` (P1) → `/api/organizer` router → `organizer.js` line 63 `requireRole('organizer')` → lines 232–236: `text(code ≤200)`, `idParam(id)`, `checkIn(db, req.user.id, id, code)`.
4. **Service.** `services/tickets.js` lines 86–143:
   1. owned event;
   2. find by `tokenHash = sha256(code)` (`TSR1.` codes) or by normalised `reference`;
   3. decide;
   4. the conditional update;
   5. `stats()` aggregation.
5. **MongoDB.** The ticket document becomes `{ status: "used", checkedInAt: <Date>, checkedInBy: <organizerId> }`.
6. **Response.** `res.status(status).json(body)`: 200 or 409/404 with `result`.
7. **React.** `api.post` throws for non-2xx responses, so the `catch` (line 106) keeps `err.body` when it has a `result`. `setResult`, `setStats`, the history (12 most recent), `navigator.vibrate`.
8. **The attendee's pass** (P4's `TicketPass`) polls every 8 seconds and shows "Checked in at 7:31 PM".

---

## C. Front-end code walkthrough

### Component hierarchy

```mermaid
flowchart TD
  L["Layout (lead) + RequireAuth (P1)"] --> DB["Dashboard (P5) /"]
  DB --> STT["StatTile ×4, Meter, BookingBadge (lead bits.jsx)"]
  L --> SP["ScanPicker (P5) /check-in"]
  L --> CI["CheckIn (P5) /events/:id/check-in"]
  CI --> RP["ResultPanel (inside CheckIn.jsx)"]
  CI --> QS["qr-scanner (npm, organizer app)"]
  L --> EM["EventManage (P3) /events/:id"]
  EM --> ROS["roster section + AttendeeRow + check-in ConfirmDialog (P5 → AttendeeRoster.jsx in Step 0)"]
  ROS --> SEG["Segmented (P3 today → bits.jsx)"]
  ROS --> TB["TicketBadge, BookingBadge (lead)"]
  ROS -. "onReport(row)" .-> RAD["report dialog (P6)"]
```

### `organizer/src/pages/Dashboard.jsx`

<!-- excerpt: organizer/src/pages/Dashboard.jsx 10-50 -->
[`organizer/src/pages/Dashboard.jsx`](../../organizer/src/pages/Dashboard.jsx#L10-L50), lines 10–50

```jsx
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export default function Dashboard() {
  useDocumentTitle('Overview · Tessera Organizer');
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get('/organizer/dashboard'), []);

  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  const t = data?.totals;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{formatDate(new Date().toISOString())}</p>
          <h1 className="mt-1 text-[1.7rem] font-bold leading-tight sm:text-3xl">{greeting()}, {user.name}</h1>
        </div>
      </div>

      <section aria-label="Key figures" className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {!t ? (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 rounded-card" />)
        ) : (
          <>
            <StatTile icon={Ticket} label="Tickets sold" value={compact.format(t.ticketsSold)} detail={`${plural(t.bookings, 'active booking')}`} />
            <StatTile icon={CircleDollarSign} label="Revenue (simulated)" value={money(t.revenueCents, { free: 'EGP 0' })} detail="From active tickets" />
            <StatTile
              icon={ScanLine}
              label="Checked in"
              value={compact.format(t.checkedIn)}
              meter={{ value: t.checkedIn, max: t.ticketsSold, label: 'Share of sold tickets checked in' }}
              detail={t.ticketsSold ? `${Math.round((t.checkedIn / t.ticketsSold) * 100)}% of tickets sold` : 'No tickets sold yet'}
            />
            <StatTile icon={Package} label="Remaining inventory" value={compact.format(t.remaining)} detail={`Across ${plural(t.upcomingEvents, 'upcoming event')}`} />
          </>
        )}
      </section>
```

- **One request:** `GET /api/organizer/dashboard`; the tiles use `data.totals`.
- **Numbers:** `compact` formats them (1.2K).
- **Checked-in %:** `checkedIn / ticketsSold`.
- **Remaining inventory:** covers **upcoming published** events only.

<!-- excerpt: organizer/src/pages/Dashboard.jsx 52-84 -->
[`organizer/src/pages/Dashboard.jsx`](../../organizer/src/pages/Dashboard.jsx#L52-L84), lines 52–84

```jsx
      <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="upcoming-title">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="upcoming-title" className="text-lg font-semibold">Upcoming events</h2>
            <Link to="/events" className="flex items-center gap-1 text-sm font-semibold text-primary-ink hover:underline">All events <ArrowRight className="size-4" aria-hidden="true" /></Link>
          </div>
          <Card className="divide-y divide-line">
            {loading && !data ? (
              <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
            ) : data.upcoming.length === 0 ? (
              <EmptyState icon={CalendarPlus} title="No upcoming events" action={<Button as={Link} to="/events/new">Create an event</Button>}>
                Publish an event and it will appear here with live sales.
              </EmptyState>
            ) : (
              data.upcoming.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap sm:p-4">
                  <Link to={`/events/${e.id}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg">
                    <EventImage src={e.imageUrl} category={e.category} className="size-14 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{e.title}</p>
                      <p className="text-sm text-muted">{formatDateTime(e.startsAt)}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <Meter value={e.sold} max={e.capacity} label={`${e.title} tickets sold`} className="flex-1" />
                        <span className="shrink-0 text-xs font-medium tabular-nums text-muted">{e.sold}/{e.capacity}</span>
                      </div>
                    </div>
                  </Link>
                  <Button as={Link} to={`/events/${e.id}/check-in`} variant="secondary" size="sm" icon={ScanLine} className="w-full sm:w-auto">Check-in</Button>
                </div>
              ))
            )}
          </Card>
        </section>
```

**Upcoming list:** up to 5 events (from the API), a sold meter and a **Check-in** shortcut per event. **Recent bookings** (lines 86–113) link to each event page.

### `organizer/src/pages/ScanPicker.jsx`

<!-- excerpt: organizer/src/pages/ScanPicker.jsx 9-45 -->
[`organizer/src/pages/ScanPicker.jsx`](../../organizer/src/pages/ScanPicker.jsx#L9-L45), lines 9–45

```jsx
// Events you can still admit people to: not cancelled and started less than 12 hours ago.
const scannable = (e) => e.status === 'published' && new Date(e.startsAt) > new Date(Date.now() - 12 * 3600e3);

export default function ScanPicker() {
  useDocumentTitle('Check-in · Tessera Organizer');
  const { data, error, loading, reload } = useAsync(() => api.get('/organizer/events').then((r) => r.events.filter(scannable)), []);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-bold">Check-in</h1>
      <p className="mt-1.5 text-[15px] text-muted">Choose the event you're running the door for.</p>
      <div className="mt-6 space-y-3">
        {loading && !data ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-24 rounded-card" />)
        ) : error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : data.length === 0 ? (
          <EmptyState icon={CalendarX} title="No events to check in">Upcoming and in-progress events appear here.</EmptyState>
        ) : (
          data.map((e) => (
            <Card key={e.id} className="flex flex-wrap items-center gap-3 p-3.5 sm:flex-nowrap">
              <EventImage src={e.imageUrl} category={e.category} className="size-14 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{e.title}</p>
                <p className="text-sm text-muted">{relativeDay(e.startsAt) ?? ''} {formatDateTime(e.startsAt)}</p>
                <div className="mt-2 flex items-center gap-2">
                  <Meter value={e.checkedIn} max={e.sold} label={`${e.title}: checked in`} className="flex-1" />
                  <span className="text-xs tabular-nums text-muted">{e.checkedIn}/{e.sold} in</span>
                </div>
              </div>
              <Button as={Link} to={`/events/${e.id}/check-in`} icon={ScanLine} className="w-full sm:w-auto">Open scanner</Button>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
```

### `organizer/src/pages/CheckIn.jsx`

<!-- excerpt: organizer/src/pages/CheckIn.jsx 11-27 -->
[`organizer/src/pages/CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx#L11-L27), lines 11–27

```jsx
const REPEAT_WINDOW_MS = 4000; // the camera sees the same QR many times a second
const RESULT_STYLE = {
  success: { box: 'bg-success text-white', icon: CircleCheck, title: 'Checked in' },
  already_used: { box: 'bg-warning text-white', icon: TriangleAlert, title: 'Already checked in' },
  cancelled: { box: 'bg-danger text-white', icon: CircleX, title: 'Ticket cancelled' },
  event_cancelled: { box: 'bg-danger text-white', icon: CircleX, title: 'Event cancelled' },
  wrong_event: { box: 'bg-danger text-white', icon: CircleX, title: 'Wrong event' },
  invalid: { box: 'bg-danger text-white', icon: CircleX, title: 'Not a valid ticket' },
  error: { box: 'bg-ink text-white', icon: CircleAlert, title: "Couldn't check this ticket" },
};

const CAMERA_HELP = {
  insecure: 'The camera only works over HTTPS or on localhost. Open the organizer app from a secure address, or use manual entry below.',
  none: "No camera was found on this device. Use manual entry below, or open this page on a phone.",
  denied: 'Camera access was blocked. Allow camera access for this site in your browser settings, then try again. Manual entry still works.',
  failed: "The camera couldn't start. Close other apps that might be using it and try again, or use manual entry.",
};
```

- **`RESULT_STYLE`:** maps each server `result` to a colour, icon and title. Unknown results (`not_found`, network errors) use `error`.
- **`CAMERA_HELP`:** explains why the camera can't start.

<!-- excerpt: organizer/src/pages/CheckIn.jsx 76-121 -->
[`organizer/src/pages/CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx#L76-L121), lines 76–121

```jsx
export default function CheckIn() {
  const { id } = useParams();
  const { data: event, error, loading, reload } = useAsync(() => api.get(`/organizer/events/${id}`).then((r) => r.event), [id]);
  useDocumentTitle(event ? `Check-in: ${event.title}` : 'Check-in · Tessera Organizer');

  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const inFlight = useRef(false);
  const lastCode = useRef({ code: null, at: 0 });
  const [camera, setCamera] = useState({ state: 'idle' });
  const [cameras, setCameras] = useState([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState([]);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);

  // The server decides validity; the page only shows what it answers.
  async function submit(code, source) {
    const now = Date.now();
    if (inFlight.current) return;
    if (source === 'camera' && lastCode.current.code === code && now - lastCode.current.at < REPEAT_WINDOW_MS) return;
    lastCode.current = { code, at: now };
    inFlight.current = true;
    setBusy(true);
    let body;
    try {
      body = await api.post(`/organizer/events/${id}/check-in`, { code });
    } catch (err) {
      body = err.body?.result ? err.body : { result: 'error', message: err.message };
    }
    const entry = { ...body, source, at: now };
    setResult(entry);
    if (body.stats) setStats(body.stats);
    setHistory((h) => [entry, ...h].slice(0, 12));
    navigator.vibrate?.(body.result === 'success' ? 120 : [80, 60, 80]);
    inFlight.current = false;
    setBusy(false);
    return body;
  }
  // The scanner keeps the callback it was created with; route it to the latest submit().
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });
```

| Item | Detail |
|---|---|
| Data | `GET /api/organizer/events/:id` (P3) for the title, date, status, `checkedIn`, `sold` |
| Refs | `videoRef`, `scannerRef`, `inFlight` (one request at a time), `lastCode` (ignore repeats for 4 s), `submitRef` |
| State | `camera` (`idle` / `starting` / `active` / `error` + reason), `cameras`, `cameraIndex`, `result`, `stats`, `history` (12), `manual`, `busy` |
| `submit(code, source)` | posts the code; turns error responses that carry a `result` into normal results; updates stats, history and vibration |

<!-- excerpt: organizer/src/pages/CheckIn.jsx 123-160 -->
[`organizer/src/pages/CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx#L123-L160), lines 123–160

```jsx
  async function startCamera(deviceId) {
    if (!window.isSecureContext) return setCamera({ state: 'error', reason: 'insecure' });
    setCamera({ state: 'starting' });
    try {
      if (!(await QrScanner.hasCamera())) return setCamera({ state: 'error', reason: 'none' });
      scannerRef.current?.destroy();
      const scanner = new QrScanner(videoRef.current, (r) => submitRef.current(r.data, 'camera'), {
        preferredCamera: deviceId ?? 'environment',
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 8,
      });
      scannerRef.current = scanner;
      await scanner.start();
      setCamera({ state: 'active' });
      QrScanner.listCameras(true).then(setCameras, () => {});
    } catch (err) {
      scannerRef.current?.destroy();
      scannerRef.current = null;
      // qr-scanner reports most failures as "Camera not found", so ask the browser whether access was blocked.
      const permission = await navigator.permissions?.query({ name: 'camera' }).then((p) => p.state, () => null);
      const text = `${err?.name ?? ''} ${err?.message ?? err}`;
      const denied = permission === 'denied' || /NotAllowed|Permission|denied/i.test(text);
      setCamera({ state: 'error', reason: denied ? 'denied' : /not found|NotFound/i.test(text) ? 'none' : 'failed' });
    }
  }
  function stopCamera() {
    scannerRef.current?.destroy();
    scannerRef.current = null;
    setCamera({ state: 'idle' });
  }
  useEffect(() => () => scannerRef.current?.destroy(), []);

  if (loading && !event) return <PageSpinner />;
  if (error && !event) return <ErrorState error={error} onRetry={reload} />;

  const counts = stats ?? { checkedIn: event.checkedIn, total: event.sold };
  const live = camera.state === 'active' || camera.state === 'starting';
```

**`startCamera`:**
- It needs a secure context: HTTPS or `localhost`; phones on `http://<LAN IP>` can't use the camera (documented in the README).
- It prefers the back camera, highlights the scan region, and limits scans to 8 per second.
- On failure it asks the Permissions API whether access was denied, to give the right help text.

The cleanup effect destroys the scanner when you leave the page. The counter uses the latest `stats` from the server, or the event's numbers before the first scan.

<!-- excerpt: organizer/src/pages/CheckIn.jsx 232-261 -->
[`organizer/src/pages/CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx#L232-L261), lines 232–261

```jsx
          <Card className="p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const body = await submit(manual, 'manual');
                if (body?.result === 'success') setManual('');
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <Input
                className="flex-1"
                label={<span className="flex items-center gap-1.5"><Keyboard className="size-4" aria-hidden="true" /> Manual entry</span>}
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="TS-XXXX-XXXX"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                inputClassName="font-mono uppercase tracking-wider"
                hint="The reference printed under the attendee's QR code"
              />
              <Button type="submit" size="lg" loading={busy} disabled={manual.trim().length < 8} className="sm:mb-[26px]">Check in</Button>
            </form>
          </Card>
        </div>

        <div className="space-y-4">
          <div aria-live="assertive" aria-atomic="true">
            <ResultPanel result={result} />
          </div>
```

The manual form needs 8 or more characters, keeps the input on failures, and clears it on success.

<!-- excerpt: organizer/src/pages/CheckIn.jsx 29-74 -->
[`organizer/src/pages/CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx#L29-L74), lines 29–74

```jsx
function ResultPanel({ result }) {
  if (!result) {
    return (
      <div className="grid min-h-40 place-items-center rounded-card border-2 border-dashed border-line p-6 text-center text-muted">
        <p>Scan a ticket or enter its reference.<br />The result appears here.</p>
      </div>
    );
  }
  const style = RESULT_STYLE[result.result] ?? RESULT_STYLE.error;
  const Icon = style.icon;
  const t = result.ticket;
  return (
    <div key={result.at} className={cx('animate-rise rounded-card p-5 shadow-pop sm:p-6', style.box)}>
      <div className="flex items-center gap-3">
        <Icon className="size-10 shrink-0" strokeWidth={2.2} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-2xl font-bold leading-tight">{style.title}</p>
          {result.message && result.message !== style.title && <p className="mt-0.5 opacity-90">{result.message}</p>}
        </div>
      </div>
      {t && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl bg-black/15 p-4">
          <div className="col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">Attendee</dt>
            <dd className="text-xl font-semibold">{t.attendeeName}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">Ticket</dt>
            <dd className="font-semibold">{t.ticketType}</dd>
          </div>
          {t.checkedInAt && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">{result.result === 'success' ? 'Checked in' : 'First checked in'}</dt>
              <dd className="font-semibold">{formatTime(t.checkedInAt)}</dd>
            </div>
          )}
          <div className="col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">Reference</dt>
            <dd className="font-mono">{t.reference}</dd>
          </div>
        </dl>
      )}
      <p className="mt-3 text-sm opacity-80">{result.source === 'camera' ? 'Scanned with camera' : 'Entered manually'} · {formatTime(new Date(result.at).toISOString())}</p>
    </div>
  );
}
```

**`ResultPanel`:** shows the result title, the server message (if it differs), and, for results that include `ticket`, the attendee, type, check-in time ("First checked in" for repeats), the reference, and the source and time.

### Your parts inside `organizer/src/pages/EventManage.jsx` (Person 3's page)

<!-- excerpt: organizer/src/pages/EventManage.jsx 51-93 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L51-L93), lines 51–93

```jsx
function AttendeeRow({ t, layout, onCheckIn, onFlag, canAct }) {
  const actions = canAct && (
    <div className="flex gap-2">
      {t.status === 'valid' && <Button size="sm" variant="secondary" icon={ScanLine} onClick={() => onCheckIn(t)}>Check in</Button>}
      <Button size="sm" variant="ghost" icon={Flag} onClick={() => onFlag(t)} disabled={t.flaggedByMe} aria-label={t.flaggedByMe ? `${t.attendeeName} already reported` : `Report ${t.attendeeName}`}>
        <span className="lg:hidden xl:inline">{t.flaggedByMe ? 'Reported' : 'Report'}</span>
      </Button>
    </div>
  );
  const who = (
    <div className="min-w-0">
      <p className="flex items-center gap-2 truncate font-semibold">
        {t.attendeeName}
        {t.attendeeReports > 0 && <Badge tone="warning" className="shrink-0">{plural(t.attendeeReports, 'report')}</Badge>}
      </p>
      <p className="truncate text-sm text-muted">{t.attendeeEmail}</p>
    </div>
  );
  if (layout === 'card') {
    return (
      <li className="space-y-2.5 p-3.5">
        <div className="flex items-start justify-between gap-3">
          {who}
          <TicketBadge status={t.status} />
        </div>
        <p className="text-sm text-muted">
          <span className="font-medium text-ink">{t.ticketType}</span> · <span className="font-mono">{t.reference}</span>
          {t.checkedInAt && <> · in at {formatTime(t.checkedInAt)}</>}
        </p>
        {actions}
      </li>
    );
  }
  return (
      <tr>
        <td className="max-w-0 py-3 pl-4 pr-3">{who}</td>
        <td className="px-3 py-3">{t.ticketType}</td>
        <td className="px-3 py-3 font-mono text-sm">{t.reference}</td>
        <td className="px-3 py-3"><TicketBadge status={t.status} />{t.checkedInAt && <span className="ml-2 text-sm text-muted">{formatTime(t.checkedInAt)}</span>}</td>
        <td className="py-3 pl-3 pr-4">{actions}</td>
      </tr>
  );
}
```

**`AttendeeRow`:**
- Props `{ t, layout: 'card' | 'row', onCheckIn, onFlag, canAct }`.
- **Check in** only for `valid` tickets; **Report** is disabled once `flaggedByMe`.
- A warning badge shows `attendeeReports` (distinct reporters, from Person 6's data).

<!-- excerpt: organizer/src/pages/EventManage.jsx 113-127 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L113-L127), lines 113–127

```jsx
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
```

<!-- excerpt: organizer/src/pages/EventManage.jsx 191-275 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L191-L275), lines 191–275

```jsx
      <section aria-label="Attendees and bookings" className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Attendee views" value={tab} onChange={setTab} options={[['attendees', 'Attendees', tickets.length], ['bookings', 'Bookings', bookings.length]]} />
          {roster.loading && roster.data && <span className="text-sm text-muted">Refreshing…</span>}
        </div>

        {roster.error && !roster.data ? (
          <ErrorState error={roster.error} onRetry={roster.reload} />
        ) : tab === 'attendees' ? (
          <Card className="overflow-hidden">
            <div className="grid gap-2 border-b border-line p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] sm:p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" aria-hidden="true" />
                <label htmlFor="attendee-search" className="sr-only">Search attendees</label>
                <input
                  id="attendee-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Name, email or ticket reference"
                  className="h-12 w-full rounded-xl border border-line bg-raised pl-10 pr-3 text-[16px] placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
                />
              </div>
              <Select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                <option value="valid">Not checked in</option>
                <option value="used">Checked in</option>
                <option value="cancelled">Cancelled</option>
              </Select>
              <Select aria-label="Filter by ticket type" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All ticket types</option>
                {event.ticketTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
              </Select>
            </div>
            {!roster.data ? (
              <div className="p-6"><PageSpinner /></div>
            ) : shown.length === 0 ? (
              <EmptyState icon={Users} title={tickets.length ? 'No attendees match' : 'No attendees yet'}>
                {tickets.length ? 'Try a different search or filter.' : 'Bookings for this event will appear here.'}
              </EmptyState>
            ) : (
              <>
                <ul className="divide-y divide-line lg:hidden">
                  {shown.map((t) => <AttendeeRow key={t.id} t={t} layout="card" canAct={!cancelled} onCheckIn={setChecking} onFlag={setFlagging} />)}
                </ul>
                <table className="hidden w-full text-left text-[15px] lg:table">
                  <thead className="bg-raised/50 text-xs font-semibold uppercase tracking-wider text-muted">
                    <tr>
                      <th scope="col" className="w-[34%] py-2.5 pl-4 pr-3 font-semibold">Attendee</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Ticket</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Reference</th>
                      <th scope="col" className="px-3 py-2.5 font-semibold">Status</th>
                      <th scope="col" className="py-2.5 pl-3 pr-4 font-semibold"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {shown.map((t) => <AttendeeRow key={t.id} t={t} layout="row" canAct={!cancelled} onCheckIn={setChecking} onFlag={setFlagging} />)}
                  </tbody>
                </table>
                <p className="border-t border-line px-4 py-2.5 text-sm text-muted">Showing {shown.length} of {plural(tickets.length, 'ticket')}</p>
              </>
            )}
          </Card>
        ) : (
          <Card>
            {bookings.length === 0 ? (
              <EmptyState icon={Ticket} title="No bookings yet" />
            ) : (
              <ul className="divide-y divide-line">
                {bookings.map((b) => (
                  <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 p-3.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto] sm:items-center sm:px-4">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{b.attendeeName}</p>
                      <p className="truncate text-sm text-muted"><span className="font-mono">{b.reference}</span> · {timeAgo(b.createdAt)}</p>
                    </div>
                    <p className="text-right text-sm font-semibold tabular-nums sm:order-last">{money(b.totalCents)}</p>
                    <p className="text-sm text-muted tabular-nums">{plural(b.tickets, 'ticket')} · {b.checkedIn} in</p>
                    <div><BookingBadge status={b.status} /></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </section>
```

<!-- excerpt: organizer/src/pages/EventManage.jsx 285-305 -->
[`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx#L285-L305), lines 285–305

```jsx
      <ConfirmDialog
        open={Boolean(checking)}
        onClose={() => setChecking(null)}
        title="Check in this ticket?"
        tone="primary"
        cancelLabel="Not now"
        confirmLabel="Check in"
        onConfirm={async () => {
          const res = await api.post(`/organizer/events/${event.id}/check-in`, { code: checking.reference }).catch((err) => {
            throw new Error(err.body?.message ?? err.message);
          });
          toast(`${res.ticket.attendeeName} checked in`);
          refresh();
        }}
      >
        {checking && (
          <p>
            <span className="font-semibold text-ink">{checking.attendeeName}</span> · {checking.ticketType} · <span className="font-mono">{checking.reference}</span>. Use this when a guest can't show their QR code.
          </p>
        )}
      </ConfirmDialog>
```

**The roster:**
- **Client-side filtering:** status, type, and a search across name, email, ticket reference and booking reference.
- **Layouts:** cards on small screens, a table on large ones.
- **Counts:** "Showing N of M tickets".
- **Actions** are disabled when the event is cancelled (`canAct={!cancelled}`).

After Step 0 all of this lives in `organizer/src/components/AttendeeRoster.jsx`:
- props `{ event, onReport, onChanged }`;
- it loads `…/attendees` itself;
- it calls `onReport(row)` (P3 then opens P6's dialog) and `onChanged()` after a check-in (P3 reloads the event figures).

---

## D. Back-end code walkthrough

### Helpers you use (`server/src/routes/organizer.js`)

<!-- excerpt: server/src/routes/organizer.js 13-18 -->
[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js#L13-L18), lines 13–18

```js
const LIVE = ['valid', 'used'];
const countUsed = { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } };
const unique = (values) => [...new Set(values)];
// Like SQLite's COLLATE NOCASE: ASCII letters fold, everything else compares as-is.
const nocase = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
```

- **`LIVE`:** the statuses that count as sold.
- **`countUsed`:** a reusable `$sum` that counts `used` tickets.
- **`nocase` and `compare`:** ASCII case-insensitive sorting, matching the old SQLite `COLLATE NOCASE`.

`withOrgStats` and `ownedEvent` (lines 32–70) are shared with Person 3 and move to the lead's `views.js` in Step 0; see Person 3's handbook section D.

### `GET /api/organizer/dashboard`

<!-- excerpt: server/src/routes/organizer.js 61-113 -->
[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js#L61-L113), lines 61–113

```js
  r.get('/dashboard', async (req, res) => {
    const at = now();
    const mine = await events.find({ organizerId: req.user.id }).sort({ startsAt: 1, _id: 1 }).toArray();
    const ids = mine.map((e) => e._id);
    const upcoming = mine.filter((e) => e.status === 'published' && e.startsAt >= at);
    const [[sales], bookings, [stock], recent] = await Promise.all([
      db
        .collection('tickets')
        .aggregate([
          { $match: { eventId: { $in: ids }, status: { $in: LIVE } } },
          { $group: { _id: null, ticketsSold: { $sum: 1 }, checkedIn: countUsed, revenueCents: { $sum: '$priceCents' } } },
        ])
        .toArray(),
      db.collection('booking').countDocuments({ eventId: { $in: ids }, status: 'confirmed' }),
      db
        .collection('ticket_types')
        .aggregate([{ $match: { eventId: { $in: upcoming.map((e) => e._id) } } }, { $group: { _id: null, remaining: { $sum: { $subtract: ['$quantity', '$sold'] } } } }])
        .toArray(),
      db.collection('booking').find({ eventId: { $in: ids } }).sort({ _id: -1 }).limit(8).toArray(),
    ]);
    const [attendees, ticketCounts] = await Promise.all([
      db.collection('users').find({ _id: { $in: unique(recent.map((b) => b.userId)) } }, { projection: { name: 1 } }).toArray().then(byId),
      db
        .collection('tickets')
        .aggregate([{ $match: { bookingId: { $in: recent.map((b) => b._id) } } }, { $group: { _id: '$bookingId', n: { $sum: 1 } } }])
        .toArray()
        .then(byId),
    ]);
    const titles = byId(mine);
    res.json({
      totals: {
        events: mine.length,
        upcomingEvents: upcoming.length,
        bookings,
        ticketsSold: sales?.ticketsSold ?? 0,
        checkedIn: sales?.checkedIn ?? 0,
        revenueCents: sales?.revenueCents ?? 0,
        remaining: stock?.remaining ?? 0,
      },
      upcoming: await withOrgStats(db, upcoming.slice(0, 5)),
      recentBookings: recent.map((b) => ({
        id: b._id,
        reference: b.reference,
        status: b.status,
        totalCents: b.totalCents,
        createdAt: b.createdAt,
        attendeeName: attendees.get(b.userId)?.name,
        eventId: b.eventId,
        eventTitle: titles.get(b.eventId).title,
        tickets: ticketCounts.get(b._id)?.n ?? 0,
      })),
    });
  });
```

| Total | Definition |
|---|---|
| `events` | all of the organizer's events |
| `upcomingEvents` | published and `startsAt ≥ now` |
| `bookings` | **confirmed** bookings across their events |
| `ticketsSold` | tickets `valid` + `used` |
| `checkedIn` | tickets `used` |
| `revenueCents` | sum of `priceCents` of live tickets (simulated revenue) |
| `remaining` | Σ(`quantity − sold`) of ticket types of **upcoming published** events |

- **`upcoming`:** the first 5 upcoming events, as `withOrgStats` rows.
- **`recentBookings`:** the last 8 bookings by id (any status), with attendee name, event title and ticket count.
- **Query count:** 6 queries in two parallel rounds plus `withOrgStats`, whatever the number of events.

### `GET /api/organizer/events/:id/attendees` and `POST …/check-in`

<!-- excerpt: server/src/routes/organizer.js 161-225 -->
[`server/src/routes/organizer.js`](../../server/src/routes/organizer.js#L161-L225), lines 161–225

```js
  r.get('/events/:id/attendees', async (req, res) => {
    const event = await ownedEvent(idParam(req.params.id), req.user.id);
    const [ticketRows, bookingRows] = await Promise.all([
      db.collection('tickets').find({ eventId: event.id }).toArray(),
      db.collection('booking').find({ eventId: event.id }).sort({ _id: -1 }).toArray(),
    ]);
    const userIds = unique([...ticketRows, ...bookingRows].map((x) => x.userId));
    const [users, types, reports, myFlags] = await Promise.all([
      db.collection('users').find({ _id: { $in: userIds } }, { projection: { name: 1, email: 1 } }).toArray().then(byId),
      db.collection('ticket_types').find({ eventId: event.id }, { projection: { name: 1 } }).toArray().then(byId),
      db
        .collection('flags')
        .aggregate([{ $match: { targetId: { $in: userIds } } }, { $group: { _id: '$targetId', reporters: { $addToSet: '$reporterId' } } }])
        .toArray()
        .then(byId),
      db.collection('flags').distinct('targetId', { targetId: { $in: userIds }, reporterId: req.user.id, eventId: event.id }),
    ]);
    const bookingsById = byId(bookingRows);
    const tickets = ticketRows
      .map((t) => {
        const u = users.get(t.userId);
        const b = bookingsById.get(t.bookingId);
        return {
          id: t._id,
          reference: t.reference,
          status: t.status,
          checkedInAt: t.checkedInAt ?? null,
          ticketType: types.get(t.ticketTypeId)?.name,
          bookingReference: b.reference,
          bookingStatus: b.status,
          bookedAt: b.createdAt,
          attendeeId: u._id,
          attendeeName: u.name,
          attendeeEmail: u.email,
          attendeeReports: reports.get(u._id)?.reporters.length ?? 0,
          flaggedByMe: myFlags.includes(u._id),
        };
      })
      .sort((a, b) => compare(nocase(a.attendeeName), nocase(b.attendeeName)) || a.id - b.id);
    const bookings = bookingRows
      .map((b) => {
        const own = ticketRows.filter((t) => t.bookingId === b._id);
        const u = users.get(b.userId);
        return {
          id: b._id,
          reference: b.reference,
          status: b.status,
          totalCents: b.totalCents,
          createdAt: b.createdAt,
          attendeeId: u._id,
          attendeeName: u.name,
          attendeeEmail: u.email,
          tickets: own.length,
          checkedIn: own.filter((t) => t.status === 'used').length,
        };
      })
      .filter((b) => b.tickets > 0);
    res.json({ tickets, bookings });
  });

  r.post('/events/:id/check-in', async (req, res) => {
    const code = text(req.body?.code, 'code', 'Ticket code or reference', { max: 200 });
    const { status, body } = await checkIn(db, req.user.id, idParam(req.params.id), code);
    res.status(status).json(body);
  });
```

**Attendees:**
- `ownedEvent` (404 if not yours); all tickets of the event plus its bookings (newest first).
- One query each for: users (name, **email: owner only**), ticket-type names, report counts per target (`$addToSet` of reporters → distinct count), and `flaggedByMe` (this organizer, this event).
- Tickets are sorted by name (ASCII case-insensitive), then id. Bookings with no tickets are dropped.

**Check-in:** `text(code ≤ 200)` → `checkIn(…)` → `res.status(status).json(body)`. The status and body come entirely from the service.

### `checkIn` and `normalizeReference` (`server/src/services/tickets.js` lines 76–153 today → `services/checkin.js`)

<!-- excerpt: server/src/services/tickets.js 75-94 -->
[`server/src/services/tickets.js`](../../server/src/services/tickets.js#L75-L94), lines 75–94

```js
// Accepts "ts 7k3f-9qx2", "7K3F9QX2", "TS-7K3F-9QX2"; maps look-alike letters the way Crockford does.
export function normalizeReference(input) {
  const raw = String(input ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  const body = raw.length === 10 && raw.startsWith('TS') ? raw.slice(2) : raw;
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(body) ? `TS-${body.slice(0, 4)}-${body.slice(4)}` : null;
}

const RESULT_MESSAGES = {
  success: 'Checked in',
  already_used: 'Already checked in',
  cancelled: 'This ticket was cancelled',
  event_cancelled: 'This event is cancelled',
  wrong_event: 'Ticket is for a different event',
  invalid: 'Ticket not recognised',
};
```

**`normalizeReference`:**
1. Upper-case the input and strip non-alphanumerics.
2. Map O→0 and I/L→1 (Crockford look-alikes).
3. Accept 8 characters, optionally prefixed `TS`.
4. Return `TS-XXXX-XXXX` or `null`.

<!-- excerpt: server/src/services/tickets.js 96-153 -->
[`server/src/services/tickets.js`](../../server/src/services/tickets.js#L96-L153), lines 96–153

```js
export async function checkIn(db, organizerId, eventId, rawCode) {
  const events = db.collection('events');
  const tickets = db.collection('tickets');
  const event = await events.findOne({ _id: eventId, organizerId }, { projection: { status: 1 } });
  if (!event) return { status: 404, body: { result: 'not_found', message: 'Event not found' } };

  const code = String(rawCode ?? '').trim();
  const ref = code.startsWith(TOKEN_PREFIX) ? null : normalizeReference(code);
  const filter = code.startsWith(TOKEN_PREFIX) ? { tokenHash: sha256(code) } : ref && { reference: ref };
  const ticket = filter ? await tickets.findOne(filter) : null;

  const stats = async () => {
    const [s] = await tickets
      .aggregate([
        { $match: { eventId } },
        {
          $group: {
            _id: null,
            checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'used'] }, 1, 0] } },
            total: { $sum: { $cond: [{ $in: ['$status', ['valid', 'used']] }, 1, 0] } },
          },
        },
      ])
      .toArray();
    return { checkedIn: s?.checkedIn ?? 0, total: s?.total ?? 0 };
  };
  const respond = async (status, result, extra = {}) => ({
    status,
    body: { result, message: RESULT_MESSAGES[result], ...extra, stats: await stats() },
  });

  if (!ticket) return respond(404, 'invalid');
  if (ticket.eventId !== eventId) {
    // Only name the other event if this organizer runs it; otherwise reveal nothing.
    const other = await events.findOne({ _id: ticket.eventId, organizerId }, { projection: { title: 1 } });
    return other ? respond(409, 'wrong_event', { message: `This ticket is for "${other.title}"` }) : respond(404, 'invalid');
  }
  const [type, attendee] = await Promise.all([
    db.collection('ticket_types').findOne({ _id: ticket.ticketTypeId }, { projection: { name: 1 } }),
    db.collection('users').findOne({ _id: ticket.userId }, { projection: { name: 1 } }),
  ]);
  const details = (checkedInAt) => ({
    ticket: { reference: ticket.reference, ticketType: type.name, attendeeName: attendee.name, checkedInAt: checkedInAt ?? null },
  });
  if (event.status === 'cancelled') return respond(409, 'event_cancelled', details(ticket.checkedInAt));

  // Atomic: only one request can move a ticket from 'valid' to 'used'. Every other
  // concurrent or repeated scan matches nothing and falls through to "already used".
  const at = now();
  const { modifiedCount } = await tickets.updateOne(
    { _id: ticket._id, status: 'valid' },
    { $set: { status: 'used', checkedInAt: at, checkedInBy: organizerId } },
  );
  if (modifiedCount === 1) return respond(200, 'success', details(at));

  const current = await tickets.findOne({ _id: ticket._id }, { projection: { status: 1, checkedInAt: 1 } });
  return respond(409, current.status === 'used' ? 'already_used' : 'cancelled', details(current.checkedInAt));
}
```

| Case | Result | Status | Leaks? |
|---|---|---|---|
| event not owned by this organizer | `not_found` | 404 | no stats |
| code not found (made up, forged, wrong secret) | `invalid` | 404 | **no ticket details** |
| ticket of another event you own | `wrong_event` ("This ticket is for "…"") | 409 | other event's title only |
| ticket of someone else's event | `invalid` | 404 | nothing |
| event cancelled | `event_cancelled` | 409 | ticket details |
| valid → used (exactly one caller) | `success` | 200 | ticket details + stats |
| already used / cancelled | `already_used` / `cancelled` | 409 | ticket details + first `checkedInAt` |

**Why it can't double-admit:** the only write is `updateOne({ _id, status: 'valid' }, { $set: { status: 'used', … } })`.
- MongoDB applies it atomically to one document, so of 20 simultaneous scans, exactly one sees `modifiedCount === 1`.
- Everyone else re-reads the ticket and gets `already_used`.
- No transaction is needed: it is a single-document change.

**QR verification:** the code isn't decoded. The server hashes the presented text and looks up `tokenHash`, which was stored by Person 4 as `sha256(tokenFor(nonce))`. A forged code, or a code made with a different `TICKET_SECRET`, simply isn't found.

---

## E. API reference (your three endpoints)

**For every endpoint:**
- **Auth:** an organizer Bearer token (401 without a token, 403 for an attendee).
- **Another organizer's event → 404.**
- **Example data is fake.**

### `GET /api/organizer/dashboard`

```json
{
  "totals": { "events": 2, "upcomingEvents": 2, "bookings": 3, "ticketsSold": 5, "checkedIn": 1, "revenueCents": 130000, "remaining": 9 },
  "upcoming": [ { "id": 21, "title": "[P5] Demo Night", "description": "...", "category": "music",
                  "startsAt": "2026-12-20T17:30:00.000Z", "venue": "Test Hall", "imageUrl": "/uploads/...png",
                  "status": "published", "cancelReason": null, "cancelledAt": null,
                  "capacity": 7, "sold": 4, "checkedIn": 1, "revenueCents": 120000, "activeBookings": 2 } ],
  "recentBookings": [ { "id": 9, "reference": "BK-7Q2M9X", "status": "confirmed", "totalCents": 50000,
                        "createdAt": "2026-12-01T12:00:00.000Z", "attendeeName": "[P5] Test Fan",
                        "eventId": 21, "eventTitle": "[P5] Demo Night", "tickets": 1 } ]
}
```

- **Reads:** `events`, `tickets`, `booking`, `ticket_types`, `users`.
- **Consumer:** `Dashboard.jsx`.

### `GET /api/organizer/events/:id/attendees`

```json
{
  "tickets": [ { "id": 15, "reference": "TS-4EBC-7DA0", "status": "used", "checkedInAt": "2026-12-20T17:41:00.000Z",
                 "ticketType": "General Admission", "bookingReference": "BK-7Q2M9X", "bookingStatus": "confirmed",
                 "bookedAt": "2026-12-01T12:00:00.000Z", "attendeeId": 9, "attendeeName": "[P5] Test Fan",
                 "attendeeEmail": "p5-fan@example.test", "attendeeReports": 0, "flaggedByMe": false } ],
  "bookings": [ { "id": 7, "reference": "BK-7Q2M9X", "status": "confirmed", "totalCents": 70000,
                  "createdAt": "2026-12-01T12:00:00.000Z", "attendeeId": 9, "attendeeName": "[P5] Test Fan",
                  "attendeeEmail": "p5-fan@example.test", "tickets": 3, "checkedIn": 1 } ]
}
```

- **Reads:** `events`, `tickets`, `booking`, `users`, `ticket_types`, `flags`.
- **Consumer:** the roster in `EventManage.jsx` (`AttendeeRoster` after Step 0).
- **Note:** attendee emails are shown **only** to the event's own organizer.

### `POST /api/organizer/events/:id/check-in`
- **Body:** `{ "code": "TSR1.<43 chars>" }` or `{ "code": "TS-4EBC-7DA0" }` (≤ 200 characters; 400 if missing).
- **Writes:** on success, one `tickets` document (`status`, `checkedInAt`, `checkedInBy`).
- **Consumers:** `CheckIn.jsx`, the roster's inline check-in.

```json
// 200
{ "result": "success", "message": "Checked in",
  "ticket": { "reference": "TS-4EBC-7DA0", "ticketType": "General Admission", "attendeeName": "[P5] Test Fan", "checkedInAt": "2026-12-20T17:41:00.000Z" },
  "stats": { "checkedIn": 1, "total": 3 } }
// 409
{ "result": "already_used", "message": "Already checked in", "ticket": { "...": "first checkedInAt" }, "stats": { "checkedIn": 1, "total": 3 } }
// 404
{ "result": "invalid", "message": "Ticket not recognised", "stats": { "checkedIn": 1, "total": 3 } }
```

**All results:**
- `success` (200);
- `already_used`, `cancelled`, `event_cancelled`, `wrong_event` (409);
- `invalid` (404);
- `not_found` (404, `{ "result": "not_found", "message": "Event not found" }`, no stats).

---

## F. MongoDB walkthrough

| Collection | Logical owner | You | Fields |
|---|---|---|---|
| `tickets` | P4 | **write only `status` valid → used, `checkedInAt`, `checkedInBy`**; read everything else | `_id`, `eventId`, `ticketTypeId`, `userId`, `bookingId`, `reference`, `tokenHash`, `status`, `checkedInAt`, `priceCents` |
| `events` | P3 | read | `_id`, `organizerId`, `title`, `status`, `startsAt` |
| `ticket_types` | P3 (`sold`: P4) | read | `name`, `quantity`, `sold` |
| `booking` | P4 | read | `reference`, `status`, `totalCents`, `createdAt`, `userId`, `eventId` |
| `users` | P1 | read | `name`, `email` (roster, owner only) |
| `flags` | P6 | read | `targetId`, `reporterId`, `eventId` → `attendeeReports`, `flaggedByMe` |

```json
// tickets: before and after a successful check-in (fake values)
{ "_id": 15, "eventId": 21, "status": "valid", "checkedInAt": null, "checkedInBy": null, "...": "..." }
{ "_id": 15, "eventId": 21, "status": "used", "checkedInAt": { "$date": "2026-12-20T17:41:00Z" }, "checkedInBy": 4, "...": "..." }
```

**Indexes used:**
- `tickets.token_unique {tokenHash}` (QR lookup);
- `tickets.reference_unique` (manual lookup);
- `tickets.by_event_status {eventId, status}` (stats and roster);
- `booking.by_event`;
- `flags.by_target`.

**Validators:** `tickets.status` ∈ {valid, used, cancelled}; `checkedInAt` a date or null; `checkedInBy` an int or null.

**No transactions:** the check-in is a single-document atomic update. The dashboard and roster are read-only.

```mermaid
erDiagram
  events ||--o{ tickets : "eventId"
  tickets }o--|| ticket_types : "ticketTypeId"
  tickets }o--|| booking : "bookingId"
  tickets }o--|| users : "userId (attendee)"
  tickets }o--o| users : "checkedInBy (organizer)"
  users ||--o{ flags : "targetId"
```

---

## G. How the feature works internally

1. **Dashboard statistics:**
   - One query gets the organizer's events.
   - Aggregations over `tickets` (status `valid`/`used` → sold, `used` → checked in, `priceCents` → revenue), a count of confirmed bookings, and remaining stock from `ticket_types` of upcoming published events.
   - Joins happen in memory.
   - Everything is computed at request time, so it's always current.
2. **Attendee list:** all tickets and bookings of one owned event, enriched with names and emails, type names, report counts (distinct reporters across any event) and "already reported by me", in a fixed number of queries.
3. **QR verification:**
   - `TSR1.` codes are hashed (`sha256`) and looked up by `tokenHash`; anything else is treated as a typed reference and normalised.
   - Forged, mistyped or other-secret codes don't match and return `invalid`, revealing nothing.
4. **Atomic check-in:**
   - The single conditional update `valid → used` decides the winner.
   - A losing request reports the state that won (`already_used` with the first time, or `cancelled`).
   - The client also suppresses repeated camera reads (4 seconds) and overlapping requests (`inFlight`), but **the server is the real guard**.
5. **Ownership:**
   - The router requires the organizer role.
   - The event must belong to `req.user.id`.
   - A ticket from another organizer's event is `invalid` (it doesn't even say "wrong event").
6. **Stats in every response:** `stats()` recounts `{ checkedIn, total }` for the event, so every scanner shows the same live numbers, even with several doors.

---

## H. Dependency map

```mermaid
flowchart LR
  subgraph Organizer app
    DB[Dashboard.jsx] --> API["api.js (lead)"]
    SP[ScanPicker.jsx] --> API
    CI[CheckIn.jsx] --> API
    CI --> QS[qr-scanner]
    ROS["roster in EventManage (P3 page)"] --> API
    DB --> BITS["bits.jsx (lead)"]
    CI --> BITS
  end
  API -->|"/api/organizer/dashboard, …/attendees, …/check-in"| RO["routes/organizer.js → organizer-operations.js"]
  API -->|"/api/organizer/events(/:id)"| P3R["Person 3 routes"]
  RO --> RR["requireRole (P1)"]
  RO --> CK["checkIn (tickets.js → checkin.js)"]
  CK --> SHA["sha256 (P1)"]
  CK --> TP["TOKEN_PREFIX (P4)"]
  RO --> WOS["withOrgStats/ownedEvent (lead views.js)"]
  CK --> TKc[(tickets)]
  RO --> BKc[(booking)]
  RO --> USc[(users)]
  RO --> FLc[(flags)]
  RO --> TTc[(ticket_types)]
```

| You rely on | Owner | Why |
|---|---|---|
| `requireRole('organizer')`, `req.user.id`, `sha256` | P1 | access, ownership, `checkedInBy`, QR hashing |
| `GET /api/organizer/events(/:id)` | P3 | scan picker and check-in header |
| ticket documents, `TOKEN_PREFIX`, the credential format, reference format | P4 | what you verify |
| `flags` data | P6 | report counts in the roster |
| `ownedEvent`, `withOrgStats`, `byId`, `bits.jsx`, UI kit, `race-worker.js` | Lead | shared platform |

---

## I. File ownership and source access

| File | Status | Main exports / parts | You may | You must not |
|---|---|---|---|---|
| [`server/src/routes/organizer.js`](../../server/src/routes/organizer.js) → `server/src/routes/organizer-operations.js` | **Today** your lines are 14–19, 72–124, 172–236; **after Step 0** the whole new file | default router | change your handlers within section E | edit P3's (126–170, 248–259) or P6's (238–246) routes; change `withOrgStats`/`ownedEvent` (lead) |
| [`server/src/services/tickets.js`](../../server/src/services/tickets.js) → `server/src/services/checkin.js` | **Today** your lines are 66–143; **after Step 0** the whole new file | `normalizeReference`, `checkIn` | internals within section E | edit P4's lines 1–64; change the credential format |
| [`organizer/src/pages/Dashboard.jsx`](../../organizer/src/pages/Dashboard.jsx), [`CheckIn.jsx`](../../organizer/src/pages/CheckIn.jsx), [`ScanPicker.jsx`](../../organizer/src/pages/ScanPicker.jsx) | existing | default components | anything, keeping the design | n/a |
| [`organizer/src/pages/EventManage.jsx`](../../organizer/src/pages/EventManage.jsx) parts → `organizer/src/components/AttendeeRoster.jsx` | **Today** lines 51–93, 113–127 (filtering), 191–275, 285–305 inside P3's page; **after Step 0** your own file | `AttendeeRoster { event, onReport, onChanged }` | the roster | edit the rest of P3's page; change the props without P3 and P6 |
| [`server/test/checkin.test.js`](../../server/test/checkin.test.js), [`server/test/organizer.test.js`](../../server/test/organizer.test.js) | existing (8 + 3 tests) | n/a | add tests | serialise the concurrency tests |

**Read, don't modify:**
- `organizer/src/components/bits.jsx`, `App.jsx`, `Layout.jsx` (lead);
- `server/src/db.js`, `schema.js`, `http.js`, `app.js` (lead);
- `server/test/helpers.js`, `race-worker.js` (lead);
- P3's and P4's files, P6's dialog.

---

## J. Cross-feature integration

| Other person | Interface | Expected inputs / outputs | Keep compatible | Change process |
|---|---|---|---|---|
| P4 | ticket documents (`reference`, `tokenHash`, `status`, `eventId`, `ticketTypeId`, `userId`), `TOKEN_PREFIX`, `tokenHash = sha256(tokenFor(nonce))` | presented code → ticket | never build a second ticket or credential system; write only valid → used | contract-change PR |
| P4 (reverse) | a `used` ticket blocks booking cancellation | n/a | statuses | n/a |
| P3 | event ids, ownership, `GET /api/organizer/events(/:id)`; your roster lives inside their page | n/a | `AttendeeRoster` props; call `onChanged()` after a check-in | agree in PRs |
| P6 | `status: "used"` = attended (rating eligibility, "Attended" badge); roster shows `attendeeReports`/`flaggedByMe` and calls `onReport(row)` | n/a | field meanings; distinct-reporter counts | contract-change PR |
| P2 | `viewer.attended` derives from your `used` status | n/a | n/a | n/a |
| Everyone | same team `TICKET_SECRET`, otherwise QR codes from another laptop show as invalid | n/a | n/a | n/a |

---

## K. Existing implementation status

| Requirement | Status | Evidence |
|---|---|---|
| Unique opaque credential per ticket; only its hash stored; static QR | **IMPLEMENTED AND VERIFIED** | `checkin.test.js` "every ticket gets its own opaque credential, and only its hash is stored" |
| Valid QR checks in once; repeat → `already_used` with the first time; stats | **IMPLEMENTED AND VERIFIED** | "a valid QR checks in once…" |
| Manual reference with sloppy formatting | **IMPLEMENTED AND VERIFIED** | "manual reference lookup works and tolerates formatting" |
| Invalid, forged and cancelled codes refused without attendee data | **IMPLEMENTED AND VERIFIED** | "invalid, forged and cancelled credentials are refused…" (forged code guaranteed different since 28 Nov) |
| Wrong event and other organizers | **IMPLEMENTED AND VERIFIED** | "tickets only work at their own event and only for its organizer" |
| Concurrency: 20 simultaneous scans → 1 success | **IMPLEMENTED AND VERIFIED** | "20 simultaneous scans of one QR…" |
| Concurrency across separate connections | **IMPLEMENTED AND VERIFIED** | "scanners on separate database connections cannot double-admit" |
| Cancelled events refuse check-in | **IMPLEMENTED AND VERIFIED** | "cancelled events refuse check-in" |
| Dashboard totals | **IMPLEMENTED AND VERIFIED** | `organizer.test.js` "the dashboard adds up real bookings, check-ins, revenue and stock" |
| Roster contents and order; no secrets in responses | **IMPLEMENTED AND VERIFIED** | `organizer.test.js` roster and privacy tests |
| Camera scanning | **IMPLEMENTED, NOT VERIFIED IN THIS ROUND** | `CheckIn.jsx`; the 28 Nov smoke test used manual entry and the QR via the API (no camera in the test environment) |
| Check-in UI (result panel, history, vibration, camera errors) | **IMPLEMENTED, NOT AUTOMATICALLY TESTED** | no front-end test runner |
| Code moved into your own files | **REQUIRES INTEGRATION-LEAD STEP 0** | today inside P3's and P4's files |
| CSV export of the roster; dashboard date filters; offline scan queue | **OPTIONAL (lead approval)** | none today |

**Mandatory work:** verify camera scanning on a real device (HTTPS or localhost) and report the result.

---

## L. Testing and debugging handbook

| Test | File | Setup and input | Key assertions | Protects against |
|---|---|---|---|---|
| every ticket gets its own opaque credential, and only its hash is stored | checkin | book 3 | 3 distinct `TSR1.` + 43 chars; raw credential not in the database; the same QR on refetch | weak or leaky credentials |
| a valid QR checks in once; the same QR is then rejected as already used | checkin | scan twice | 200 success + names + `stats {1,2}`; then 409 `already_used` with the same `checkedInAt`; the pass shows `used` | double admission |
| manual reference lookup works and tolerates formatting | checkin | `ts xxxx xxxx` | 200; then `already_used` | unusable manual entry |
| invalid, forged and cancelled credentials are refused without revealing attendee data | checkin | `hello`, fake `TSR1.`, a one-character change, `TS-0000-0000`; cancel the booking | 404 `invalid` without `ticket` ×4; 409 `cancelled`; QR `null` | leaks, forgery |
| tickets only work at their own event and only for its organizer | checkin | other event of the same organizer; a stranger organizer; an attendee | 409 `wrong_event` naming "Main Stage"; 404 `invalid`; 404; 403; ticket still `valid` | cross-event entry, unauthorized scanning |
| 20 simultaneous scans of one QR produce exactly one successful check-in | checkin | `Promise.all` × 20 | 1 × 200, the rest `already_used` | race double-admit |
| scanners on separate database connections cannot double-admit | checkin | `raceWorkers(4, …)` × 5 | 1 ok, 19 rejected | race across connections |
| cancelled events refuse check-in | checkin | cancel the event, scan | 409 `event_cancelled` | admitting to cancelled events |
| the dashboard adds up real bookings, check-ins, revenue and stock | organizer | 2 events, mixed bookings, 1 check-in, 1 cancelled booking | exact `totals`; upcoming rows; recent statuses; a stranger sees zeros | wrong statistics, data leak |
| the attendee list shows every ticket and booking of the event, sorted by name | organizer | same | order `adam Other` < `Zara Fan`; statuses; booking counts; per-type `issued` and `checkedIn` | wrong roster |
| responses never expose QR secrets, password hashes or other organizers' attendees | organizer | scan responses for hashes and nonces | none present; 404/403/401 for intruders | secret leaks |

**Commands** (single files from `server/`):

```powershell
cd server; node --test --test-concurrency=1 test/checkin.test.js test/organizer.test.js
```

```powershell
cd server; node --test --test-concurrency=1 --test-name-pattern="simultaneous|separate database" test/checkin.test.js
```

```powershell
npm test
```

```powershell
npm run lint; npm run build -w organizer
```

**Browser workflow:**
1. **Dashboard numbers** vs a known set of `[P5]` bookings.
2. **ScanPicker** lists only current events.
3. **Camera:** on `localhost` with the laptop webcam, or a phone over HTTPS, scan a pass shown on another screen ("Checked in"); scan it again ("Already checked in").
4. **Manual entry:** lower case with spaces.
5. **Refusals:** a cancelled booking's ticket ("Ticket cancelled"); a ticket from another of your events ("Wrong event"); a typo ("Not a valid ticket").
6. **Roster:** search and filters; inline check-in updates the counts.

**Debugging:**

| Symptom | Look at |
|---|---|
| Every QR is "Not a valid ticket" | the ticket was issued on a laptop with a different `TICKET_SECRET` |
| The camera won't start | the page isn't HTTPS or localhost (`window.isSecureContext`), or the permission was denied |
| Counts look stale | the response `stats`, then `tickets` statuses (read-only) |

---

## M. Complete task list

| Phase | Task | Files | Acceptance / proof |
|---|---|---|---|
| 1 Understand | Study guide, sections A–J | this file | explain B3 end to end |
| 2 Verify | Tests (especially the 2 concurrency tests) and the browser workflow, **including a real camera scan** | section L | all green; camera result reported |
| 3 Fix | Confirmed defects only, with tests | your files | red → green |
| 4 Improve (approved) | CSV export of the roster | `AttendeeRoster.jsx` (after Step 0); client-side from the existing response | lead approval; contains only the fields already shown |
| 4 Improve (approved) | Dashboard date range | `organizer-operations.js`, `Dashboard.jsx`, `organizer.test.js` | contract-change PR (new query params) |
| 4 Integrate | After Step 0: `AttendeeRoster` props and `services/checkin.js` imports | your new files | `checkin.test.js` and `organizer.test.js` green; roster works inside P3's page |
| 5 Test | `npm test` 3×, lint, organizer build, browser workflow | n/a | all green |
| 6 Handoff | PR + demo (section N) | n/a | lead sign-off |

---

## N. Step-by-step demonstration

**Prepare:**
- organizer `p5-org@example.test` with two events: `[P5] Demo Night` (General 5, VIP 2) and `[P5] Other Night`;
- attendee `p5-fan@example.test` books 3 tickets for Demo Night and 1 for Other Night, then cancels a separate 1-ticket booking.

| # | Do | Expect | Show |
|---|---|---|---|
| 1 | Overview | totals match: sold 4, bookings 2 confirmed, revenue, remaining | explain each number |
| 2 | Check-in → pick Demo Night → Start camera (localhost or HTTPS) | camera running | n/a |
| 3 | Scan the fan's pass on another screen | green "Checked in", counter 1/3, vibration on phones | n/a |
| 4 | Scan it again | amber "Already checked in", "First checked in" time | Network 409 |
| 5 | Type the second ticket's reference in lower case with spaces | "Checked in" | n/a |
| 6 | Type the cancelled ticket's reference | "Ticket cancelled" | n/a |
| 7 | Scan the Other Night ticket here | "Wrong event: This ticket is for "[P5] Other Night"" | n/a |
| 8 | Type `TS-0000-0000` | "Not a valid ticket", no name shown | 404 |
| 9 | Event page roster | search "fan", filter "Checked in", inline check-in of the third ticket | the counts update |
| 10 | A second organizer opens the roster URL | "Event not found" | 404 |
| 11 | `npm test` | both concurrency tests green | the terminal |

---

## O. Git, environment and handoff

```powershell
git clone https://github.com/<lead-account>/tessera.git tessera-p5; cd tessera-p5; git switch -c feature/organizer-operations-checkin team-baseline
```

```powershell
npm install; Copy-Item server\.env.example server\.env
```

1. **Fill in `server/.env`** privately: `NODE_ENV=development`, `PORT=4000`, your own `MONGODB_URI`, `MONGODB_DB=tickets-system-dev`, and **the team `TICKET_SECRET`** (otherwise teammates' QR codes show as invalid on your scanner).
2. **Run:** `npm run dev`. For the camera use http://localhost:5174/organizer/ (localhost counts as secure); a phone needs HTTPS.
3. **Test:** `npm test`.
4. **Push and PR:** commit only your files; `git push -u origin feature/organizer-operations-checkin`; open a PR into `main`.
5. **Update from `main`:** `git fetch origin; git rebase origin/main`. Resolve conflicts only in your files.

**PR handoff:** files changed, what was implemented, how to run it, tests with counts (name the concurrency tests), browser checks (say whether the camera was tested and on what device), remaining issues, API contract changes.

---

## Rules for everyone (from overview section 9)

- **Database:** only `tickets-system-dev`; never `tickets-system`; no seed/reset/drop on Atlas.
- **Data access:** `server/src/db.js` only. No Mongoose, numeric ids.
- **Secrets:** never commit `server/.env`; never share the ticket secret or connection strings.
- **Boundaries:** no edits to others' files or contracts without approval. No redesign. Tests only on the local throwaway MongoDB.
- **Test data:** prefix it with `[P5]` / `p5-`.

## Copy-paste prompt for Claude Code

```text
You are helping Person 5 on the Tessera project, working in this clone on branch
feature/organizer-operations-checkin. Tessera: React 19 + Vite + Tailwind attendee app (attendee/)
and organizer app (organizer/), Express 5 API (server/) on MongoDB Atlas through the native driver,
shared code in shared/. Everything already works; my job is to own the ORGANIZER DASHBOARD,
ATTENDEE ROSTER AND CHECK-IN end to end.

First:
1. Read docs/team-assignments/README.md, TEAM-DISTRIBUTION-OVERVIEW.md and
   05-PERSON-5-ORGANIZER-OPERATIONS.md completely (and reference/PLATFORM.md sections 6-8).
2. Run `graphify query "checkIn dashboard attendees roster QR scanner"`, then read the files in the
   handbook's study-guide order. Check whether Step 0 has happened (do
   server/src/routes/organizer-operations.js, server/src/services/checkin.js and
   organizer/src/components/AttendeeRoster.jsx exist?) and use the matching locations from section I.

Tasks:
- Phase 2 (verify): section L commands (including both concurrency tests) and the browser
  workflow, including a real camera scan on localhost or HTTPS. Report whether the camera worked.
- Phase 3 (fix): confirmed defects only, inside my files, each with a test.
- Phase 4 (approved improvements only): <<LEAD: list approved items, or write
  "verification and hardening only">>.

Hard rules (never weaken these):
- Check-in is ONE conditional update { _id, status: "valid" } -> "used" (checkedInAt,
  checkedInBy). No read-then-write. Never replace the concurrency tests with sequential ones.
- Only the owning organizer can see a roster or check in (404 otherwise). Keep every result code
  and HTTP status in section E. invalid results never include attendee data; wrong_event names the
  other event only if the same organizer owns it; never return tokenHash, tokenNonce or password
  hashes; attendee emails only to the owner.
- Verify QR codes with Person 4's existing format (TOKEN_PREFIX, tokenHash = sha256(code)) and
  references (TS-XXXX-XXXX). Do not create a second ticket or credential system.
- I only write tickets.status (valid -> used), checkedInAt and checkedInBy. Keep the dashboard and
  roster to a fixed number of queries (no per-row queries).
- Keep the three endpoints and their fields exactly; keep AttendeeRoster's props
  { event, onReport, onChanged } (Person 3's page and Person 6's dialog depend on them).
- Use server/src/db.js; no new connection, no Mongoose, no new npm packages (qr-scanner is already
  installed in the organizer app).
- Only edit my files (section I). Person 3's page outside my roster, Person 4's credential code,
  Person 6's dialog, bits.jsx, shared/src/*, App.jsx, Layout.jsx and platform files are not mine:
  write a proposal instead.
- Never print or paste server/.env, the MongoDB URI or the ticket secret. Only tickets-system-dev;
  never run seed/reset/drop on Atlas. Tests use the local throwaway MongoDB (single files from
  server/).
- Don't change the visual design; reuse shared/src/ui.jsx and bits.jsx components.

Testing: add tests to server/test/checkin.test.js or organizer.test.js for each change (s.db for
database assertions), run `npm test` three times and `npm run lint`, then the browser workflow with
"[P5]" test data.

Finish with a handoff report: files changed, what was implemented, how to run it, test results
with counts (name the concurrency tests), browser checks done (camera device used), remaining
issues, and API contract changes ("none" or details).
```
