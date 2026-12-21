import { Ban, CircleCheck, Clock } from 'lucide-react';
import { Badge, Card, cx } from '@tessera/shared/ui.jsx';

// Single ratio against a limit: fill in the primary hue, track a lighter step of the same hue.
export function Meter({ value, max, label, className }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={cx('h-2 overflow-hidden rounded-full bg-primary/12', className)} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function StatTile({ label, value, detail, meter, icon: Icon }) {
  return (
    <Card className="p-4 sm:p-5">
      <p className="flex items-center gap-2 text-sm font-medium text-muted">
        {Icon && <Icon className="size-4" aria-hidden="true" />}
        {label}
      </p>
      {/* money() joins "EGP" and the amount with a no-break space; a long amount must wrap, not leave the card. */}
      <p className="mt-2 text-[22px] font-semibold leading-tight tracking-tight wrap-anywhere sm:text-3xl">{String(value).replace('\u00a0', ' ')}</p>
      {meter && <Meter {...meter} className="mt-3" />}
      {detail && <p className="mt-2 text-sm text-muted">{detail}</p>}
    </Card>
  );
}

export function eventState(event) {
  if (event.status === 'cancelled') return { tone: 'danger', label: 'Cancelled', key: 'cancelled' };
  if (new Date(event.startsAt) <= new Date()) return { tone: 'neutral', label: 'Ended', key: 'past' };
  if (event.capacity > 0 && event.sold >= event.capacity) return { tone: 'warning', label: 'Sold out', key: 'upcoming' };
  return { tone: 'success', label: 'On sale', key: 'upcoming' };
}

export const EventStateBadge = ({ event }) => {
  const s = eventState(event);
  return <Badge tone={s.tone}>{s.label}</Badge>;
};

const TICKET = {
  valid: { tone: 'neutral', label: 'Not checked in', icon: Clock },
  used: { tone: 'success', label: 'Checked in', icon: CircleCheck },
  cancelled: { tone: 'danger', label: 'Cancelled', icon: Ban },
};
export const TicketBadge = ({ status }) => {
  const s = TICKET[status];
  return <Badge tone={s.tone} icon={s.icon}>{s.label}</Badge>;
};

const BOOKING = { confirmed: ['success', 'Confirmed'], cancelled: ['neutral', 'Cancelled by attendee'], event_cancelled: ['danger', 'Event cancelled'] };
export const BookingBadge = ({ status }) => <Badge tone={BOOKING[status][0]}>{BOOKING[status][1]}</Badge>;

