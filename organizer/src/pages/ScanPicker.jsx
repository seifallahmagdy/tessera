import { Link } from 'react-router';
import { CalendarX, ScanLine } from 'lucide-react';
import { formatDateTime, relativeDay } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Button, Card, EmptyState, ErrorState, EventImage, Skeleton } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import { Meter } from '../components/bits.jsx';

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
