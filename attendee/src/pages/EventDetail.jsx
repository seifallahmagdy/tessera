import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, CalendarDays, Flag, MapPin, Ticket } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { categoryLabel, ORGANIZER_FLAG_REASONS } from '@tessera/shared/constants.js';
import { formatLongDate, formatTime, money, plural } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Avatar, Button, Card, ErrorState, EventImage, FlagDialog, Skeleton, useToast } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import Reviews from '../components/Reviews.jsx';
import TicketSelector from '../components/TicketSelector.jsx';

function DetailSkeleton() {
  return (
    <div className="lg:px-6 lg:pt-6" aria-busy="true">
      <Skeleton className="aspect-[4/3] max-h-[55vh] w-full rounded-none sm:aspect-[21/9] lg:rounded-3xl" />
      <div className="space-y-3 px-4 pt-5 sm:px-6 lg:px-0">
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
        <Skeleton className="h-5 w-2/3" />
      </div>
    </div>
  );
}

export default function EventDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: event, error, loading, reload, setData } = useAsync(() => api.get(`/events/${id}`).then((r) => r.event), [id, user?.id]);
  const [quantities, setQuantities] = useState({});
  const [reporting, setReporting] = useState(false);
  useDocumentTitle(event ? `${event.title} · Tessera` : 'Event · Tessera');

  if (loading && !event) return <DetailSkeleton />;
  if (error && !event) {
    return (
      <div className="px-4 pt-8">
        <ErrorState error={error} onRetry={error.status === 404 ? undefined : reload} title={error.status === 404 ? 'Event not found' : undefined} />
      </div>
    );
  }

  const started = new Date(event.startsAt) <= new Date();
  const cancelled = event.status === 'cancelled';
  const bookable = !started && !cancelled && event.remaining > 0;
  const selected = event.ticketTypes.filter((t) => quantities[t.id] > 0);
  const count = selected.reduce((n, t) => n + quantities[t.id], 0);
  const total = selected.reduce((sum, t) => sum + t.priceCents * quantities[t.id], 0);
  const viewer = event.viewer;

  function checkout() {
    const items = selected.map((t) => `${t.id}x${quantities[t.id]}`).join(',');
    navigate(`/events/${event.id}/checkout?items=${items}`);
  }

  const ticketPanel = (
    <Card id="tickets" className="scroll-mt-24 p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <Ticket className="size-5 text-primary-ink" aria-hidden="true" /> Tickets
      </h2>
      {cancelled ? (
        <p className="text-[15px] text-muted">Ticket sales have stopped because this event was cancelled.</p>
      ) : started ? (
        <p className="text-[15px] text-muted">Ticket sales have closed for this event.</p>
      ) : (
        <TicketSelector types={event.ticketTypes} quantities={quantities} onChange={setQuantities} disabled={!bookable} />
      )}
      {bookable && (
        <div className="mt-4 hidden items-center justify-between gap-4 border-t border-line pt-4 lg:flex">
          <div>
            <p className="text-sm text-muted">{count ? plural(count, 'ticket') : 'Select tickets'}</p>
            <p className="text-xl font-bold">{count ? money(total) : '—'}</p>
          </div>
          <Button size="lg" onClick={checkout} disabled={!count}>Continue</Button>
        </div>
      )}
    </Card>
  );

  return (
    <div className="lg:px-6 lg:pt-6">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-x-10">
        <div className="lg:col-start-1">
          <div className="relative overflow-hidden lg:rounded-3xl">
            <EventImage src={event.imageUrl} category={event.category} alt="" loading="eager" className="aspect-[4/3] max-h-[56vh] w-full sm:aspect-[21/9]" />
            <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/10 to-transparent lg:from-black/40" />
            <button
              type="button"
              onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
              className="absolute left-4 top-4 grid size-11 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md transition-colors hover:bg-black/65"
              aria-label="Back"
            >
              <ArrowLeft className="size-5" />
            </button>
            <span className="absolute right-4 top-4 rounded-full bg-black/50 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md">{categoryLabel(event.category)}</span>
          </div>

          <div className="relative -mt-10 px-4 sm:px-6 lg:mt-6 lg:px-0">
            <h1 className="text-[1.75rem] font-bold leading-tight sm:text-4xl">{event.title}</h1>
            <ul className="mt-4 space-y-3 text-[15px]">
              <li className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised text-primary-ink"><CalendarDays className="size-5" aria-hidden="true" /></span>
                <span>
                  <span className="block font-semibold">{formatLongDate(event.startsAt)}</span>
                  <span className="text-muted">Starts at {formatTime(event.startsAt)}</span>
                </span>
              </li>
              <li className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-raised text-primary-ink"><MapPin className="size-5" aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="block font-semibold">{event.venue}</span>
                  <a className="text-sm text-primary-ink hover:underline" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue)}`} target="_blank" rel="noreferrer">
                    Open in Maps
                  </a>
                </span>
              </li>
            </ul>

            <div className="mt-5 space-y-3">
              {cancelled && (
                <Alert title="This event has been cancelled">
                  {event.cancelReason} All bookings were cancelled automatically and their tickets no longer work.
                </Alert>
              )}
              {!cancelled && started && <Alert tone="neutral" title="This event has already started">Bookings are closed.</Alert>}
              {viewer?.activeTickets > 0 && (
                <Alert
                  tone="success"
                  title={`You're going · ${plural(viewer.activeTickets, 'ticket')}`}
                  action={<Button as={Link} to="/tickets" size="sm" variant="secondary" icon={Ticket}>Open my tickets</Button>}
                />
              )}
              {!cancelled && !started && event.remaining === 0 && <Alert tone="warning" title="Sold out">Every ticket for this event has been booked.</Alert>}
            </div>
          </div>
        </div>

        <aside className="mt-6 px-4 sm:px-6 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:px-0">{ticketPanel}</aside>

        <div className="px-4 sm:px-6 lg:col-start-1 lg:px-0">
          <section className="mt-8" aria-labelledby="about-title">
            <h2 id="about-title" className="text-xl font-semibold">About this event</h2>
            <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink/85 sm:text-base">{event.description}</p>
          </section>

          <Card className="mt-6 flex flex-wrap items-center gap-3 p-4">
            <Avatar name={event.organizerName} className="size-11" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-muted">Organized by</p>
              <p className="truncate font-semibold">{event.organizerName}</p>
            </div>
            {viewer?.hasBooked &&
              (viewer.reportedOrganizer ? (
                <span className="text-sm text-muted">You reported this organizer</span>
              ) : (
                <Button variant="ghost" size="sm" icon={Flag} onClick={() => setReporting(true)}>Report organizer</Button>
              ))}
          </Card>

          <Reviews key={event.id} event={event} onRated={(r) => setData((e) => ({ ...e, avgRating: r.avgRating, ratingCount: r.ratingCount, viewer: { ...e.viewer, myRating: r.myRating } }))} />
        </div>
      </div>

      {bookable && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm text-muted">{count ? plural(count, 'ticket') : event.minPriceCents === 0 ? 'Free entry' : 'From'}</p>
              <p className="truncate text-lg font-bold">{count ? money(total) : money(event.minPriceCents)}</p>
            </div>
            {count ? (
              <Button size="lg" onClick={checkout}>Continue</Button>
            ) : (
              <Button size="lg" onClick={() => document.getElementById('tickets').scrollIntoView({ behavior: 'smooth', block: 'center' })}>Get tickets</Button>
            )}
          </div>
        </div>
      )}
      {cancelled && (
        <p className="mt-8 flex items-center justify-center gap-2 text-sm text-muted">
          <Ban className="size-4" aria-hidden="true" /> Cancelled events stay visible so ticket holders can see what happened.
        </p>
      )}

      <FlagDialog
        open={reporting}
        onClose={() => setReporting(false)}
        title="Report organizer"
        description={`Tell us what went wrong with ${event.organizerName}.`}
        reasons={ORGANIZER_FLAG_REASONS}
        onSubmit={async (body) => {
          await api.post(`/events/${event.id}/flag-organizer`, body);
          setData((e) => ({ ...e, viewer: { ...e.viewer, reportedOrganizer: true } }));
          toast('Report sent. Thank you for letting us know.');
        }}
      />
    </div>
  );
}
