import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import {
  CircleAlert, CircleCheck, GraduationCap, Laptop, Laugh, LoaderCircle, Music, Palette, RefreshCw, Star, Trophy, Users, UtensilsCrossed, X,
} from 'lucide-react';
import { assetUrl } from './api.js';
import { ATTENDEE_FLAG_REASONS } from './constants.js';

export const cx = (...classes) => classes.filter(Boolean).join(' ');

// ---- Brand ------------------------------------------------------------------------------------

// The Tessera ticket mark. Same geometry and colours as shared/src/intro/tessera-mark.svg;
// the sparkle and perforation are cut out, so the page background shows through them.
const TICKET_MARK =
  'M14 0H98A14 14 0 0 1 112 14V25A9 9 0 0 0 112 43V54A14 14 0 0 1 98 68H14A14 14 0 0 1 0 54V43A9 9 0 0 0 0 25V14A14 14 0 0 1 14 0ZM39 19C40.5 28.2 43.8 31.5 54 34C43.8 36.5 40.5 39.8 39 49C37.5 39.8 34.2 36.5 24 34C34.2 31.5 37.5 28.2 39 19ZM78 7A1.5 1.5 0 0 1 79.5 8.5V11.5A1.5 1.5 0 0 1 78 13A1.5 1.5 0 0 1 76.5 11.5V8.5A1.5 1.5 0 0 1 78 7ZM78 19A1.5 1.5 0 0 1 79.5 20.5V23.5A1.5 1.5 0 0 1 78 25A1.5 1.5 0 0 1 76.5 23.5V20.5A1.5 1.5 0 0 1 78 19ZM78 31A1.5 1.5 0 0 1 79.5 32.5V35.5A1.5 1.5 0 0 1 78 37A1.5 1.5 0 0 1 76.5 35.5V32.5A1.5 1.5 0 0 1 78 31ZM78 43A1.5 1.5 0 0 1 79.5 44.5V47.5A1.5 1.5 0 0 1 78 49A1.5 1.5 0 0 1 76.5 47.5V44.5A1.5 1.5 0 0 1 78 43ZM78 55A1.5 1.5 0 0 1 79.5 56.5V59.5A1.5 1.5 0 0 1 78 61A1.5 1.5 0 0 1 76.5 59.5V56.5A1.5 1.5 0 0 1 78 55Z';

export function LogoMark({ className = 'size-8' }) {
  const id = useId();
  return (
    <svg viewBox="0 -22 112 112" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="112" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#a48bff" />
          <stop offset="0.42" stopColor="#6c5ce7" />
          <stop offset="0.72" stopColor="#3d7cf5" />
          <stop offset="1" stopColor="#2fd3e6" />
        </linearGradient>
      </defs>
      <path d={TICKET_MARK} fill={`url(#${id})`} fillRule="evenodd" />
    </svg>
  );
}

export function Logo({ suffix, className = '' }) {
  return (
    <span className={cx('inline-flex items-center gap-2', className)}>
      <LogoMark className="size-8 shrink-0" />
      <span className="font-display text-xl font-bold tracking-tight text-ink">Tessera</span>
      {suffix && <span className="rounded-md bg-primary/12 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-primary-ink">{suffix}</span>}
    </span>
  );
}

// ---- Buttons ----------------------------------------------------------------------------------

const BUTTON_VARIANTS = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover shadow-[0_8px_24px_-10px_var(--t-primary)]',
  secondary: 'bg-raised text-ink border border-line hover:border-muted/50',
  ghost: 'text-ink hover:bg-raised',
  danger: 'bg-danger text-white hover:brightness-110',
  'danger-soft': 'bg-danger-soft text-danger hover:brightness-110',
};
const BUTTON_SIZES = {
  sm: 'h-9 px-3 text-sm gap-1.5 rounded-lg',
  md: 'h-11 px-4 text-[15px] gap-2 rounded-xl',
  lg: 'h-13 px-6 text-base gap-2 rounded-xl',
  icon: 'size-11 rounded-xl',
};

export function Button({ as: Comp = 'button', variant = 'primary', size = 'md', loading = false, icon: Icon, className, children, disabled, ...props }) {
  const isButton = Comp === 'button';
  return (
    <Comp
      className={cx(
        'inline-flex select-none items-center justify-center font-semibold whitespace-nowrap transition-[background-color,border-color,filter,transform] duration-150 active:scale-[.98]',
        'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...(isButton ? { type: props.type ?? 'button', disabled: disabled || loading } : { 'aria-disabled': disabled || undefined })}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle className="size-[18px] shrink-0 animate-spin" aria-hidden="true" /> : Icon && <Icon className="size-[18px] shrink-0" aria-hidden="true" />}
      {children}
    </Comp>
  );
}

// ---- Form controls ------------------------------------------------------------------------------

const CONTROL =
  'block w-full rounded-xl border bg-raised px-3.5 text-[16px] text-ink placeholder:text-muted/70 transition-[border-color,box-shadow] focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/20 disabled:opacity-60';

function FieldShell({ id, label, hint, error, optional, children, className }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="mb-1.5 flex items-baseline justify-between gap-2 text-sm font-medium text-ink">
          {label}
          {optional && <span className="text-xs font-normal text-muted">Optional</span>}
        </label>
      )}
      {children}
      {(error || hint) && (
        <p id={`${id}-desc`} className={cx('mt-1.5 flex items-start gap-1.5 text-sm', error ? 'text-danger' : 'text-muted')}>
          {error && <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
          {error || hint}
        </p>
      )}
    </div>
  );
}

function useFieldProps({ id, error, hint }) {
  const auto = useId();
  const fieldId = id ?? auto;
  return {
    fieldId,
    aria: { id: fieldId, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${fieldId}-desc` : undefined },
    border: error ? 'border-danger' : 'border-line',
  };
}

export function Input({ label, hint, error, optional, className, inputClassName, id, ...props }) {
  const { fieldId, aria, border } = useFieldProps({ id, error, hint });
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional} className={className}>
      <input className={cx(CONTROL, border, 'h-12', inputClassName)} {...aria} {...props} />
    </FieldShell>
  );
}

export function Textarea({ label, hint, error, optional, className, id, rows = 4, ...props }) {
  const { fieldId, aria, border } = useFieldProps({ id, error, hint });
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} optional={optional} className={className}>
      <textarea rows={rows} className={cx(CONTROL, border, 'py-3 leading-relaxed')} {...aria} {...props} />
    </FieldShell>
  );
}

export function Select({ label, hint, error, className, id, children, ...props }) {
  const { fieldId, aria, border } = useFieldProps({ id, error, hint });
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} className={className}>
      <select className={cx(CONTROL, border, 'h-12 appearance-none bg-[length:16px] bg-[right_14px_center] bg-no-repeat pr-10')} style={{ backgroundImage: CHEVRON }} {...aria} {...props}>
        {children}
      </select>
    </FieldShell>
  );
}
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

// ---- Feedback ---------------------------------------------------------------------------------

const TONES = {
  neutral: 'bg-raised text-muted ring-1 ring-inset ring-line',
  primary: 'bg-primary/15 text-primary-ink',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  gold: 'bg-gold/15 text-gold ring-1 ring-inset ring-gold/30',
};

export function Badge({ tone = 'neutral', icon: Icon, className, children }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold leading-none', TONES[tone], className)}>
      {Icon && <Icon className="size-3.5" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Alert({ tone = 'danger', title, children, action, className }) {
  const Icon = tone === 'success' ? CircleCheck : CircleAlert;
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('flex gap-3 rounded-xl p-3.5 text-sm', TONES[tone], className)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(title && 'mt-0.5', 'opacity-90')}>{children}</div>}
        {action && <div className="mt-2.5">{action}</div>}
      </div>
    </div>
  );
}

export function Spinner({ className = 'size-6', label = 'Loading' }) {
  return <LoaderCircle className={cx('animate-spin text-muted', className)} role="status" aria-label={label} />;
}

export function PageSpinner() {
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <Spinner className="size-8" />
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-lg bg-raised', className)} aria-hidden="true" />;
}

export function EmptyState({ icon: Icon, title, children, action, className }) {
  return (
    <div className={cx('flex flex-col items-center px-6 py-14 text-center', className)}>
      {Icon && (
        <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-raised text-muted ring-1 ring-line">
          <Icon className="size-6" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <p className="mt-1.5 max-w-sm text-[15px] text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "We couldn't load this" }) {
  return (
    <EmptyState icon={CircleAlert} title={title} action={onRetry && <Button variant="secondary" icon={RefreshCw} onClick={onRetry}>Try again</Button>}>
      {error?.message}
    </EmptyState>
  );
}

export function Card({ as: Comp = 'div', className, children, ...props }) {
  return (
    <Comp className={cx('rounded-card border border-line bg-surface shadow-card', className)} {...props}>
      {children}
    </Comp>
  );
}

export function Stars({ value, size = 'size-4', className }) {
  return (
    <span className={cx('inline-flex items-center gap-0.5', className)} role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={cx(size, n <= Math.round(value) ? 'fill-gold text-gold' : 'text-muted/40')} aria-hidden="true" />
      ))}
    </span>
  );
}

export function Avatar({ name, className }) {
  const letters = (name ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
  return (
    <span className={cx('grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-accent text-[13px] font-bold text-white', className)} aria-hidden="true">
      {letters}
    </span>
  );
}

// ---- Dialogs ----------------------------------------------------------------------------------

// Native <dialog>: focus trapping, Escape and inert background come from the browser.
// On phones it docks to the bottom like a sheet; on larger screens it is centred.
export function Dialog({ open, onClose, title, description, children, footer, wide = false }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx(
        'w-full max-w-none border-0 bg-transparent p-0 text-ink',
        'mt-auto mb-0 sm:m-auto sm:w-[calc(100%-2rem)]',
        wide ? 'sm:max-w-xl' : 'sm:max-w-md',
      )}
    >
      {open && (
        <div className="max-h-[88dvh] overflow-y-auto rounded-t-3xl border border-line bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-pop animate-rise sm:rounded-2xl sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
              {description && <p className="mt-1 text-[15px] text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="-m-2 grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink" aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
          {children}
          {footer && <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({ open, onClose, title, children, confirmLabel, cancelLabel = 'Keep it', tone = 'danger', onConfirm }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={confirm} loading={busy}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="space-y-3 text-[15px] text-muted">{children}</div>
      {error && <Alert className="mt-4">{error.message}</Alert>}
    </Dialog>
  );
}

// Report dialog shared by both flagging flows (attendee -> organizer, organizer -> attendee).
export function FlagDialog({ open, onClose, title, description, reasons = ATTENDEE_FLAG_REASONS, onSubmit }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const groupId = useId();
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ reason, details: details.trim() || undefined });
      setReason('');
      setDetails('');
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} title={title} description={description}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset>
          <legend id={groupId} className="mb-2 text-sm font-medium">Reason</legend>
          <div className="space-y-2">
            {reasons.map((r) => (
              <label key={r.id} className={cx('flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[15px] transition-colors', reason === r.id ? 'border-primary bg-primary/10' : 'border-line hover:border-muted/50')}>
                <input type="radio" name={groupId} value={r.id} checked={reason === r.id} onChange={() => setReason(r.id)} className="size-4 accent-[var(--t-primary)]" required />
                {r.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Textarea
          label="Details"
          optional={reason !== 'other'}
          rows={3}
          maxLength={500}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          error={error?.field === 'details' ? error.message : undefined}
          hint="Reports are private. They're shared with the Tessera team, not with the person you report."
          required={reason === 'other'}
        />
        {error && error.field !== 'details' && <Alert>{error.message}</Alert>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={!reason}>Submit report</Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---- Toasts -----------------------------------------------------------------------------------

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, tone = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 text-sm font-medium shadow-pop animate-rise">
            {t.tone === 'success' ? <CircleCheck className="size-5 shrink-0 text-success" aria-hidden="true" /> : <CircleAlert className="size-5 shrink-0 text-danger" aria-hidden="true" />}
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---- Event imagery ----------------------------------------------------------------------------

const CATEGORY_ICONS = { music: Music, tech: Laptop, arts: Palette, sports: Trophy, food: UtensilsCrossed, comedy: Laugh, workshops: GraduationCap, community: Users };
export const CategoryIcon = ({ category, ...props }) => {
  const Icon = CATEGORY_ICONS[category] ?? Music;
  return <Icon {...props} />;
};

// Falls back to branded artwork when an image is missing or fails to load (e.g. offline).
export function EventImage({ src, category, alt = '', className, loading = 'lazy' }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className={cx('grid place-items-center bg-[radial-gradient(120%_120%_at_0%_0%,#7c6cf6_0%,#2a2f6b_45%,#0b1226_100%)]', className)} role={alt ? 'img' : undefined} aria-label={alt || undefined}>
        <CategoryIcon category={category} className="size-10 text-white/70" aria-hidden="true" />
      </div>
    );
  }
  return <img src={assetUrl(src)} alt={alt} loading={loading} decoding="async" onError={() => setFailed(true)} className={cx('object-cover', className)} />;
}
