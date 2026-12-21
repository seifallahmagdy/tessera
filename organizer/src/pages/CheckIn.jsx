import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import QrScanner from 'qr-scanner';
import { ArrowLeft, Camera, CameraOff, CircleAlert, CircleCheck, CircleX, Keyboard, SwitchCamera, TriangleAlert } from 'lucide-react';
import { formatDateTime, formatTime } from '@tessera/shared/format.js';
import { useAsync, useDocumentTitle } from '@tessera/shared/hooks.js';
import { Alert, Badge, Button, Card, cx, ErrorState, Input, PageSpinner } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';
import { Meter } from '../components/bits.jsx';

const REPEAT_WINDOW_MS = 4000; // the camera sees the same QR many times a second
const RESULT_STYLE = {
  success: { box: 'bg-success text-white', icon: CircleCheck, title: 'Checked in' },
  already_used: { box: 'bg-warning text-white', icon: TriangleAlert, title: 'Already checked in' },
  cancelled: { box: 'bg-danger text-white', icon: CircleX, title: 'Ticket cancelled' },
  event_cancelled: { box: 'bg-danger text-white', icon: CircleX, title: 'Event cancelled' },
  wrong_event: { box: 'bg-danger text-white', icon: CircleX, title: 'Wrong event' },
  invalid: { box: 'bg-danger text-white', icon: CircleX, title: 'Not a valid ticket' },
  error: { box: 'bg-ink text-white', icon: CircleAlert, title: "Couldn't check this ticket" },
};

const CAMERA_HELP = {
  insecure: 'The camera only works over HTTPS or on localhost. Open the organizer app from a secure address, or use manual entry below.',
  none: "No camera was found on this device. Use manual entry below, or open this page on a phone.",
  denied: 'Camera access was blocked. Allow camera access for this site in your browser settings, then try again. Manual entry still works.',
  failed: "The camera couldn't start. Close other apps that might be using it and try again, or use manual entry.",
};

function ResultPanel({ result }) {
  if (!result) {
    return (
      <div className="grid min-h-40 place-items-center rounded-card border-2 border-dashed border-line p-6 text-center text-muted">
        <p>Scan a ticket or enter its reference.<br />The result appears here.</p>
      </div>
    );
  }
  const style = RESULT_STYLE[result.result] ?? RESULT_STYLE.error;
  const Icon = style.icon;
  const t = result.ticket;
  return (
    <div key={result.at} className={cx('animate-rise rounded-card p-5 shadow-pop sm:p-6', style.box)}>
      <div className="flex items-center gap-3">
        <Icon className="size-10 shrink-0" strokeWidth={2.2} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-2xl font-bold leading-tight">{style.title}</p>
          {result.message && result.message !== style.title && <p className="mt-0.5 opacity-90">{result.message}</p>}
        </div>
      </div>
      {t && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl bg-black/15 p-4">
          <div className="col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">Attendee</dt>
            <dd className="text-xl font-semibold">{t.attendeeName}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">Ticket</dt>
            <dd className="font-semibold">{t.ticketType}</dd>
          </div>
          {t.checkedInAt && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">{result.result === 'success' ? 'Checked in' : 'First checked in'}</dt>
              <dd className="font-semibold">{formatTime(t.checkedInAt)}</dd>
            </div>
          )}
          <div className="col-span-2">
            <dt className="text-xs font-semibold uppercase tracking-wider opacity-80">Reference</dt>
            <dd className="font-mono">{t.reference}</dd>
          </div>
        </dl>
      )}
      <p className="mt-3 text-sm opacity-80">{result.source === 'camera' ? 'Scanned with camera' : 'Entered manually'} · {formatTime(new Date(result.at).toISOString())}</p>
    </div>
  );
}

export default function CheckIn() {
  const { id } = useParams();
  const { data: event, error, loading, reload } = useAsync(() => api.get(`/organizer/events/${id}`).then((r) => r.event), [id]);
  useDocumentTitle(event ? `Check-in: ${event.title}` : 'Check-in · Tessera Organizer');

  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const inFlight = useRef(false);
  const lastCode = useRef({ code: null, at: 0 });
  const [camera, setCamera] = useState({ state: 'idle' });
  const [cameras, setCameras] = useState([]);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState([]);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);

  // The server decides validity; the page only shows what it answers.
  async function submit(code, source) {
    const now = Date.now();
    if (inFlight.current) return;
    if (source === 'camera' && lastCode.current.code === code && now - lastCode.current.at < REPEAT_WINDOW_MS) return;
    lastCode.current = { code, at: now };
    inFlight.current = true;
    setBusy(true);
    let body;
    try {
      body = await api.post(`/organizer/events/${id}/check-in`, { code });
    } catch (err) {
      body = err.body?.result ? err.body : { result: 'error', message: err.message };
    }
    const entry = { ...body, source, at: now };
    setResult(entry);
    if (body.stats) setStats(body.stats);
    setHistory((h) => [entry, ...h].slice(0, 12));
    navigator.vibrate?.(body.result === 'success' ? 120 : [80, 60, 80]);
    inFlight.current = false;
    setBusy(false);
    return body;
  }
  // The scanner keeps the callback it was created with; route it to the latest submit().
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });

  async function startCamera(deviceId) {
    if (!window.isSecureContext) return setCamera({ state: 'error', reason: 'insecure' });
    setCamera({ state: 'starting' });
    try {
      if (!(await QrScanner.hasCamera())) return setCamera({ state: 'error', reason: 'none' });
      scannerRef.current?.destroy();
      const scanner = new QrScanner(videoRef.current, (r) => submitRef.current(r.data, 'camera'), {
        preferredCamera: deviceId ?? 'environment',
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 8,
      });
      scannerRef.current = scanner;
      await scanner.start();
      setCamera({ state: 'active' });
      QrScanner.listCameras(true).then(setCameras, () => {});
    } catch (err) {
      scannerRef.current?.destroy();
      scannerRef.current = null;
      // qr-scanner reports most failures as "Camera not found", so ask the browser whether access was blocked.
      const permission = await navigator.permissions?.query({ name: 'camera' }).then((p) => p.state, () => null);
      const text = `${err?.name ?? ''} ${err?.message ?? err}`;
      const denied = permission === 'denied' || /NotAllowed|Permission|denied/i.test(text);
      setCamera({ state: 'error', reason: denied ? 'denied' : /not found|NotFound/i.test(text) ? 'none' : 'failed' });
    }
  }
  function stopCamera() {
    scannerRef.current?.destroy();
    scannerRef.current = null;
    setCamera({ state: 'idle' });
  }
  useEffect(() => () => scannerRef.current?.destroy(), []);

  if (loading && !event) return <PageSpinner />;
  if (error && !event) return <ErrorState error={error} onRetry={reload} />;

  const counts = stats ?? { checkedIn: event.checkedIn, total: event.sold };
  const live = camera.state === 'active' || camera.state === 'starting';

  return (
    <div className="mx-auto max-w-5xl">
      <Link to={`/events/${id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> Event
      </Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight sm:text-3xl">Check-in</h1>
          <p className="truncate text-[15px] text-muted">{event.title} · {formatDateTime(event.startsAt)}</p>
        </div>
      </div>

      {event.status === 'cancelled' && <Alert className="mt-4" title="This event is cancelled">Every ticket for it is void and check-in will refuse them.</Alert>}

      <Card className="mt-4 p-4" aria-live="polite">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium text-muted">Checked in</p>
          <p className="tabular-nums"><span className="text-3xl font-semibold">{counts.checkedIn}</span><span className="text-muted"> / {counts.total}</span></p>
        </div>
        <Meter value={counts.checkedIn} max={counts.total} label="Tickets checked in" className="mt-2 h-2.5" />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="relative aspect-square bg-[#0b1020] sm:aspect-[4/3]">
              <video ref={videoRef} className={cx('size-full object-cover', !live && 'hidden')} muted playsInline aria-label="Camera preview" />
              {!live && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-white">
                  {camera.state === 'error' ? (
                    <>
                      <CameraOff className="size-10 text-white/70" aria-hidden="true" />
                      <p className="max-w-xs text-[15px] text-white/85">{CAMERA_HELP[camera.reason]}</p>
                      {camera.reason !== 'insecure' && <Button onClick={() => startCamera()} icon={Camera}>Try again</Button>}
                    </>
                  ) : (
                    <>
                      <span className="grid size-16 place-items-center rounded-2xl bg-white/10"><Camera className="size-8" aria-hidden="true" /></span>
                      <p className="max-w-xs text-[15px] text-white/80">Point the camera at a ticket's QR code. The camera is only used for scanning.</p>
                      <Button size="lg" onClick={() => startCamera()} icon={Camera}>Start camera</Button>
                    </>
                  )}
                </div>
              )}
              {busy && <div className="absolute inset-x-0 top-0 h-1 animate-pulse bg-primary" aria-hidden="true" />}
            </div>
            {live && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                <Badge tone="success">{camera.state === 'starting' ? 'Starting camera…' : 'Scanning'}</Badge>
                <div className="flex gap-2">
                  {cameras.length > 1 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={SwitchCamera}
                      onClick={() => {
                        const next = (cameraIndex + 1) % cameras.length;
                        scannerRef.current?.setCamera(cameras[next].id);
                        setCameraIndex(next);
                      }}
                    >
                      Switch camera
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" icon={CameraOff} onClick={stopCamera}>Stop</Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const body = await submit(manual, 'manual');
                if (body?.result === 'success') setManual('');
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <Input
                className="flex-1"
                label={<span className="flex items-center gap-1.5"><Keyboard className="size-4" aria-hidden="true" /> Manual entry</span>}
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="TS-XXXX-XXXX"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                inputClassName="font-mono uppercase tracking-wider"
                hint="The reference printed under the attendee's QR code"
              />
              <Button type="submit" size="lg" loading={busy} disabled={manual.trim().length < 8} className="sm:mb-[26px]">Check in</Button>
            </form>
          </Card>
        </div>

        <div className="space-y-4">
          <div aria-live="assertive" aria-atomic="true">
            <ResultPanel result={result} />
          </div>
          {history.length > 0 && (
            <Card>
              <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">This session</h2>
              <ul className="divide-y divide-line">
                {history.map((h) => {
                  const s = RESULT_STYLE[h.result] ?? RESULT_STYLE.error;
                  return (
                    <li key={h.at} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <s.icon className={cx('size-5 shrink-0', h.result === 'success' ? 'text-success' : h.result === 'already_used' ? 'text-warning' : 'text-danger')} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium">{h.ticket?.attendeeName ?? s.title}</span>
                        {h.ticket && <span className="text-muted"> · {h.ticket.reference}</span>}
                      </span>
                      <span className="shrink-0 text-xs text-muted">{formatTime(new Date(h.at).toISOString())}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
