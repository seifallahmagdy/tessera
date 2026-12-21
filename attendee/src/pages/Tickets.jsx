import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, MapPin, QrCode, Ticket } from 'lucide-react';
import { formatDate, formatTime, plural, relativeDay } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Button, Card, cx, EmptyState, ErrorState, EventImage, Skeleton } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import { BookingStatus, isUpcoming } from '../components/BookingBits.jsx';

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
