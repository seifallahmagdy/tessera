import { Crown, Minus, Plus } from 'lucide-react';
import { MAX_TICKETS_PER_BOOKING } from '@tessera/shared/constants.js';
import { money } from '@tessera/shared/format.js';
import { cx } from '@tessera/shared/ui.jsx';

export const isPremium = (name) => /vip|premium|box|front row|backstage|deck/i.test(name);

function Stepper({ label, value, max, onChange }) {
  const btn = 'grid size-11 place-items-center rounded-xl border border-line bg-raised text-ink transition-colors hover:border-muted/50 disabled:opacity-35 disabled:hover:border-line';
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={`${label} quantity`}>
      <button type="button" className={btn} onClick={() => onChange(value - 1)} disabled={value === 0} aria-label={`Remove one ${label} ticket`}>
        <Minus className="size-4" />
      </button>
      <output className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite" aria-label={`${value} ${label} selected`}>
        {value}
      </output>
      <button type="button" className={btn} onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`Add one ${label} ticket`}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

// Purely a selection UI: the server re-validates quantities and prices when the booking is made.
export default function TicketSelector({ types, quantities, onChange, disabled }) {
  const total = Object.values(quantities).reduce((a, b) => a + b, 0);
  return (
    <ul className="space-y-2.5">
      {types.map((t) => {
        const qty = quantities[t.id] ?? 0;
        const soldOut = t.remaining === 0;
        const max = Math.min(t.remaining, qty + MAX_TICKETS_PER_BOOKING - total);
        return (
          <li key={t.id} className={cx('flex items-center gap-3 rounded-2xl border p-3.5 transition-colors', qty > 0 ? 'border-primary/60 bg-primary/8' : 'border-line bg-raised/40', soldOut && 'opacity-60')}>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-semibold">
                {isPremium(t.name) && <Crown className="size-4 shrink-0 text-gold" aria-hidden="true" />}
                <span className="truncate">{t.name}</span>
              </p>
              <p className="mt-0.5 text-sm">
                <span className="font-semibold text-ink">{money(t.priceCents)}</span>
                <span className={cx('ml-2', soldOut ? 'text-danger' : t.remaining <= 10 ? 'text-warning' : 'text-muted')}>
                  {soldOut ? 'Sold out' : t.remaining <= 10 ? `${t.remaining} left` : 'Available'}
                </span>
              </p>
            </div>
            {!disabled && !soldOut && <Stepper label={t.name} value={qty} max={max} onChange={(n) => onChange({ ...quantities, [t.id]: Math.max(0, n) })} />}
          </li>
        );
      })}
      {total >= MAX_TICKETS_PER_BOOKING && <li className="px-1 text-sm text-muted">You can book up to {MAX_TICKETS_PER_BOOKING} tickets per order.</li>}
    </ul>
  );
}
