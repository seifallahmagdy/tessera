# Person 4 handbook: booking, checkout and digital tickets

| | |
|---|---|
| **Feature** | Ticket selection, simulated checkout, the booking transaction (seat reservation, booking, one ticket per seat with its own QR credential), My tickets, booking details, the digital ticket pass and QR code, booking cancellation, and the seat release used when an organizer cancels an event |
| **Branch** | `feature/bookings-tickets` |
| **Reviewer** | Integration lead |
| **Team plan** | [TEAM-DISTRIBUTION-OVERVIEW.md](TEAM-DISTRIBUTION-OVERVIEW.md) · platform: [reference/PLATFORM.md](reference/PLATFORM.md) · data model: [reference/DATA-MODEL.md](reference/DATA-MODEL.md) |
| **Code as of** | 1 Dec 2026. Code blocks are copied from the repository with real line numbers; the repository is the source of truth. |

> **Status: your feature already works and is the most safety-critical part of Tessera.** It must **never oversell**. Verify, fix confirmed defects in your files, build only lead-approved improvements.

> **Before and after Step 0.**
> - **Today:**
>   - `normalizeReference` and `checkIn` (Person 5) still live at the bottom of your [`server/src/services/tickets.js`](../../server/src/services/tickets.js) (lines 66–143);
>   - the seat release for **event** cancellation still sits inside Person 3's `cancelEvent` ([`server/src/services/events.js`](../../server/src/services/events.js) lines 125–136).
> - **Step 0 (integration lead):** moves the check-in code to `server/src/services/checkin.js`, and moves the event-cancellation block into a new function you own, `cancelEventBookings(db, eventId, at, session)` in [`server/src/services/bookings.js`](../../server/src/services/bookings.js).

---

## A. Understanding your feature

**What it is.** Everything from "I want 2 tickets" to "here is my QR code at the door":
- choosing quantities on the event page;
- checking out (payment is simulated: no card, nothing charged);
- getting **one ticket per seat**, each with its own QR code;
- seeing your bookings and tickets, and showing a ticket at the door (even offline);
- cancelling a booking before the event, which gives the seats back.

**Why Tessera needs it.** It turns interest into admissions, and it protects the hardest rule in ticketing: **the same seat is never sold twice**, even when many people press **Pay** at the same moment.

**Who uses it.** Attendees, in the attendee app. Organizers see the results (sales, roster, check-in) through Persons 3 and 5.

**Concrete example.** "[P4] Demo Night" has General (EGP 150 × 5, 3 left) and VIP (EGP 400 × 2):
1. Sara picks 2 General + 1 VIP and checks out (EGP 700).
2. The server reserves 2 + 1 seats **in one transaction**, creates booking `BK-7Q2M9X` and three tickets `TS-…`, each with its own QR credential.
3. Sara opens the pass, saves the QR and prints it.
4. A day later she cancels: the tickets are void and the seats go back on sale, exactly once.
5. If five people race for the last General ticket, exactly one gets it; the others see "Those tickets just sold out".

**A successful experience:**
- Clear totals.
- One tap to pay; double taps and retries never create a second booking.
- A success screen.
- Passes with a big, readable QR, which flips to "Checked in" within seconds of a scan and works offline.
- Honest sold-out and closed messages.

---

## Study guide: read the code in this order

1. **[`attendee/src/components/TicketSelector.jsx`](../../attendee/src/components/TicketSelector.jsx)**: `isPremium`, `Stepper`, the per-type `max`.
   - *Checkpoint:* why can't you select an 11th ticket? (`max = min(remaining, qty + 10 − total)`.)
2. **[`attendee/src/pages/EventDetail.jsx`](../../attendee/src/pages/EventDetail.jsx)** lines 53–56 (Person 2's): how the `items` URL is built.
3. **[`attendee/src/pages/Checkout.jsx`](../../attendee/src/pages/Checkout.jsx)**: `parseItems`, `newKey`, `pay()`, the closed and failure states.
   - *Checkpoint:* what makes a double tap safe? (One idempotency key per checkout visit, sent as a header.)
4. **[`shared/src/api.js`](../../shared/src/api.js)** (lead): `post(path, body, headers)`.
5. **[`server/src/routes/bookings.js`](../../server/src/routes/bookings.js)**: attendee-only guard, `listBookings`, `oneBooking`, the five routes.
6. **[`server/src/services/bookings.js`](../../server/src/services/bookings.js)**: `parseItems`, `createBooking`, `cancelBooking`.
   - *Checkpoint:* which single operation makes overselling impossible? (The conditional `updateOne` with `$expr: sold + quantity <= quantity` and `$inc`.)
7. **[`server/src/services/tickets.js`](../../server/src/services/tickets.js)** lines 1–64: `TOKEN_PREFIX`, `ticketSecret`, `tokenFor`, `newCredential`, references.
8. **[`server/src/db.js`](../../server/src/db.js)** (lead): `tx` (transactions, retries) and `nextId`.
9. **[`server/src/schema.js`](../../server/src/schema.js)** (lead): the `booking` and `tickets` validators; the `sold <= quantity` rule; the unique and partial indexes.
10. **[`attendee/src/pages/Booking.jsx`](../../attendee/src/pages/Booking.jsx)**, **[`attendee/src/pages/Tickets.jsx`](../../attendee/src/pages/Tickets.jsx)**, **[`attendee/src/pages/TicketPass.jsx`](../../attendee/src/pages/TicketPass.jsx)**, **[`attendee/src/components/QrCode.jsx`](../../attendee/src/components/QrCode.jsx)**, **[`attendee/src/components/BookingBits.jsx`](../../attendee/src/components/BookingBits.jsx)**: the display side.
11. **[`server/test/bookings.test.js`](../../server/test/bookings.test.js)** and **[`server/test/race-worker.js`](../../server/test/race-worker.js)** (lead): the proof, including two race tests.

---

## B. Complete user journeys

### B1. Choose tickets → checkout → booking → tickets

| # | Layer | What happens | Code |
|---|---|---|---|
| 1 | UI | The attendee taps + on a type | `TicketSelector` `Stepper` → `onChange({ ...quantities, [t.id]: n })` (state lives in P2's `EventDetail`) |
| 2 | UI | **Continue** | P2's `checkout()` → `/events/:id/checkout?items=31x2,32x1` |
| 3 | UI | Checkout loads the event | `useAsync(GET /api/events/:id)` (P2's endpoint) → `parseItems(params.get('items'))` → `lines` (unknown type ids dropped), `total`, `count`, `closed` |
| 4 | UI | **Pay EGP 700** | `pay()` → `api.post('/bookings', { eventId, items }, { 'idempotency-key': idempotencyKey })` |
| 5 | Route | `POST /api/bookings` | `requireRole('attendee')` (router guard) → `integer(eventId)` → `parseItems(items)` → `text(Idempotency-Key ≤100)` → `createBooking(db, req.user.id, …)` |
| 6 | Service | Transaction | replay check → event published and future → `events.bookingSeq` += 1 → per type a conditional `$inc` on `sold` → ids from `nextId` → references → insert the booking → insert the tickets with credentials |
| 7 | MongoDB | Commit | `ticket_types.sold` +3; one `booking` document; three `tickets` documents (`status: "valid"`) |
| 8 | Response | `201 { booking }` | built by `oneBooking` (booking + event fields + tickets) |
| 9 | UI | Success | `navigate('/bookings/<id>?new=1', { replace: true })` → `Booking` shows "You're going!" and **View tickets** |

```mermaid
sequenceDiagram
  actor A as Attendee
  participant CO as Checkout.jsx
  participant RB as routes/bookings.js
  participant SB as createBooking (services/bookings.js)
  participant TK as services/tickets.js
  participant M as MongoDB (transaction)
  A->>CO: Pay
  CO->>RB: POST /api/bookings {eventId, items} + Idempotency-Key
  RB->>RB: requireRole('attendee') · integer · parseItems · text(key)
  RB->>SB: createBooking(db, userId, eventId, items, key)
  SB->>M: startTransaction (tx)
  SB->>M: booking.findOne({userId, idempotencyKey}) → replay? return {id, replayed:true}
  SB->>M: events.findOne → 404 / 409 cancelled / 409 started
  SB->>M: events.updateOne $inc bookingSeq (conflicts with a concurrent cancel)
  loop each ticket type
    SB->>M: ticket_types.updateOne({_id, $expr: sold+qty<=quantity}, $inc sold)
    alt modifiedCount ≠ 1
      SB-->>RB: 409 insufficient_inventory (transaction aborted, nothing kept)
    end
  end
  SB->>M: counters (nextId booking, tickets ×n) — outside the transaction
  SB->>TK: newBookingReference, newTicketReferences, newCredential ×n
  SB->>M: booking.insertOne · tickets.insertMany
  SB->>M: commit (retried automatically on write conflicts)
  SB-->>RB: {id, replayed:false}
  RB-->>CO: 201 {booking}
  CO->>A: /bookings/:id?new=1 "You're going!"
```

### B2. Open a ticket pass (QR)

1. `TicketPass` → `loadTicket(id)` → `GET /api/tickets/:id`.
   - **Server:** attendee guard, then `tickets.findOne({ _id, userId: req.user.id })` (404 otherwise).
   - The server loads the type, attendee, booking, event, organizer and sibling ticket ids, and computes `qr = tokenFor(tokenNonce)` (or `null` when cancelled).
   - The response has `Cache-Control: no-store`.
2. React saves an offline copy (`localStorage["tessera.ticket.<id>"]`) whenever the ticket has a QR, and removes it otherwise.
3. If the network is down, the last copy is shown, with the "You're offline" notice.
4. While the ticket is `valid` and the tab is visible, it **polls every 8 seconds**, so the pass flips to "Checked in at 7:31 PM" right after Person 5's scan.
5. It asks the browser to keep the screen awake.
6. "Ticket 1 of 3" arrows move between siblings; **Save QR** downloads a 1024-pixel PNG; **Print** prints the pass.

### B3. My tickets and booking details

- **`Tickets`:** `GET /api/bookings`, split into "Upcoming" (`isUpcoming`: confirmed and starting less than 6 hours ago or later) and "Past & cancelled" (newest first). Each `BookingCard` has **Show ticket(s)** and **Details**.
- **`Booking`:** `GET /api/bookings/:id`. It shows a success header (`?new=1`) or a reference and status; the event-cancelled alert with the organizer's reason; the ticket list with statuses; booked/total/cancelled dates; and **Cancel booking** when cancellable.

### B4. Cancel a booking

```mermaid
sequenceDiagram
  actor A as Attendee
  participant BK as Booking.jsx
  participant RB as routes/bookings.js
  participant CB as cancelBooking
  participant M as MongoDB (transaction)
  A->>BK: Cancel booking → "Yes, cancel booking"
  BK->>RB: POST /api/bookings/:id/cancel
  RB->>CB: cancelBooking(db, userId, id)
  CB->>M: booking.findOne({_id, userId}) → 404 not yours
  CB->>CB: 409 already cancelled · 409 event started · 409 a ticket is used
  CB->>M: booking.updateOne({_id, status:'confirmed'} → 'cancelled') — the "exactly once" gate
  CB->>M: aggregate valid tickets per type → tickets.updateMany valid→cancelled → ticket_types $inc sold −n
  RB-->>BK: 200 {booking} (re-read)
  BK->>A: setData(updated) · toast "Booking cancelled. Your seats have been released."
```

Three simultaneous cancels give one 200 and two 409s, and the seats are restored once (proved by a test).

### B5. Event cancelled by the organizer

Person 3's `cancelEvent` runs, in the same transaction (today inline, after Step 0 by calling your `cancelEventBookings`):
- confirmed bookings → `event_cancelled`;
- valid tickets → `cancelled`;
- `sold` decremented per type.

The attendee then sees "The organizer cancelled this event" with the reason; passes show "Event cancelled · ticket void" and no QR.

### Trace one real operation: one purchase, from button to MongoDB to the pass

1. `Checkout.jsx` line 119: `<Button … onClick={pay}>` (label "Pay EGP 700", line 120).
2. `pay()` (lines 42–52) → line 46 `api.post('/bookings', { eventId, items }, { 'idempotency-key': idempotencyKey })`. The key was created once in line 28 with `newKey()` (line 19).
3. `routes/bookings.js` line 11 (attendee guard), then the handler at lines 58–65.
4. `services/bookings.js` `createBooking` (lines 22–116):
   - line 40 bumps `bookingSeq`;
   - lines 51–55 do the conditional reservation;
   - lines 68–69 call `nextId`;
   - line 71 inserts the booking;
   - line 86 inserts the tickets, each with `newCredential()` from `services/tickets.js` lines 29–32.
5. `tx()` commits (`db.js` lines 56–67).
6. The route calls `oneBooking` → `listBookings` (lines 14–55) → `201`.
7. `navigate('/bookings/<id>?new=1')` → `Booking.jsx` → **View tickets** → `TicketPass.jsx` `loadTicket` → `GET /api/tickets/:id` (`routes/bookings.js` lines 77–112) → `qr: tokenFor(t.tokenNonce)` → `<QrCode value={ticket.qr} />`.
8. In MongoDB, the ticket document holds `tokenNonce` and `tokenHash = sha256(tokenFor(nonce))`, **never the QR text itself**.

---

## C. Front-end code walkthrough

### Component hierarchy

```mermaid
flowchart TD
  ED["EventDetail (P2)"] --> TS["TicketSelector (P4)"] --> STP["Stepper (inside TicketSelector.jsx)"]
  ED -. "navigate ?items=" .-> CO["Checkout (P4) /events/:id/checkout — RequireAuth"]
  CO -. "navigate ?new=1" .-> BK["Booking (P4) /bookings/:id — RequireAuth"]
  BK --> BS["BookingStatus / TicketStatus (BookingBits.jsx, P4)"]
  BK --> CD["ConfirmDialog (lead UI kit)"]
  TL["Tickets (P4) /tickets — RequireAuth"] --> BC["BookingCard (inside Tickets.jsx)"] --> BS
  TP["TicketPass (P4) /tickets/:id — RequireAuth"] --> QR["QrCode + downloadQr (QrCode.jsx, P4)"]
  TP --> DT["Detail (inside TicketPass.jsx)"]
  DIS["Discover (P2) NextTicket"] -. "GET /api/bookings" .-> TL
```

### `attendee/src/components/TicketSelector.jsx`

<!-- excerpt: attendee/src/components/TicketSelector.jsx 1-55 -->
[`attendee/src/components/TicketSelector.jsx`](../../attendee/src/components/TicketSelector.jsx#L1-L55), lines 1–55

```jsx
import { Crown, Minus, Plus } from 'lucide-react';
import { MAX_TICKETS_PER_BOOKING } from '@tessera/shared/constants.js';
import { money } from '@tessera/shared/format.js';
import { cx } from '@tessera/shared/ui.jsx';

export const isPremium = (name) => /vip|premium|box|front row|backstage|deck/i.test(name);

function Stepper({ label, value, max, onChange }) {
  const btn = 'grid size-11 place-items-center rounded-xl border border-line bg-raised text-ink transition-colors hover:border-muted/50 disabled:opacity-35 disabled:hover:border-line';
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={`${label} quantity`}>
      <button type="button" className={btn} onClick={() => onChange(value - 1)} disabled={value === 0} aria-label={`Remove one ${label} ticket`}>
        <Minus className="size-4" />
      </button>
      <output className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite" aria-label={`${value} ${label} selected`}>
        {value}
      </output>
      <button type="button" className={btn} onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`Add one ${label} ticket`}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

// Purely a selection UI: the server re-validates quantities and prices when the booking is made.
export default function TicketSelector({ types, quantities, onChange, disabled }) {
  const total = Object.values(quantities).reduce((a, b) => a + b, 0);
  return (
    <ul className="space-y-2.5">
      {types.map((t) => {
        const qty = quantities[t.id] ?? 0;
        const soldOut = t.remaining === 0;
        const max = Math.min(t.remaining, qty + MAX_TICKETS_PER_BOOKING - total);
        return (
          <li key={t.id} className={cx('flex items-center gap-3 rounded-2xl border p-3.5 transition-colors', qty > 0 ? 'border-primary/60 bg-primary/8' : 'border-line bg-raised/40', soldOut && 'opacity-60')}>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-semibold">
                {isPremium(t.name) && <Crown className="size-4 shrink-0 text-gold" aria-hidden="true" />}
                <span className="truncate">{t.name}</span>
              </p>
              <p className="mt-0.5 text-sm">
                <span className="font-semibold text-ink">{money(t.priceCents)}</span>
                <span className={cx('ml-2', soldOut ? 'text-danger' : t.remaining <= 10 ? 'text-warning' : 'text-muted')}>
                  {soldOut ? 'Sold out' : t.remaining <= 10 ? `${t.remaining} left` : 'Available'}
                </span>
              </p>
            </div>
            {!disabled && !soldOut && <Stepper label={t.name} value={qty} max={max} onChange={(n) => onChange({ ...quantities, [t.id]: Math.max(0, n) })} />}
          </li>
        );
      })}
      {total >= MAX_TICKETS_PER_BOOKING && <li className="px-1 text-sm text-muted">You can book up to {MAX_TICKETS_PER_BOOKING} tickets per order.</li>}
    </ul>
  );
}
```

- **`isPremium(name)`:** names matching VIP, premium, box, front row, backstage or deck get a crown and gold styling. `TicketPass` reuses it.
- **Props:** `types` (from P2's event detail: `id`, `name`, `priceCents`, `remaining`), `quantities` (`{ typeId: n }`), `onChange`, `disabled`.
- **Limits:** each stepper allows at most `min(remaining, qty + 10 − total)`, so a whole order never exceeds `MAX_TICKETS_PER_BOOKING` (10).
- **Labels:** "Sold out", "N left" (10 or fewer), or "Available".
- **It doesn't call the API.** The server re-checks everything.

### `attendee/src/pages/Checkout.jsx`

<!-- excerpt: attendee/src/pages/Checkout.jsx 10-60 -->
[`attendee/src/pages/Checkout.jsx`](../../attendee/src/pages/Checkout.jsx#L10-L60), lines 10–60

```jsx
// "12x2,13x1" -> [{ ticketTypeId: 12, quantity: 2 }, ...]
const parseItems = (raw) =>
  (raw ?? '')
    .split(',')
    .map((part) => part.split('x').map(Number))
    .filter(([id, qty]) => Number.isInteger(id) && Number.isInteger(qty) && qty > 0)
    .map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }));

// crypto.randomUUID needs a secure context; phones on a LAN address over http are not one.
const newKey = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export default function Checkout() {
  useDocumentTitle('Checkout · Tessera');
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  // One key per checkout visit: a double tap or a retry after a timeout can never create two bookings.
  const [idempotencyKey] = useState(newKey);
  const { data: event, error, loading, reload } = useAsync(() => api.get(`/events/${id}`).then((r) => r.event), [id]);
  const [paying, setPaying] = useState(false);
  const [failure, setFailure] = useState(null);

  if (loading && !event) return <PageSpinner />;
  if (error && !event) return <ErrorState error={error} onRetry={reload} />;

  const items = parseItems(params.get('items'));
  const lines = items.map((i) => ({ ...i, type: event.ticketTypes.find((t) => t.id === i.ticketTypeId) })).filter((l) => l.type);
  const total = lines.reduce((sum, l) => sum + l.type.priceCents * l.quantity, 0);
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const closed = event.status !== 'published' || new Date(event.startsAt) <= new Date();

  async function pay() {
    setPaying(true);
    setFailure(null);
    try {
      const { booking } = await api.post('/bookings', { eventId: event.id, items: lines.map(({ ticketTypeId, quantity }) => ({ ticketTypeId, quantity })) }, { 'idempotency-key': idempotencyKey });
      navigate(`/bookings/${booking.id}?new=1`, { replace: true });
    } catch (err) {
      setFailure(err);
      setPaying(false);
    }
  }

  if (!lines.length) {
    return (
      <EmptyState icon={TicketX} title="No tickets selected" action={<Button as={Link} to={`/events/${id}`}>Choose tickets</Button>} className="px-4 pt-16">
        Pick at least one ticket on the event page to check out.
      </EmptyState>
    );
  }
```

| Item | Detail |
|---|---|
| Route | `/events/:id/checkout?items=…` inside `RequireAuth` (sign-in required) |
| Helpers | `parseItems` (`"12x2,13x1"` → `[{ ticketTypeId: 12, quantity: 2 }, …]`, drops bad parts); `newKey` (UUID, or random hex when `crypto.randomUUID` is unavailable on plain-HTTP LAN addresses) |
| State | `idempotencyKey` (fixed for this visit), `paying`, `failure` |
| Data | `GET /api/events/:id` (P2) for names, prices and status |
| Derived | `lines` (only types that exist), `total` (a preview; the server recalculates), `count`, `closed` (cancelled or started) |
| Empty | no valid lines → "No tickets selected" + "Choose tickets" |

<!-- excerpt: attendee/src/pages/Checkout.jsx 93-125 -->
[`attendee/src/pages/Checkout.jsx`](../../attendee/src/pages/Checkout.jsx#L93-L125), lines 93–125

```jsx
        <Card className="p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted">Tickets will be issued to</h2>
          <p className="mt-2 font-semibold">{user.name}</p>
          <p className="text-sm text-muted">{user.email}</p>
          <p className="mt-2 text-sm text-muted">You'll get {plural(count, 'separate ticket')}, each with its own QR code.</p>
        </Card>

        <Card className="p-4">
          <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-5 text-success" aria-hidden="true" /> Simulated payment</h2>
          <p className="mt-1.5 text-[15px] text-muted">
            Tessera is a demo, so no card details are collected and nothing is charged. Confirming reserves your seats and issues real, scannable tickets.
          </p>
        </Card>

        {closed && <Alert title="Booking is closed">This event is no longer taking bookings.</Alert>}
        {failure && (
          <Alert
            title={failure.body?.code === 'insufficient_inventory' ? 'Those tickets just sold out' : "We couldn't complete your booking"}
            action={failure.body?.code === 'insufficient_inventory' && <Button as={Link} to={`/events/${id}`} size="sm" variant="secondary">Change tickets</Button>}
          >
            {failure.message.replace(/\.$/, '')}. You have not been charged.
          </Alert>
        )}
      </div>

      <div className="sticky bottom-0 -mx-4 mt-6 border-t border-line bg-bg/90 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <Button size="lg" className="w-full" icon={LockKeyhole} loading={paying} disabled={closed} onClick={pay}>
          {paying ? 'Confirming…' : total === 0 ? 'Confirm free booking' : `Pay ${money(total)}`}
        </Button>
      </div>
    </div>
  );
}
```

- **Simulated payment card:** no card data is ever collected.
- **Closed:** "Booking is closed" and the button disabled.
- **Failure:**
  - for `insufficient_inventory`: "Those tickets just sold out" + "Change tickets";
  - otherwise: "We couldn't complete your booking", with the server's message;
  - always "You have not been charged".
- **Button label:** "Confirm free booking" for EGP 0, otherwise "Pay EGP …".

### `attendee/src/pages/Booking.jsx`

<!-- excerpt: attendee/src/pages/Booking.jsx 10-59 -->
[`attendee/src/pages/Booking.jsx`](../../attendee/src/pages/Booking.jsx#L10-L59), lines 10–59

```jsx
export default function Booking() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const toast = useToast();
  const { data: booking, error, loading, reload, setData } = useAsync(() => api.get(`/bookings/${id}`).then((r) => r.booking), [id]);
  const [confirming, setConfirming] = useState(false);
  useDocumentTitle(booking ? `Booking ${booking.reference} · Tessera` : 'Booking · Tessera');

  if (loading && !booking) return <PageSpinner />;
  if (error && !booking) return <ErrorState error={error} onRetry={error.status === 404 ? undefined : reload} title={error.status === 404 ? 'Booking not found' : undefined} />;

  const isNew = params.get('new') === '1' && booking.status === 'confirmed';
  const started = new Date(booking.startsAt) <= new Date();
  const cancellable = booking.status === 'confirmed' && !started && booking.tickets.every((t) => t.status !== 'used');
  const firstValid = booking.tickets.find((t) => t.status === 'valid');

  return (
    <div className="mx-auto max-w-2xl">
      {isNew ? (
        <div className="mb-6 flex flex-col items-center pt-2 text-center">
          <div className="grid size-16 animate-pop place-items-center rounded-full bg-success text-bg shadow-[0_0_0_10px_var(--t-success-soft)]">
            <Check className="size-8" strokeWidth={3} aria-hidden="true" />
          </div>
          <h1 className="mt-5 text-3xl font-bold">You're going!</h1>
          <p className="mt-2 max-w-sm text-[15px] text-muted">
            Booking <span className="font-mono text-ink">{booking.reference}</span> is confirmed. {plural(booking.tickets.length, 'ticket is', 'tickets are')} ready below and in My tickets.
          </p>
          {firstValid && (
            <Button as={Link} to={`/tickets/${firstValid.id}`} size="lg" icon={QrCode} className="mt-5 w-full max-w-xs">
              View {booking.tickets.length > 1 ? 'tickets' : 'ticket'}
            </Button>
          )}
        </div>
      ) : (
        <>
          <Link to="/tickets" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden="true" /> My tickets
          </Link>
          <div className="mb-5 mt-3 flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold">Booking <span className="font-mono text-2xl">{booking.reference}</span></h1>
            <BookingStatus status={booking.status} />
          </div>
        </>
      )}

      {booking.status === 'event_cancelled' && (
        <Alert className="mb-4" title="The organizer cancelled this event">
          {booking.cancelReason} Your tickets no longer work and you will not be charged.
        </Alert>
      )}
```

<!-- excerpt: attendee/src/pages/Booking.jsx 96-122 -->
[`attendee/src/pages/Booking.jsx`](../../attendee/src/pages/Booking.jsx#L96-L122), lines 96–122

```jsx
      {cancellable && (
        <div className="mt-8 border-t border-line pt-6">
          <h2 className="font-semibold">Can't make it?</h2>
          <p className="mt-1 text-[15px] text-muted">Cancel the whole booking to release your seats for someone else.</p>
          <Button variant="danger-soft" className="mt-3" onClick={() => setConfirming(true)}>Cancel booking</Button>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Cancel this booking?"
        confirmLabel="Yes, cancel booking"
        onConfirm={async () => {
          const { booking: updated } = await api.post(`/bookings/${booking.id}/cancel`);
          setData(updated);
          toast('Booking cancelled. Your seats have been released.');
        }}
      >
        <p>
          All {plural(booking.tickets.length, 'ticket')} in booking <span className="font-mono text-ink">{booking.reference}</span> will stop working immediately and the seats go back on sale.
        </p>
        <p>This can't be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
```

- **`cancellable`:** confirmed, not started, and no ticket `used`. The server checks the same three things.
- **After cancelling:** `setData(updated)` swaps in the server's new booking, so the statuses update without a reload.
- **404:** "Booking not found" (also what another attendee's booking id returns).

### `attendee/src/pages/Tickets.jsx`

<!-- excerpt: attendee/src/pages/Tickets.jsx 10-51 -->
[`attendee/src/pages/Tickets.jsx`](../../attendee/src/pages/Tickets.jsx#L10-L51), lines 10–51

```jsx
function BookingCard({ booking }) {
  const upcoming = isUpcoming(booking);
  const valid = booking.tickets.filter((t) => t.status === 'valid');
  const first = valid[0] ?? booking.tickets[0];
  const when = relativeDay(booking.startsAt);
  return (
    <Card className={cx('animate-rise overflow-hidden', !upcoming && 'opacity-80')}>
      <div className="flex gap-3 p-3 sm:gap-4 sm:p-4">
        <EventImage src={booking.imageUrl} category={booking.category} className="size-20 shrink-0 rounded-xl sm:size-24" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 font-semibold leading-snug">{booking.eventTitle}</h3>
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
            <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
            {when ? <span className="font-semibold text-accent">{when}</span> : formatDate(booking.startsAt)} · {formatTime(booking.startsAt)}
          </p>
          <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{booking.venue}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <BookingStatus status={booking.status} />
            <span className="text-xs text-muted">{plural(booking.tickets.length, 'ticket')}</span>
          </div>
        </div>
      </div>
      <div className="flex gap-2 border-t border-line p-3">
        {upcoming && valid.length > 0 ? (
          <Button as={Link} to={`/tickets/${first.id}`} icon={QrCode} className="flex-1">
            {valid.length > 1 ? `Show ${valid.length} tickets` : 'Show ticket'}
          </Button>
        ) : (
          first && <Button as={Link} to={`/tickets/${first.id}`} variant="secondary" className="flex-1">View tickets</Button>
        )}
        <Button as={Link} to={`/bookings/${booking.id}`} variant="secondary" className={cx(upcoming && valid.length ? 'flex-none' : 'flex-1')}>Details</Button>
      </div>
    </Card>
  );
}

export default function Tickets() {
```

<!-- excerpt: attendee/src/pages/Tickets.jsx 51-95 -->
[`attendee/src/pages/Tickets.jsx`](../../attendee/src/pages/Tickets.jsx#L51-L95), lines 51–95

```jsx
export default function Tickets() {
  useDocumentTitle('My tickets · Tessera');
  const [tab, setTab] = useState('upcoming');
  const { data, error, loading, reload } = useAsync(() => api.get('/bookings').then((r) => r.bookings), []);
  const upcoming = (data ?? []).filter(isUpcoming);
  const past = (data ?? []).filter((b) => !isUpcoming(b)).reverse();
  const list = tab === 'upcoming' ? upcoming : past;

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-3xl font-bold">My tickets</h1>
      <div role="tablist" aria-label="Bookings" className="mt-5 inline-flex rounded-xl border border-line bg-surface p-1">
        {[
          ['upcoming', 'Upcoming', upcoming.length],
          ['past', 'Past & cancelled', past.length],
        ].map(([id, label, n]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cx('h-10 rounded-lg px-4 text-sm font-semibold transition-colors', tab === id ? 'bg-raised text-ink shadow-card' : 'text-muted hover:text-ink')}
          >
            {label} {data && <span className="ml-1 text-muted">{n}</span>}
          </button>
        ))}
      </div>

      <div className="mt-5 space-y-3" role="tabpanel">
        {loading && !data ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-40 rounded-card" />)
        ) : error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : list.length === 0 ? (
          <EmptyState icon={Ticket} title={tab === 'upcoming' ? 'No upcoming tickets' : 'Nothing here yet'} action={tab === 'upcoming' && <Button as={Link} to="/">Browse events</Button>}>
            {tab === 'upcoming' ? "When you book an event, your tickets will be right here, ready for the door." : 'Past and cancelled bookings will appear here.'}
          </EmptyState>
        ) : (
          list.map((b) => <BookingCard key={b.id} booking={b} />)
        )}
      </div>
    </div>
  );
}
```

### `attendee/src/components/BookingBits.jsx`

<!-- excerpt: attendee/src/components/BookingBits.jsx 1-27 -->
[`attendee/src/components/BookingBits.jsx`](../../attendee/src/components/BookingBits.jsx#L1-L27), lines 1–27

```jsx
import { Ban, CircleCheck, ScanLine } from 'lucide-react';
import { Badge } from '@tessera/shared/ui.jsx';

export const TICKET_STATUS = {
  valid: { tone: 'success', label: 'Valid', icon: CircleCheck },
  used: { tone: 'primary', label: 'Checked in', icon: ScanLine },
  cancelled: { tone: 'danger', label: 'Cancelled', icon: Ban },
};

export const BOOKING_STATUS = {
  confirmed: { tone: 'success', label: 'Confirmed' },
  cancelled: { tone: 'neutral', label: 'Cancelled by you' },
  event_cancelled: { tone: 'danger', label: 'Event cancelled' },
};

export const TicketStatus = ({ status }) => {
  const s = TICKET_STATUS[status];
  return <Badge tone={s.tone} icon={s.icon}>{s.label}</Badge>;
};

export const BookingStatus = ({ status }) => {
  const s = BOOKING_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
};

// Events stay "upcoming" for a few hours after they start, so tickets remain easy to reach at the door.
export const isUpcoming = (booking) => booking.status === 'confirmed' && new Date(booking.startsAt) > new Date(Date.now() - 6 * 3600e3);
```

The status → badge maps are the attendee's wording for the `tickets.status` and `booking.status` values in the contract. `isUpcoming` keeps a booking "upcoming" for 6 hours after the start, so the ticket is easy to reach at the door. Person 2's `NextTicket` uses the same 6-hour rule, written separately.

### `attendee/src/pages/TicketPass.jsx`

<!-- excerpt: attendee/src/pages/TicketPass.jsx 16-44 -->
[`attendee/src/pages/TicketPass.jsx`](../../attendee/src/pages/TicketPass.jsx#L16-L44), lines 16–44

```jsx
const cacheKey = (id) => `${TICKET_CACHE}${id}`;
function cache(id, ticket) {
  try {
    if (ticket?.qr) localStorage.setItem(cacheKey(id), JSON.stringify(ticket));
    else localStorage.removeItem(cacheKey(id));
  } catch {
    // Storage unavailable: the ticket just won't be available offline.
  }
}
function cached(id) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(id)));
  } catch {
    return null;
  }
}

// Online: always the server's answer. Offline (network error only): the last copy seen on this device.
async function loadTicket(id) {
  try {
    const { ticket } = await api.get(`/tickets/${id}`);
    cache(id, ticket);
    return { ticket, offline: false };
  } catch (err) {
    const copy = err.status === 0 && cached(id);
    if (copy) return { ticket: copy, offline: true };
    throw err;
  }
}
```

- **`cache` / `cached`:** an offline copy per ticket, saved only while there is a QR.
- **`loadTicket`:** "online wins". It falls back to the copy **only on a network error** (status 0), never on 401 or 404.

<!-- excerpt: attendee/src/pages/TicketPass.jsx 55-91 -->
[`attendee/src/pages/TicketPass.jsx`](../../attendee/src/pages/TicketPass.jsx#L55-L91), lines 55–91

```jsx
export default function TicketPass() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => loadTicket(id), [id]);
  const ticket = data?.ticket;
  useDocumentTitle(ticket ? `Ticket ${ticket.reference} · Tessera` : 'Ticket · Tessera');

  // While a valid ticket is on screen, check its status every few seconds so the pass
  // flips to "Checked in" as soon as the organizer scans it.
  useEffect(() => {
    if (ticket?.status !== 'valid' || data?.offline) return;
    const timer = setInterval(() => document.visibilityState === 'visible' && reload(), 8000);
    return () => clearInterval(timer);
  }, [ticket?.status, data?.offline, reload]);

  // Keep the screen awake at the door (supported browsers only; silently ignored elsewhere).
  useEffect(() => {
    if (ticket?.status !== 'valid') return;
    let lock;
    let done = false;
    navigator.wakeLock?.request('screen').then((l) => (done ? l.release() : (lock = l))).catch(() => {});
    return () => {
      done = true;
      lock?.release().catch(() => {});
    };
  }, [ticket?.status]);

  if (loading && !data) return <PageSpinner />;
  if (error && !data) {
    return <ErrorState error={error} onRetry={error.status === 404 ? undefined : reload} title={error.status === 404 ? 'Ticket not found' : "We couldn't load this ticket"} />;
  }

  const premium = isPremium(ticket.ticketType);
  const position = ticket.siblings.indexOf(ticket.id);
  const prev = ticket.siblings[position - 1];
  const next = ticket.siblings[position + 1];
```

- **Polling:** reloads every 8 s while `valid`, online and visible.
- **Wake lock:** asked for while `valid`; released on leave.
- **Siblings:** `ticket.siblings` (the booking's ticket ids, in order) drives "Ticket 1 of N".

<!-- excerpt: attendee/src/pages/TicketPass.jsx 145-189 -->
[`attendee/src/pages/TicketPass.jsx`](../../attendee/src/pages/TicketPass.jsx#L145-L189), lines 145–189

```jsx
        <div className="px-5 pb-5">
          <p className={cx('mb-3 flex items-center justify-center gap-2 text-sm font-semibold', { valid: 'text-success', used: 'text-primary-ink', cancelled: 'text-danger' }[ticket.status])} role="status">
            {ticket.status === 'valid' && (
              <>
                <span className="relative flex size-2.5"><span className="absolute inset-0 animate-ping rounded-full bg-success opacity-60" /><span className="relative size-2.5 rounded-full bg-success" /></span>
                Valid · show this code at the entrance
              </>
            )}
            {ticket.status === 'used' && (
              <>
                <ScanLine className="size-4" aria-hidden="true" /> Checked in at {formatTime(ticket.checkedInAt)}
              </>
            )}
            {ticket.status === 'cancelled' && (
              <>
                <Ban className="size-4" aria-hidden="true" /> {ticket.eventStatus === 'cancelled' ? 'Event cancelled · ticket void' : 'Cancelled · this ticket is void'}
              </>
            )}
          </p>

          {ticket.qr ? (
            <div className="print-qr relative mx-auto w-full max-w-[300px]">
              <div className={cx('rounded-2xl bg-white p-2.5 transition-opacity', ticket.status === 'used' && 'opacity-25')}>
                <QrCode value={ticket.qr} label={`QR code for ticket ${ticket.reference}`} />
              </div>
              {ticket.status === 'used' && (
                <div className="absolute inset-0 grid place-items-center">
                  <span className="-rotate-12 rounded-xl border-4 border-primary bg-surface/90 px-4 py-2 font-display text-2xl font-extrabold uppercase tracking-wider text-primary-ink">Checked in</span>
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto grid aspect-square w-full max-w-[300px] place-items-center rounded-2xl border-2 border-dashed border-line text-center text-muted">
              <div className="px-6">
                <Ban className="mx-auto size-10" aria-hidden="true" />
                <p className="mt-2 text-sm">No QR code: this ticket can't be used for entry.</p>
              </div>
            </div>
          )}

          <p className="mt-4 text-center">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Ticket reference</span>
            <span className="mt-1 block select-all font-mono text-[22px] font-medium tracking-[0.12em]">{ticket.reference}</span>
          </p>
        </div>
```

The status line and QR area:
- **valid:** pulsing "Valid · show this code at the entrance";
- **used:** "Checked in at …", with the QR faded and a "Checked in" stamp;
- **cancelled:** no QR and "this ticket is void" (with the event-cancelled wording when relevant).

### `attendee/src/components/QrCode.jsx`

<!-- excerpt: attendee/src/components/QrCode.jsx 1-27 -->
[`attendee/src/components/QrCode.jsx`](../../attendee/src/components/QrCode.jsx#L1-L27), lines 1–27

```jsx
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { cx } from '@tessera/shared/ui.jsx';

// Pure black on white, error-correction M and the standard 4-module quiet zone: the
// combination phone cameras and laser scanners read most reliably. SVG keeps it sharp at any size.
const OPTIONS = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } };

export default function QrCode({ value, label, className }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toString(value, { ...OPTIONS, type: 'svg' }).then((s) => alive && setSvg(s));
    return () => {
      alive = false;
    };
  }, [value]);
  return <div role="img" aria-label={label} className={cx('aspect-square bg-white [&>svg]:block [&>svg]:size-full', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export async function downloadQr(value, filename) {
  const url = await QRCode.toDataURL(value, { ...OPTIONS, width: 1024 });
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}
```

- **QR settings:** black on white, error correction M, a 4-module quiet zone, rendered as SVG with the `qrcode` package.
- **`downloadQr`:** makes a 1024-pixel PNG for Save QR.
- **What the QR contains:** exactly the `qr` string from the API (`TSR1.` + 43 base64url characters), with no personal data in it.

---

## D. Back-end code walkthrough

### `server/src/routes/bookings.js`

<!-- excerpt: server/src/routes/bookings.js 1-56 -->
[`server/src/routes/bookings.js`](../../server/src/routes/bookings.js#L1-L56), lines 1–56

```js
import { Router } from 'express';
import { requireRole } from '../auth.js';
import { fail, idParam, integer, text } from '../http.js';
import { cancelBooking, createBooking, parseItems } from '../services/bookings.js';
import { tokenFor } from '../services/tickets.js';

const byId = (rows) => new Map(rows.map((r) => [r._id, r]));

export default function bookingRoutes(db) {
  const r = Router();
  r.use(['/bookings', '/tickets'], requireRole('attendee'));

  // Every query is scoped to the signed-in attendee, so other people's bookings are simply "not found".
  async function listBookings(userId, bookingId = null) {
    const rows = await db.collection('booking').find(bookingId == null ? { userId } : { userId, _id: bookingId }).toArray();
    if (!rows.length) return [];
    const [events, tickets] = await Promise.all([
      db.collection('events').find({ _id: { $in: [...new Set(rows.map((b) => b.eventId))] } }).toArray().then(byId),
      db.collection('tickets').find(bookingId == null ? { userId } : { userId, bookingId }).sort({ _id: 1 }).toArray(),
    ]);
    const typeNames = byId(
      await db.collection('ticket_types').find({ _id: { $in: [...new Set(tickets.map((t) => t.ticketTypeId))] } }, { projection: { name: 1 } }).toArray(),
    );
    rows.sort((a, b) => events.get(a.eventId).startsAt - events.get(b.eventId).startsAt || a._id - b._id);
    return rows.map((b) => {
      const e = events.get(b.eventId);
      return {
        id: b._id,
        reference: b.reference,
        status: b.status,
        totalCents: b.totalCents,
        createdAt: b.createdAt,
        cancelledAt: b.cancelledAt ?? null,
        eventId: e._id,
        eventTitle: e.title,
        startsAt: e.startsAt,
        venue: e.venue,
        imageUrl: e.imageUrl ?? null,
        category: e.category,
        eventStatus: e.status,
        cancelReason: e.cancelReason ?? null,
        tickets: tickets
          .filter((t) => t.bookingId === b._id)
          .map((t) => ({
            id: t._id,
            bookingId: t.bookingId,
            reference: t.reference,
            status: t.status,
            checkedInAt: t.checkedInAt ?? null,
            priceCents: t.priceCents,
            ticketType: typeNames.get(t.ticketTypeId)?.name,
          })),
      };
    });
  }
  const oneBooking = async (userId, id) => (await listBookings(userId, id))[0] ?? fail(404, 'Booking not found');
```

- **Line 11:** every `/bookings…` and `/tickets…` route requires an **attendee** (401 / 403).
- **`listBookings(userId, bookingId?)`:**
  - always filtered by `userId`, so other people's bookings are simply "not found";
  - four queries in total: bookings; events and tickets in parallel; ticket-type names;
  - joined in memory; sorted by event start, then booking id.
- **`oneBooking`:** the single-booking variant, 404 when empty.

<!-- excerpt: server/src/routes/bookings.js 58-112 -->
[`server/src/routes/bookings.js`](../../server/src/routes/bookings.js#L58-L112), lines 58–112

```js
  r.post('/bookings', async (req, res) => {
    const eventId = integer(req.body?.eventId, 'eventId', 'Event', { min: 1 });
    const items = parseItems(req.body?.items);
    const key = req.get('idempotency-key');
    const idempotencyKey = key ? text(key, 'idempotencyKey', 'Idempotency key', { max: 100 }) : null;
    const { id, replayed } = await createBooking(db, req.user.id, eventId, items, idempotencyKey);
    res.status(replayed ? 200 : 201).json({ booking: await oneBooking(req.user.id, id) });
  });

  r.get('/bookings', async (req, res) => res.json({ bookings: await listBookings(req.user.id) }));

  r.get('/bookings/:id', async (req, res) => res.json({ booking: await oneBooking(req.user.id, idParam(req.params.id)) }));

  r.post('/bookings/:id/cancel', async (req, res) => {
    const id = idParam(req.params.id);
    await cancelBooking(db, req.user.id, id);
    res.json({ booking: await oneBooking(req.user.id, id) });
  });

  r.get('/tickets/:id', async (req, res) => {
    const t = await db.collection('tickets').findOne({ _id: idParam(req.params.id), userId: req.user.id });
    if (!t) fail(404, 'Ticket not found');
    const [type, attendee, booking, event, siblings] = await Promise.all([
      db.collection('ticket_types').findOne({ _id: t.ticketTypeId }),
      db.collection('users').findOne({ _id: t.userId }),
      db.collection('booking').findOne({ _id: t.bookingId }),
      db.collection('events').findOne({ _id: t.eventId }),
      db.collection('tickets').find({ bookingId: t.bookingId }, { projection: { _id: 1 } }).sort({ _id: 1 }).toArray(),
    ]);
    const organizer = await db.collection('users').findOne({ _id: event.organizerId }, { projection: { name: 1 } });
    const ticket = {
      id: t._id,
      reference: t.reference,
      status: t.status,
      checkedInAt: t.checkedInAt ?? null,
      priceCents: t.priceCents,
      ticketType: type.name,
      attendeeName: attendee.name,
      bookingId: booking._id,
      bookingReference: booking.reference,
      bookingStatus: booking.status,
      eventId: event._id,
      eventTitle: event.title,
      startsAt: event.startsAt,
      venue: event.venue,
      imageUrl: event.imageUrl ?? null,
      category: event.category,
      eventStatus: event.status,
      organizerName: organizer.name,
      // A cancelled ticket gets no QR at all, so it can't be shown at the door by mistake.
      qr: t.status === 'cancelled' ? null : tokenFor(t.tokenNonce),
      siblings: siblings.map((s) => s._id),
    };
    res.set('Cache-Control', 'no-store').json({ ticket });
  });
```

| Endpoint | Validation | Service / DB | Response |
|---|---|---|---|
| `POST /bookings` | `integer(eventId ≥1)`, `parseItems`, optional `Idempotency-Key` `text(≤100)` | `createBooking` | 201 new / 200 replay, `{ booking }` |
| `GET /bookings` | n/a | `listBookings` | `{ bookings }` |
| `GET /bookings/:id` | `idParam` | `oneBooking` | `{ booking }` or 404 |
| `POST /bookings/:id/cancel` | `idParam` | `cancelBooking`, then `oneBooking` | `{ booking }` |
| `GET /tickets/:id` | `idParam` | `tickets.findOne({ _id, userId })` + 5 parallel reads + organizer | `{ ticket }`, `no-store` |

### `server/src/services/bookings.js`

<!-- excerpt: server/src/services/bookings.js 1-18 -->
[`server/src/services/bookings.js`](../../server/src/services/bookings.js#L1-L18), lines 1–18

```js
import { MAX_TICKETS_PER_BOOKING } from '@tessera/shared/constants.js';
import { nextId, now, tx } from '../db.js';
import { fail, integer, isUniqueViolation } from '../http.js';
import { newBookingReference, newCredential, newTicketReferences } from './tickets.js';

// Normalises the client's order. Prices are never taken from the client.
export function parseItems(items) {
  if (!Array.isArray(items) || items.length === 0) fail(400, 'Choose at least one ticket', { field: 'items' });
  const merged = new Map();
  for (const item of items) {
    const typeId = integer(item?.ticketTypeId, 'items', 'Ticket type', { min: 1 });
    const qty = integer(item?.quantity, 'items', 'Quantity', { min: 1, max: MAX_TICKETS_PER_BOOKING });
    merged.set(typeId, (merged.get(typeId) ?? 0) + qty);
  }
  const total = [...merged.values()].reduce((a, b) => a + b, 0);
  if (total > MAX_TICKETS_PER_BOOKING) fail(400, `You can book up to ${MAX_TICKETS_PER_BOOKING} tickets at a time`, { field: 'items' });
  return [...merged].map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }));
}
```

**`parseItems`:**
- validates every item (positive integer type id, quantity 1–10);
- **merges duplicates** (two lines for type 31 become one);
- enforces at most 10 tickets in total.

Prices are never read from the client: extra fields such as `priceCents` are ignored (a test sends one).

<!-- excerpt: server/src/services/bookings.js 20-116 -->
[`server/src/services/bookings.js`](../../server/src/services/bookings.js#L20-L116), lines 20–116

```js
// Allocates tickets atomically. Either every requested ticket is reserved and issued,
// or nothing changes (any failure aborts the whole transaction).
export async function createBooking(db, userId, eventId, items, idempotencyKey = null) {
  const bookings = db.collection('booking');
  const replay = async (session) => {
    const previous = idempotencyKey && (await bookings.findOne({ userId, idempotencyKey }, { session, projection: { _id: 1 } }));
    return previous ? { id: previous._id, replayed: true } : null;
  };
  try {
    return await tx(db, async (session) => {
      const previous = await replay(session);
      if (previous) return previous;

      const events = db.collection('events');
      const event = await events.findOne({ _id: eventId }, { session, projection: { status: 1, startsAt: 1 } });
      if (!event) fail(404, 'Event not found');
      if (event.status !== 'published') fail(409, 'This event has been cancelled');
      if (event.startsAt <= now()) fail(409, 'Booking has closed because this event has started');
      // Writing the event document makes this booking and a concurrent cancellation of the same
      // event conflict, so MongoDB lets only one of them commit and retries the other.
      await events.updateOne({ _id: eventId }, { $inc: { bookingSeq: 1 } }, { session });

      const ticketTypes = db.collection('ticket_types');
      const types = new Map(
        (await ticketTypes.find({ _id: { $in: items.map((i) => i.ticketTypeId) }, eventId }, { session }).toArray()).map((t) => [t._id, t]),
      );
      const lines = [];
      for (const { ticketTypeId, quantity } of items) {
        const type = types.get(ticketTypeId);
        if (!type) fail(400, 'That ticket type is not part of this event', { field: 'items' });
        // The guard `sold + quantity <= quantity available` makes the check and the reservation one operation.
        const { modifiedCount } = await ticketTypes.updateOne(
          { _id: type._id, $expr: { $lte: [{ $add: ['$sold', quantity] }, '$quantity'] } },
          { $inc: { sold: quantity } },
          { session },
        );
        if (modifiedCount !== 1) {
          const remaining = type.quantity - type.sold;
          fail(409, remaining === 0 ? `${type.name} tickets are sold out` : `Only ${remaining} ${type.name} ticket${remaining === 1 ? '' : 's'} left`, {
            code: 'insufficient_inventory',
            ticketTypeId: type._id,
            remaining,
          });
        }
        lines.push({ type, quantity });
      }

      const count = lines.reduce((n, l) => n + l.quantity, 0);
      const bookingId = await nextId(db, 'booking');
      const firstTicketId = await nextId(db, 'tickets', count);
      const [reference, ticketRefs] = [await newBookingReference(db, session), await newTicketReferences(db, count, session)];
      await bookings.insertOne(
        {
          _id: bookingId,
          reference,
          userId,
          eventId,
          status: 'confirmed',
          totalCents: lines.reduce((sum, l) => sum + l.type.priceCents * l.quantity, 0),
          ...(idempotencyKey && { idempotencyKey }),
          createdAt: now(),
          cancelledAt: null,
        },
        { session },
      );
      const tickets = lines.flatMap(({ type, quantity }) => Array.from({ length: quantity }, () => type));
      await db.collection('tickets').insertMany(
        tickets.map((type, i) => {
          const { nonce, tokenHash } = newCredential();
          return {
            _id: firstTicketId + i,
            bookingId,
            eventId,
            ticketTypeId: type._id,
            userId,
            reference: ticketRefs[i],
            tokenNonce: nonce,
            tokenHash,
            priceCents: type.priceCents,
            status: 'valid',
            checkedInAt: null,
            checkedInBy: null,
          };
        }),
        { session },
      );
      return { id: bookingId, replayed: false };
    });
  } catch (err) {
    // Two identical retries in flight: the unique index admits one booking and the other replays it.
    if (isUniqueViolation(err) && err.keyPattern?.idempotencyKey) {
      const previous = await replay();
      if (previous) return previous;
    }
    throw err;
  }
}
```

**How `createBooking` keeps its promises:**

| Promise | How |
|---|---|
| All or nothing | Everything inside `tx()`: any `fail()` or error aborts the whole transaction |
| Never oversell | Per type, **one** `updateOne` whose filter only matches if `sold + quantity <= quantity`, with `$inc: { sold: quantity }`. There is no read-then-write gap. The `ticket_types` validator refuses `sold > quantity` as a final backstop |
| Concurrent buyers | When two transactions change the same `ticket_types` document, MongoDB lets one commit and gives the other a **write conflict**; `withTransaction` re-runs it with fresh data, where the filter no longer matches if the seats are gone → 409 |
| No booking during event cancellation | `events.updateOne($inc bookingSeq)` makes every booking write the event document, so a booking and P3's `cancelEvent` conflict and run one after the other |
| Idempotency | The replay check at the start returns `{ replayed: true }` → 200. Two identical requests at the same moment hit the **partial unique index** `{userId, idempotencyKey}`; the loser's duplicate-key error is caught (lines 108–114) and answered as a replay |
| Ids | `nextId` runs outside the transaction (no counter conflicts); an aborted attempt leaves a gap, never a duplicate |
| Prices | `totalCents` and each ticket's `priceCents` come from the database's ticket types |

<!-- excerpt: server/src/services/bookings.js 118-142 -->
[`server/src/services/bookings.js`](../../server/src/services/bookings.js#L118-L142), lines 118–142

```js
// Cancels a whole booking. The conditional status update is the "exactly once" gate:
// a repeated or concurrent cancel matches nothing and restores nothing.
export function cancelBooking(db, userId, bookingId) {
  return tx(db, async (session) => {
    const bookings = db.collection('booking');
    const tickets = db.collection('tickets');
    const booking = await bookings.findOne({ _id: bookingId, userId }, { session });
    if (!booking) fail(404, 'Booking not found');
    if (booking.status !== 'confirmed') fail(409, 'This booking is already cancelled');
    const event = await db.collection('events').findOne({ _id: booking.eventId }, { session, projection: { startsAt: 1 } });
    if (event.startsAt <= now()) fail(409, 'Bookings cannot be cancelled after the event has started');
    if (await tickets.countDocuments({ bookingId, status: 'used' }, { session })) {
      fail(409, 'A ticket in this booking has already been used, so it cannot be cancelled');
    }

    const gate = await bookings.updateOne({ _id: bookingId, status: 'confirmed' }, { $set: { status: 'cancelled', cancelledAt: now() } }, { session });
    if (gate.modifiedCount !== 1) fail(409, 'This booking is already cancelled');

    const perType = await tickets
      .aggregate([{ $match: { bookingId, status: 'valid' } }, { $group: { _id: '$ticketTypeId', n: { $sum: 1 } } }], { session })
      .toArray();
    await tickets.updateMany({ bookingId, status: 'valid' }, { $set: { status: 'cancelled' } }, { session });
    for (const { _id, n } of perType) await db.collection('ticket_types').updateOne({ _id }, { $inc: { sold: -n } }, { session });
  });
}
```

**`cancelBooking`** (one transaction):
1. Ownership check (404).
2. Not already cancelled, the event hasn't started, no `used` ticket (each a 409).
3. **The gate:** `updateOne({ _id, status: 'confirmed' })`. Only one concurrent cancel can match; the others get "already cancelled".
4. Count valid tickets per type, cancel them, and give the seats back with `$inc: { sold: -n }`.

### `server/src/services/tickets.js` (your part: lines 1–74)

<!-- excerpt: server/src/services/tickets.js 1-74 -->
[`server/src/services/tickets.js`](../../server/src/services/tickets.js#L1-L74), lines 1–74

```js
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, IS_PRODUCTION } from '../config.js';
import { now } from '../db.js';
import { sha256 } from '../auth.js';

// QR credential = "TSR1." + HMAC-SHA256(server secret, random per-ticket nonce).
// The raw credential is never stored: the database keeps the nonce and SHA-256(credential).
// Someone with a copy of the database still cannot produce a valid QR without the secret.
export const TOKEN_PREFIX = 'TSR1.';

let secret;
function ticketSecret() {
  if (secret) return secret;
  // Trimmed like the development file below, so a pasted line break can't change the secret.
  const configured = process.env.TICKET_SECRET?.trim();
  if (configured) return (secret = configured);
  if (IS_PRODUCTION) throw new Error('TICKET_SECRET must be set in production');
  // Development convenience: one random secret per checkout, kept so QR codes survive restarts.
  const file = join(DATA_DIR, '.ticket-secret');
  if (!existsSync(file)) {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(file, randomBytes(32).toString('base64url'));
  }
  return (secret = readFileSync(file, 'utf8').trim());
}

export const tokenFor = (nonce) => TOKEN_PREFIX + createHmac('sha256', ticketSecret()).update(nonce).digest('base64url');

// Recomputes the QR credential of the newest issued tickets and compares it with the stored hash. The
// deployed API refuses to start on a mismatch: a different TICKET_SECRET would quietly invalidate
// every QR code already issued. Read-only.
export async function checkTicketSecret(db, sample = 5) {
  const tickets = await db.collection('tickets').find({}, { projection: { tokenNonce: 1, tokenHash: 1 } }).sort({ _id: -1 }).limit(sample).toArray();
  return { checked: tickets.length, matched: tickets.filter((t) => sha256(tokenFor(t.tokenNonce)) === t.tokenHash).length };
}

export function newCredential() {
  const nonce = randomBytes(16).toString('base64url');
  return { nonce, tokenHash: sha256(tokenFor(nonce)) };
}

// Crockford base32: no I, L, O or U, so references read aloud or typed by hand are unambiguous.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function randomCode(length) {
  let out = '';
  for (const byte of randomBytes(length)) out += ALPHABET[byte & 31];
  return out;
}

// `count` distinct references not yet used in the collection, checked in one query per round.
export async function uniqueReferences(collection, count, make, session) {
  let refs = [];
  for (;;) {
    while (refs.length < count) {
      const ref = make();
      if (!refs.includes(ref)) refs.push(ref);
    }
    const taken = await collection.distinct('reference', { reference: { $in: refs } }, { session });
    if (!taken.length) return refs;
    refs = refs.filter((r) => !taken.includes(r));
  }
}

export const newTicketReferences = (db, count, session) =>
  uniqueReferences(db.collection('tickets'), count, () => {
    const c = randomCode(8);
    return `TS-${c.slice(0, 4)}-${c.slice(4)}`;
  }, session);

export const newBookingReference = async (db, session) =>
  (await uniqueReferences(db.collection('booking'), 1, () => `BK-${randomCode(6)}`, session))[0];
```

- **`ticketSecret()`:**
  - `TICKET_SECRET` from the environment, or the development file `server/data/.ticket-secret` (created once, never committed);
  - throws in production without a secret;
  - **never log or return it**, and every team laptop must use the same team `TICKET_SECRET` (shared `tickets-system-dev`).
- **`tokenFor(nonce)`:** the QR credential `TSR1.` + HMAC-SHA256(secret, nonce) in base64url. Deterministic, so the same ticket always shows the same QR.
- **`newCredential()`:** a 16-byte random nonce plus `tokenHash = sha256(tokenFor(nonce))`. Only these two are stored. Someone with a database copy can't make a valid QR without the secret.
- **References:** Crockford base32 (no I, L, O or U) via `randomCode`; `uniqueReferences` checks the whole batch against the collection in one query and redraws only the clashes; `TS-XXXX-XXXX` for tickets, `BK-XXXXXX` for bookings.
- **Lines 66–143** (`normalizeReference`, `RESULT_MESSAGES`, `checkIn`) belong to **Person 5** and move to `services/checkin.js` in Step 0. Don't edit them.

### Event cancellation seat release (yours after Step 0)

Today, inside Person 3's `cancelEvent`:

<!-- excerpt: server/src/services/events.js 125-136 -->
[`server/src/services/events.js`](../../server/src/services/events.js#L125-L136), lines 125–136

```js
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
```

Step 0 moves exactly this block into `export async function cancelEventBookings(db, eventId, at, session)` in your `services/bookings.js`, returning `{ bookingsCancelled, ticketsCancelled }`. P3's `cancelEvent` calls it inside its own transaction. **This is the only seat-release algorithm for event cancellations**; keep it in sync with `cancelBooking`'s release logic.

---

## E. API reference (your five endpoints)

**For every endpoint:**
- **Auth:** an attendee Bearer token (401 without a token, 403 for an organizer).
- **Not yours → 404.**
- **Data in the examples is fake.**

### `POST /api/bookings`
- **Headers:** optional `Idempotency-Key: <≤100 chars>` (the checkout sends a UUID).
- **Body:** `{ "eventId": 21, "items": [ { "ticketTypeId": 41, "quantity": 2 }, { "ticketTypeId": 42, "quantity": 1 } ] }`.
- **Success:** **201** new; **200** replay of the same key (the same booking).
- **Writes:** `events.bookingSeq`, `ticket_types.sold`, `counters`, `booking`, `tickets`.
- **Consumer:** `Checkout.jsx`.

```json
{
  "booking": {
    "id": 7, "reference": "BK-7Q2M9X", "status": "confirmed", "totalCents": 70000,
    "createdAt": "2026-12-01T12:00:00.000Z", "cancelledAt": null,
    "eventId": 21, "eventTitle": "[P4] Demo Night", "startsAt": "2026-12-20T17:30:00.000Z",
    "venue": "Test Hall, Zamalek", "imageUrl": "/uploads/0a1b…png", "category": "music",
    "eventStatus": "published", "cancelReason": null,
    "tickets": [
      { "id": 15, "bookingId": 7, "reference": "TS-4EBC-7DA0", "status": "valid", "checkedInAt": null, "priceCents": 15000, "ticketType": "General Admission" },
      { "id": 16, "bookingId": 7, "reference": "TS-ZGBH-Q79X", "status": "valid", "checkedInAt": null, "priceCents": 15000, "ticketType": "General Admission" },
      { "id": 17, "bookingId": 7, "reference": "TS-0BTW-Z5T0", "status": "valid", "checkedInAt": null, "priceCents": 40000, "ticketType": "VIP" }
    ]
  }
}
```

| Error | When |
|---|---|
| 400 `{ "error": "Choose at least one ticket", "field": "items" }` | empty items; also invalid ids or quantities, more than 10 ("You can book up to 10 tickets at a time"), or a type not in this event ("That ticket type is not part of this event") |
| 404 `{ "error": "Event not found" }` | n/a |
| 409 | "This event has been cancelled"; "Booking has closed because this event has started"; `{ "error": "General Admission tickets are sold out", "code": "insufficient_inventory", "ticketTypeId": 41, "remaining": 0 }` (or "Only 2 General Admission tickets left") |

### `GET /api/bookings`
- **Success:** `200 { "bookings": [booking…] }`, sorted by event start, then id. Only the caller's.
- **Consumers:** `Tickets.jsx`; P2's `Discover.jsx` (`NextTicket`).

### `GET /api/bookings/:id`
- **Success:** `200 { "booking": … }`. **404** "Booking not found" if missing or not yours.
- **Consumer:** `Booking.jsx`.

### `POST /api/bookings/:id/cancel`
- **Success:** `200 { "booking": … }` with `status: "cancelled"` and `cancelledAt`.
- **Writes:** `booking`, `tickets`, `ticket_types.sold` (one transaction).

| Error | When |
|---|---|
| 404 | not yours |
| 409 | "This booking is already cancelled"; "Bookings cannot be cancelled after the event has started"; "A ticket in this booking has already been used, so it cannot be cancelled" |

### `GET /api/tickets/:id`
- **Success:** `200`, with `Cache-Control: no-store`.
- **Reads:** `tickets`, `ticket_types`, `users` (×2), `booking`, `events`.
- **Consumer:** `TicketPass.jsx`.

```json
{
  "ticket": {
    "id": 15, "reference": "TS-4EBC-7DA0", "status": "valid", "checkedInAt": null, "priceCents": 15000,
    "ticketType": "General Admission", "attendeeName": "[P4] Test Fan",
    "bookingId": 7, "bookingReference": "BK-7Q2M9X", "bookingStatus": "confirmed",
    "eventId": 21, "eventTitle": "[P4] Demo Night", "startsAt": "2026-12-20T17:30:00.000Z",
    "venue": "Test Hall, Zamalek", "imageUrl": "/uploads/0a1b…png", "category": "music",
    "eventStatus": "published", "organizerName": "[P4] Test Org",
    "qr": "TSR1.<43 base64url characters>", "siblings": [15, 16, 17]
  }
}
```

**404** "Ticket not found". `qr` is `null` when the ticket is cancelled. No other endpoint returns a QR.

### Service contract (yours after Step 0)
`cancelEventBookings(db, eventId, at, session) → { bookingsCancelled, ticketsCancelled }`, called by P3 inside their transaction.

---

## F. MongoDB walkthrough

### `booking` (you own it; singular collection name)

| Field | Type | Meaning |
|---|---|---|
| `_id` | int | `nextId('booking')` |
| `reference` | string | `BK-XXXXXX`, unique |
| `userId` | int | → `users._id` (the attendee) |
| `eventId` | int | → `events._id` |
| `status` | `confirmed` \| `cancelled` \| `event_cancelled` | life cycle |
| `totalCents` | int ≥ 0 | server-computed total |
| `idempotencyKey` | string, **only present when sent** | retry protection |
| `createdAt`, `cancelledAt` | date, date or null | timestamps |

### `tickets` (you create and cancel; P5 sets `used`)

| Field | Type | Meaning |
|---|---|---|
| `_id` | int | `nextId('tickets', n)` consecutive per booking |
| `bookingId`, `eventId`, `ticketTypeId`, `userId` | int | relationships |
| `reference` | string | `TS-XXXX-XXXX`, unique |
| `tokenNonce` | string | random 16 bytes base64url; the QR is derived from it |
| `tokenHash` | string | `sha256(QR credential)`, unique; P5 looks tickets up by it |
| `priceCents` | int | the price paid (kept when P3 changes prices later) |
| `status` | `valid` \| `used` \| `cancelled` | P4: valid/cancelled; P5: valid → used |
| `checkedInAt`, `checkedInBy` | date/int or null | set by P5 |

```json
// Illustrative (fake)
{ "_id": 7, "reference": "BK-7Q2M9X", "userId": 9, "eventId": 21, "status": "confirmed", "totalCents": 70000,
  "idempotencyKey": "3b0c…uuid", "createdAt": { "$date": "2026-12-01T12:00:00Z" }, "cancelledAt": null }
{ "_id": 15, "bookingId": 7, "eventId": 21, "ticketTypeId": 41, "userId": 9, "reference": "TS-4EBC-7DA0",
  "tokenNonce": "<22 chars>", "tokenHash": "<64 hex>", "priceCents": 15000, "status": "valid",
  "checkedInAt": null, "checkedInBy": null }
```

### Fields you write in other people's collections
- **`ticket_types.sold`:** only `$inc: { sold: +qty }` with the `$expr` guard (reserve), and `$inc: { sold: -n }` (release).
- **`events.bookingSeq`:** `$inc: 1` in every booking transaction.

### Indexes and validators (lead's `schema.js`)
- **`booking`:**
  - `reference_unique`;
  - **`idempotency_unique {userId, idempotencyKey}`, partial on `idempotencyKey: { $type: "string" }`**, so bookings without a key never clash;
  - `by_user`, `by_event`.
- **`tickets`:** `reference_unique`, `token_unique (tokenHash)`, `by_event_status`, `by_booking`, `by_user`, `by_type`.
- **Validators:**
  - status enums; `totalCents ≥ 0`; ticket `priceCents ≥ 0`;
  - on `ticket_types`, **`$expr: sold <= quantity`** and `sold ≥ 0`.

### Transaction boundaries

| Transaction | Contents |
|---|---|
| `createBooking` | replay check → event checks → `bookingSeq` → reservations → booking insert → tickets insert |
| `cancelBooking` | checks → gate → ticket cancellations → seat release |
| P3's `cancelEvent` | event update → your `cancelEventBookings` |

`nextId` always runs outside.

```mermaid
erDiagram
  users ||--o{ booking : "userId"
  events ||--o{ booking : "eventId"
  booking ||--|{ tickets : "bookingId"
  ticket_types ||--o{ tickets : "ticketTypeId"
  events ||--o{ ticket_types : "eventId"
  users ||--o{ tickets : "userId"
```

---

## G. How the feature works internally

1. **Parsing the order.**
   - The client: `"31x2,32x1"` → items.
   - The server: `parseItems` (integers, 1–10 each, merged, total ≤ 10).
   - Unknown or other-event types → 400.
2. **Server-side price.** The total is `Σ type.priceCents × quantity` using the ticket types read **inside** the transaction. The client total is only a preview.
3. **Reserving seats atomically.** For each type: `updateOne({ _id, $expr: { $lte: [{ $add: ['$sold', qty] }, '$quantity'] } }, { $inc: { sold: qty } })`. MongoDB evaluates the condition and applies the increment as one indivisible write on that document. If `modifiedCount` isn't 1, there weren't enough seats → 409 with the remaining count.
4. **The transaction.**
   - `tx()` uses snapshot reads and majority writes.
   - A failure at any step (sold out, unknown type, an error) aborts **everything**, including earlier reservations in the same order (the "partly impossible order changes nothing" test).
   - Write conflicts make MongoDB retry the whole callback.
5. **Idempotency.**
   - The same key with the same user → the same booking (200).
   - The partial unique index makes concurrent duplicates impossible.
   - The checkout keeps one key per visit, so double taps, slow networks and retries are safe.
6. **QR generation.** Per seat: nonce → credential → hash. The pass recomputes the credential on demand from the nonce and the secret, so the database never contains a usable QR.
7. **Cancellation releases stock exactly once.**
   - The status gate is a conditional update (`status: 'confirmed'`); concurrent cancels conflict on the booking document, and only one passes.
   - Released seats = the **valid** tickets of that booking. Used tickets block cancellation entirely.
8. **Concurrency proof.** Tests fire 40 simultaneous HTTP bookings for 5 seats, and 6 worker threads with separate database connections × 10 attempts for 25 seats. Exactly the capacity is sold, and `sold` equals the number of live tickets.

---

## H. Dependency map

```mermaid
flowchart LR
  subgraph Attendee app
    TS[TicketSelector.jsx] --> ED["EventDetail (P2)"]
    CO[Checkout.jsx] --> API["api.js (lead)"]
    BK[Booking.jsx] --> API
    TL[Tickets.jsx] --> API
    TP[TicketPass.jsx] --> API
    TP --> QR[QrCode.jsx]
    CO --> AU["useAuth (P1)"]
  end
  API -->|"/api/bookings*, /api/tickets/:id"| RB[routes/bookings.js]
  API -->|"GET /api/events/:id (prices)"| RE["routes/events.js (P2)"]
  RB --> RR["requireRole (P1)"]
  RB --> SB[services/bookings.js]
  RB --> ST[services/tickets.js tokenFor]
  SB --> ST
  SB --> TX["db.js tx/nextId (lead)"]
  SB --> BKc[(booking)]
  SB --> TKc[(tickets)]
  SB --> TTc[("ticket_types.sold")]
  SB --> EVc[("events.bookingSeq")]
  ST --> SEC["TICKET_SECRET / .ticket-secret"]
  P3["cancelEvent (P3)"] --> CEB["cancelEventBookings (P4, after Step 0)"]
  P5["checkIn (P5)"] -. "TOKEN_PREFIX, sha256(tokenFor) format" .-> ST
```

| Dependency | Owner | Why |
|---|---|---|
| `requireRole('attendee')`, `req.user.id`, `sha256` | P1 | access control, ownership, hashing |
| `GET /api/events/:id` (prices, types, status) | P2 | checkout display |
| `items` URL builder, the host page for `TicketSelector` | P2 | hand-off into checkout |
| event status and `startsAt`; ticket types; `cancelEvent` calling you | P3 | what can be sold |
| `checkIn` sets `used`; reads your ticket fields | P5 | a used ticket blocks cancellation; QR verification |
| `tx`, `nextId`, `now`, validators, `MAX_TICKETS_PER_BOOKING`, UI kit, `race-worker.js` | Lead | platform |

---

## I. File ownership and source access

| File | Status | Main exports | You may | You must not |
|---|---|---|---|---|
| [`server/src/routes/bookings.js`](../../server/src/routes/bookings.js) | existing | default `bookingRoutes` | anything within section E | weaken the attendee guard or user scoping |
| [`server/src/services/bookings.js`](../../server/src/services/bookings.js) | existing (+ `cancelEventBookings` in Step 0) | `parseItems`, `createBooking`, `cancelBooking`, `cancelEventBookings` | internals | remove the transaction, the conditional `$inc`, `bookingSeq` or the idempotency logic |
| [`server/src/services/tickets.js`](../../server/src/services/tickets.js) | existing; lines 66–143 are P5's until Step 0 | `TOKEN_PREFIX`, `tokenFor`, `newCredential`, `randomCode`, `uniqueReferences`, `newTicketReferences`, `newBookingReference` | lines 1–64 | change the QR format or the reference formats without a contract change; edit P5's lines |
| [`attendee/src/pages/Checkout.jsx`](../../attendee/src/pages/Checkout.jsx), [`Booking.jsx`](../../attendee/src/pages/Booking.jsx), [`Tickets.jsx`](../../attendee/src/pages/Tickets.jsx), [`TicketPass.jsx`](../../attendee/src/pages/TicketPass.jsx) | existing | default components | anything, keeping the design | collect card data; drop the idempotency key |
| [`attendee/src/components/TicketSelector.jsx`](../../attendee/src/components/TicketSelector.jsx), [`QrCode.jsx`](../../attendee/src/components/QrCode.jsx), [`BookingBits.jsx`](../../attendee/src/components/BookingBits.jsx) | existing | `TicketSelector`, `isPremium`, `QrCode`, `downloadQr`, status helpers | anything | change `TicketSelector` props without P2 |
| [`server/test/bookings.test.js`](../../server/test/bookings.test.js) | existing (9 tests) | n/a | add tests | weaken or serialise the race tests |

**Read, don't modify:**
- `services/events.js` (P3), P5's check-in code, `EventDetail.jsx` (P2);
- lead-owned: `race-worker.js`, `helpers.js`, `db.js`, `schema.js`, `http.js`, `app.js`, `shared/src/*`, `App.jsx`, `Layout.jsx`.

---

## J. Cross-feature integration

| Other person | Interface | Expected inputs / outputs | Data ownership | Keep compatible | Change process |
|---|---|---|---|---|---|
| P2 | `TicketSelector { types, quantities, onChange, disabled }`; the `items` URL; `GET /api/bookings` for the banner | public ticket types → selection; bookings sorted by start | P2 owns the page; you own the selector and the bookings | props, URL format, booking fields | agree in PRs; contract-change PR for fields |
| P3 | `cancelEventBookings(db, eventId, at, session)` | the event id and P3's session → counts | you own booking/tickets/sold changes | signature, return value, using the given session | contract-change PR |
| P3 | event `status`/`startsAt`; ticket types | n/a | P3 | you never write name/price/quantity | n/a |
| P5 | ticket fields; `TOKEN_PREFIX`; `tokenHash = sha256(tokenFor(nonce))`; reference format | n/a | you create tickets; P5 sets `used` | formats and field names | contract-change PR |
| P6 | "has booked" (any booking by user and event) and "attended" (used ticket) | n/a | P6 reads | n/a | n/a |
| P1 | `requireRole('attendee')`; offline copies `tessera.ticket.<id>` are cleared on sign-out (`attendee/src/api.js`) | n/a | n/a | the key prefix `TICKET_CACHE` | agree with P1 |

---

## K. Existing implementation status

| Requirement | Status | Evidence |
|---|---|---|
| One ticket per seat, priced by the server (client price ignored) | **IMPLEMENTED AND VERIFIED** | "a booking issues one ticket per seat, priced by the server" |
| Invalid requests change nothing (0, −2, 1.5, 11, other event's type, unknown event) | **IMPLEMENTED AND VERIFIED** | "invalid booking requests are rejected without side effects" |
| Sold out → 409 with `insufficient_inventory`; a partly impossible order rolls back | **IMPLEMENTED AND VERIFIED** | "sold-out ticket types are refused, and a partly impossible order changes nothing" |
| Idempotency | **IMPLEMENTED AND VERIFIED** (sequential replay) | "retrying with the same Idempotency-Key…". The concurrent duplicate-key path (lines 108–114) is **implemented, not directly tested** |
| No overselling under concurrency | **IMPLEMENTED AND VERIFIED** | "40 simultaneous HTTP requests for the last 5 tickets sell exactly 5"; "6 threads with separate database connections cannot oversell 25 seats" |
| Cancel restores stock exactly once (3 parallel cancels) | **IMPLEMENTED AND VERIFIED** | "cancelling restores inventory exactly once" |
| Privacy between attendees | **IMPLEMENTED AND VERIFIED** | "attendees cannot see or cancel other people's bookings or tickets"; `organizer.test.js` privacy test |
| Booking closes at start; used tickets block cancel | **IMPLEMENTED AND VERIFIED** | "bookings close when the event starts…" |
| Unique credentials, hash only, static QR | **IMPLEMENTED AND VERIFIED** | `checkin.test.js` "every ticket gets its own opaque credential…" |
| Event cancellation releases seats once | **IMPLEMENTED AND VERIFIED** | `events.test.js` "cancelling an event…" |
| Release logic owned by P4 (`cancelEventBookings`) | **REQUIRES INTEGRATION-LEAD STEP 0** | inline in `services/events.js` lines 125–136 today |
| Checkout, booking, tickets and pass UI; offline copy; polling; wake lock; Save QR; Print | **IMPLEMENTED** (browser-verified 28 Nov for booking, pass, cancel); offline, wake lock and print **not verified** this round | no front-end test runner |
| A booking can't land on an event being cancelled | **IMPLEMENTED, NOT DIRECTLY TESTED** | `bookingSeq` bump (line 40); no race test |
| Offline copies cleared on sign-out | **IMPLEMENTED**, checked in the browser (20 Dec 2026) | `attendee/src/api.js` |
| Partial cancellation (one ticket of a booking) | **MISSING, OUT OF SCOPE** unless approved | n/a |
| Real payments | **OUT OF SCOPE** (simulated by design) | `Checkout.jsx` "Simulated payment" |

**Mandatory work:** none known. **Recommended (lead approval):** a race test for booking vs event cancellation, and one for two simultaneous requests with the same idempotency key.

---

## L. Testing and debugging handbook

**Test database:** throwaway local MongoDB per file (`startServer()`), never Atlas. `race-worker.js` (lead) runs your services in worker threads with their own connections.

| Test (`server/test/bookings.test.js`) | Setup and input | Key assertions | Protects against |
|---|---|---|---|
| a booking issues one ticket per seat, priced by the server | 2 General + 1 VIP, with a fake `priceCents: 1` | 201; total 70000; 3 tickets, unique `TS-XXXX-XXXX`, all `valid`; `sold` 2 and 1 | client prices; missing tickets |
| invalid booking requests are rejected without side effects | 7 bad requests | 400 ×6, 404 ×1; `sold` still 0 | partial writes |
| sold-out ticket types are refused, and a partly impossible order changes nothing | sell all 5 General; then 1 more; then VIP 1 + General 1 | 409 `insufficient_inventory`, `remaining: 0`; VIP `sold` back to 0 | half-booked orders |
| retrying with the same Idempotency-Key does not book twice | the same key twice | 201 then 200; same id; `sold` 2 | duplicate bookings |
| 40 simultaneous HTTP requests for the last 5 tickets sell exactly 5 | 8 attendees, 40 parallel requests | 5 × 201, 35 × 409; `sold` = live tickets = 5 | overselling |
| 6 threads with separate database connections cannot oversell 25 seats | `raceWorkers(6, …)` × 10 attempts | 25 ok, 35 rejected; `sold` = live = 25 | overselling across connections |
| cancelling restores inventory exactly once | 3 parallel cancels | statuses `[200, 409, 409]`; tickets cancelled; `sold` 0; seats rebookable | double restoration |
| attendees cannot see or cancel other people's bookings or tickets | a snoop attendee | 404 ×3, empty list; owner 200 | privacy leaks |
| bookings close when the event starts, and used tickets block cancellation | check in one ticket (P5 API), cancel; move `startsAt` into the past via `s.db` | 409 cancel; 409 booking | late bookings; cancelling used tickets |

**Commands** (single files from `server/`):

```powershell
cd server; node --test --test-concurrency=1 test/bookings.test.js
```

```powershell
cd server; node --test --test-concurrency=1 --test-name-pattern="simultaneous|threads" test/bookings.test.js
```

```powershell
npm test
```

```powershell
npm run lint; npm run build -w attendee
```

**Browser workflow:**
1. Book 2 + 1, then view the three passes; Save QR; Print preview.
2. In DevTools, go offline and reload a pass (the offline copy shows).
3. Cancel the booking (statuses change and the event page shows the seats back).
4. Double-click Pay (one booking only).
5. Two tabs race for the last seat (one wins; the other sees "Those tickets just sold out").

**Debugging:**

| Symptom | Look at |
|---|---|
| 409 sold out but seats look free | `ticket_types.sold` vs the count of `tickets` with status valid/used for that type (read-only); a mismatch means a bug in a release path |
| QR invalid at check-in | different `TICKET_SECRET` on another laptop |
| Duplicate bookings | is the same `Idempotency-Key` sent? (Network → Request headers) |
| Slow bookings on Atlas | expected: about 8–10 round trips per booking from a laptop |

---

## M. Complete task list

| Phase | Task | Files | Acceptance / proof |
|---|---|---|---|
| 1 Understand | Study guide, sections A–J; trace B1 in the code yourself | this file | explain every row of the `createBooking` table |
| 2 Verify | Run tests (especially the race tests) and the browser workflow | section L | all green; behaviour as documented |
| 3 Fix | Confirmed defects only, each with a test | your files | red → green |
| 4 Improve (approved) | Race test: booking vs event cancellation | `bookings.test.js` (may need a lead-approved `race-worker.js` op) | after both finish: either the booking is `event_cancelled` with tickets cancelled, or it was refused; `sold` = live tickets |
| 4 Improve (approved) | Race test: 2 simultaneous requests with the same idempotency key | `bookings.test.js` | exactly one booking; responses 201 + 200 |
| 4 Integrate | After Step 0: `cancelEventBookings` exists and is used by P3 | `services/bookings.js` | `events.test.js` green |
| 5 Test | `npm test` 3×, lint, attendee build, browser workflow | n/a | all green |
| 6 Handoff | PR + demo (section N) | n/a | lead sign-off |

---

## N. Step-by-step demonstration

**Prepare:**
- an organizer (P3 or yourself) creates `[P4] Demo Night`: General 150 × 5, VIP 400 × 2;
- attendees `p4-fan1@example.test` and `p4-fan2@example.test`.

| # | Do | Expect | Show |
|---|---|---|---|
| 1 | fan1: 2 General + 1 VIP → Checkout → Pay EGP 700 | "You're going!"; 3 tickets | Network: `POST /api/bookings` 201 with an `Idempotency-Key` header |
| 2 | Open the passes; Ticket 1 of 3 → 2 → 3 | different QR codes and references | n/a |
| 3 | (local test database or read-only Atlas view) | ticket documents store `tokenNonce` + `tokenHash`, no QR text | n/a |
| 4 | fan2: try 3 General (2 left) | "Only 2 General Admission tickets left" | 409 `insufficient_inventory` |
| 5 | fan1: cancel the booking | statuses cancelled; the event page shows 5 General left again | 200 |
| 6 | Cancel again (API) | "already cancelled" | 409 |
| 7 | Ask P5 to scan a fan2 ticket, then fan2 tries to cancel | refused (used ticket) | 409 |
| 8 | `npm test` | both race tests green | the terminal |

---

## O. Git, environment and handoff

```powershell
git clone https://github.com/<lead-account>/tessera.git tessera-p4; cd tessera-p4; git switch -c feature/bookings-tickets team-baseline
```

```powershell
npm install; Copy-Item server\.env.example server\.env
```

1. **Fill in `server/.env`** privately: `NODE_ENV=development`, `PORT=4000`, your own `MONGODB_URI`, `MONGODB_DB=tickets-system-dev`, and **the team `TICKET_SECRET`** (required, so your QR codes verify on teammates' machines).
2. **Run:** `npm run dev`.
3. **Test:** `npm test`.
4. **Push and PR:** commit only your files; `git push -u origin feature/bookings-tickets`; open a PR into `main`.
5. **Update from `main`:** `git fetch origin; git rebase origin/main`. Resolve conflicts only in your files.

**PR handoff:** files changed, what was implemented, how to run it, tests with counts (name the two race tests), browser checks, remaining issues, API contract changes.

---

## Rules for everyone (from overview section 9)

- **Database:** only `tickets-system-dev`; never `tickets-system`; no seed/reset/drop on Atlas.
- **Data access:** `server/src/db.js` only (`tx` for multi-document changes). No Mongoose, numeric ids.
- **Secrets:** never commit `server/.env`; never share the ticket secret, connection strings or tokens.
- **Boundaries:** no edits to others' files or contracts without approval. No redesign. Tests only on the local throwaway MongoDB.
- **Test data:** prefix it with `[P4]` / `p4-`.

## Copy-paste prompt for Claude Code

```text
You are helping Person 4 on the Tessera project, working in this clone on branch
feature/bookings-tickets. Tessera: React 19 + Vite + Tailwind attendee app (attendee/) and
organizer app (organizer/), Express 5 API (server/) on MongoDB Atlas through the native driver,
shared code in shared/. Everything already works; my job is to own BOOKING, CHECKOUT AND DIGITAL
TICKETS end to end, including the seat release used when an organizer cancels an event.

First:
1. Read docs/team-assignments/README.md, TEAM-DISTRIBUTION-OVERVIEW.md and
   04-PERSON-4-BOOKINGS-TICKETS.md completely (and reference/PLATFORM.md sections 3-4 and 8).
2. Run `graphify query "createBooking cancelBooking tickets QR credential checkout"`, then read the
   files in the handbook's study-guide order. Check whether Step 0 has happened (does
   server/src/services/checkin.js exist? does services/bookings.js export cancelEventBookings?).

Tasks:
- Phase 2 (verify): section L commands (including both race tests) and browser workflow; compare
  responses with section E.
- Phase 3 (fix): confirmed defects only, inside my files, each with a test.
- Phase 4 (approved improvements only): <<LEAD: list approved items, or write
  "verification and hardening only">>.

Hard rules (never weaken these):
- Booking stays ONE transaction (tx) with the atomic conditional reservation
  { $expr: sold + quantity <= quantity } + $inc, the events.bookingSeq bump, idempotency replay
  (including the duplicate-key race), server-side pricing and the 10-ticket limit. No read-then-write
  stock logic. Never replace the race tests with sequential ones.
- Cancellation releases seats exactly once (status gate). cancelEventBookings(db, eventId, at,
  session) keeps its signature and return value (Person 3 calls it inside their transaction).
- QR: unique random nonce per ticket, credential = TOKEN_PREFIX + HMAC-SHA256(secret, nonce), store
  only tokenNonce and tokenHash; only GET /api/tickets/:id returns qr, with Cache-Control: no-store;
  cancelled tickets get qr null. Never log or return the ticket secret. Keep TOKEN_PREFIX and the
  reference formats (Person 5 depends on them).
- Keep the five endpoints and the booking/ticket shapes in section E exactly. Bookings and tickets
  are visible only to their owner (404 otherwise). Keep simulated payment; no payment gateway.
- I write ticket_types.sold and events.bookingSeq only, never other event or ticket-type fields.
- Use server/src/db.js only; no new connection, no Mongoose, no ObjectIds in the API, no new npm
  packages.
- Only edit my files (section I). EventDetail.jsx (Person 2), services/events.js (Person 3),
  Person 5's check-in code, shared/src/*, App.jsx, Layout.jsx, schema.js, race-worker.js and other
  platform files are not mine: write a proposal instead.
- Never print or paste server/.env, the MongoDB URI or the ticket secret. Only tickets-system-dev;
  never run seed/reset/drop on Atlas. Tests use the local throwaway MongoDB (run single files from
  server/).
- Don't change the visual design; reuse shared/src/ui.jsx components.

Testing: add tests to server/test/bookings.test.js for each change (s.db for database
assertions), run `npm test` three times (including events.test.js and checkin.test.js, which use my
code) and `npm run lint`, then the browser workflow with "[P4]" test data.

Finish with a handoff report: files changed, what was implemented, how to run it, test results
with counts (name the race tests), browser checks done, remaining issues, and API contract
changes ("none" or details).
```
