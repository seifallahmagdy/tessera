import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ImagePlus, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import { assetUrl } from '@tessera/shared/api.js';
import { CATEGORIES } from '@tessera/shared/constants.js';
import { useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Button, Card, cx, ErrorState, Input, PageSpinner, Select, Textarea, useToast } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';

const MAX_IMAGE = 3 * 1024 * 1024;
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const blankType = (name = '') => ({ key: Math.random(), name, price: '', quantity: '', sold: 0 });

function toForm(event) {
  const d = new Date(event.startsAt);
  return {
    title: event.title,
    description: event.description,
    category: event.category,
    date: localDate(d),
    time: localTime(d),
    venue: event.venue,
    imageUrl: event.imageUrl,
    ticketTypes: event.ticketTypes.map((t) => ({ key: t.id, id: t.id, name: t.name, price: String(t.priceCents / 100), quantity: String(t.quantity), sold: t.sold, issued: t.issued })),
  };
}

// Checks the form before it is sent; the server repeats every check, this just gives instant feedback.
function validate(form) {
  const errors = {};
  if (form.title.trim().length < 3) errors.title = 'Give the event a title (at least 3 characters)';
  if (form.description.trim().length < 20) errors.description = 'Describe the event in at least 20 characters';
  if (!form.category) errors.category = 'Choose a category';
  if (!form.date || !form.time) errors.startsAt = 'Choose a date and time';
  if (form.venue.trim().length < 3) errors.venue = 'Add the venue';
  if (!form.imageUrl) errors.imageUrl = 'Upload an image for the event';
  if (!form.ticketTypes.length) errors.ticketTypes = 'Add at least one ticket type';
  form.ticketTypes.forEach((t, i) => {
    if (!t.name.trim()) errors[`ticketTypes.${i}.name`] = 'Name required';
    const price = Number(t.price);
    if (t.price === '' || !Number.isFinite(price) || price < 0) errors[`ticketTypes.${i}.priceCents`] = 'Enter 0 or more';
    const qty = Number(t.quantity);
    if (!Number.isInteger(qty) || qty < 1) errors[`ticketTypes.${i}.quantity`] = 'At least 1';
    else if (qty < t.sold) errors[`ticketTypes.${i}.quantity`] = `${t.sold} already sold`;
  });
  const names = form.ticketTypes.map((t) => t.name.trim().toLowerCase());
  names.forEach((n, i) => {
    if (n && names.indexOf(n) !== i) errors[`ticketTypes.${i}.name`] = 'Names must differ';
  });
  return errors;
}

function ImageField({ value, onChange, error }) {
  const input = useRef(null);
  const [state, setState] = useState({ uploading: false, error: null });

  async function upload(file) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return setState({ uploading: false, error: 'Choose a PNG, JPEG or WebP image' });
    if (file.size > MAX_IMAGE) return setState({ uploading: false, error: 'Images must be 3 MB or smaller' });
    setState({ uploading: true, error: null });
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read that file'));
        reader.readAsDataURL(file);
      });
      const { url } = await api.post('/organizer/uploads', { dataUrl });
      onChange(url);
      setState({ uploading: false, error: null });
    } catch (err) {
      setState({ uploading: false, error: err.message });
    }
  }

  const shownError = state.error || error;
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium" id="image-label">Event image</p>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          upload(e.dataTransfer.files[0]);
        }}
        className={cx('relative overflow-hidden rounded-2xl border-2 border-dashed transition-colors', shownError ? 'border-danger' : 'border-line hover:border-primary/50', value && 'border-solid')}
      >
        {value ? (
          <img src={assetUrl(value)} alt="Event image preview" className="aspect-[16/9] w-full object-cover" />
        ) : (
          <button type="button" onClick={() => input.current.click()} className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 text-muted" aria-labelledby="image-label" aria-describedby="image-help">
            <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary-ink"><ImagePlus className="size-6" aria-hidden="true" /></span>
            <span className="font-semibold text-ink">Upload an image</span>
            <span id="image-help" className="text-sm">PNG, JPEG or WebP, up to 3 MB. Landscape works best.</span>
          </button>
        )}
        {state.uploading && (
          <div className="absolute inset-0 grid place-items-center bg-surface/80" role="status" aria-label="Uploading image">
            <LoaderCircle className="size-8 animate-spin text-primary" />
          </div>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files[0])} />
      {value && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => input.current.click()} disabled={state.uploading}>Replace image</Button>
          <Button size="sm" variant="ghost" onClick={() => onChange('')}>Remove</Button>
        </div>
      )}
      {shownError && <p className="mt-1.5 text-sm text-danger" role="alert">{shownError}</p>}
    </div>
  );
}

export default function EventForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  useDocumentTitle(`${editing ? 'Edit event' : 'New event'} · Tessera Organizer`);
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState(editing ? null : { title: '', description: '', category: '', date: '', time: '19:00', venue: '', imageUrl: '', ticketTypes: [blankType('General Admission')] });
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) return;
    api.get(`/organizer/events/${id}`).then(({ event }) => setForm(toForm(event)), setLoadError);
  }, [editing, id]);

  if (loadError) return <ErrorState error={loadError} />;
  if (!form) return <PageSpinner />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setType = (i, key) => (e) => setForm((f) => ({ ...f, ticketTypes: f.ticketTypes.map((t, j) => (j === i ? { ...t, [key]: e.target.value } : t)) }));
  const err = (key) => errors[key];

  async function submit(e) {
    e.preventDefault();
    setServerError(null);
    const found = validate(form);
    const startsAt = form.date && form.time ? new Date(`${form.date}T${form.time}`) : null;
    if (startsAt && !editing && startsAt <= new Date()) found.startsAt = 'Choose a date and time in the future';
    // Draw the messages now, so the first one can be found and shown below.
    flushSync(() => setErrors(found));
    if (Object.keys(found).length) {
      const first = document.querySelector('[aria-invalid="true"], [role="alert"]');
      first?.scrollIntoView({ block: 'center' }); // not smooth: the page growing with messages cancels a smooth scroll
      first?.focus({ preventScroll: true });
      return;
    }
    const body = {
      title: form.title,
      description: form.description,
      category: form.category,
      startsAt: startsAt.toISOString(),
      venue: form.venue,
      imageUrl: form.imageUrl,
      ticketTypes: form.ticketTypes.map((t) => ({ ...(t.id && { id: t.id }), name: t.name.trim(), priceCents: Math.round(Number(t.price) * 100), quantity: Number(t.quantity) })),
    };
    setSaving(true);
    try {
      const { event } = editing ? await api.put(`/organizer/events/${id}`, body) : await api.post('/organizer/events', body);
      toast(editing ? 'Changes saved' : 'Event published');
      navigate(`/events/${event.id}`, { replace: true });
    } catch (error) {
      setSaving(false);
      if (error.field) setErrors({ [error.field]: error.message });
      setServerError(error);
    }
  }

  const totalCapacity = form.ticketTypes.reduce((n, t) => n + (Number(t.quantity) || 0), 0);

  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-3xl">
      <Link to={editing ? `/events/${id}` : '/events'} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> {editing ? 'Back to event' : 'Events'}
      </Link>
      <h1 className="mt-3 text-3xl font-bold">{editing ? 'Edit event' : 'Create an event'}</h1>
      {editing && <p className="mt-1.5 text-[15px] text-muted">Changes appear immediately. Price changes only affect new bookings.</p>}

      <Card className="mt-6 space-y-5 p-4 sm:p-6">
        <h2 className="text-lg font-semibold">Details</h2>
        <Input label="Title" value={form.title} onChange={set('title')} error={err('title')} maxLength={120} placeholder="e.g. Jazz on the Nile" />
        <Textarea label="Description" rows={5} value={form.description} onChange={set('description')} error={err('description')} maxLength={5000} hint={`What should attendees know? ${form.description.length}/5000`} />
        <Select label="Category" value={form.category} onChange={set('category')} error={err('category')}>
          <option value="">Choose a category</option>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </Select>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Date" type="date" value={form.date} onChange={set('date')} error={err('startsAt')} min={editing ? undefined : localDate(new Date())} />
          <Input label="Start time" type="time" value={form.time} onChange={set('time')} />
        </div>
        <Input label="Venue" value={form.venue} onChange={set('venue')} error={err('venue')} maxLength={160} placeholder="Venue name and area, e.g. Cairo Opera House, Zamalek" />
        <ImageField value={form.imageUrl} onChange={(url) => setForm((f) => ({ ...f, imageUrl: url }))} error={err('imageUrl')} />
      </Card>

      <Card className="mt-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Ticket types</h2>
            <p className="text-sm text-muted">Total capacity: <span className="font-semibold text-ink tabular-nums">{totalCapacity}</span> tickets</p>
          </div>
          <div className="flex gap-2">
            {!form.ticketTypes.some((t) => /vip/i.test(t.name)) && (
              <Button size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, ticketTypes: [...f.ticketTypes, blankType('VIP')] }))}>+ VIP</Button>
            )}
            <Button size="sm" variant="secondary" icon={Plus} disabled={form.ticketTypes.length >= 10} onClick={() => setForm((f) => ({ ...f, ticketTypes: [...f.ticketTypes, blankType()] }))}>Add type</Button>
          </div>
        </div>
        {err('ticketTypes') && <Alert className="mt-3">{err('ticketTypes')}</Alert>}
        <ul className="mt-4 space-y-3">
          {form.ticketTypes.map((t, i) => (
            <li key={t.key} className="rounded-2xl border border-line bg-raised/40 p-3 sm:p-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
                <Input className="col-span-2 sm:col-span-1" label="Name" value={t.name} onChange={setType(i, 'name')} error={err(`ticketTypes.${i}.name`)} maxLength={40} placeholder="e.g. General" />
                <Input label="Price (EGP)" type="number" inputMode="decimal" min="0" step="0.01" value={t.price} onChange={setType(i, 'price')} error={err(`ticketTypes.${i}.priceCents`)} placeholder="0 = free" />
                <Input label="Quantity" type="number" inputMode="numeric" min={Math.max(1, t.sold)} step="1" value={t.quantity} onChange={setType(i, 'quantity')} error={err(`ticketTypes.${i}.quantity`)} />
                <Button
                  variant="ghost"
                  size="icon"
                  className="col-span-2 w-full text-danger sm:col-span-1 sm:mt-7 sm:w-11"
                  onClick={() => setForm((f) => ({ ...f, ticketTypes: f.ticketTypes.filter((_, j) => j !== i) }))}
                  disabled={t.issued > 0 || form.ticketTypes.length === 1}
                  aria-label={`Remove ${t.name || 'ticket type'}`}
                  title={t.issued > 0 ? 'Ticket types with bookings cannot be removed' : undefined}
                >
                  <Trash2 className="size-5" />
                  <span className="sm:hidden">Remove</span>
                </Button>
              </div>
              {t.sold > 0 && <p className="mt-2 text-sm text-muted">{t.sold} sold. Quantity can't go below that.</p>}
            </li>
          ))}
        </ul>
      </Card>

      {serverError && !serverError.field && <Alert className="mt-4">{serverError.message}</Alert>}
      {serverError?.field?.startsWith('ticketTypes') && !errors[serverError.field] && <Alert className="mt-4">{serverError.message}</Alert>}

      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] -mx-4 mt-6 flex gap-2 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur lg:static lg:mx-0 lg:justify-end lg:border-0 lg:bg-transparent lg:p-0">
        <Button as={Link} to={editing ? `/events/${id}` : '/events'} variant="secondary" className="flex-1 lg:flex-none">Cancel</Button>
        <Button type="submit" loading={saving} className="flex-[2] lg:flex-none">{editing ? 'Save changes' : 'Publish event'}</Button>
      </div>
    </form>
  );
}
