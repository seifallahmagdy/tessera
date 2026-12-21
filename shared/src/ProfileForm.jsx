import { useState } from 'react';
import { useAuth } from './auth.jsx';
import { Button, Input, useToast } from './ui.jsx';

export default function ProfileForm({ api, nameLabel = 'Name', nameHint }) {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user: updated } = await api.patch('/auth/me', { name });
      setUser(updated);
      toast('Profile saved');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <Input label={nameLabel} value={name} onChange={(e) => setName(e.target.value)} error={error?.message} autoComplete="name" hint={nameHint} />
      <Input label="Email" value={user.email} disabled hint="Email can't be changed in this version." />
      <Button type="submit" loading={busy} disabled={name.trim() === user.name || name.trim().length < 2}>Save changes</Button>
    </form>
  );
}
