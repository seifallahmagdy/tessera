import { Link } from 'react-router';
import { Clock, MapPin } from 'lucide-react';
import { categoryLabel } from '@tessera/shared/constants.js';
import { dateParts, formatDate, formatTime, money, relativeDay } from '@tessera/shared/format.js';
import { Badge, EventImage, Stars } from '@tessera/shared/ui.jsx';

export function availability(event) {
  if (event.remaining === 0) return { tone: 'danger', label: 'Sold out' };
  if (event.capacity > 0 && event.remaining / event.capacity <= 0.15) return { tone: 'warning', label: `Only ${event.remaining} left` };
  return null;
}

export default function EventCard({ event, index = 0 }) {
  const { day, month } = dateParts(event.startsAt);
  const status = availability(event);
  return (
    <Link to={`/events/${event.id}`} className="group block rounded-card" style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}>
      <article className="flex h-full animate-rise flex-col overflow-hidden rounded-card border border-line bg-surface shadow-card transition-[transform,border-color] duration-300 group-hover:-translate-y-1 group-hover:border-primary/40">
        <div className="relative aspect-[16/10] overflow-hidden">
          <EventImage src={event.imageUrl} category={event.category} className="size-full transition-transform duration-500 group-hover:scale-[1.04]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/10" />
          <div className="absolute left-3 top-3 rounded-xl bg-bg/85 px-2.5 pb-1.5 pt-1 text-center leading-none ring-1 ring-white/10 backdrop-blur" aria-hidden="true">
            <div className="text-[10px] font-bold tracking-[0.14em] text-primary-ink">{month}</div>
            <div className="font-display text-[22px] font-bold">{day}</div>
          </div>
          <span className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur">
            {categoryLabel(event.category)}
          </span>
        </div>
        <div className="flex flex-1 flex-col p-4">
          <h3 className="line-clamp-2 text-[17px] font-semibold leading-snug">{event.title}</h3>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
            <Clock className="size-4 shrink-0" aria-hidden="true" />
            {relativeDay(event.startsAt) ?? formatDate(event.startsAt)} · {formatTime(event.startsAt)}
          </p>
          <p className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <MapPin className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{event.venue}</span>
          </p>
          <div className="mt-auto flex items-center justify-between gap-2 pt-4">
            <span className="text-[15px]">
              {event.minPriceCents === 0 ? (
                <span className="font-semibold text-success">Free entry</span>
              ) : (
                <>
                  <span className="text-muted">From </span>
                  <span className="font-semibold">{money(event.minPriceCents)}</span>
                </>
              )}
            </span>
            {status ? (
              <Badge tone={status.tone}>{status.label}</Badge>
            ) : (
              event.avgRating != null && <Stars value={event.avgRating} size="size-3.5" />
            )}
          </div>
        </div>
      </article>
    </Link>
  );
}

export function EventCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface" aria-hidden="true">
      <div className="aspect-[16/10] animate-pulse bg-raised" />
      <div className="space-y-2.5 p-4">
        <div className="h-5 w-4/5 animate-pulse rounded bg-raised" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-raised" />
        <div className="h-4 w-2/3 animate-pulse rounded bg-raised" />
        <div className="h-5 w-1/3 animate-pulse rounded bg-raised pt-4" />
      </div>
    </div>
  );
}
