'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, FilePen, PenLine, Send, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DropZone, PreviewDialog, Thumb } from '@/components/files';
import { ToolIcon } from '@/components/icons';
import { StorageBar } from '@/components/storage';
import { Working } from '@/components/shell';
import { Button, btn } from '@/components/ui';
import { toolHref } from '@/components/workspace';
import { api, date, DEVICE, type BatchT, type FileT, type OutT } from '@/lib/api';
import { hand, oops, toast, useActive, useSettings } from '@/lib/state';
import { addUploads } from '@/lib/uploads';
import { bytes } from '@/shared/formats';
import { accepts, TOOL, visibleTools } from '@/shared/tools';

const QUICK: [string, string][] = [['HEIC to JPG', '/image?tool=image.convert&format=jpg'], ['Images to PDF', '/pdf?tool=image.topdf'], ['Word to PDF', '/document?tool=doc.convert&format=pdf'], ['PDF to Word', '/document?tool=doc.convert&format=docx'], ['Merge PDFs', '/pdf?tool=pdf.merge'], ['Compress PDF', '/pdf?tool=pdf.compress'], ['Video to MP4', '/video?tool=video.convert&format=mp4'], ['Extract audio', '/video?tool=video.audio'], ['Text from a scan', '/tools?tool=ocr.run'], ['Remove background', '/image?tool=image.removebg']];

export default function Dashboard() {
  const router = useRouter(), qc = useQueryClient(), s = useSettings(), active = useActive();
  const [files, setFiles] = useState<{ f: FileT; at: number }[]>([]), [show, setShow] = useState<OutT | FileT | null>(null);
  const { data: recent } = useQuery<FileT[]>({ queryKey: ['recent'], queryFn: () => api('/system/recent') });
  const { data: hist } = useQuery<{ items: BatchT[] }>({ queryKey: ['history', 'dash'], queryFn: () => api('/jobs?limit=6') });
  const list = files.map((x) => x.f);
  const add = (l: FileT[], at = Date.now()) => { setFiles((o) => [...o, ...l.filter((f) => !o.some((x) => x.f.id === f.id)).map((f, i) => ({ f, at: at + i }))].sort((a, b) => a.at - b.at)); void qc.invalidateQueries({ queryKey: ['recent'] }); };
  // Files sent from the phone's share sheet wait in a cache that the service worker filled.
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('shared') || !('caches' in window)) return;
    history.replaceState(null, '', '/');
    void (async () => {
      const c = await caches.open('orbit-shared');
      const got = await Promise.all((await c.keys()).map(async (k) => { const r = (await c.match(k))!; const b = await r.blob(); await c.delete(k); return { file: new File([b], decodeURIComponent(r.headers.get('x-name') ?? 'Shared file'), { type: b.type }) }; }));
      if (got.length) addUploads(got, { group: 'dash', temporary: true, onDone: (f, at) => add([f], at) });
    })().catch(oops);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const go = (h: string) => { hand(list); router.push(h); };
  const fits = list.length ? visibleTools.filter((t) => t.mode !== 'none' && t.id !== 'pdf.certsign' && list.every((f) => accepts(t, f.ext)) && list.length >= (t.min ?? 1) && (!t.max || list.length <= t.max)).sort((a, b) => Number(a.accept === 'any') - Number(b.accept === 'any')) : [];
  const onePdf = list.length === 1 && list[0].ext === 'pdf';
  return (
    <div className="grid gap-6">
      <h1 className="sr-only">Dashboard</h1>
      <DropZone big group="dash" onFile={(f, at) => add([f], at)} onLibrary={(l) => add(l)} title={files.length ? 'Add more files' : undefined} hint="Convert, edit, sign or send. Files added here are cleared after a day unless you keep them." />
      {list.length > 0 && (
        <section className="card p-4 sm:p-5" aria-label="Chosen files">
          <ul className="scroll-x flex gap-3 pb-1">{list.map((f) => <li key={f.id} className="relative w-28 shrink-0"><button aria-label={`Preview ${f.name}`} onClick={() => setShow(f)} className="w-full text-left"><Thumb file={f} className="h-24 w-28" /><p className="mt-1.5 truncate text-sm">{f.name}</p><p className="text-[13px] text-soft">{bytes(f.size)}</p></button><button aria-label={`Remove ${f.name}`} className="absolute -top-0.5 -right-0.5 grid size-8 place-items-center" onClick={() => setFiles((o) => o.filter((x) => x.f.id !== f.id))}><i className="grid size-6 place-items-center rounded-full border border-line bg-surface"><X className="size-3.5" /></i></button></li>)}</ul>
          <h2 className="mt-4 mb-2 text-base">What would you like to do?</h2>
          <div className="flex flex-wrap gap-2">
            {onePdf && <Link className={btn('primary')} href={`/pdf/edit?file=${list[0].id}`}><FilePen className="size-4" />Edit PDF</Link>}
            {onePdf && <Link className={btn()} href={`/pdf/edit?file=${list[0].id}&mode=sign`}><PenLine className="size-4" />Sign</Link>}
            <Button icon={Send} onClick={() => go('/transfer')}>Share</Button>
            {fits.map((t) => <Button key={t.id} onClick={() => go(toolHref(t))}><ToolIcon name={t.icon} className="size-4 text-link" />{t.name}</Button>)}
            <Button icon={Bookmark} onClick={() => api('/files/keep', 'POST', { ids: list.map((f) => f.id) }).then(() => { toast('Kept in My Files', 'good'); setFiles([]); }).catch(oops)}>Keep in My Files</Button>
          </div>
        </section>
      )}
      <nav aria-label="Quick conversions" className="scroll-x -mx-4 flex gap-2 px-4 sm:mx-0 sm:flex-wrap sm:px-0">{QUICK.map(([l, h]) => <Link key={l} href={h} className="flex min-h-11 shrink-0 items-center rounded-full border border-line bg-surface px-4 text-sm font-medium hover:border-link hover:text-link">{l}</Link>)}</nav>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/pdf" className="card group flex items-center gap-4 p-5 hover:border-link/60"><FilePen className="size-7 text-link" aria-hidden /><span><strong className="block text-lg font-semibold">PDF editor</strong><span className="text-soft">Text, images, pages, notes and redaction</span></span></Link>
        <Link href="/sign" className="card group flex items-center gap-4 p-5 hover:border-link/60"><PenLine className="size-7 text-violet dark:text-[#b39bff]" aria-hidden /><span><strong className="block text-lg font-semibold">Sign documents</strong><span className="text-soft">{DEVICE ? 'Draw, type or upload your signature' : 'Sign yourself, or ask others to sign'}</span></span></Link>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-6">
          <section className="card p-5"><div className="mb-3 flex items-center justify-between"><h2 className="text-lg">Recent files</h2><Link href="/files" className="text-sm text-link">My Files</Link></div>
            {recent?.length ? <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">{recent.slice(0, 8).map((f) => <li key={f.id} className="min-w-0"><button className="w-full text-left" onClick={() => setShow(f)}><Thumb file={f} className="aspect-[4/3] w-full" /><span className="mt-1.5 block truncate text-sm">{f.name}</span></button></li>)}</ul> : <p className="text-soft">Files you add or make will appear here.</p>}
          </section>
          <section className="card p-5"><div className="mb-1 flex items-center justify-between"><h2 className="text-lg">Recent conversions</h2><Link href="/activity" className="text-sm text-link">All activity</Link></div>
            {hist?.items.length ? <ul className="divide-y divide-line">{hist.items.map((b) => { const o = b.jobs.flatMap((j) => j.outputs), bad = b.jobs.filter((j) => j.status === 'failed').length; return <li key={b.id} className="flex items-center gap-3 py-2.5"><ToolIcon name={TOOL[b.tool]?.icon} className="size-5 shrink-0 text-soft" /><div className="min-w-0 flex-1"><p className="truncate font-medium">{b.label}</p><p className="truncate text-[13px] text-soft">{b.jobs[0]?.name}{b.jobs.length > 1 && ` and ${b.jobs.length - 1} more`}, {date(b.created)}</p></div>{bad ? <span className="text-sm text-bad">{bad} failed</span> : o[0] && <Button size="sm" onClick={() => setShow(o[0])}>Open</Button>}</li>; })}</ul> : <p className="text-soft">Nothing converted yet.</p>}
          </section>
        </div>
        <div className="grid min-w-0 gap-6">
          {active.length > 0 && <section className="card p-5"><h2 className="mb-3 text-lg">In progress</h2><Working /></section>}
          <section className="card p-5"><h2 className="mb-3 text-lg">Storage</h2><StorageBar /></section>
          <section className="card p-5"><div className="mb-2 flex items-center justify-between"><h2 className="text-lg">Favourite tools</h2><Link href="/favourites" className="text-sm text-link">Edit</Link></div>
            {s?.favTools.length ? <ul>{s.favTools.filter((t) => TOOL[t]).map((t) => <li key={t}><Link href={toolHref(TOOL[t])} className="flex min-h-11 items-center gap-3 rounded-lg hover:text-link"><ToolIcon name={TOOL[t].icon} className="size-4.5 text-link" />{TOOL[t].name}</Link></li>)}</ul> : <p className="text-soft">Star a tool to keep it here.</p>}
          </section>
        </div>
      </div>
      <PreviewDialog file={show} onClose={() => setShow(null)} />
    </div>
  );
}
