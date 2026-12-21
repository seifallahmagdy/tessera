import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, CalendarDays, LockKeyhole, MapPin, ShieldCheck, TicketX } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { formatDateTime, money, plural } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Button, Card, EmptyState, ErrorState, EventImage, PageSpinner } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';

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

  return (
    <div className="mx-auto max-w-2xl px-4 pt-5 sm:px-6 sm:pt-8">
      <Link to={`/events/${id}`} className="inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back to event
      </Link>
      <h1 className="mt-3 text-3xl font-bold">Checkout</h1>

      <div className="mt-6 space-y-4">
        <Card className="overflow-hidden">
          <div className="flex gap-3 p-4">
            <EventImage src={event.imageUrl} category={event.category} className="size-16 shrink-0 rounded-xl" />
            <div className="min-w-0">
              <p className="line-clamp-2 font-semibold leading-snug">{event.title}</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><CalendarDays className="size-4 shrink-0" aria-hidden="true" />{formatDateTime(event.startsAt)}</p>
              <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted"><MapPin className="size-4 shrink-0" aria-hidden="true" /><span className="truncate">{event.venue}</span></p>
            </div>
          </div>
          <dl className="space-y-2.5 border-t border-dashed border-line p-4 text-[15px]">
            {lines.map((l) => (
              <div key={l.ticketTypeId} className="flex justify-between gap-4">
                <dt className="min-w-0"><span className="font-semibold">{l.quantity} ×</span> {l.type.name}</dt>
                <dd className="tabular-nums">{money(l.type.priceCents * l.quantity)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-t border-line pt-3 text-lg font-bold">
              <dt>Total</dt>
              <dd className="tabular-nums">{money(total)}</dd>
            </div>
          </dl>
        </Card>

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
