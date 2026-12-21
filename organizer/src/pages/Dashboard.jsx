import { Link } from 'react-router';
import { ArrowRight, CalendarPlus, CircleDollarSign, Inbox, Package, ScanLine, Ticket } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { formatDate, formatDateTime, formatTime, money, plural, timeAgo } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Button, Card, EmptyState, ErrorState, EventImage, Skeleton } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import { BookingBadge, Meter, StatTile } from '../components/bits.jsx';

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

        <section aria-labelledby="recent-title">
          <h2 id="recent-title" className="mb-3 text-lg font-semibold">Recent bookings</h2>
          <Card>
            {loading && !data ? (
              <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
            ) : data.recentBookings.length === 0 ? (
              <EmptyState icon={Inbox} title="No bookings yet">New bookings show up here as they happen.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {data.recentBookings.map((b) => (
                  <li key={b.id}>
                    <Link to={`/events/${b.eventId}`} className="block p-3.5 transition-colors hover:bg-raised/60 sm:px-4">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 truncate font-semibold">{b.attendeeName}</p>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{money(b.totalCents)}</span>
                      </div>
                      <p className="truncate text-sm text-muted">{plural(b.tickets, 'ticket')} · {b.eventTitle}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <BookingBadge status={b.status} />
                        <span className="text-xs text-muted" title={`${formatDate(b.createdAt)} ${formatTime(b.createdAt)}`}>{timeAgo(b.createdAt)}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>
      </div>
    </div>
  );
}
