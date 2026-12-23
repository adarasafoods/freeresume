'use client';
import { startAuthentication } from '@simplewebauthn/browser';
import { Fingerprint } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { Button, Label } from '@/components/ui';
import { api } from '@/lib/api';

type State = { setup: boolean; needsCode: boolean; signedIn: boolean; passkeys: boolean };
export default function Login() {
  const [s, setS] = useState<State | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  // Only same-site paths, so a crafted link cannot send the owner elsewhere after signing in.
  const go = () => { const n = new URLSearchParams(location.search).get('next') ?? '/'; location.href = /^\/(?![/\\])/.test(n) ? n : '/'; };
  useEffect(() => { api<State>('/auth/state').then((x) => (x.signedIn ? go() : setS(x))).catch((e) => setErr(e.message)); }, []);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (s!.setup && f.password !== f.again) return setErr('The two passwords are different.');
    setBusy(true); setErr('');
    try { await api(s!.setup ? '/auth/setup' : '/auth/login', 'POST', f); go(); } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  const passkey = async () => {
    setErr('');
    try { const o = await api('/auth/passkey/options', 'POST'); await api('/auth/passkey/login', 'POST', { id: o.id, response: await startAuthentication({ optionsJSON: o.options }) }); go(); }
    catch (x) { setErr((x as Error).name === 'NotAllowedError' ? 'The passkey request was cancelled or timed out.' : (x as Error).message); }
  };
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="card w-full max-w-sm p-6 sm:p-8">
        <Logo className="size-12" />
        <h1 className="mt-4 text-2xl">{s?.setup ? 'Set up OrbitDrop' : 'Sign in to OrbitDrop'}</h1>
        {s?.setup && <p className="mt-1 text-soft">This creates the one owner account. Nobody else can register.</p>}
        {s && (
          <form onSubmit={submit} className="mt-5 grid gap-4">
            {s.setup && <Label text="Your name"><input name="name" className="field" autoComplete="name" required /></Label>}
            <Label text="Email"><input name="email" type="email" className="field" autoComplete="username webauthn" required autoFocus /></Label>
            <Label text="Password" help={s.setup ? 'At least 10 characters. Keep it safe: it cannot be recovered by email.' : undefined}><input name="password" type="password" className="field" minLength={s.setup ? 10 : 1} autoComplete={s.setup ? 'new-password' : 'current-password'} required /></Label>
            {s.setup && <Label text="Repeat password"><input name="again" type="password" className="field" autoComplete="new-password" required /></Label>}
            {s.setup && s.needsCode && <Label text="Setup code" help="The ORBIT_SETUP_CODE value from your .env file."><input name="code" type="password" className="field" autoComplete="off" required /></Label>}
            <Button type="submit" look="primary" size="lg" busy={busy}>{s.setup ? 'Create account' : 'Sign in'}</Button>
          </form>
        )}
        {s && !s.setup && s.passkeys && <Button icon={Fingerprint} size="lg" className="mt-3 w-full" onClick={passkey}>Use a passkey</Button>}
        {err && <p role="alert" className="mt-4 text-bad">{err}</p>}
      </div>
    </main>
  );
}
