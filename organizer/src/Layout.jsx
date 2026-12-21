import { Link, NavLink, Outlet, ScrollRestoration, useNavigate } from 'react-router';
import { CalendarDays, LayoutDashboard, LogOut, Plus, ScanLine, UserRound } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { Avatar, Button, cx, Logo } from '@tessera/shared/ui.jsx';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/events', label: 'Events', icon: CalendarDays },
  { to: '/check-in', label: 'Check-in', icon: ScanLine },
  { to: '/account', label: 'Account', icon: UserRound },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr]">
      <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>

      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface px-4 py-5 lg:flex">
        <Link to="/" className="rounded-lg px-2"><Logo suffix="Organizer" /></Link>
        <Button as={Link} to="/events/new" icon={Plus} className="mt-7">New event</Button>
        <nav aria-label="Main" className="mt-6 space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors', isActive ? 'bg-primary/10 text-primary-ink' : 'text-muted hover:bg-raised hover:text-ink')}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex items-center gap-3 rounded-2xl border border-line p-3">
          <Avatar name={user.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <button
            type="button"
            className="grid size-9 place-items-center rounded-lg text-muted hover:bg-raised hover:text-ink"
            aria-label="Sign out"
            onClick={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          >
            <LogOut className="size-[18px]" />
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line bg-surface/90 px-4 backdrop-blur-xl lg:hidden">
          <Link to="/" className="rounded-lg"><Logo suffix="Organizer" /></Link>
          <Button as={Link} to="/events/new" size="sm" icon={Plus}><span className="max-[359px]:sr-only">New event</span></Button>
        </header>
        <main id="main" className="mx-auto max-w-6xl px-4 pb-28 pt-5 sm:px-6 sm:pt-8 lg:px-10 lg:pb-12">
          <Outlet />
        </main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-safe backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-4">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold', isActive ? 'text-primary-ink' : 'text-muted')}>
              {({ isActive }) => (
                <>
                  <span className={cx('grid h-8 w-14 place-items-center rounded-full transition-colors', isActive && 'bg-primary/10')}>
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
      <ScrollRestoration />
    </div>
  );
}
