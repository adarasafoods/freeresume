'use client';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Ban, Bookmark, Eye, FileArchive, History, RotateCw, Star, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, download, downloadZip, over, runTool, secs, type BatchT, type FileT, type JobT, type OutT } from '@/lib/api';
import { oops, toast, useSaveSettings, useSettings, useSystem, useTray } from '@/lib/state';
import { bytes, DOC_TARGETS } from '@/shared/formats';
import { accepts, defaults, visibleTools, type Field, type Options, type Tool } from '@/shared/tools';
import { DropZone, FileActions, PreviewDialog, Thumb } from './files';
import { ToolIcon } from './icons';
import { OptionForm } from './options';
import { Report } from './results';
import { Bar, Button, Dialog, Head, Label, Menu, Note, Toggle } from './ui';

const STATE: Record<string, string> = { waiting: 'Waiting', analysing: 'Analysing', processing: 'Processing', converting: 'Converting', finalising: 'Finalising', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled' };
export const ENGINE: Record<string, string> = { ffmpeg: 'FFmpeg', libreoffice: 'LibreOffice', heif: 'libheif', imagemagick: 'ImageMagick', python: 'PyMuPDF', pdf2docx: 'pdf2docx', pyhanko: 'pyHanko', qpdf: 'qpdf', poppler: 'Poppler', tesseract: 'Tesseract', sevenzip: '7-Zip', chromium: 'Chromium', exiftool: 'ExifTool', bgmodel: 'Background model' };

export function useBatch(id: string | null) {
  return useQuery<BatchT>({ queryKey: ['batch', id], queryFn: () => api(`/jobs/${id}`), enabled: !!id, refetchInterval: (q) => (q.state.data?.jobs.every((j) => over(j.status)) ? false : 600) }).data;
}
/** Defaults from Settings, applied where a tool has the matching option. */
function preferred(t: Tool, s?: ReturnType<typeof useSettings>): Options {
  const o = defaults(t);
  if (!s) return o;
  if (t.id === 'image.convert') Object.assign(o, { format: s.imageFormat, quality: s.imageQuality });
  if (t.id === 'pdf.compress') o.level = s.pdfCompression;
  if (t.id === 'ocr.run') o.langs = s.ocrLang;
  return o;
}

export function ToolWorkspace({ title, text, tools, extra }: { title: string; text?: string; tools: Tool[]; extra?: React.ReactNode }) {
  const params = useSearchParams(), router = useRouter(), qc = useQueryClient();
  const settings = useSettings(), save = useSaveSettings(), sys = useSystem();
  const tool = tools.find((t) => t.id === params.get('tool')) ?? tools[0];
  const [items, setItems] = useState<{ f: FileT; at: number }[]>([]);
  const files = useMemo(() => items.map((i) => i.f), [items]);
  const [opts, setOpts] = useState<Record<string, Options>>({});
  const [batchId, setBatch] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [privacy, setPrivacy] = useState<boolean>();
  const [show, setShow] = useState<OutT | FileT | null>(null);
  const [live, setLive] = useState<{ before: string; after: string } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const batch = useBatch(batchId);
  const preset = params.get('format');
  const setValue = (o: Options) => setOpts((s) => ({ ...s, [tool.id]: o }));
  const { data: presets } = useQuery<{ id: string; name: string; options: Options }[]>({ queryKey: ['presets', tool.id], queryFn: () => api(`/presets/${tool.id}`) });

  const add = (l: FileT[], at = Date.now()) => setItems((o) => [...o, ...l.filter((f) => !o.some((x) => x.f.id === f.id)).map((f, i) => ({ f, at: at + i }))].sort((a, b) => a.at - b.at));
  // Uploads finish in any order; `at` keeps them in the order they were chosen.
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const t = useTray.getState().files;
    if (t.length) { add(t); useTray.setState({ files: [] }); }
    const ids = params.get('files')?.split(',').filter(Boolean) ?? [];
    void Promise.all(ids.map((i) => api<FileT>(`/files/${i}`).catch(() => null))).then((l) => add(l.filter((f): f is FileT => !!f)));
  });
  const fit = files.filter((f) => accepts(tool, f.ext)), odd = files.filter((f) => !accepts(tool, f.ext));
  const limit = (f: Field): Field => {
    if (tool.id !== 'doc.convert' || f.key !== 'format' || !fit.length) return f;
    const can = f.options!.filter(([k]) => fit.some((x) => DOC_TARGETS[x.ext]?.includes(k) && x.ext !== k));
    return can.length ? { ...f, options: can } : f;
  };
  const raw: Options = opts[tool.id] ?? { ...preferred(tool, settings), ...(preset && tool.fields.some((f) => f.key === 'format' && f.options?.some((o) => o[0] === preset)) ? { format: preset } : {}) };
  // Keep the chosen document format possible for the files at hand.
  const fmt = tool.fields.find((f) => f.key === 'format');
  const allowed = fmt && limit(fmt).options!.map((o) => o[0]);
  const value = allowed && !allowed.includes(raw.format) ? { ...raw, format: allowed[0] } : raw;
  const missing = sys?.worker.online ? tool.needs.filter((n) => !sys.worker.engines[n]) : [];
  const min = tool.mode === 'none' ? 0 : (tool.min ?? 1);
  const running = !!batch && !batch.jobs.every((j) => over(j.status));

  useEffect(() => {
    if (!batch || running) return;
    void qc.invalidateQueries({ queryKey: ['files'] });
    void qc.invalidateQueries({ queryKey: ['recent'] });
    void qc.invalidateQueries({ queryKey: ['storage'] });
    const outs = batch.jobs.flatMap((j) => j.outputs);
    if (settings?.autoDownload && outs.length && Date.now() - batch.created < 86400_000) (outs.length === 1 ? download(outs[0].id) : downloadZip(outs.map((o) => o.id))).catch(oops);
    if (settings?.notifyBrowser && document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(`${batch.label} finished`, { body: `${outs.length} ${outs.length === 1 ? 'file' : 'files'} ready` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, batchId]);

  const start = async () => {
    setBusy(true);
    try {
      const b = await api<BatchT>('/jobs', 'POST', { tool: tool.id, fileIds: fit.map((f) => f.id), options: value, privacy: privacy ?? settings?.privacy });
      qc.setQueryData(['batch', b.id], b);
      setBatch(b.id);
      setTimeout(() => document.getElementById('progress')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
    } catch (e) { oops(e); }
    setBusy(false);
  };
  const fav = settings?.favTools.includes(tool.id);
  const move = (i: number, d: number) => setItems((o) => { const n = [...o]; const [a, b] = [n[i], n[i + d]]; if (!b) return o; n[i] = { f: b.f, at: a.at }; n[i + d] = { f: a.f, at: b.at }; return n; });
  const word = tool.mode === 'none' ? 'Create' : tool.report ? 'Check' : tool.name.split(' ')[0].match(/^(Merge|Split|Compress|Protect|Unlock|Resize|Extract|Create|Remove|Add|Convert|Recognise)$/)?.[0] ?? 'Start';

  return (
    <>
      <Head title={title} text={text}>
        <Button icon={Star} look="ghost" aria-pressed={!!fav} className={fav ? 'text-warn [&_svg]:fill-current' : ''} onClick={() => save({ favTools: fav ? settings!.favTools.filter((x) => x !== tool.id) : [...(settings?.favTools ?? []), tool.id] })}>{fav ? 'Favourite' : 'Add to favourites'}</Button>
        {extra}
      </Head>
      {tools.length > 1 && (
        <div role="tablist" aria-label="Tools" className="scroll-x flex gap-2 -mx-4 px-4 pb-1 mb-4 sm:mx-0 sm:px-0 sm:flex-wrap">
          {tools.map((t) => <button key={t.id} role="tab" aria-selected={t.id === tool.id} onClick={() => { router.replace(`?tool=${t.id}`, { scroll: false }); setBatch(null); setLive(null); }} className={clsx('inline-flex shrink-0 items-center gap-2 min-h-11 rounded-full border px-4 text-sm', t.id === tool.id ? 'border-blue bg-blue/15 text-link font-medium' : 'border-line bg-surface hover:border-soft/60')}><ToolIcon name={t.icon} className="size-4" />{t.name}</button>)}
        </div>
      )}
      {sys && !sys.worker.online && <div className="mb-4"><Note tone="bad">The processing worker is not running, so nothing can be converted right now. Start it with “npm run worker”. Jobs you add will wait.</Note></div>}
      {missing.length > 0 && <div className="mb-4"><Note>{tool.name} is awaiting configuration. Missing in the converter: {missing.map((m) => ENGINE[m]).join(', ')}. See the installation guide.</Note></div>}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] items-start pb-24 lg:pb-0">
        <div className="grid gap-4 min-w-0">
          <p className="text-soft -mb-1">{tool.desc}</p>
          {tool.mode !== 'none' && <DropZone group={tool.cat} accept={tool.accept} onFile={(f, at) => { add([f], at); if (f.mismatch) toast(`${f.name} is really ${f.ext ? f.ext.toUpperCase() : 'an unknown type'}. It will be treated as that.`); }} onLibrary={(l) => add(l)} hint={tool.accept === 'any' ? 'Any file type.' : tool.accept.length > 14 ? undefined : tool.accept.filter((e) => !['jpeg', 'tif', 'heif', 'aif', 'htm'].includes(e)).map((e) => e.toUpperCase()).join(', ')} />}
          {files.length > 0 && (
            <section className="card" aria-label="Files">
              <div className="flex items-center justify-between px-4 py-2 border-b border-line"><h2 className="text-base">{files.length} {files.length === 1 ? 'file' : 'files'}, {bytes(files.reduce((n, f) => n + f.size, 0))}</h2><Button size="sm" look="ghost" onClick={() => setItems([])}>Clear list</Button></div>
              <ul className="divide-y divide-line max-h-[60vh] overflow-y-auto">
                {files.map((f, i) => (
                  <li key={f.id} className={clsx('flex items-center gap-3 px-4 py-2.5', !accepts(tool, f.ext) && 'opacity-60')}>
                    <Thumb file={f} />
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{f.name}</p><p className="text-[13px] text-soft">{accepts(tool, f.ext) ? `${f.ext.toUpperCase() || 'Unknown'}, ${bytes(f.size)}` : `${f.ext.toUpperCase() || 'This type'} does not work with this tool`}</p></div>
                    {tool.mode === 'all' && files.length > 1 && <span className="flex"><Button size="sm" look="ghost" icon={ArrowUp} disabled={!i} aria-label={`Move ${f.name} up`} onClick={() => move(i, -1)} /><Button size="sm" look="ghost" icon={ArrowDown} disabled={i === files.length - 1} aria-label={`Move ${f.name} down`} onClick={() => move(i, 1)} /></span>}
                    <Button size="sm" look="ghost" icon={Eye} className="hidden sm:inline-flex" aria-label={`Preview ${f.name}`} onClick={() => setShow(f)} />
                    <Button size="sm" look="ghost" icon={X} aria-label={`Remove ${f.name} from the list`} onClick={() => setItems((o) => o.filter((x) => x.f.id !== f.id))} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {live && <section className="card p-4" aria-label="Preview"><div className="flex justify-between items-center mb-3"><h2 className="text-base">Preview of the first file</h2><Button size="sm" look="ghost" icon={X} aria-label="Close preview" onClick={() => setLive(null)} /></div><div className="grid sm:grid-cols-2 gap-3">{([['Before', live.before], ['After', live.after]] as const).map(([l, s]) => <figure key={l}><img src={s} alt={l} className="checker w-full max-h-96 object-contain rounded-lg" /><figcaption className="text-sm text-soft mt-1">{l}</figcaption></figure>)}</div></section>}
          {batch && <BatchPanel batch={batch} onShow={setShow} />}
        </div>
        <aside className="card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto grid gap-5">
          <div className="flex items-center justify-between -my-1"><h2 className="text-lg">Options</h2>
            <Menu trigger={<Button size="sm" look="ghost" icon={History}>Reuse</Button>} items={[
              { label: 'Last settings used', icon: History, run: () => void api(`/jobs/last/${tool.id}`).then((o) => (o ? (setValue({ ...value, ...o }), toast('Last settings applied', 'good')) : toast('You have not used this tool yet.'))).catch(oops) },
              ...(presets ?? []).map((p) => ({ label: p.name, icon: Bookmark, run: () => setValue({ ...defaults(tool), ...p.options }) })),
              { label: 'Save as preset…', run: () => setNaming('') }, { label: 'Reset options', run: () => setValue(preferred(tool, settings)) },
              ...(presets ?? []).map((p) => ({ label: `Delete “${p.name}”`, danger: true, run: () => void api(`/presets/${p.id}`, 'DELETE').then(() => qc.invalidateQueries({ queryKey: ['presets'] })).catch(oops) })),
            ]} /></div>
          {tool.fields.length ? <OptionForm tool={tool} value={value} set={setValue} files={fit} limit={limit} hide={tool.id === 'image.convert' && !fit.some((f) => f.ext === 'pdf') ? ['pages'] : []} /> : <p className="text-soft">Nothing to set. Add files and start.</p>}
          {tool.mode !== 'none' && !tool.report && <div className="border-t border-line pt-2"><Label row text="Private: delete afterwards" htmlFor="priv"><Toggle id="priv" on={privacy ?? settings?.privacy ?? false} set={setPrivacy} /></Label><p className="text-[13px] text-soft">Originals go as soon as processing ends, results after an hour.</p></div>}
          <div className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 flex gap-2 border-t border-line bg-surface/95 p-3 lg:static lg:border-0 lg:bg-transparent lg:p-0">
            {tool.id === 'image.convert' && <Button size="lg" disabled={!fit.length} onClick={async () => { try { setLive((await runTool('image.preview', [fit[0].id], value)).result); } catch (e) { oops(e); } }}>Preview</Button>}
            <Button look="primary" size="lg" className="flex-1" busy={busy} disabled={fit.length < min || missing.length > 0} onClick={start}>{word}{tool.mode === 'each' && fit.length > 1 ? ` ${fit.length} files` : ''}</Button>
          </div>
          {fit.length < min && min > 1 && <p className="text-[13px] text-soft -mt-3">Add at least {min} files.</p>}
          {odd.length > 0 && <p className="text-[13px] text-soft -mt-3">{odd.length} {odd.length === 1 ? 'file does' : 'files do'} not fit this tool and will be left out.</p>}
        </aside>
      </div>
      <PreviewDialog file={show} onClose={() => setShow(null)} />
      <Dialog open={naming !== null} onClose={() => setNaming(null)} title="Save as preset" footer={<Button look="primary" onClick={() => api('/presets', 'POST', { tool: tool.id, name: naming, options: value }).then(() => { setNaming(null); toast('Preset saved', 'good'); void qc.invalidateQueries({ queryKey: ['presets'] }); }).catch(oops)}>Save preset</Button>}>
        <Label text="Name" help="Passwords and crop areas are not saved."><input className="field" autoFocus value={naming ?? ''} onChange={(e) => setNaming(e.target.value)} /></Label>
      </Dialog>
    </>
  );
}

export function BatchPanel({ batch, onShow, compact }: { batch: BatchT; onShow: (f: OutT) => void; compact?: boolean }) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['batch', batch.id] }).then(() => qc.invalidateQueries({ queryKey: ['history'] }));
  const act = (p: string) => api(p, 'POST').then(refresh).catch(oops);
  const n = batch.jobs.length, done = batch.jobs.filter((j) => j.status === 'completed').length, bad = batch.jobs.filter((j) => j.status === 'failed').length;
  const running = !batch.jobs.every((j) => over(j.status));
  const outs = batch.jobs.flatMap((j) => j.outputs);
  const pct = batch.jobs.reduce((a, j) => a + (over(j.status) ? 100 : j.progress), 0) / n;
  return (
    <section id={compact ? undefined : 'progress'} className="card scroll-mt-20" aria-label="Progress">
      <div className="px-4 py-3 grid gap-2 border-b border-line" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2 min-h-9">
          <h2 className="text-base">{running ? `Working: ${done + bad} of ${n}` : bad ? `${done} done, ${bad} failed` : done ? 'Finished' : 'Cancelled'}</h2>
          <div className="flex gap-2">
            {running && <Button size="sm" icon={Ban} onClick={() => act(`/jobs/${batch.id}/cancel`)}>Cancel{n > 1 ? ' all' : ''}</Button>}
            {!running && bad > 0 && n > 1 && <Button size="sm" icon={RotateCw} onClick={() => act(`/jobs/${batch.id}/retry`)}>Retry failed</Button>}
            {outs.length > 1 && <Button size="sm" look="primary" icon={FileArchive} onClick={() => downloadZip(outs.map((o) => o.id)).catch(oops)}>Download all as ZIP</Button>}
          </div>
        </div>
        {running && <Bar value={pct} label="Overall progress" />}
      </div>
      <ul className="divide-y divide-line max-h-[70vh] overflow-y-auto">{batch.jobs.map((j) => <JobRow key={j.id} j={j} onShow={onShow} act={act} />)}</ul>
    </section>
  );
}
function JobRow({ j, onShow, act }: { j: JobT; onShow: (f: OutT) => void; act: (p: string) => void }) {
  const [gone, setGone] = useState<string[]>([]);
  const outs = j.outputs.filter((o) => !gone.includes(o.id));
  return (
    <li className="px-4 py-3 grid gap-2">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{j.name}</p>
          <p className={clsx('text-[13px]', j.status === 'failed' ? 'text-bad' : j.status === 'completed' ? 'text-good' : 'text-soft')}>{STATE[j.status]}{!over(j.status) && j.message ? `: ${j.message}` : ''}{j.eta && j.eta > 1 ? `, about ${secs(j.eta)} left` : ''}{j.status === 'completed' && j.finished && j.started ? ` in ${((j.finished - j.started) / 1000).toFixed(1)} s` : ''}</p>
        </div>
        {!over(j.status) && <Button size="sm" look="ghost" icon={X} aria-label={`Cancel ${j.name}`} onClick={() => act(`/jobs/${j.id}/cancel`)} />}
        {(j.status === 'failed' || j.status === 'cancelled') && <Button size="sm" icon={RotateCw} onClick={() => act(`/jobs/${j.id}/retry`)}>Retry</Button>}
      </div>
      {!over(j.status) && j.status !== 'waiting' && <Bar value={j.progress} label={`${j.name} progress`} />}
      {j.error && <p className="text-sm">{j.error}</p>}
      {j.status === 'completed' && j.message && <p className="text-sm text-soft">{j.message}</p>}
      {j.result && <Report job={j} />}
      {outs.map((o) => (
        <div key={o.id} className="flex items-center gap-3 rounded-xl bg-raised p-2">
          <button className="shrink-0" aria-label={`Preview ${o.name}`} onClick={() => onShow(o)}><Thumb file={o} className="size-10" /></button>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{o.name}</p><p className="text-[13px] text-soft">{bytes(o.size)}</p></div>
          <Button size="sm" look="ghost" icon={Trash2} aria-label={`Delete ${o.name}`} onClick={() => api('/files/delete', 'POST', { ids: [o.id] }).then(() => { setGone((g) => [...g, o.id]); toast('Moved to trash', 'info', { label: 'Undo', run: () => void api('/files/restore', 'POST', { ids: [o.id] }).then(() => setGone((g) => g.filter((x) => x !== o.id))) }); }).catch(oops)} />
          <FileActions file={o} size="sm" />
        </div>
      ))}
    </li>
  );
}
export const toolHref = (t: Tool, q = '') => {
  const p = { pdf: '/pdf', image: '/image', video: '/video', audio: '/audio', document: '/document', archive: '/archive', ocr: '/tools', utility: '/tools' }[t.cat];
  return `${p}?tool=${t.id}${q}`;
};
export const byCat = (...c: string[]) => visibleTools.filter((t) => c.includes(t.cat));

