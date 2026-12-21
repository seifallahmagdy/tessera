import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, Ban, ChevronLeft, ChevronRight, Crown, Download, Printer, ScanLine, Sun, WifiOff } from 'lucide-react';
import { formatLongDate, formatTime } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Badge, Button, cx, ErrorState, EventImage, LogoMark, PageSpinner, useToast } from '@tessera/shared/ui.jsx';
import { api, TICKET_CACHE } from '../api.js';
import QrCode, { downloadQr } from '../components/QrCode.jsx';
import { isPremium } from '../components/TicketSelector.jsx';

const ART_HEIGHT = 176; // px, matches h-44 below
const NOTCH_Y = ART_HEIGHT + 14;
const NOTCH_MASK = `radial-gradient(circle 13px at 0 ${NOTCH_Y}px, #0000 97%, #000) left / 51% 100% no-repeat,
  radial-gradient(circle 13px at 100% ${NOTCH_Y}px, #0000 97%, #000) right / 51% 100% no-repeat`;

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

function Detail({ label, children, wide }) {
  return (
    <div className={cx('min-w-0', wide && 'col-span-2')}>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</dt>
      <dd className="mt-0.5 break-words font-semibold leading-snug">{children}</dd>
    </div>
  );
}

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

  return (
    <div className="mx-auto max-w-[420px]">
      <div className="no-print mb-4 flex items-center justify-between gap-2">
        <Link to="/tickets" className="inline-flex h-10 items-center gap-1.5 rounded-lg text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden="true" /> My tickets
        </Link>
        {ticket.siblings.length > 1 && (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" disabled={!prev} onClick={() => navigate(`/tickets/${prev}`, { replace: true })} aria-label="Previous ticket">
              <ChevronLeft className="size-5" />
            </Button>
            <span className="min-w-[6.5rem] text-center text-sm font-semibold tabular-nums" aria-live="polite">
              Ticket {position + 1} of {ticket.siblings.length}
            </span>
            <Button variant="ghost" size="icon" disabled={!next} onClick={() => navigate(`/tickets/${next}`, { replace: true })} aria-label="Next ticket">
              <ChevronRight className="size-5" />
            </Button>
          </div>
        )}
      </div>

      {data.offline && (
        <Alert tone="warning" className="no-print mb-4" title="You're offline">
          Showing the copy saved on this phone. Its check-in status may be out of date, but the QR code is the same.
        </Alert>
      )}

      <article
        className={cx('print-pass animate-rise overflow-hidden rounded-[28px] bg-surface shadow-pop', premium ? 'ring-1 ring-gold/45' : 'ring-1 ring-line')}
        style={{ WebkitMask: NOTCH_MASK, mask: NOTCH_MASK }}
        aria-label={`Ticket for ${ticket.eventTitle}`}
      >
        <div className="relative h-44">
          <EventImage src={ticket.imageUrl} category={ticket.category} className="absolute inset-0 size-full" loading="eager" />
          <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/60 to-black/20" />
          {premium && <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-gold-deep via-gold to-gold-deep" />}
          <div className="absolute inset-x-4 top-4 flex items-center justify-between">
            <span className="flex items-center gap-1.5 rounded-full bg-black/45 py-1 pl-1 pr-2.5 text-xs font-bold text-white backdrop-blur">
              <LogoMark className="size-5" /> Tessera
            </span>
            {premium ? <Badge tone="gold" icon={Crown} className="bg-black/50 backdrop-blur">{ticket.ticketType}</Badge> : <Badge className="bg-black/50 text-white ring-white/15 backdrop-blur">{ticket.ticketType}</Badge>}
          </div>
          <div className="absolute inset-x-5 bottom-3">
            <h1 className="line-clamp-2 text-[22px] font-bold leading-tight">{ticket.eventTitle}</h1>
            <p className="mt-0.5 truncate text-sm text-ink/80">{ticket.organizerName}</p>
          </div>
        </div>

        <div className="relative h-7" aria-hidden="true">
          <div className="absolute inset-x-6 top-1/2 border-t-2 border-dashed border-line" />
        </div>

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

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 border-t border-line bg-raised/40 px-5 py-4 text-[15px]">
          <Detail label="Attendee">{ticket.attendeeName}</Detail>
          <Detail label="Ticket">{ticket.ticketType}</Detail>
          <Detail label="Date">{formatLongDate(ticket.startsAt)}</Detail>
          <Detail label="Time">{formatTime(ticket.startsAt)}</Detail>
          <Detail label="Venue" wide>{ticket.venue}</Detail>
          <Detail label="Booking">
            <Link to={`/bookings/${ticket.bookingId}`} className="font-mono text-primary-ink hover:underline">{ticket.bookingReference}</Link>
          </Detail>
        </dl>
      </article>

      {ticket.qr && (
        <div className="no-print mt-4 grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            icon={Download}
            onClick={() => downloadQr(ticket.qr, `tessera-${ticket.reference}.png`).then(() => toast('QR code saved'), () => toast("Couldn't save the QR code", 'error'))}
          >
            Save QR
          </Button>
          <Button variant="secondary" icon={Printer} onClick={() => window.print()}>Print</Button>
        </div>
      )}
      {ticket.status === 'valid' && (
        <p className="no-print mt-4 flex items-start justify-center gap-2 px-4 text-center text-sm text-muted">
          <Sun className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> Turn your screen brightness up at the door. Each person needs their own ticket.
        </p>
      )}
      {data.offline && (
        <p className="no-print mt-3 flex items-center justify-center gap-1.5 text-xs text-muted">
          <WifiOff className="size-3.5" aria-hidden="true" /> Offline copy
        </p>
      )}
    </div>
  );
}
