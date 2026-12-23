'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { ApiError, DEVICE } from '@/lib/api';
import { useToasts } from '@/lib/state';

export function Providers({ children }: { children: React.ReactNode }) {
  const [q] = useState(() => new QueryClient({ defaultOptions: { mutations: { networkMode: 'always' }, queries: { networkMode: DEVICE ? 'always' : 'online', staleTime: 5000, retry: (n, e) => n < 2 && !((e as ApiError).status >= 400) } } }));
  useEffect(() => { if (process.env.NODE_ENV === 'production') void navigator.serviceWorker?.register(DEVICE ? `/sw.js?keep=${process.env.NEXT_PUBLIC_BUILD}` : '/sw.js').catch(() => {}); }, []);
  return <QueryClientProvider client={q}>{children}<Toasts /></QueryClientProvider>;
}
function Toasts() {
  const list = useToasts((s) => s.list);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[70] grid justify-items-center gap-2 px-4 lg:bottom-6">
      {list.map((t) => (
        <div key={t.id} className={clsx('pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl border bg-surface px-4 py-3 text-sm shadow-xl', t.kind === 'bad' ? 'border-bad/60' : t.kind === 'good' ? 'border-good/50' : 'border-line')}>
          <span>{t.text}</span>
          {t.action && <button className="min-h-9 shrink-0 font-semibold text-link" onClick={() => { t.action!.run(); useToasts.setState((s) => ({ list: s.list.filter((x) => x.id !== t.id) })); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}
