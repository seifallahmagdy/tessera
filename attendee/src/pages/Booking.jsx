import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, Check, ChevronRight, MapPin, QrCode } from 'lucide-react';
import { formatDateTime, formatLongDate, money, plural } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Button, Card, ConfirmDialog, ErrorState, EventImage, PageSpinner, useToast } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import { BookingStatus, TicketStatus } from '../components/BookingBits.jsx';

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

      <Card as={Link} to={`/events/${booking.eventId}`} className="group flex gap-3 p-3 transition-colors hover:border-primary/40">
        <EventImage src={booking.imageUrl} category={booking.category} className="size-20 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1 py-0.5">
          <p className="line-clamp-2 font-semibold leading-snug">{booking.eventTitle}</p>
          <p className="mt-1 text-sm text-muted">{formatDateTime(booking.startsAt)}</p>
          <p className="flex min-w-0 items-center gap-1 text-sm text-muted"><MapPin className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{booking.venue}</span></p>
        </div>
        <ChevronRight className="size-5 self-center text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Card>

      <h2 className="mb-3 mt-7 text-lg font-semibold">Tickets</h2>
      <ul className="space-y-2.5">
        {booking.tickets.map((t, i) => (
          <li key={t.id}>
            <Link to={`/tickets/${t.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 transition-colors hover:border-primary/40">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-raised font-mono text-sm text-muted">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t.ticketType}</p>
                <p className="font-mono text-sm tracking-wider text-muted">{t.reference}</p>
              </div>
              <TicketStatus status={t.status} />
              <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>

      <Card className="mt-6 p-4">
        <dl className="space-y-2 text-[15px]">
          <div className="flex justify-between gap-4"><dt className="text-muted">Booked on</dt><dd>{formatLongDate(booking.createdAt)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-muted">Total (simulated payment)</dt><dd className="font-semibold">{money(booking.totalCents)}</dd></div>
          {booking.cancelledAt && <div className="flex justify-between gap-4"><dt className="text-muted">Cancelled on</dt><dd>{formatLongDate(booking.cancelledAt)}</dd></div>}
        </dl>
      </Card>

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
