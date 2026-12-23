'use client';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { Camera, Download, FileUp, FolderUp, Library, Pause, Play, RotateCw, Search, Share2, UploadCloud, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api, canShareFiles, DEVICE, download, look, shareSheet, sleep, source, type FileT, type OutT } from '@/lib/api';
import { oops, useSettings } from '@/lib/state';
import { addUploads, cancel, dismiss, pause, readDrop, resume, useUploads, type Up } from '@/lib/uploads';
import { bytes } from '@/shared/formats';
import { KindIcon } from './icons';
import { Bar, Button, Dialog, Empty, useMedia } from './ui';

export function Thumb({ file, className }: { file: Pick<FileT, 'id' | 'kind' | 'name'>; className?: string }) {
  const can = ['image', 'pdf', 'video', 'document'].includes(file.kind);
  const box = useRef<HTMLDivElement>(null);
  const [src, set] = useState('');
  useEffect(() => {
    if (!can) return;
    let stop = false;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      for (let i = 0; i < 60 && !stop; i++) {
        const r = await look(`/files/${file.id}/preview/thumb`);
        if (r.status === 200) return set(r.src);
        if (r.status !== 202) return;
        await sleep(400 + i * 60);
      }
    }, { rootMargin: '200px' });
    io.observe(box.current!);
    return () => { stop = true; io.disconnect(); };
  }, [file.id, can]);
  return (
    <div ref={box} className={clsx('grid place-items-center overflow-hidden rounded-xl bg-raised border border-line shrink-0', className ?? 'size-12')}>
      {src ? <img src={src} alt="" className="size-full object-cover" /> : <KindIcon kind={file.kind} className="size-5 text-soft" />}
    </div>
  );
}

export function PreviewDialog({ file, onClose }: { file: (OutT & { sha256?: string }) | FileT | null; onClose: () => void }) {
  const [state, set] = useState<{ url?: string; type?: string; text?: string; none?: boolean }>({});
  useEffect(() => {
    set({});
    if (!file) return;
    let stop = false, blob = '';
    (async () => {
      const own = ['video', 'audio'].includes(file.kind);
      if (own) return set({ url: await source(file.id), type: file.kind });
      for (let i = 0; i < 150 && !stop; i++) {
        const r = await look(`/files/${file.id}/preview/view`);
        if (r.status === 202) { await sleep(500); continue; }
        if (r.status !== 200) return set({ none: true });
        const { type } = r;
        if (type.startsWith('text/')) return set({ type: 'text', text: (await (await r.blob()).text()).slice(0, 200_000) });
        blob = URL.createObjectURL(await r.blob());
        if (!stop) set({ url: blob, type: type.includes('pdf') ? 'pdf' : 'image' });
        return;
      }
      if (!stop) set({ none: true });
    })().catch(() => set({ none: true }));
    return () => { stop = true; if (blob) URL.revokeObjectURL(blob); };
  }, [file]);
  if (!file) return null;
  return (
    <Dialog open onClose={onClose} title={file.name} wide footer={<FileActions file={file} />}>
      <div className="grid place-items-center min-h-[40vh]">
        {state.none ? <Empty title="No preview for this type" text="Download the file to open it." />
          : !state.type ? <p className="text-soft" role="status">Making a preview…</p>
          : state.type === 'image' ? <img src={state.url} alt={file.name} className="checker max-h-[65dvh] max-w-full rounded-lg object-contain" />
          : state.type === 'video' ? <video src={state.url} controls playsInline className="max-h-[65dvh] max-w-full rounded-lg" />
          : state.type === 'audio' ? <audio src={state.url} controls className="w-full" />
          : state.type === 'pdf' ? <PdfPages url={state.url!} />
          : <pre className="w-full max-h-[65dvh] overflow-auto whitespace-pre-wrap text-sm">{state.text}</pre>}
      </div>
    </Dialog>
  );
}
function PdfPages({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [n, set] = useState(0);
  useEffect(() => {
    let stop = false;
    void (async () => {
      const { openPdf } = await import('./pdf/core');
      const d = await openPdf(url).catch(() => null);
      if (stop) return;
      if (!d) return set(-1);
      set(d.numPages);
      const el = box.current!;
      el.replaceChildren();
      for (let i = 1; i <= Math.min(d.numPages, 40) && !stop; i++) {
        const p = await d.getPage(i), c = document.createElement('canvas');
        const vp = p.getViewport({ scale: Math.min(2, (el.clientWidth * Math.min(2, devicePixelRatio)) / p.getViewport({ scale: 1 }).width) });
        Object.assign(c, { width: vp.width, height: vp.height, className: 'w-full rounded-md bg-white mb-3' });
        el.append(c);
        await p.render({ canvas: c, viewport: vp }).promise;
      }
    })();
    return () => { stop = true; };
  }, [url]);
  return <div className="w-full"><div ref={box} className="max-w-2xl mx-auto" />{n < 0 && <Empty title="This PDF cannot be shown here" text="It may have a password or be damaged. PDF Studio can open a PDF with a password." />}{n > 40 && <p className="text-soft text-center">Showing the first 40 of {n} pages.</p>}</div>;
}
export function FileActions({ file, size }: { file: OutT; size?: 'sm' }) {
  const s = useSettings();
  const [share, set] = useState(false);
  useEffect(() => set(matchMedia('(pointer: coarse)').matches && canShareFiles()), []);
  return (
    <>
      {share && file.size < 200e6 && <Button size={size} icon={Share2} aria-label={`Share ${file.name}`} onClick={() => shareSheet(file).catch(oops)} />}
      <Button size={size} look="primary" icon={Download} onClick={() => download(file.id, file.name, s?.download === 'ask').catch(oops)} aria-label={`Download ${file.name}`}>Download</Button>
    </>
  );
}

const WORD = { waiting: 'Waiting', uploading: 'Uploading', paused: 'Paused', finishing: DEVICE ? 'Saving on this device' : 'Checking and encrypting', failed: 'Failed', done: 'Uploaded', cancelled: 'Cancelled' };
export function UploadRow({ u }: { u: Up }) {
  const left = u.speed > 0 ? Math.ceil((u.size - u.sent) / u.speed) : 0;
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{u.name}</p>
        <div className="my-1.5"><Bar value={u.size ? (u.sent / u.size) * 100 : 0} tone={u.status === 'failed' ? 'bad' : 'blue'} label={`Uploading ${u.name}`} /></div>
        <p className={clsx('text-[13px]', u.status === 'failed' ? 'text-bad' : 'text-soft')}>{u.error ?? `${WORD[u.status]}, ${bytes(u.sent)} of ${bytes(u.size)}${u.status === 'uploading' && u.speed ? `, ${bytes(u.speed)}/s${left > 2 ? `, about ${left < 90 ? `${left} s` : `${Math.round(left / 60)} min`} left` : ''}` : ''}`}</p>
      </div>
      {u.status === 'uploading' && <Button look="ghost" icon={Pause} aria-label={`Pause ${u.name}`} onClick={() => pause(u.key)} />}
      {u.status === 'paused' && <Button look="ghost" icon={Play} aria-label={`Resume ${u.name}`} onClick={() => resume(u.key)} />}
      {u.status === 'failed' && <Button look="ghost" icon={RotateCw} aria-label={`Retry ${u.name}`} onClick={() => resume(u.key)} />}
      {u.status !== 'finishing' && <Button look="ghost" icon={X} aria-label={`Cancel ${u.name}`} onClick={() => (u.status === 'done' ? dismiss(u.key) : cancel(u.key))} />}
    </li>
  );
}

type DropProps = { group: string; onFile: (f: FileT, at: number) => void; accept?: string[] | 'any'; folderId?: string | null; temporary?: boolean; big?: boolean; multiple?: boolean; title?: string; hint?: string; onLibrary?: (f: FileT[]) => void };
export function DropZone({ group, onFile, accept = 'any', folderId, temporary = true, big, multiple = true, title, hint, onLibrary }: DropProps) {
  const [over, setOver] = useState(false), [lib, setLib] = useState(false);
  const all = useUploads((s) => s.list);
  const ups = all.filter((u) => u.group === group && u.status !== 'done' && u.status !== 'cancelled');
  const file = useRef<HTMLInputElement>(null), dir = useRef<HTMLInputElement>(null), cam = useRef<HTMLInputElement>(null);
  const touch = useMedia('(pointer: coarse)');
  const id = useId();
  const add = (l: { file: File; rel?: string }[]) => l.length && addUploads(multiple ? l : l.slice(0, 1), { group, folderId, temporary, onDone: onFile });
  const ref = useRef(add);
  ref.current = add;
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const l = [...(e.clipboardData?.files ?? [])];
      if (l.length) { e.preventDefault(); ref.current(l.map((file) => ({ file }))); }
    };
    // A file dropped beside the target should not replace the page.
    const stop = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault();
    addEventListener('paste', paste);
    addEventListener('dragover', stop);
    addEventListener('drop', stop);
    return () => { removeEventListener('paste', paste); removeEventListener('dragover', stop); removeEventListener('drop', stop); };
  }, []);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    add([...(e.target.files ?? [])].map((f) => ({ file: f, rel: (f as any).webkitRelativePath || undefined })));
    e.target.value = '';
  };
  const images = accept === 'any' || accept.includes('jpg');
  // iOS greys out files whose extension it cannot map, so image pickers also name the general type.
  const acc = accept === 'any' ? undefined : [...accept.map((e) => `.${e}`), ...(accept.includes('jpg') ? ['image/*'] : []), ...(accept.includes('mp4') ? ['video/*'] : []), ...(accept.includes('mp3') ? ['audio/*'] : [])].join(',');
  const busy = ups.some((u) => u.status === 'uploading' || u.status === 'finishing');
  return (
    <section aria-labelledby={id} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={async (e) => { e.preventDefault(); setOver(false); add(await readDrop(e.dataTransfer)); }}
      className={clsx('relative overflow-hidden rounded-[22px] border-2 border-dashed transition-colors', over ? 'border-blue bg-blue/10' : 'border-line bg-surface', big ? 'px-5 py-9 sm:py-14' : 'px-5 py-7')}>
      <Orbits busy={busy} big={big} />
      <div className="relative grid justify-items-center gap-3 text-center">
        <UploadCloud className={clsx('text-link', big ? 'size-10' : 'size-8')} aria-hidden />
        <h2 id={id} className={big ? 'text-xl sm:text-2xl' : 'text-lg'}>{over ? 'Drop to add' : (title ?? (touch ? 'Add files' : 'Drop files here'))}</h2>
        {hint && <p className="text-soft text-sm max-w-[52ch]">{hint}</p>}
        <div className="flex flex-wrap justify-center gap-2 mt-1">
          <Button look="primary" icon={FileUp} onClick={() => file.current!.click()}>Choose {multiple ? 'files' : 'a file'}</Button>
          {touch && images && <Button icon={Camera} onClick={() => cam.current!.click()}>Camera</Button>}
          {!touch && multiple && <Button icon={FolderUp} onClick={() => dir.current!.click()}>Folder</Button>}
          {onLibrary && <Button icon={Library} onClick={() => setLib(true)}>My Files</Button>}
        </div>
        {!touch && <p className="text-soft text-[13px]">or paste from the clipboard</p>}
      </div>
      <input ref={file} type="file" hidden multiple={multiple} accept={acc} onChange={pick} data-testid={`pick-${group}`} />
      <input ref={dir} type="file" hidden onChange={pick} {...({ webkitdirectory: '' } as object)} />
      <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={pick} />
      {ups.length > 0 && <ul className="relative mt-5 divide-y divide-line card px-4">{ups.map((u) => <UploadRow key={u.key} u={u} />)}</ul>}
      {onLibrary && <Picker open={lib} onClose={() => setLib(false)} accept={accept} multiple={multiple} onPick={(f) => { setLib(false); onLibrary(f); }} />}
    </section>
  );
}
/** The one decorative element: orbits behind the drop area, which speed up while files are moving. */
function Orbits({ busy, big }: { busy: boolean; big?: boolean }) {
  const id = useId();
  return (
    <svg aria-hidden viewBox="0 0 800 400" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 size-full">
      <defs><linearGradient id={`${id}l`} x1="0" x2="1"><stop stopColor="#2f6bf2" /><stop offset="1" stopColor="#7c4df0" /></linearGradient><radialGradient id={`${id}g`}><stop stopColor="var(--glow)" /><stop offset="1" stopColor="transparent" /></radialGradient></defs>
      <circle cx="400" cy="200" r="330" fill={`url(#${id}g)`} />
      {(big ? [150, 240, 330] : [190, 300]).map((r, i) => (
        <g key={r} className={clsx('orbit', busy && 'fast', i % 2 && 'back')}><circle cx="400" cy="200" r={r} fill="none" stroke={`url(#${id}l)`} strokeOpacity={busy ? 0.5 : 0.2} strokeWidth="1.2" /><circle cx={400 + r} cy="200" r={i ? 4.5 : 6} fill={`url(#${id}l)`} fillOpacity={0.75} /></g>
      ))}
    </svg>
  );
}

export function Picker({ open, onClose, onPick, accept = 'any', multiple = true }: { open: boolean; onClose: () => void; onPick: (f: FileT[]) => void; accept?: string[] | 'any'; multiple?: boolean }) {
  const [q, setQ] = useState(''), [sel, setSel] = useState<FileT[]>([]);
  const { data } = useQuery<{ files: FileT[] }>({ queryKey: ['files', 'pick', q], queryFn: () => api(`/files?view=all&limit=200&q=${encodeURIComponent(q)}`), enabled: open });
  useEffect(() => { if (open) setSel([]); }, [open]);
  const list = (data?.files ?? []).filter((f) => accept === 'any' || accept.includes(f.ext));
  return (
    <Dialog open={open} onClose={onClose} title="My Files" footer={multiple && <Button look="primary" disabled={!sel.length} onClick={() => onPick(sel)}>Add {sel.length || ''} {sel.length === 1 ? 'file' : 'files'}</Button>}>
      <div className="relative mb-3"><Search className="absolute left-3 top-3 size-4.5 text-soft" aria-hidden /><input className="field pl-10!" placeholder="Search" aria-label="Search My Files" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {list.length ? (
        <ul className="grid gap-1">{list.map((f) => {
          const on = sel.some((s) => s.id === f.id);
          return <li key={f.id}><button aria-pressed={on} onClick={() => (multiple ? setSel(on ? sel.filter((s) => s.id !== f.id) : [...sel, f]) : onPick([f]))} className={clsx('flex w-full items-center gap-3 rounded-xl p-2 text-left', on ? 'bg-blue/15' : 'hover:bg-raised')}><Thumb file={f} className="size-10" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-sm text-soft">{bytes(f.size)}</span></button></li>;
        })}</ul>
      ) : <Empty title="Nothing that fits" text={q ? 'Try another search.' : 'Files you upload or make appear here.'} />}
    </Dialog>
  );
}
