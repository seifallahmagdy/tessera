import { useNavigate } from 'react-router';
import { ExternalLink, LogOut } from 'lucide-react';
import { useAuth } from '@tessera/shared/auth.jsx';
import { formatLongDate } from '@tessera/shared/format.js';
import { useDocumentTitle } from '@tessera/shared/hooks.js';
import ProfileForm from '@tessera/shared/ProfileForm.jsx';
import { Avatar, Button, Card } from '@tessera/shared/ui.jsx';
import { api, ATTENDEE_URL } from '../api.js';

export default function Account() {
  useDocumentTitle('Account · Tessera Organizer');
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-xl">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} className="size-16 text-xl" />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-bold">{user.name}</h1>
          <p className="text-sm text-muted">Organizer since {formatLongDate(user.createdAt)}</p>
        </div>
      </div>
      <Card className="mt-6 p-4 sm:p-5">
        <h2 className="mb-4 text-lg font-semibold">Organizer profile</h2>
        <ProfileForm api={api} nameLabel="Organization or display name" nameHint="Shown to attendees on your event pages." />
      </Card>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <Button as="a" href={`${ATTENDEE_URL}/`} target="_blank" rel="noreferrer" variant="secondary" icon={ExternalLink}>Open attendee site</Button>
        <Button
          variant="secondary"
          icon={LogOut}
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
        >
          Sign out
        </Button>
      </div>
    </div>
  );
}
