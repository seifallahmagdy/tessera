import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Ban, CalendarDays, CircleDollarSign, ExternalLink, Flag, MapPin, Pencil, ScanLine, Search, Ticket, Users } from 'lucide-react';
import { ATTENDEE_FLAG_REASONS, categoryLabel } from '@tessera/shared/constants.js';
import { formatDateTime, formatTime, money, plural, timeAgo } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, ErrorState, EventImage, FlagDialog, PageSpinner, Select, Textarea, useToast } from '@tessera/shared/ui.jsx';
import { api, ATTENDEE_URL } from '../api.js';
import { BookingBadge, EventStateBadge, Meter, StatTile, TicketBadge } from '../components/bits.jsx';
import { Segmented } from './Events.jsx';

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

      {!cancelled && !started && (
        <section className="mt-10 rounded-card border border-danger/25 bg-danger-soft/40 p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-semibold text-danger"><Ban className="size-5" aria-hidden="true" /> Cancel event</h2>
          <p className="mt-1 text-[15px] text-muted">Stops sales, cancels every booking and invalidates all unused tickets. Attendees see your message.</p>
          <Button variant="danger-soft" className="mt-3" onClick={() => setCancelling(true)}>Cancel this event…</Button>
        </section>
      )}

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

      <FlagDialog
        open={Boolean(flagging)}
        onClose={() => setFlagging(null)}
        title={`Report ${flagging?.attendeeName ?? 'attendee'}`}
        description="For no-shows, disruptive behaviour or ticket misuse at this event."
        reasons={ATTENDEE_FLAG_REASONS}
        onSubmit={async (body) => {
          await api.post(`/organizer/events/${event.id}/flags`, { attendeeId: flagging.attendeeId, ...body });
          toast('Report submitted');
          roster.reload();
        }}
      />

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
