'use client';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, Copy } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { FileActions } from '@/components/files';
import { openPdf, PageCanvas } from '@/components/pdf/core';
import { copy } from '@/components/share';
import { Button, Empty, Head, Note } from '@/components/ui';
import { useBatch } from '@/components/workspace';
import { api, runTool, sleep, type FileT, type OutT } from '@/lib/api';
import { oops } from '@/lib/state';

type Word = { t: string; c: number; x: number; y: number; w: number; h: number };
type Page = { page: number; width: number; height: number; confidence: number; lines: { block: number; words: Word[] }[] };
const LOW = 75;
/** Puts corrected text back onto the word positions, so a searchable PDF still lines up. */
function retype(words: Word[], text: string): Word[] {
  const t = text.trim().split(/\s+/).filter(Boolean);
  if (t.length === words.length) return words.map((w, i) => (w.t === t[i] ? w : { ...w, t: t[i], c: 100 }));
  if (!t.length) return [];
  const x0 = Math.min(...words.map((w) => w.x)), x1 = Math.max(...words.map((w) => w.x + w.w)), y0 = Math.min(...words.map((w) => w.y)), y1 = Math.max(...words.map((w) => w.y + w.h));
  const n = t.join(' ').length, k = (x1 - x0) / n;
  let at = 0;
  return t.map((s) => { const w = { t: s, c: 100, x: x0 + at * k, y: y0, w: s.length * k, h: y1 - y0 }; at += s.length + 1; return w; });
}
export default function Ocr() {
  const p = useSearchParams(), batch = useBatch(p.get('batch')), job = batch?.jobs.find((j) => j.id === p.get('job')) ?? batch?.jobs[0];
  const { data: file } = useQuery<FileT>({ queryKey: ['file', job?.inputs[0]], queryFn: () => api(`/files/${job!.inputs[0]}`), enabled: !!job, retry: false });
  const [pages, setPages] = useState<Page[] | null>(null), [i, setI] = useState(0), [hot, setHot] = useState<number | null>(null), [busy, setBusy] = useState(''), [made, setMade] = useState<OutT | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null), [size, setSize] = useState({ w: 600, h: 800 }), [img, setImg] = useState('');
  useEffect(() => { if (job?.result?.pages && !pages) setPages(job.result.pages); }, [job, pages]);
  const pg = pages?.[i];
  useEffect(() => {
    if (!file) return;
    let stop = false;
    if (file.ext === 'pdf') void openPdf(`/api/files/${file.id}/content`).then((d) => !stop && setPdf(d)).catch(oops);
    else void (async () => { for (let k = 0; k < 60 && !stop; k++) { const r = await fetch(`/api/files/${file.id}/preview/view`); if (r.status === 200) return setImg(`/api/files/${file.id}/preview/view`); if (r.status !== 202) return; await sleep(500); } })();
    return () => { stop = true; };
  }, [file]);
  useEffect(() => { if (pdf && pg) void pdf.getPage(pg.page + 1).then((x) => { const v = x.getViewport({ scale: 1 }); setSize({ w: v.width, h: v.height }); }).catch(() => {}); }, [pdf, pg]);
  const unsure = useMemo(() => pages?.reduce((n, x) => n + x.lines.reduce((a, l) => a + l.words.filter((w) => w.c < LOW).length, 0), 0) ?? 0, [pages]);
  if (batch && !job?.result?.pages) return <Empty title="No recognised text here" text="Run Recognise text (OCR) first, then choose to check the text." />;
  if (!pages || !pg) return <p className="text-soft">Opening…</p>;
  const set = (k: number, t: string) => setPages(pages.map((x, n) => (n === i ? { ...x, lines: x.lines.map((l, m) => (m === k ? { ...l, words: retype(l.words, t) } : l)) } : x)));
  const text = () => pages.map((x) => x.lines.map((l, k) => (k && l.block !== x.lines[k - 1].block ? '\n' : '') + l.words.map((w) => w.t).join(' ')).join('\n')).join('\n\n');
  const save = async (format: string) => { setBusy(format); try { setMade((await runTool('ocr.export', [job!.inputs[0]], { format, data: { pages: pages.map((x) => ({ ...x, lines: x.lines.filter((l) => l.words.length) })) } }, { label: 'Corrected text' })).outputs[0]); } catch (e) { oops(e); } setBusy(''); };
  const mark = (w: Word) => ({ left: `${w.x * 100}%`, top: `${w.y * 100}%`, width: `${w.w * 100}%`, height: `${w.h * 100}%` });
  const boxes = <div className="absolute inset-0">{pg.lines.map((l, k) => l.words.map((w, m) => (hot === k || w.c < LOW) && <i key={`${k}.${m}`} className={clsx('absolute rounded-sm', hot === k ? 'bg-[#2f6bf2]/25' : 'border-b-2 border-[#d98a00] bg-[#ffb700]/20')} style={mark(w)} />))}</div>;
  return (
    <>
      <Head title="Check the text" text={`${job!.name}. Confidence ${pg.confidence}% on this page. ${unsure ? `${unsure} uncertain words are marked in amber.` : 'No uncertain words.'}`}>
        <Button icon={Copy} onClick={() => copy(text(), 'Text')}>Copy</Button>{([['pdf', 'Searchable PDF'], ['docx', 'Word'], ['txt', 'Text']] as const).map(([f, l]) => <Button key={f} look={f === 'pdf' ? 'primary' : 'plain'} busy={busy === f} disabled={!file} onClick={() => save(f)}>{l}</Button>)}
      </Head>
      {!file && job && <div className="mb-4"><Note>The original file has been deleted, so the text can be copied but not exported with the page.</Note></div>}
      {made && <div className="mb-4"><Note tone="good"><span className="flex flex-wrap items-center justify-between gap-2"><span className="break-words">{made.name} is ready.</span><FileActions file={made} size="sm" /></span></Note></div>}
      {pages.length > 1 && <div className="mb-3 flex items-center gap-2"><Button size="sm" icon={ChevronLeft} aria-label="Previous page" disabled={!i} onClick={() => setI(i - 1)} /><span>Page {i + 1} of {pages.length}</span><Button size="sm" icon={ChevronRight} aria-label="Next page" disabled={i === pages.length - 1} onClick={() => setI(i + 1)} /></div>}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="stage overflow-auto rounded-2xl p-3 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-7rem)]">{pdf ? <Fit w={size.w}>{(k) => <PageCanvas pdf={pdf} page={pg.page} width={size.w} height={size.h} scale={k}>{boxes}</PageCanvas>}</Fit> : img ? <div className="relative"><img src={img} alt="The scan" className="block w-full" />{boxes}</div> : <p className="p-10 text-center text-soft">Loading the page…</p>}</div>
        <ol className="card grid gap-1.5 p-3">{pg.lines.map((l, k) => { const low = l.words.filter((w) => w.c < LOW); return <li key={k} className={clsx(k > 0 && l.block !== pg.lines[k - 1].block && 'mt-3')}><LineEdit value={l.words.map((w) => w.t).join(' ')} low={low.length > 0} label={`Line ${k + 1}`} onFocus={() => setHot(k)} onDone={(t) => set(k, t)} />{low.length > 0 && <p className="px-3 text-[13px] text-warn">Check: {low.map((w) => `${w.t} (${Math.round(w.c)}%)`).join(', ')}</p>}</li>; })}{!pg.lines.length && <p className="p-3 text-soft">No text was found on this page.</p>}</ol>
      </div>
    </>
  );
}
function LineEdit({ value, low, label, onFocus, onDone }: { value: string; low: boolean; label: string; onFocus: () => void; onDone: (t: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input aria-label={label} className={clsx('field', low && 'border-warn/60!')} value={v} onFocus={onFocus} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onDone(v)} />;
}
function Fit({ w, children }: { w: number; children: (scale: number) => React.ReactNode }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null), [k, setK] = useState(0);
  useEffect(() => { if (!el) return; const o = new ResizeObserver(([e]) => setK(e.contentRect.width / w)); o.observe(el); return () => o.disconnect(); }, [el, w]);
  return <div ref={setEl}>{k > 0 && children(k)}</div>;
}
