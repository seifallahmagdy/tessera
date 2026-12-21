import { Link, useNavigate } from 'react-router';
import { ChevronRight, LogOut, Ticket } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { formatLongDate } from '@tessera/shared/format.js';
import { useDocumentTitle } from '@tessera/shared/hooks.js';
import ProfileForm from '@tessera/shared/ProfileForm.jsx';
import { Avatar, Button, Card } from '@tessera/shared/ui.jsx';
import { api } from '../api.js';

export default function Account() {
  useDocumentTitle('Account · Tessera');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-xl">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} className="size-16 text-xl" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold">{user.name}</h1>
          <p className="text-sm text-muted">Member since {formatLongDate(user.createdAt)}</p>
        </div>
      </div>

      <Card as={Link} to="/tickets" className="mt-6 flex items-center gap-3 p-4 transition-colors hover:border-primary/40">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary-ink"><Ticket className="size-5" aria-hidden="true" /></span>
        <span className="flex-1 font-semibold">My tickets</span>
        <ChevronRight className="size-5 text-muted" aria-hidden="true" />
      </Card>

      <Card className="mt-4 p-4 sm:p-5">
        <h2 className="mb-4 text-lg font-semibold">Profile</h2>
        <ProfileForm api={api} nameHint="Shown on your tickets and comments." />
      </Card>

      <Button
        variant="secondary"
        icon={LogOut}
        className="mt-6 w-full sm:w-auto"
        onClick={async () => {
          await logout();
          navigate('/', { replace: true });
        }}
      >
        Sign out
      </Button>
    </div>
  );
}
