import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRight, CalendarDays, CalendarX, QrCode, Search, X } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { CATEGORIES } from '@tessera/shared/constants.js';
import { formatTime, plural, relativeDay, formatDate } from '@tessera/shared/format.js';
import { useAsync, useDebounced, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Button, CategoryIcon, cx, EmptyState, ErrorState, EventImage } from '@tessera/shared/ui.jsx';
import { api, ORGANIZER_URL } from '../api.js';
import EventCard, { EventCardSkeleton } from '../components/EventCard.jsx';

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

function Chip({ active, onClick, children, icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'flex h-10 shrink-0 snap-start items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors',
        active ? 'border-transparent bg-ink text-bg' : 'border-line bg-surface text-muted hover:border-muted/50 hover:text-ink',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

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

  return (
    <div>
      <NextTicket />

      <section className="mb-6 sm:mb-8">
        <h1 className="max-w-xl text-[2rem] font-bold leading-[1.1] sm:text-5xl">
          Live in Cairo, <span className="bg-gradient-to-r from-primary-ink to-accent bg-clip-text text-transparent">one tap</span> from the door.
        </h1>
        <p className="mt-3 max-w-lg text-[15px] text-muted sm:text-base">Concerts, talks, food and comedy. Book in seconds and keep every ticket on your phone.</p>

        <form role="search" className="relative mt-6 max-w-2xl" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="event-search" className="sr-only">Search events</label>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            id="event-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search events, venues or organizers"
            autoComplete="off"
            enterKeyHint="search"
            className="h-14 w-full rounded-2xl border border-line bg-surface pl-12 pr-12 text-[16px] text-ink shadow-card placeholder:text-muted/80 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20 [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-xl text-muted hover:bg-raised hover:text-ink" aria-label="Clear search">
              <X className="size-5" />
            </button>
          )}
        </form>
      </section>

      <section aria-label="Filters" className="space-y-3">
        <div className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
          <Chip active={!category} onClick={() => update({ category: '' })}>All events</Chip>
          {CATEGORIES.map((c) => (
            <Chip key={c.id} active={category === c.id} onClick={() => update({ category: category === c.id ? '' : c.id })} icon={<CategoryIcon category={c.id} className="size-4" aria-hidden="true" />}>
              {c.label}
            </Chip>
          ))}
        </div>
        <div className="-mx-4 flex snap-x items-center gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
          {WHEN.map((w) => (
            <Chip key={w.id} active={when === w.id} onClick={() => update({ when: w.id, day: '' })}>{w.label}</Chip>
          ))}
          <label className={cx('relative flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors focus-within:ring-2 focus-within:ring-[var(--t-focus)]', when === 'date' ? 'border-transparent bg-ink text-bg' : 'border-line bg-surface text-muted hover:text-ink')}>
            <CalendarDays className="size-4" aria-hidden="true" />
            {when === 'date' && picked ? formatDate(`${picked}T12:00`) : 'Pick a date'}
            <input
              type="date"
              value={picked}
              min={new Date().toLocaleDateString('en-CA')}
              onChange={(e) => update({ when: e.target.value ? 'date' : '', day: e.target.value })}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label="Pick a date"
            />
          </label>
        </div>
      </section>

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
}
