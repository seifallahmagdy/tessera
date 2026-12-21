import { Link, matchPath, NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router';
import { Compass, Ticket, UserRound } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { Avatar, Button, cx, Logo } from '@tessera/shared/ui.jsx';

const TABS = [
  { to: '/', label: 'Discover', icon: Compass, end: true },
  { to: '/tickets', label: 'Tickets', icon: Ticket },
  { to: '/account', label: 'Account', icon: UserRound },
];

// Pages with their own sticky action bar take over the bottom of the screen on phones.
const FULL_BLEED = ['/events/:id', '/events/:id/checkout'];

export default function Layout() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const fullBleed = FULL_BLEED.some((p) => matchPath(p, pathname));

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      <header className="no-print sticky top-0 z-30 border-b border-line/60 bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <Link to="/" aria-label="Tessera, discover events" className="rounded-lg">
            <Logo />
          </Link>
          <nav aria-label="Main" className="ml-6 hidden items-center gap-1 md:flex">
            {TABS.slice(0, 2).map((t) => (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) => cx('rounded-lg px-3 py-2 text-[15px] font-medium transition-colors', isActive ? 'bg-raised text-ink' : 'text-muted hover:text-ink')}
              >
                {t.to === '/' ? 'Discover' : 'My tickets'}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto">
            {user ? (
              <Link to="/account" className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1 transition-colors hover:bg-raised sm:pr-3" aria-label="Your account">
                <Avatar name={user.name} className="size-8 text-xs" />
                <span className="hidden text-sm font-medium sm:inline">{user.name.split(' ')[0]}</span>
              </Link>
            ) : (
              <Button as={Link} to="/login" size="sm" variant="secondary">Sign in</Button>
            )}
          </div>
        </div>
      </header>

      <main id="main" className={cx('mx-auto max-w-6xl pb-28 md:pb-16', !fullBleed && 'px-4 pt-5 sm:px-6 sm:pt-8')}>
        <Outlet />
      </main>

      {!fullBleed && (
        <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/90 pb-safe backdrop-blur-xl md:hidden">
          <div className="mx-auto grid h-16 max-w-md grid-cols-3">
            {TABS.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold', isActive ? 'text-ink' : 'text-muted')}>
                {({ isActive }) => (
                  <>
                    <span className={cx('grid h-8 w-14 place-items-center rounded-full transition-colors', isActive && 'bg-primary/20 text-primary-ink')}>
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    {label}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
      )}
      <ScrollRestoration />
    </div>
  );
}
