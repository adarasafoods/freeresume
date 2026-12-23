'use client';
import { useEffect, useState } from 'react';
import { isApple, isInstalled, persist } from '@/lib/device/platform';
import { Logo } from '../logo';
import { Button, Label, Note } from '../ui';

/** Asks for the access code once on each device. The code pays for conversions, so strangers cannot use them up. */
export function Gate({ children }: { children: React.ReactNode }) {
  const [state, set] = useState<'wait' | 'ask' | 'open'>('wait'), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [tip, setTip] = useState(false);
  useEffect(() => {
    setTip(isApple() && !isInstalled());
    void (async () => {
      const d = await import('@/lib/device');
      const code = await d.kv('code');
      if (!code) return set('ask');
      set('open');
      d.start();
      void persist();
      const caps = await d.kv('caps');
      // Once a day is enough: each look wakes the converter up.
      if (navigator.onLine && (!caps || Date.now() - caps.at > 86400_000)) await d.unlock(code).catch(async (e) => { if (e.status === 401) { await d.setKv('code', null); set('ask'); } });
    })().catch((e) => { setErr((e as Error).message); set('ask'); });
  }, []);
  if (state === 'open') return children;
  if (state === 'wait') return <main className="grid min-h-dvh place-items-center"><Logo className="size-14" /><h1 className="sr-only">OrbitDrop</h1></main>;
  const enter = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code')).trim();
    setBusy(true); setErr('');
    try {
      const d = await import('@/lib/device');
      await d.unlock(code);
      void persist();
      d.start();
      set('open');
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="card w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3"><Logo className="size-10" /><h1 className="text-2xl">OrbitDrop</h1></div>
        <p className="mt-4 text-soft">Your files stay on this device. Enter your access code to use the converter.</p>
        {tip && <div className="mt-4"><Note tone="info">On an iPhone or iPad, add OrbitDrop to the Home Screen first: tap Share, then “Add to Home Screen”, and open it from there. The Home Screen app and Safari keep separate files.</Note></div>}
        <form onSubmit={enter} className="mt-5 grid gap-4">
          <Label text="Access code"><input name="code" type="password" className="field" autoComplete="current-password" autoCapitalize="off" autoCorrect="off" spellCheck={false} required autoFocus /></Label>
          <Button type="submit" look="primary" size="lg" busy={busy}>Open OrbitDrop</Button>
        </form>
        {busy && <p role="status" className="mt-3 text-sm text-soft">Starting the converter. The first time can take a minute.</p>}
        {err && <p role="alert" className="mt-4 text-bad">{err}</p>}
      </div>
    </main>
  );
}
