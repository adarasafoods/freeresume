'use client';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Archive, AudioLines, Bell, FileText, Film, FolderOpen, Home, Image, Loader2, LogOut, Menu as MenuI, Minimize2, Moon, PenLine, Search, Send, Settings, Star, Sun, Wrench, FilePen, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, date, DEVICE, setLocale, type FileT } from '@/lib/api';
import { applyTheme, oops, toast, useActive, useSaveSettings, useSettings } from '@/lib/state';
import { setParallel, useUploads } from '@/lib/uploads';
import { bytes } from '@/shared/formats';
import { visibleTools } from '@/shared/tools';
import { Thumb, PreviewDialog } from './files';
import { ToolIcon } from './icons';
import { Logo } from './logo';
import { Bar, Button, Dialog } from './ui';
import { toolHref } from './workspace';

export const NAV: [string, string, LucideIcon][] = [
  ['/', 'Dashboard', Home], ['/transfer', DEVICE ? 'Share' : 'Transfer', Send], ['/pdf', 'PDF Studio', FilePen], ['/image', 'Image Converter', Image], ['/video', 'Video Converter', Film], ['/audio', 'Audio Converter', AudioLines], ['/document', 'Document Converter', FileText], ['/compress', 'Compress', Minimize2], ['/sign', 'Sign Documents', PenLine], ['/archive', 'Archive Tools', Archive], ['/tools', 'OCR and more', Wrench],
  ['/files', 'My Files', FolderOpen], ['/activity', 'Recent Activity', Activity], ['/favourites', 'Favourites', Star], ['/settings', 'Settings', Settings],
];
type Notice = { id: number; kind: string; title: string; body: string; link: string; at: number; read: number };

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname(), router = useRouter(), qc = useQueryClient();
  const s = useSettings(), save = useSaveSettings();
  const [dark, setDark] = useState(false); // read after mounting: the server cannot know the device's theme
  const [more, setMore] = useState(false), [find, setFind] = useState(false), [bell, setBell] = useState(false), [work, setWork] = useState(false);
  useEffect(() => { if (s) { applyTheme(s.theme); setLocale(s.locale); setParallel(s.parallelUploads); } }, [s]);
  useEffect(() => {
    const el = document.documentElement, read = () => setDark(el.classList.contains('dark')), o = new MutationObserver(read);
    read();
    o.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => o.disconnect();
  }, []);
  useEffect(() => { setMore(false); setBell(false); setWork(false); }, [path]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFind(true); } };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);
  const { data: notes } = useQuery<{ unread: number; items: Notice[] }>({ queryKey: ['notes'], queryFn: () => api('/system/notifications'), refetchInterval: DEVICE ? 2500 : 10_000 });
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!notes) return;
    const top = notes.items[0]?.id ?? 0;
    if (last.current !== null && top > last.current) for (const n of notes.items.filter((x) => x.id > last.current!).slice(0, 3)) {
      if (s?.notifyToasts && !document.hidden) toast(n.title, n.kind === 'error' ? 'bad' : 'info', n.link ? { label: 'Open', run: () => router.push(n.link) } : undefined);
      if (s?.notifyBrowser && document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(n.title, { body: n.body });
    }
    last.current = top;
  }, [notes, s, router]);
  const on = (h: string) => (h === '/' ? path === '/' : path === h || path.startsWith(`${h}/`));
  const item = ([h, l, I]: (typeof NAV)[number]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined} className={clsx('flex min-h-10 items-center gap-3 rounded-xl px-3', on(h) ? 'bg-blue/15 font-medium text-link' : 'text-soft hover:bg-raised hover:text-ink')}><I className="size-4.5 shrink-0" aria-hidden />{l}</Link>;
  const active = useActive(), ups = useUploads((x) => x.list).filter((u) => ['uploading', 'finishing', 'waiting'].includes(u.status));
  const busy = active.reduce((n, b) => n + b.jobs.filter((j) => !['completed', 'failed', 'cancelled'].includes(j.status)).length, 0) + ups.length;
  const signOut = () => api('/account/logout', 'POST').then(() => { qc.clear(); location.href = '/login'; }).catch(oops);
  return (
    <div className="min-h-dvh lg:pl-62">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3">Skip to content</a>
      <nav aria-label="Main" className="fixed inset-y-0 left-0 z-20 hidden w-62 flex-col gap-0.5 overflow-y-auto border-r border-line bg-surface p-3 lg:flex">
        <Link href="/" className="mb-3 flex items-center gap-2.5 px-2 py-1.5 text-lg font-semibold tracking-tight"><Logo />OrbitDrop</Link>
        {NAV.slice(0, 11).map(item)}<hr className="my-2 border-line" />{NAV.slice(11).map(item)}
        {!DEVICE && <button onClick={signOut} className="mt-auto flex min-h-10 items-center gap-3 rounded-xl px-3 text-soft hover:bg-raised"><LogOut className="size-4.5" aria-hidden />Sign out</button>}
      </nav>
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-bg/90 px-3 py-2 backdrop-blur-md sm:px-6">
        <Link href="/" className="lg:hidden" aria-label="Dashboard"><Logo className="size-9" /></Link>
        <button onClick={() => setFind(true)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl border border-line bg-surface px-3 text-left text-soft lg:max-w-md"><Search className="size-4.5 shrink-0" aria-hidden /><span className="truncate">Search files and tools</span><kbd className="ml-auto hidden text-xs lg:inline">Ctrl K</kbd></button>
        <div className="ml-auto flex">
          {busy > 0 && <Button look="ghost" onClick={() => setWork(true)} aria-label={`${busy} in progress`}><Loader2 className="size-4.5 animate-spin text-link" aria-hidden />{busy}</Button>}
          <Button look="ghost" icon={dark ? Sun : Moon} aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => { applyTheme(dark ? 'light' : 'dark'); void save({ theme: dark ? 'light' : 'dark' }); }} />
          <span className="relative"><Button look="ghost" icon={Bell} aria-label={`Notifications${notes?.unread ? `, ${notes.unread} unread` : ''}`} onClick={() => { setBell(true); void api('/system/notifications/read', 'POST').then(() => qc.invalidateQueries({ queryKey: ['notes'] })); }} />{!!notes?.unread && <i className="pointer-events-none absolute top-2 right-2 size-2.5 rounded-full border-2 border-bg bg-violet" />}</span>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-[1240px] px-4 pt-5 pb-28 sm:px-6 lg:pb-12">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {([['/', 'Home', Home], ['/transfer', DEVICE ? 'Share' : 'Transfer', Send], ['/pdf', 'PDF', FilePen], ['/files', 'Files', FolderOpen]] as const).map(([h, l, I]) => <Link key={h} href={h} aria-current={on(h) ? 'page' : undefined} className={clsx('flex h-15 flex-col items-center justify-center gap-1 text-xs', on(h) ? 'font-medium text-link' : 'text-soft')}><I className="size-5.5" aria-hidden />{l}</Link>)}
        <button onClick={() => setMore(true)} className="flex h-15 flex-col items-center justify-center gap-1 text-xs text-soft"><MenuI className="size-5.5" aria-hidden />More</button>
      </nav>
      <Dialog open={more} onClose={() => setMore(false)} title="All sections"><div className="grid grid-cols-2 gap-1">{NAV.map(item)}{!DEVICE && <button onClick={signOut} className="flex min-h-10 items-center gap-3 rounded-xl px-3 text-soft"><LogOut className="size-4.5" aria-hidden />Sign out</button>}</div></Dialog>
      <Dialog open={bell} onClose={() => setBell(false)} title="Notifications">{notes?.items.length ? <ul className="divide-y divide-line">{notes.items.map((n) => <li key={n.id}><Link href={n.link || '/activity'} className="block py-3 hover:text-link"><p className="font-medium break-words">{n.title}</p>{n.body && <p className="text-sm text-soft break-words">{n.body}</p>}<p className="text-[13px] text-soft">{date(n.at)}</p></Link></li>)}</ul> : <p className="text-soft">{DEVICE ? 'Finished conversions show up here.' : 'Finished conversions, downloads of your links and signatures show up here.'}</p>}</Dialog>
      <Dialog open={work} onClose={() => setWork(false)} title="In progress"><Working /></Dialog>
      <Finder open={find} onClose={() => setFind(false)} />
    </div>
  );
}
export function Working() {
  const active = useActive(), ups = useUploads((x) => x.list).filter((u) => ['uploading', 'finishing', 'waiting', 'paused'].includes(u.status));
  if (!active.length && !ups.length) return <p className="text-soft">Nothing is running.</p>;
  return <ul className="grid gap-4">
    {ups.map((u) => <li key={u.key}><p className="truncate text-sm mb-1.5">{DEVICE ? 'Adding' : 'Uploading'} {u.name}</p><Bar value={u.size ? (u.sent / u.size) * 100 : 0} label={u.name} /></li>)}
    {active.map((b) => { const left = b.jobs.filter((j) => !['completed', 'failed', 'cancelled'].includes(j.status)); return <li key={b.id}><div className="flex items-center justify-between gap-3 text-sm mb-1.5"><span className="truncate">{b.label}: {left[0]?.name}</span><button className="text-link min-h-9" onClick={() => api(`/jobs/${b.id}/cancel`, 'POST').catch(oops)}>Cancel</button></div><Bar value={b.jobs.reduce((a, j) => a + (left.includes(j) ? j.progress : 100), 0) / b.jobs.length} label={b.label} /></li>; })}
  </ul>;
}
function Finder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState(''), [show, setShow] = useState<FileT | null>(null), router = useRouter();
  const s = q.trim().toLowerCase();
  const { data } = useQuery<{ files: FileT[] }>({ queryKey: ['files', 'find', s], queryFn: () => api(`/files?view=all&limit=20&q=${encodeURIComponent(s)}`), enabled: open && s.length > 0 });
  const tools = visibleTools.filter((t) => !s || s.split(/\s+/).every((w) => `${t.name} ${t.desc}`.toLowerCase().includes(w))).slice(0, 8);
  const pages = s ? NAV.filter((n) => n[1].toLowerCase().includes(s)) : [];
  const go = (h: string) => { onClose(); setQ(''); router.push(h); };
  return (
    <>
      <Dialog open={open} onClose={onClose} title="Search">
        <input className="field" autoFocus placeholder="File name, tool or format" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { if (data?.files[0]) { onClose(); setShow(data.files[0]); } else if (tools[0]) go(toolHref(tools[0])); } }} />
        <div className="mt-3 grid gap-1">
          {data?.files.map((f) => <button key={f.id} onClick={() => { onClose(); setShow(f); }} className="flex items-center gap-3 rounded-xl p-2 text-left hover:bg-raised"><Thumb file={f} className="size-10" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-sm text-soft">{bytes(f.size)}</span></button>)}
          {pages.map(([h, l, I]) => <button key={h} onClick={() => go(h)} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left hover:bg-raised"><I className="size-4.5 text-link" />{l}</button>)}
          {tools.map((t) => <button key={t.id} onClick={() => go(toolHref(t))} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left hover:bg-raised"><ToolIcon name={t.icon} className="size-4.5 text-link shrink-0" />{t.name}</button>)}
          {s && !data?.files.length && !tools.length && !pages.length && <p className="p-3 text-soft">Nothing found for “{q}”.</p>}
        </div>
      </Dialog>
      <PreviewDialog file={show} onClose={() => setShow(null)} />
    </>
  );
}
