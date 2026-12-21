import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarPlus, ChevronRight, Search } from 'lucide-react';
import { formatDateTime, money } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Button, Card, cx, EmptyState, ErrorState, EventImage, Skeleton } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import { EventStateBadge, eventState, Meter } from '../components/bits.jsx';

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

  return (
    <div>
      <h1 className="text-3xl font-bold">Events</h1>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segmented label="Event status" value={tab} onChange={setTab} options={TABS.map(([id, text]) => [id, text, data ? byTab(id).length : null])} />
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" aria-hidden="true" />
          <label htmlFor="event-filter" className="sr-only">Filter events</label>
          <input
            id="event-filter"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title or venue"
            className="h-11 w-full rounded-xl border border-line bg-surface pl-10 pr-3 text-[16px] placeholder:text-muted/70 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15"
          />
        </div>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_90px_24px] gap-4 border-b border-line bg-raised/50 px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-muted md:grid">
          <span>Event</span>
          <span>Tickets sold</span>
          <span>Checked in</span>
          <span className="text-right">Revenue</span>
          <span />
        </div>
        {loading && !data ? (
          <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>
        ) : error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : list.length === 0 ? (
          <EmptyState icon={CalendarPlus} title={q ? 'No events match' : `No ${tab} events`} action={tab === 'upcoming' && !q && <Button as={Link} to="/events/new">Create an event</Button>}>
            {q ? 'Try a different search.' : tab === 'upcoming' ? 'Events you publish will appear here.' : 'Nothing here yet.'}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((e) => (
              <li key={e.id}>
                <Link
                  to={`/events/${e.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 p-3.5 transition-colors hover:bg-raised/60 sm:px-4 md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.2fr)_minmax(0,1fr)_90px_24px]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <EventImage src={e.imageUrl} category={e.category} className="size-12 shrink-0 rounded-xl" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{e.title}</p>
                      <p className="truncate text-sm text-muted">{formatDateTime(e.startsAt)} · {e.venue}</p>
                    </div>
                  </div>
                  <div className="md:hidden"><EventStateBadge event={e} /></div>
                  <div className="col-span-2 md:col-span-1">
                    <div className="mb-1.5 flex items-center justify-between text-sm">
                      <span className="tabular-nums"><span className="font-semibold">{e.sold}</span><span className="text-muted"> / {e.capacity}</span></span>
                      <span className="hidden md:inline"><EventStateBadge event={e} /></span>
                    </div>
                    <Meter value={e.sold} max={e.capacity} label={`${e.title}: tickets sold`} />
                  </div>
                  <p className="text-sm tabular-nums text-muted md:text-ink"><span className="md:hidden">Checked in </span>{e.checkedIn} / {e.sold}</p>
                  <p className="text-right text-sm font-semibold tabular-nums">{money(e.revenueCents, { free: '—' })}</p>
                  <ChevronRight className="hidden size-5 text-muted md:block" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
