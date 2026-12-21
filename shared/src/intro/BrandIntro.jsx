import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import logoUrl from './tessera-mark.svg?url';
import './brand-intro.css';

// The WebGL glass is only downloaded when the intro actually plays.
const LiquidGlassLogo = lazy(() => import('./liquid-glass-logo.tsx').then((m) => ({ default: m.LiquidGlassLogo })));

// ---- Settings: everything you might want to change lives here ------------------------------
// Used as <BrandIntro variant="attendee" /> or <BrandIntro variant="organizer" />.

// Timing shared by both apps. `speed` scales the glass, the wordmark and the exit together.
const TIMING = {
  speed: 1, // 1 = the glass takes 1.8 s
  wordmarkAt: 1.25, // seconds into the glass animation when TESSERA starts to appear
  exitAt: 2.35, // seconds when the hand-off to the app begins
  exitMs: 520, // length of the fade into the app
  readyTimeoutMs: 1600, // if the glass hasn't started by then, play the simple fallback
  maxMs: 6000, // hard cap: the intro can never hold the app longer than this
};

// One look per app. `glass` is passed to the ReactDrops LiquidGlassLogo
// (see liquid-glass-logo-renderer.ts for every option); `glass.background` is also the page colour.
const LOOKS = {
  attendee: {
    enabled: true, // false turns this app's intro off
    entryPages: ['/'], // pages (inside the app) where arriving plays it; deep links never do
    ink: '#f3f5fb', // wordmark colour (the Skip button is tinted from it too)
    focus: '#8fe3ee', // keyboard focus ring on Skip
    caption: null,
    // Chosen against the ReactDrops starter values (depth 2.9, highlights 2.6, navy tile):
    // calmer highlights and bloom, less rainbow dispersion, a larger logo, and a violet tile
    // so the glass reads as tinted glass instead of dark holes above and below the ticket.
    glass: {
      ending: 'logo',
      logoColor: 'original',
      background: '#080d1b',
      tileColor: '#1f1c52',
      logoScale: 0.95,
      depth: 2.2,
      dispersion: 0.9,
      caustics: 0.85,
      highlights: 1.35,
      bloom: 0.32,
    },
  },
  organizer: {
    enabled: true,
    entryPages: ['/', '/login', '/register'], // never the check-in scanner or other deep links
    // Colours from the organizer theme (organizer/src/index.css): navy ink, indigo primary.
    ink: '#0e1a3a',
    focus: '#4f46e5',
    caption: 'Organizer',
    captionColor: '#4f46e5',
    glass: {
      theme: 'light',
      ending: 'logo',
      logoColor: 'original',
      background: '#f4f6fb',
      tileColor: '#e7e5fb',
      logoScale: 0.95,
      depth: 2.2,
      dispersion: 0.9,
      caustics: 0.85,
      highlights: 1.2,
      bloom: 0.25,
    },
  },
};

// ---------------------------------------------------------------------------------------------

// Decided once per page load and app (outside React), so re-renders and route changes can't
// replay it. Add ?intro=1 to the address to replay it while testing.
const decisions = new Map();
function shouldPlay(variant) {
  if (decisions.has(variant)) return decisions.get(variant);
  const look = LOOKS[variant];
  let play = Boolean(look?.enabled) && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (play) {
    const forced = new URLSearchParams(window.location.search).get('intro') === '1';
    const base = import.meta.env.BASE_URL.replace(/\/$/, ''); // '' for the attendee app, '/organizer' for organizers
    const path = window.location.pathname;
    const page = (path.startsWith(base) ? path.slice(base.length) : path).replace(/\/+$/, '') || '/';
    const key = `tessera.intro.${variant}`;
    play = forced || look.entryPages.includes(page);
    try {
      if (play && !forced && sessionStorage.getItem(key)) play = false;
      if (play) sessionStorage.setItem(key, '1');
    } catch {
      // Storage blocked (private mode): it simply plays once per page load.
    }
  }
  decisions.set(variant, play);
  return play;
}

// Sizes in CSS pixels, mirrored from how the component fits its logo: it draws at full
// `logoSize` when its box is at least 1.9 × wide and 1.5 × tall, which this box always is.
function measure(look) {
  const logoSize = Math.round(Math.min(230, Math.max(140, Math.min(window.innerWidth * 0.42, window.innerHeight * 0.28))));
  const logoWidth = logoSize * look.glass.logoScale;
  const logoHalfHeight = (logoWidth * 68) / 112 / 2; // the ticket is 112 × 68
  const gap = logoWidth * 0.17;
  const wordmark = Math.min(34, Math.max(19, logoWidth * 0.165));
  const caption = look.caption ? Math.max(11, wordmark * 0.4) : 0;
  const captionGap = look.caption ? wordmark * 0.62 : 0;
  return {
    logoSize,
    vars: {
      '--intro-bg': look.glass.background,
      '--intro-ink': look.ink,
      '--intro-focus': look.focus,
      '--intro-caption-color': look.captionColor ?? look.ink,
      '--intro-box-w': `${logoSize * 1.9}px`,
      '--intro-box-h': `${logoSize * 1.5}px`,
      '--intro-logo-w': `${logoWidth}px`,
      '--intro-logo-half': `${logoHalfHeight}px`,
      '--intro-gap': `${gap}px`,
      '--intro-wordmark': `${wordmark}px`,
      '--intro-caption': `${caption}px`,
      '--intro-caption-gap': `${captionGap}px`,
      // Centre the whole lock-up (logo, wordmark and caption), not just the logo.
      '--intro-shift': `${-(gap + wordmark + captionGap + caption) / 2}px`,
      '--intro-exit': `${TIMING.exitMs}ms`,
    },
  };
}

class GlassBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function BrandIntro({ variant = 'attendee' }) {
  const look = LOOKS[variant];
  const [stage, setStage] = useState(() => (shouldPlay(variant) ? 'loading' : 'done')); // loading → playing → leaving → done
  const [mode, setMode] = useState('glass'); // 'glass' or 'fallback'
  const [wordmark, setWordmark] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [size, setSize] = useState(() => (stage === 'done' ? null : measure(look)));
  const glassRef = useRef(null);
  // Timers and key handlers read the latest stage through this ref.
  const stageRef = useRef(stage);
  useEffect(() => {
    stageRef.current = stage;
  });

  const toFallback = () => {
    if (stageRef.current !== 'loading') return;
    setMode('fallback');
    setStage('playing');
  };
  const skip = () => {
    if (stageRef.current === 'leaving' || stageRef.current === 'done') return;
    setSkipped(true);
    setStage('leaving');
  };

  // While visible: keep the page from scrolling behind it, follow resizes, allow Esc to skip,
  // and enforce the fallback and hard-cap timers.
  useEffect(() => {
    if (stage === 'done') return;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    const onResize = () => setSize(measure(look));
    const onKey = (e) => e.key === 'Escape' && skip();
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    const fallbackTimer = setTimeout(toFallback, TIMING.readyTimeoutMs);
    const capTimer = setTimeout(skip, TIMING.maxMs);
    return () => {
      root.style.overflow = overflow;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      clearTimeout(fallbackTimer);
      clearTimeout(capTimer);
    };
  }, [stage === 'done']); // eslint-disable-line react-hooks/exhaustive-deps

  // The component marks itself ready once the logo has loaded and its clock starts; it shows
  // its own static fallback when WebGL 2 isn't available, which we replace with ours.
  useEffect(() => {
    const box = glassRef.current;
    if (stage !== 'loading' || mode !== 'glass' || !box) return;
    const check = () => {
      if (box.querySelector('[data-liquid-glass-ready]')) setStage('playing');
      else if (box.querySelector('.liquid-glass-logo-fallback')) toFallback();
    };
    const observer = new MutationObserver(check);
    observer.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-liquid-glass-ready'] });
    check();
    return () => observer.disconnect();
  }, [stage, mode]);

  // Timeline. Uses animation frames with the same 50 ms step cap as the glass renderer,
  // so a hidden tab pauses both together instead of letting the wordmark run ahead.
  useEffect(() => {
    if (stage !== 'playing') return;
    const at = mode === 'glass' ? { wordmark: TIMING.wordmarkAt / TIMING.speed, exit: TIMING.exitAt / TIMING.speed } : { wordmark: 0.45, exit: 1.6 };
    let elapsed = 0;
    let last = 0;
    let frame = 0;
    const tick = (now) => {
      elapsed += last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (elapsed >= at.wordmark) setWordmark(true);
      if (elapsed >= at.exit) return setStage('leaving');
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stage, mode]);

  useEffect(() => {
    if (stage !== 'leaving') return;
    const timer = setTimeout(() => setStage('done'), skipped ? 320 : TIMING.exitMs);
    return () => clearTimeout(timer);
  }, [stage, skipped]);

  if (stage === 'done') return null;

  return (
    <div
      className="brand-intro"
      data-variant={variant}
      data-stage={stage}
      data-mode={mode}
      data-wordmark={wordmark || undefined}
      data-skipped={skipped || undefined}
      style={size.vars}
    >
      <div className="brand-intro__stage" aria-hidden="true">
        {mode === 'glass' ? (
          <div className="brand-intro__glass" ref={glassRef}>
            <GlassBoundary onError={toFallback}>
              <Suspense fallback={null}>
                <LiquidGlassLogo {...look.glass} logo={logoUrl} speed={TIMING.speed} logoSize={size.logoSize} height="100%" style={{ minHeight: 0 }} aria-label="Tessera" />
              </Suspense>
            </GlassBoundary>
          </div>
        ) : (
          <img className="brand-intro__fallback" src={logoUrl} alt="" />
        )}
        <p className="brand-intro__wordmark">Tessera</p>
        {look.caption && <p className="brand-intro__caption">{look.caption}</p>}
      </div>
      <button type="button" className="brand-intro__skip" onClick={skip}>
        Skip intro
      </button>
    </div>
  );
}
