import AuthScreen from '@tessera/shared/AuthScreen.jsx';
import { ORGANIZER_URL } from '../api.js';

const COLLAGE = ['1470229722913-7c0e2dbbafd3', '1540575467063-178a50c2df87', '1503095396549-807759245b35'].map(
  (id) => `https://images.unsplash.com/photo-${id}?w=900&q=70&auto=format&fit=crop`,
);

const COPY = {
  loginTitle: 'Welcome back',
  loginIntro: 'Sign in to book events and open your tickets.',
  registerTitle: 'Create your account',
  registerIntro: 'It takes a few seconds. No payment details needed.',
  nameLabel: 'Full name',
  nameHint: 'Shown on your tickets',
  switchToRegister: 'New to Tessera?',
};

// Seeded test accounts (password set in server/src/seed.js). Stripped from production builds.
const DEMO = import.meta.env.DEV
  ? [
      { label: 'Laila (attendee)', email: 'attendee@tessera.test', password: 'tessera-demo' },
      { label: 'Omar (attendee)', email: 'omar@tessera.test', password: 'tessera-demo' },
    ]
  : null;

const ASIDE = (
  <>
    <div className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-3 p-3">
      {COLLAGE.map((src, i) => (
        <img key={src} src={src} alt="" className={`size-full rounded-3xl object-cover ${i === 0 ? 'row-span-2' : ''}`} />
      ))}
    </div>
    <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/40 to-bg/10" />
    <div className="absolute inset-x-10 bottom-12">
      <p className="max-w-md font-display text-4xl font-bold leading-tight">Every ticket, one tap from the door.</p>
      <p className="mt-3 max-w-sm text-muted">Book concerts, talks and nights out across Cairo. Your QR tickets live on your phone.</p>
    </div>
  </>
);

export default function AuthPage({ mode }) {
  return <AuthScreen mode={mode} appName="Tessera" copy={COPY} aside={ASIDE} demoAccounts={DEMO} otherApp={{ text: 'Organizing an event?', label: 'Open the organizer app', href: ORGANIZER_URL }} />;
}
