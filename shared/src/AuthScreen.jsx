import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from './auth.jsx';
import { useDocumentTitle } from './hooks.js';
import { safeNext } from './safeNext.js';
import { Alert, Button, Input, Logo } from './ui.jsx';

// Sign-in / sign-up screen shared by both apps; each app passes its own copy and side panel.
// demoAccounts (development builds only) fills the form with a seeded test account.
export default function AuthScreen({ mode, appName, logoSuffix, copy, aside, demoAccounts, otherApp }) {
  const isLogin = mode === 'login';
  useDocumentTitle(`${isLogin ? 'Sign in' : 'Create account'} · ${appName}`);
  const { user, login, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (user) return <Navigate to={next} replace />;

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    if (error?.field === key) setError(null);
  };
  const fieldError = (name) => (error?.field === name ? error.message : undefined);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isLogin) await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const switchTo = `${isLogin ? '/register' : '/login'}${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden lg:block" aria-hidden="true">{aside}</aside>
      <main className="flex flex-col px-5 pb-10 pt-6 sm:px-10">
        <Link to="/" className="self-start rounded-lg" aria-label={`${appName} home`}><Logo suffix={logoSuffix} /></Link>
        <div className="mx-auto my-auto w-full max-w-sm py-10">
          <h1 className="text-3xl font-bold">{isLogin ? copy.loginTitle : copy.registerTitle}</h1>
          <p className="mt-2 text-[15px] text-muted">{isLogin ? copy.loginIntro : copy.registerIntro}</p>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            {!isLogin && <Input label={copy.nameLabel} autoComplete="name" value={form.name} onChange={set('name')} error={fieldError('name')} hint={copy.nameHint} required />}
            <Input label="Email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} error={fieldError('email')} required />
            <div className="relative">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isLogin ? 'current-password' : 'new-password'}
                value={form.password}
                onChange={set('password')}
                error={fieldError('password')}
                hint={isLogin ? undefined : 'At least 8 characters'}
                inputClassName="pr-12"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 top-[30px] grid size-10 place-items-center rounded-lg text-muted hover:text-ink"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
              </button>
            </div>
            {error && !error.field && <Alert>{error.message}</Alert>}
            <Button type="submit" size="lg" className="w-full" loading={busy}>{isLogin ? 'Sign in' : 'Create account'}</Button>
          </form>

          <p className="mt-6 text-center text-[15px] text-muted">
            {isLogin ? copy.switchToRegister : 'Already have an account?'}{' '}
            <Link to={switchTo} className="font-semibold text-primary-ink hover:underline">{isLogin ? 'Create an account' : 'Sign in'}</Link>
          </p>
          {isLogin && demoAccounts?.length > 0 && (
            <div className="mt-8 rounded-2xl border border-dashed border-line p-4">
              <p className="text-sm font-semibold">Demo accounts <span className="font-normal text-muted">· development only</span></p>
              <p className="mt-0.5 text-sm text-muted">Tap one to fill in its email and password, then press Sign in.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {demoAccounts.map((a) => (
                  <Button
                    key={a.email}
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setForm((f) => ({ ...f, email: a.email, password: a.password }));
                      setError(null);
                    }}
                  >
                    {a.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {otherApp && (
            <p className="mt-6 text-center text-sm text-muted">
              {otherApp.text} <a href={otherApp.href} className="font-semibold text-primary-ink hover:underline">{otherApp.label}</a>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
