import { CircleCheck } from 'lucide-react';
import AuthScreen from '@tessera/shared/AuthScreen.jsx';
import { ATTENDEE_URL } from '../api.js';

const COPY = {
  loginTitle: 'Organizer sign in',
  loginIntro: 'Manage your events, bookings and check-in.',
  registerTitle: 'Start selling tickets',
  registerIntro: 'Create an organizer account to publish your first event.',
  nameLabel: 'Organization or display name',
  nameHint: 'Attendees see this on your events',
  switchToRegister: 'New organizer?',
};

// Seeded test accounts (password set in server/src/seed.js). Stripped from production builds.
const DEMO = import.meta.env.DEV
  ? [
      { label: 'Nile Nights Collective', email: 'organizer@tessera.test', password: 'tessera-demo' },
      { label: 'Cairo Tech Hub', email: 'techhub@tessera.test', password: 'tessera-demo' },
    ]
  : null;

const POINTS = ['Publish events with General, VIP or any ticket types', 'Overselling is blocked, even when the last seats go at once', 'Scan QR tickets at the door from any phone or laptop'];

const ASIDE = (
  <div className="absolute inset-0 flex flex-col justify-end bg-[radial-gradient(120%_90%_at_0%_0%,#4f46e5_0%,#1e1b6b_45%,#0b1226_100%)] p-12 text-white">
    <div className="absolute right-12 top-12 w-72 rotate-3 rounded-3xl bg-white/10 p-5 ring-1 ring-white/20 backdrop-blur">
      <p className="text-sm text-white/70">Checked in tonight</p>
      <p className="mt-1 text-4xl font-semibold">212 <span className="text-lg text-white/60">/ 240</span></p>
      <div className="mt-3 h-2 rounded-full bg-white/20"><div className="h-full w-[88%] rounded-full bg-white" /></div>
    </div>
    <p className="max-w-md font-display text-4xl font-bold leading-tight">Run the door, not the spreadsheet.</p>
    <ul className="mt-6 space-y-3 text-white/85">
      {POINTS.map((p) => (
        <li key={p} className="flex gap-3"><CircleCheck className="size-5 shrink-0 text-cyan-300" />{p}</li>
      ))}
    </ul>
  </div>
);

export default function AuthPage({ mode }) {
  return <AuthScreen mode={mode} appName="Tessera Organizer" logoSuffix="Organizer" copy={COPY} aside={ASIDE} demoAccounts={DEMO} otherApp={{ text: 'Looking for tickets?', label: 'Open the attendee app', href: `${ATTENDEE_URL}/` }} />;
}
