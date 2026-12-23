'use client';
import clsx from 'clsx';
import { useQueryClient } from '@tanstack/react-query';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft, ArrowUpRight, Bold, Calendar, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, Circle, Copy, Crop as CropI, FileInput, FilePlus2, FileText, FormInput, Highlighter, ImagePlus, Info, Italic, LayoutGrid, Maximize, Minus, MousePointer2, MoreHorizontal, PenLine, Plus, Printer, Redo2, RotateCw, Save, Search, Signature, Slash, Square, SquareX, Stamp, StickyNote, Strikethrough, TextCursorInput, Trash2, Type, Underline, Undo2, User, Building2, X, type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, download, runTool, type FileT, type OutT } from '@/lib/api';
import { oops, toast, useSettings } from '@/lib/state';
import { IMAGE, OFFICE } from '@/shared/formats';
import { defaults, TOOL } from '@/shared/tools';
import { addUploads } from '@/lib/uploads';
import { CropBox, OptionForm } from '../options';
import { FileActions, Picker } from '../files';
import { SignatureDialog } from '../signature';
import { Button, Confirm, Dialog, Label, Menu, Note, Range, Toggle } from '../ui';
import { FAMILY, measure, openPdf, PageCanvas, textBoxes, type TextBox } from './core';
import { Draw } from './draw';
import { bounds, resizable, shifted, turnable, uid, type Doc, type Item, type Page } from './model';

type Tool = 'select' | 'text' | 'edittext' | 'highlight' | 'underline' | 'strike' | 'ink' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'note' | 'redact' | 'place' | 'formtext' | 'formcheck' | 'formdate';
type Span = { text: string; bbox: number[]; origin: number[]; size: number; font: string; flags: number; color: string; native: boolean };
const COLOURS = ['#111827', '#c2273a', '#1b3fae', '#0b7a4b', '#f2a900', '#7c4df0', '#ffffff'];
const STAMPS: [string, string][] = [['APPROVED', '#0b7a4b'], ['REJECTED', '#c2273a'], ['DRAFT', '#5a6275'], ['PAID', '#0b7a4b'], ['CONFIDENTIAL', '#c2273a'], ['COPY', '#1b3fae'], ['RECEIVED', '#1b3fae']];
const HINT: Partial<Record<Tool, string>> = { text: 'Tap where the text should start.', edittext: 'Tap a line of text to change it.', highlight: 'Drag across the text.', underline: 'Drag across the text.', strike: 'Drag across the text.', ink: 'Draw on the page.', rect: 'Drag to draw.', ellipse: 'Drag to draw.', line: 'Drag to draw.', arrow: 'Drag towards what you point at.', note: 'Tap where the note belongs.', redact: 'Drag over what must go. It is deleted from the file, not just covered.', place: 'Tap where it should go.', formtext: 'Drag to draw a text field.', formcheck: 'Tap to add a tick box.', formdate: 'Drag to draw a date field.' };

export function PdfEditor({ file, signMode }: { file: FileT; signMode: boolean }) {
  const router = useRouter(), qc = useQueryClient(), settings = useSettings();
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const pass = useRef('');
  const [ask, setAsk] = useState<{ retry: boolean; give: (s: string | null) => void } | null>(null);
  const [extra, setExtra] = useState<{ id: string; name: string; pdf: PDFDocumentProxy }[]>([]);
  const [hist, setHist] = useState<{ past: Doc[]; now: Doc; next: Doc[] }>({ past: [], now: { pages: [] }, next: [] });
  const doc = hist.now;
  const [saved, setSaved] = useState<Doc | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [pending, setPending] = useState<((x: number, y: number) => Item) | null>(null);
  const [sel, setSel] = useState<{ page: string; id: string } | null>(null);
  const [scale, setScale] = useState(0), [fit, setFit] = useState<'width' | 'page' | null>('width');
  const [cur, setCur] = useState(0);
  const [side, setSide] = useState(false);
  const [spans, setSpans] = useState<Record<number, Span[]>>({});
  const [dlg, setDlg] = useState<null | 'signature' | 'initials' | 'stamp' | 'numbers' | 'info' | 'insert' | 'find' | 'image'>(null);
  const [cropping, setCropping] = useState<{ uid: string; src: string } | null>(null);
  const [busy, setBusy] = useState(''), [result, setResult] = useState<{ out: OutT; edits: { how: string; text: string }[]; note?: string | null } | null>(null);
  const [me, setMe] = useState({ name: '', company: '' });
  const [style, setStyle] = useState({ color: '#111827', stroke: 2, size: 14, font: 'sans' });
  const view = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null);
  const dirty = saved !== null && doc !== saved;
  const draftKey = `orbit-pdf:${file.id}`;

  // ---- opening ----
  useEffect(() => {
    let stop = false;
    (async () => {
      const d = await openPdf(`/api/files/${file.id}/content`, (retry) => new Promise((give) => setAsk({ retry, give: (s) => { setAsk(null); pass.current = s ?? ''; give(s); } })));
      const pages: Page[] = [];
      for (let i = 0; i < d.numPages; i++) {
        const v = (await d.getPage(i + 1)).getViewport({ scale: 1 });
        pages.push({ uid: `p${i}`, src: 'orig', page: i, w: v.width, h: v.height, rotate: 0, items: [] });
      }
      if (stop) return;
      const base = { pages };
      let now: Doc = base;
      try {
        const k = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
        if (k?.pages?.length && k.pages.every((p: Page) => p.src !== 'file' && p.page < d.numPages)) { now = k; toast('Your unsaved edits were restored.', 'info', { label: 'Discard', run: () => { localStorage.removeItem(draftKey); setHist({ past: [], now: base, next: [] }); } }); }
      } catch { /* no draft */ }
      setHist({ past: [], now, next: [] });
      setSaved(base);
      setPdf(d);
    })().catch((e) => !stop && setError(/password|destroy/i.test(String(e?.message)) ? 'This PDF needs its password to open.' : 'This PDF could not be opened. It may be damaged.'));
    void api('/account').then(setMe).catch(() => {});
    return () => { stop = true; };
  }, [file.id, draftKey]);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => { try { localStorage.setItem(draftKey, JSON.stringify(doc)); } catch { localStorage.removeItem(draftKey); } }, 600);
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => { clearTimeout(t); removeEventListener('beforeunload', warn); };
  }, [doc, dirty, draftKey]);

  // ---- history ----
  const change = useCallback((fn: (d: Doc) => Doc, merge = false) => setHist((h) => { const n = fn(h.now); return n === h.now ? h : { past: merge ? h.past : [...h.past.slice(-79), h.now], now: n, next: [] }; }), []);
  const undo = useCallback(() => { setSel(null); setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, next: [h.now, ...h.next] } : h)); }, []);
  const redo = useCallback(() => setHist((h) => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1) } : h)), []);
  const setItems = useCallback((page: string, fn: (i: Item[]) => Item[], merge = false) => change((d) => ({ ...d, pages: d.pages.map((p) => (p.uid === page ? { ...p, items: fn(p.items) } : p)) }), merge), [change]);
  const patch = (p: Partial<Item>, merge = true) => sel && setItems(sel.page, (l) => l.map((i) => (i.id === sel.id ? ({ ...i, ...p } as Item) : i)), merge);
  const selPage = doc.pages.find((p) => p.uid === sel?.page), item = selPage?.items.find((i) => i.id === sel?.id);
  const removeSel = useCallback(() => { if (sel) { setItems(sel.page, (l) => l.filter((i) => i.id !== sel.id)); setSel(null); } }, [sel, setItems]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || document.querySelector('[role=dialog]')) return;
      const cmd = e.metaKey || e.ctrlKey;
      if (cmd && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
      else if (cmd && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (cmd && e.key.toLowerCase() === 'f') { e.preventDefault(); setDlg('find'); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (sel) { e.preventDefault(); removeSel(); } }
      else if (e.key === 'Escape') { setSel(null); setTool('select'); setPending(null); }
      else if (sel && e.key.startsWith('Arrow')) { e.preventDefault(); const n = e.shiftKey ? 10 : 1; setItems(sel.page, (l) => l.map((i) => (i.id === sel.id ? shifted(i, e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0, e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0) : i))); }
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [sel, undo, redo, removeSel, setItems]);

  // ---- zoom ----
  const refit = useCallback(() => {
    const v = view.current, p = doc.pages[cur] ?? doc.pages[0];
    if (!v || !p || !fit) return;
    const [w, h] = p.rotate % 180 ? [p.h, p.w] : [p.w, p.h];
    const s = (v.clientWidth - (v.clientWidth < 700 ? 16 : 56)) / w;
    setScale(Math.min(3, Math.max(0.1, fit === 'width' ? Math.min(s, 1.6) : Math.min(s, (v.clientHeight - 32) / h))));
  }, [fit, cur, doc.pages]);
  useEffect(() => {
    refit();
    const o = new ResizeObserver(refit);
    if (view.current) o.observe(view.current);
    return () => o.disconnect();
  }, [refit, pdf]);
  const zoom = (k: number) => { setFit(null); setScale((s) => Math.min(5, Math.max(0.15, s * k))); };
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey) { e.preventDefault(); setFit(null); setScale((s) => Math.min(5, Math.max(0.15, s * Math.exp(-e.deltaY / 250)))); } };
    let d0 = 0, s0 = 1;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const ts = (e: TouchEvent) => { if (e.touches.length === 2) { d0 = dist(e.touches); setScale((s) => (s0 = s)); } };
    const tm = (e: TouchEvent) => { if (e.touches.length === 2 && d0) { e.preventDefault(); setFit(null); const n = s0 * (dist(e.touches) / d0); setScale(Math.min(5, Math.max(0.15, n))); } };
    v.addEventListener('wheel', wheel, { passive: false }); v.addEventListener('touchstart', ts, { passive: true }); v.addEventListener('touchmove', tm, { passive: false });
    return () => { v.removeEventListener('wheel', wheel); v.removeEventListener('touchstart', ts); v.removeEventListener('touchmove', tm); };
  }, [pdf]);
  const goto = (i: number) => { const n = Math.min(doc.pages.length - 1, Math.max(0, i)); document.getElementById(`pg-${doc.pages[n]?.uid}`)?.scrollIntoView({ block: 'start' }); setCur(n); };
  const onScroll = () => {
    const v = view.current!, mid = v.getBoundingClientRect().top + v.clientHeight / 3;
    const i = [...v.querySelectorAll('[data-page]')].findIndex((e) => e.getBoundingClientRect().bottom > mid);
    if (i >= 0 && i !== cur) setCur(i);
  };

  // ---- existing text ----
  const page = doc.pages[cur];
  useEffect(() => {
    if (tool !== 'edittext' || page?.src !== 'orig' || spans[page.page]) return;
    let stop = false;
    setBusy('Reading the text on this page…');
    runTool('pdf.inspect', [file.id], { page: page.page, password: pass.current || undefined }).then((j) => { if (!stop) { setSpans((s) => ({ ...s, [page.page]: j.result.spans })); if (!j.result.spans.length) toast('This page has no text to edit. If it is a scan, run Recognise text (OCR) first.'); } }).catch(oops).finally(() => setBusy(''));
    return () => { stop = true; };
  }, [tool, page, spans, file.id]);

  // ---- actions ----
  const arm = (make: (x: number, y: number) => Item) => { setPending(() => make); setTool('place'); setSel(null); };
  const armImage = (img: string, target: number, role?: string) => {
    const im = new window.Image();
    im.onload = () => { const w = Math.min(target, im.width), h = (w * im.height) / im.width; arm((x, y) => ({ id: uid(), type: 'image', img, role, x: x - w / 2, y: y - h / 2, w, h })); };
    im.onerror = () => toast('That picture could not be opened.', 'bad');
    im.src = img;
  };
  const armText = (text: string) => { const m = measure(text, style.size, style.font); arm((x, y) => ({ id: uid(), type: 'text', text, size: style.size, font: style.font, color: style.color, x, y: y - m.h / 2, ...m })); };
  const pickImage = (f?: File) => {
    if (!f) return;
    // Everything becomes PNG or JPEG at a sensible size, so edits stay light enough to save.
    createImageBitmap(f).then((b) => { const k = Math.min(1, 2200 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); armImage(c.toDataURL(f.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92), 240); }).catch(() => toast('This browser cannot open that picture. Convert it to JPG first.', 'bad'));
  };
  const insertFile = async (f: FileT) => {
    setBusy(`Adding ${f.name}…`);
    try {
      let id = f.id;
      if (f.ext !== 'pdf') id = (await (IMAGE.includes(f.ext) ? runTool('image.topdf', [f.id], { size: 'a4', margin: 0 }) : runTool('doc.convert', [f.id], { format: 'pdf' }))).outputs[0].id;
      const d = await openPdf(`/api/files/${id}/content`);
      const n = extra.length + 1, add: Page[] = [];
      for (let i = 0; i < d.numPages; i++) { const v = (await d.getPage(i + 1)).getViewport({ scale: 1 }); add.push({ uid: uid(), src: 'file', file: n, page: i, w: v.width, h: v.height, rotate: 0, items: [] }); }
      setExtra((x) => [...x, { id, name: f.name, pdf: d }]);
      change((o) => ({ ...o, pages: [...o.pages.slice(0, cur + 1), ...add, ...o.pages.slice(cur + 1)] }));
      toast(`${add.length} ${add.length === 1 ? 'page' : 'pages'} added after page ${cur + 1}`, 'good');
    } catch (e) { oops(e); }
    setBusy('');
  };
  const pagesAct = (ids: string[], fn: (p: Page) => Page | Page[] | null) => change((d) => { const n = d.pages.flatMap((p) => (ids.includes(p.uid) ? (fn(p) ?? []) : p)); if (!n.length) { toast('A PDF needs at least one page.', 'bad'); return d; } return { ...d, pages: n }; });
  const cropPage = async (p: Page) => {
    const src = p.src === 'orig' ? pdf : p.src === 'file' ? extra[p.file! - 1].pdf : null;
    const c = document.createElement('canvas');
    if (src) { const pg = await src.getPage(p.page + 1), vp = pg.getViewport({ scale: 1.5 }); c.width = vp.width; c.height = vp.height; await pg.render({ canvas: c, viewport: vp }).promise; }
    else { c.width = p.w; c.height = p.h; const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, p.w, p.h); }
    setCropping({ uid: p.uid, src: c.toDataURL('image/jpeg', 0.8) });
  };
  const save = async (pages = doc.pages, name = file.name.replace(/\.pdf$/i, '') + (signMode ? '-signed' : '-edited')) => {
    setBusy('Saving…');
    try {
      const j = await runTool('pdf.edit', [file.id, ...extra.map((e) => e.id)], { name, password: pass.current || undefined, spec: { author: me.name, stamp: doc.stamp, pages: pages.map(({ uid: _u, items, ...p }) => ({ ...p, items })) } }, { label: signMode ? 'Sign PDF' : 'Edit PDF' });
      if (pages === doc.pages) { setSaved(doc); localStorage.removeItem(draftKey); }
      void qc.invalidateQueries({ queryKey: ['files'] });
      setResult({ out: j.outputs[0], edits: j.result.edits, note: j.message });
      setBusy('');
      return j.outputs[0];
    } catch (e) { oops(e); setBusy(''); }
  };
  const print = async () => {
    const id = dirty ? (await save())?.id : file.id;
    if (!id) return;
    setResult(null);
    const url = URL.createObjectURL(await (await fetch(`/api/files/${id}/content`)).blob());
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;right:0;bottom:0';
    f.src = url;
    f.onload = () => setTimeout(() => { try { f.contentWindow!.print(); } catch { open(url); } }, 300);
    document.body.append(f);
    setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 600_000);
  };

  if (error) return <div className="grid place-items-center min-h-dvh p-6"><div className="grid gap-4 max-w-sm text-center"><Note tone="bad">{error}</Note><Button onClick={() => router.back()}>Go back</Button></div></div>;
  const T = ({ t, icon, label }: { t: Tool; icon: LucideIcon; label: string }) => <Button size="md" look={tool === t ? 'primary' : 'ghost'} icon={icon} aria-label={label} title={label} aria-pressed={tool === t} onClick={() => { setTool(t); setPending(null); setSel(null); }} />;
  const signTools = (
    <>
      <Button look="ghost" icon={Signature} onClick={() => setDlg('signature')}>Signature</Button>
      <Button look="ghost" icon={PenLine} onClick={() => setDlg('initials')}>Initials</Button>
      <Button look="ghost" icon={Calendar} onClick={() => armText(new Date().toLocaleDateString(settings?.locale))}>Date</Button>
      {signMode && <><Button look="ghost" icon={User} onClick={() => armText(me.name)}>Name</Button><Button look="ghost" icon={Building2} onClick={() => (me.company ? armText(me.company) : toast('Add your company in Settings first.'))}>Company</Button><Button look="ghost" icon={Calendar} onClick={() => armText(new Date().toLocaleString(settings?.locale, { dateStyle: 'medium', timeStyle: 'short' }))}>Date and time</Button><Button look="ghost" icon={CheckSquare} onClick={() => armText('✓')}>Tick</Button><T t="text" icon={Type} label="Text" /></>}
    </>
  );
  return (
    <div ref={root} className="fixed inset-0 z-30 flex flex-col bg-bg">
      <header className="flex items-center gap-1 sm:gap-2 border-b border-line bg-surface px-2 min-h-14">
        {dirty ? <Confirm title="Leave without saving?" body="Your edits stay on this device as a draft for next time." action="Leave" onYes={() => router.back()} trigger={<Button look="ghost" icon={ArrowLeft} aria-label="Back" />} /> : <Button look="ghost" icon={ArrowLeft} aria-label="Back" onClick={() => router.back()} />}
        <h1 className="min-w-0 flex-1 truncate text-base">{file.name}</h1>
        <Button look="ghost" icon={Undo2} aria-label="Undo" disabled={!hist.past.length} onClick={undo} />
        <Button look="ghost" icon={Redo2} aria-label="Redo" disabled={!hist.next.length} onClick={redo} />
        <Menu trigger={<Button look="ghost" icon={MoreHorizontal} aria-label="More" />} items={[
          { label: 'Find text', icon: Search, run: () => setDlg('find') }, { label: 'Print', icon: Printer, run: () => void print().catch(oops) },
          { label: 'Full screen', icon: Maximize, run: () => (document.fullscreenElement ? void document.exitFullscreen() : root.current?.requestFullscreen ? void root.current.requestFullscreen().catch(oops) : toast('This browser has no full-screen mode.')) },
          { label: 'Page numbers, header, watermark', icon: Stamp, run: () => setDlg('numbers') }, { label: 'Document details', icon: Info, run: () => setDlg('info') },
          { label: 'Download original', icon: FileText, run: () => void download(file.id).catch(oops) },
        ]} />
        <Button look="primary" icon={Save} busy={busy === 'Saving…'} disabled={!pdf || !dirty} onClick={() => void save()}>Save</Button>
      </header>
      <div className="scroll-x flex items-center gap-1 border-b border-line bg-surface px-2 py-1.5" role="toolbar" aria-label="Editing tools">
        <Button look={side ? 'primary' : 'ghost'} icon={LayoutGrid} aria-pressed={side} onClick={() => setSide(!side)}>Pages</Button>
        <i className="h-6 w-px bg-line mx-1 shrink-0" />
        <T t="select" icon={MousePointer2} label="Select and move" />
        {signMode ? signTools : (
          <>
            <T t="edittext" icon={TextCursorInput} label="Edit existing text" /><T t="text" icon={Type} label="Add text" />
            <Button look="ghost" icon={ImagePlus} aria-label="Add image or logo" title="Add image or logo" onClick={() => setDlg('image')} />
            <T t="highlight" icon={Highlighter} label="Highlight" /><T t="underline" icon={Underline} label="Underline" /><T t="strike" icon={Strikethrough} label="Strike through" />
            <T t="ink" icon={PenLine} label="Draw" /><T t="note" icon={StickyNote} label="Sticky note" />
            <Menu align="start" trigger={<Button look={['rect', 'ellipse', 'line', 'arrow'].includes(tool) ? 'primary' : 'ghost'} icon={Square}>Shapes<ChevronDown className="size-3.5" /></Button>} items={[['rect', 'Rectangle', Square], ['ellipse', 'Ellipse', Circle], ['line', 'Line', Slash], ['arrow', 'Arrow', ArrowUpRight]].map(([t, l, i]) => ({ label: l as string, icon: i as LucideIcon, run: () => { setTool(t as Tool); setSel(null); } }))} />
            <Button look="ghost" icon={Stamp} onClick={() => setDlg('stamp')}>Stamp</Button>
            <T t="redact" icon={SquareX} label="Redact" />
            <Menu align="start" trigger={<Button look={tool.startsWith('form') ? 'primary' : 'ghost'} icon={FormInput}>Fields<ChevronDown className="size-3.5" /></Button>} items={[['formtext', 'Text field', FormInput], ['formcheck', 'Tick box', CheckSquare], ['formdate', 'Date field', Calendar]].map(([t, l, i]) => ({ label: l as string, icon: i as LucideIcon, run: () => { setTool(t as Tool); setSel(null); } }))} />
            <i className="h-6 w-px bg-line mx-1 shrink-0" />{signTools}
          </>
        )}
      </div>
      <div className="flex min-h-0 flex-1">
        {side && pdf && <PageRail doc={doc} pdf={pdf} extra={extra.map((e) => e.pdf)} cur={cur} goto={(i) => { goto(i); if (innerWidth < 768) setSide(false); }} act={pagesAct} crop={(p) => void cropPage(p).catch(oops)} insert={() => setDlg('insert')} close={() => setSide(false)}
          blank={() => change((d) => ({ ...d, pages: [...d.pages.slice(0, cur + 1), { uid: uid(), src: 'blank', page: 0, w: page?.w ?? 595, h: page?.h ?? 842, rotate: 0, items: [] }, ...d.pages.slice(cur + 1)] }))}
          reorder={(ids, to) => change((d) => { const m = d.pages.filter((p) => ids.includes(p.uid)), before = d.pages.slice(0, to).filter((p) => !ids.includes(p.uid)), after = d.pages.slice(to).filter((p) => !ids.includes(p.uid)); const n = [...before, ...m, ...after]; return n.every((p, i) => p === d.pages[i]) ? d : { ...d, pages: n }; })}
          extract={(ids) => void save(doc.pages.filter((p) => ids.includes(p.uid)), `${file.name.replace(/\.pdf$/i, '')}-extract`)} />}
        <div className="relative min-w-0 flex-1">
          <div ref={view} onScroll={onScroll} className="stage absolute inset-0 overflow-auto" data-testid="pdf-view">
            {!pdf && <p role="status" className="p-10 text-center text-soft">Opening…</p>}
            <div className="flex w-max min-w-full flex-col items-center gap-4 py-4 pb-40">
              {pdf && scale > 0 && doc.pages.map((p, i) => <EditPage key={p.uid} p={p} n={i} pdf={p.src === 'file' ? extra[p.file! - 1]?.pdf : pdf} scale={scale} tool={tool} style={style} sel={sel?.page === p.uid ? sel.id : null} spans={tool === 'edittext' && p.src === 'orig' ? spans[p.page] : undefined}
                select={(id) => setSel(id ? { page: p.uid, id } : null)} setItems={(fn, m) => setItems(p.uid, fn, m)} pending={pending} placed={() => { setPending(null); setTool('select'); }} done={(t) => setTool(t)} />)}
            </div>
          </div>
          {(HINT[tool] || busy) && !item && <p role="status" className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-bg shadow-lg max-w-[92%] text-center">{busy || HINT[tool]}</p>}
          {!item && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center card px-1 shadow-xl mb-[env(safe-area-inset-bottom)]">
            <Button look="ghost" icon={ChevronLeft} aria-label="Previous page" disabled={!cur} onClick={() => goto(cur - 1)} />
            <span className="text-sm whitespace-nowrap flex items-center gap-1"><input aria-label="Page" className="w-10 bg-raised rounded-md text-center py-1" inputMode="numeric" key={cur} defaultValue={cur + 1} onKeyDown={(e) => e.key === 'Enter' && goto(Number(e.currentTarget.value) - 1)} />of {doc.pages.length}</span>
            <Button look="ghost" icon={ChevronRight} aria-label="Next page" disabled={cur >= doc.pages.length - 1} onClick={() => goto(cur + 1)} />
            <i className="h-6 w-px bg-line mx-1" />
            <Button look="ghost" icon={Minus} aria-label="Zoom out" onClick={() => zoom(0.8)} />
            <Menu trigger={<button className="text-sm tabular-nums w-12 min-h-11" aria-label="Zoom level">{Math.round(scale * 100)}%</button>} items={[{ label: 'Fit width', run: () => setFit('width') }, { label: 'Fit page', run: () => setFit('page') }, ...[0.5, 1, 1.5, 2].map((z) => ({ label: `${z * 100}%`, run: () => { setFit(null); setScale(z); } }))]} />
            <Button look="ghost" icon={Plus} aria-label="Zoom in" onClick={() => zoom(1.25)} />
          </div>}
        </div>
        {item && selPage && <Inspector item={item} patch={patch} remove={removeSel} close={() => setSel(null)} style={style} setStyle={setStyle} duplicate={() => { const c = { ...shifted(item, 12, 12), id: uid() } as Item; setItems(selPage.uid, (l) => [...l, c]); setSel({ page: selPage.uid, id: c.id }); }} toAll={item.type === 'image' || item.type === 'text' || item.type === 'stamp' ? () => { change((d) => ({ ...d, pages: d.pages.map((p) => (p.uid === selPage.uid ? p : { ...p, items: [...p.items, { ...item, id: uid() }] })) })); toast('Added to every page', 'good'); } : undefined} />}
      </div>

      {(dlg === 'signature' || dlg === 'initials') && <SignatureDialog kind={dlg} open name={me.name} onClose={() => setDlg(null)} onPick={(png) => { setDlg(null); armImage(png, dlg === 'initials' ? 70 : 170, dlg); }} />}
      <Dialog open={dlg === 'stamp'} onClose={() => setDlg(null)} title="Stamp">
        <StampPicker pick={(text, color) => { setDlg(null); const w = Math.max(80, text.length * 15), h = 38; arm((x, y) => ({ id: uid(), type: 'stamp', text, color, x: x - w / 2, y: y - h / 2, w, h, rotate: -6 })); }} />
      </Dialog>
      <ImageDialog open={dlg === 'image'} onClose={() => setDlg(null)} pick={(f) => { setDlg(null); pickImage(f); }} />
      <Picker open={dlg === 'insert'} onClose={() => setDlg(null)} multiple={false} accept={['pdf', ...IMAGE, ...OFFICE]} onPick={([f]) => { setDlg(null); void insertFile(f); }} />
      {dlg === 'numbers' && <StampDialog value={doc.stamp} onClose={() => setDlg(null)} onSet={(s) => { change((d) => ({ ...d, stamp: s })); setDlg(null); toast(s ? 'Added to every page when you save' : 'Removed', 'good'); }} />}
      {dlg === 'info' && <InfoDialog file={file} password={pass.current} onClose={() => setDlg(null)} />}
      {dlg === 'find' && pdf && <FindDialog pages={doc.pages} pdf={pdf} extra={extra.map((e) => e.pdf)} goto={goto} onClose={() => setDlg(null)} />}
      {cropping && <Dialog open wide title="Crop page" onClose={() => setCropping(null)} footer={<><Button onClick={() => { pagesAct([cropping.uid], (p) => ({ ...p, crop: undefined })); setCropping(null); }}>Remove crop</Button><Button onClick={() => { const c = doc.pages.find((p) => p.uid === cropping.uid)?.crop; change((d) => ({ ...d, pages: d.pages.map((p) => ({ ...p, crop: c })) })); setCropping(null); }}>Apply to all pages</Button><Button look="primary" onClick={() => setCropping(null)}>Done</Button></>}><CropBox src={cropping.src} v={doc.pages.find((p) => p.uid === cropping.uid)?.crop ?? { x: 0, y: 0, w: 1, h: 1 }} set={(c) => change((d) => ({ ...d, pages: d.pages.map((p) => (p.uid === cropping.uid ? { ...p, crop: c } : p)) }), true)} /><p className="text-sm text-soft mt-4">Cropping hides the outside of the page. To delete information for good, use Redact.</p></Dialog>}
      <Dialog open={!!result} onClose={() => setResult(null)} title="Saved" footer={result && <><Button onClick={() => { setResult(null); router.push(`/pdf/edit?file=${result.out.id}`); }}>Continue with this copy</Button>{signMode && <Button onClick={() => router.push(`/sign?seal=${result.out.id}`)}>Add certificate</Button>}<FileActions file={result.out} /></>}>
        {result && <div className="grid gap-3"><p><strong>{result.out.name}</strong> is in My Files. The original has not changed.</p>{result.note && <Note>{result.note}</Note>}
          {result.edits.some((e) => e.how === 'native') && <p className="text-sm">Text replaced in its own font: {result.edits.filter((e) => e.how === 'native').length}.</p>}
          {result.edits.some((e) => e.how === 'substitute') && <Note>{result.edits.filter((e) => e.how === 'substitute').length} text edits use a similar font, because the original font is missing or lacks those letters.</Note>}
          {signMode && <p className="text-sm text-soft">This is an ordinary electronic signature: a picture on the page. It is not certificate-backed. Add a certificate if you need later changes to be detectable.</p>}</div>}
      </Dialog>
      {ask && <PasswordDialog retry={ask.retry} give={ask.give} />}
    </div>
  );
}

function PasswordDialog({ retry, give }: { retry: boolean; give: (s: string | null) => void }) {
  const [s, set] = useState('');
  return <Dialog open onClose={() => give(null)} title="This PDF is locked" footer={<Button look="primary" onClick={() => give(s)}>Open</Button>}><form onSubmit={(e) => { e.preventDefault(); give(s); }}><Label text="Password"><input className="field" type="password" autoFocus value={s} onChange={(e) => set(e.target.value)} /></Label>{retry && <p className="text-bad mt-2" role="alert">That password is not correct.</p>}</form></Dialog>;
}
function StampPicker({ pick }: { pick: (t: string, c: string) => void }) {
  const [t, set] = useState(''), [c, setC] = useState('#c2273a');
  return <div className="grid gap-4"><div className="grid grid-cols-2 gap-2">{STAMPS.map(([l, k]) => <button key={l} onClick={() => pick(l, k)} className="h-14 rounded-xl border-2 bg-white font-bold" style={{ borderColor: k, color: k }}>{l}</button>)}</div><form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); if (t.trim()) pick(t.trim().toUpperCase(), c); }}><div className="flex-1"><Label text="Your own"><input className="field" maxLength={40} value={t} onChange={(e) => set(e.target.value)} /></Label></div><input aria-label="Colour" type="color" value={c} onChange={(e) => setC(e.target.value)} className="h-11 w-12 rounded-lg border border-line bg-raised p-1" /><Button type="submit" look="primary" disabled={!t.trim()}>Use</Button></form></div>;
}
function ImageDialog({ open, onClose, pick }: { open: boolean; onClose: () => void; pick: (f?: File) => void }) {
  const inp = useRef<HTMLInputElement>(null), [lib, setLib] = useState(false);
  return <><Dialog open={open} onClose={onClose} title="Add image or logo"><div className="grid gap-2"><Button size="lg" look="primary" onClick={() => inp.current!.click()}>Choose from this device</Button><Button size="lg" onClick={() => setLib(true)}>Choose from My Files</Button><input ref={inp} hidden type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} /></div></Dialog>
    <Picker open={lib} multiple={false} accept={IMAGE} onClose={() => setLib(false)} onPick={async ([f]) => { setLib(false); try { const j = await runTool('image.convert', [f.id], { format: 'png', resize: 'longest', longest: 1600 }); pick(new File([await (await fetch(`/api/files/${j.outputs[0].id}/content`)).blob()], 'x.png', { type: 'image/png' })); void api('/files/delete', 'POST', { ids: [j.outputs[0].id], forever: true }); } catch (e) { oops(e); } }} /></>;
}
function StampDialog({ value, onClose, onSet }: { value?: Record<string, any>; onClose: () => void; onSet: (s?: Record<string, any>) => void }) {
  const t = TOOL['pdf.stamp'], [o, set] = useState(value ?? defaults(t));
  return <Dialog open onClose={onClose} title="Page numbers, header, watermark" footer={<>{value && <Button onClick={() => onSet(undefined)}>Remove</Button>}<Button look="primary" onClick={() => onSet(o)}>Apply</Button></>}><OptionForm tool={{ ...t, fields: t.fields.map((f) => (f.key === 'wm' ? { ...f, options: f.options!.filter((x) => x[0] !== 'image') } : f)) }} value={o} set={set} files={[]} hide={['pages', 'password']} /></Dialog>;
}
function InfoDialog({ file, password, onClose }: { file: FileT; password: string; onClose: () => void }) {
  const [r, set] = useState<any>(null);
  useEffect(() => { runTool('pdf.inspect', [file.id], { password: password || undefined }).then((j) => set(j.result)).catch(oops); }, [file.id, password]);
  const rows: [string, string][] = r ? [['Pages', r.pages], ...['title', 'author', 'subject', 'keywords', 'creator', 'producer', 'format'].filter((k) => r.metadata[k]).map((k) => [k[0].toUpperCase() + k.slice(1), r.metadata[k]] as [string, string]), ['Encryption', r.metadata.encryption ?? 'None'], ['Printing', r.permissions.print ? 'Allowed' : 'Restricted'], ['Copying', r.permissions.copy ? 'Allowed' : 'Restricted'], ['Editing', r.permissions.edit ? 'Allowed' : 'Restricted'], ['Digital signature', r.signed ? 'Yes. Saving edits will break it.' : 'None'], ['Fillable form', r.forms ? 'Yes' : 'No']] : [];
  return <Dialog open onClose={onClose} title="Document details">{r ? <dl className="divide-y divide-line">{rows.map(([k, v]) => <div key={k} className="flex gap-4 py-2"><dt className="w-36 shrink-0 text-soft text-sm">{k}</dt><dd className="break-words min-w-0">{v}</dd></div>)}</dl> : <p className="text-soft">Reading…</p>}</Dialog>;
}
function FindDialog({ pages, pdf, extra, goto, onClose }: { pages: Page[]; pdf: PDFDocumentProxy; extra: PDFDocumentProxy[]; goto: (i: number) => void; onClose: () => void }) {
  const [q, set] = useState(''), [hits, setHits] = useState<{ page: number; text: string }[] | null>(null), run = useRef(0);
  useEffect(() => {
    const me = ++run.current, s = q.trim().toLowerCase();
    if (!s) { setHits(null); return; }
    const t = setTimeout(async () => {
      const out: { page: number; text: string }[] = [];
      for (const [i, p] of pages.entries()) {
        if (p.src === 'blank') continue;
        const text = (await textBoxes(p.src === 'orig' ? pdf : extra[p.file! - 1], p.page)).map((b) => b.str).join(' ').replace(/\s+/g, ' ');
        if (run.current !== me) return;
        for (let at = text.toLowerCase().indexOf(s); at >= 0 && out.length < 200; at = text.toLowerCase().indexOf(s, at + s.length)) out.push({ page: i, text: `${at > 30 ? '…' : ''}${text.slice(Math.max(0, at - 30), at + s.length + 40)}…` });
        setHits([...out]);
      }
      setHits([...out]);
    }, 200);
    return () => clearTimeout(t);
  }, [q, pages, pdf, extra]);
  return <Dialog open onClose={onClose} title="Find text"><input className="field" aria-label="Find" autoFocus value={q} onChange={(e) => set(e.target.value)} placeholder="Word or phrase" /><p className="text-sm text-soft my-3" role="status">{hits ? `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}` : 'Scanned pages need Recognise text (OCR) before they can be searched.'}</p><ul>{hits?.map((h, i) => <li key={i}><button className="w-full rounded-lg px-3 py-2 text-left hover:bg-raised" onClick={() => { goto(h.page); onClose(); }}><span className="text-link text-sm">Page {h.page + 1}</span><br />{h.text}</button></li>)}</ul></Dialog>;
}

type EP = { p: Page; n: number; pdf?: PDFDocumentProxy | null; scale: number; tool: Tool; style: { color: string; stroke: number; size: number; font: string }; sel: string | null; spans?: Span[]; select: (id: string | null) => void; setItems: (fn: (i: Item[]) => Item[], merge?: boolean) => void; pending: ((x: number, y: number) => Item) | null; placed: () => void; done: (t: Tool) => void };
function EditPage({ p, n, pdf, scale, tool, style, sel, spans, select, setItems, pending, placed, done }: EP) {
  const svg = useRef<SVGSVGElement>(null);
  const [ghost, setGhost] = useState<Item | null>(null);
  const boxes = useRef<TextBox[] | null>(null);
  const turned = p.rotate % 180 !== 0;
  const at = (e: { clientX: number; clientY: number }) => { const m = svg.current!.getScreenCTM()!.inverse(); const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [q.x, q.y] as const; };
  const track = (e: React.PointerEvent, move: (x: number, y: number) => void, up: (x: number, y: number) => void) => {
    e.preventDefault();
    const id = e.pointerId;
    const m = (v: PointerEvent) => v.pointerId === id && move(...at(v));
    const u = (v: PointerEvent) => { if (v.pointerId !== id) return; removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); up(...at(v)); };
    addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u);
  };
  const add = (i: Item, next: Tool = 'select') => { setItems((l) => [...l, i]); done(next); if (next === 'select') setTimeout(() => select(i.id)); };
  const marks = (x0: number, y0: number, x: number, y: number) => {
    const [l, t, r, b] = [Math.min(x0, x), Math.min(y0, y), Math.max(x0, x), Math.max(y0, y)];
    const lines = (boxes.current ?? []).filter((q) => q.x < r && q.x + q.w > l && q.y + q.h * 0.75 > t && q.y + q.h * 0.25 < b).map((q) => {
      const multi = b - t > q.h * 1.6; // across several lines, take whole lines as a reader would
      const a = multi ? q.x : Math.max(q.x, l), z = multi ? q.x + q.w : Math.min(q.x + q.w, r);
      return [a, q.y, z - a, q.h];
    });
    return lines.length ? lines : r - l > 3 && b - t > 3 ? [[l, t, r - l, b - t]] : [];
  };
  const down = async (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button || (e.pointerType === 'touch' && !e.isPrimary)) return;
    const [x0, y0] = at(e);
    if (tool === 'select') return select(null);
    if (tool === 'edittext') return;
    if (tool === 'place' && pending) { const i = pending(x0, y0); placed(); setItems((l) => [...l, i]); setTimeout(() => select(i.id)); return; }
    const id = uid(), c = style.color;
    if (tool === 'text') { const text = 'Text', m = measure(text, style.size, style.font); return add({ id, type: 'text', text, size: style.size, font: style.font, color: c, x: x0, y: y0 - m.h / 2, ...m }); }
    if (tool === 'note') return add({ id, type: 'note', x: x0, y: y0, color: '#ffd54a', comment: '' });
    if (tool === 'formcheck') return add({ id, type: 'formcheck', name: '', x: x0 - 8, y: y0 - 8, w: 16, h: 16 });
    if (tool === 'ink') {
      const pts = [[x0, y0]];
      const show = () => setGhost({ id, type: 'ink', points: [[...pts]], color: c, stroke: style.stroke });
      show();
      return track(e, (x, y) => { const l = pts[pts.length - 1]; if (Math.hypot(x - l[0], y - l[1]) > 0.8) { pts.push([x, y]); show(); } }, () => { setGhost(null); add({ id, type: 'ink', points: [pts], color: c, stroke: style.stroke }, 'ink'); });
    }
    if (['highlight', 'underline', 'strike'].includes(tool)) {
      if (!boxes.current && pdf) void textBoxes(pdf, p.page).then((b) => (boxes.current = b)).catch(() => {});
      const mk = (x: number, y: number) => ({ id, type: tool, rects: marks(x0, y0, x, y), color: tool === 'highlight' ? '#ffe23d' : tool === 'strike' ? '#c2273a' : '#1b3fae' }) as Item;
      return track(e, (x, y) => setGhost(mk(x, y)), async (x, y) => { setGhost(null); if (!boxes.current && pdf) boxes.current = await textBoxes(pdf, p.page).catch(() => []); const i = mk(x, y); if ('rects' in i && i.rects.length) add(i, tool); });
    }
    const mk = (x: number, y: number): Item => {
      if (tool === 'line' || tool === 'arrow') return { id, type: tool, x1: x0, y1: y0, x2: x, y2: y, color: c, stroke: style.stroke };
      const b = { x: Math.min(x0, x), y: Math.min(y0, y), w: Math.abs(x - x0), h: Math.abs(y - y0) };
      if (tool === 'redact') return { id, type: 'redact', fill: '#000000', ...b };
      if (tool === 'formtext' || tool === 'formdate') return { id, type: tool, name: '', ...b };
      return { id, type: tool as 'rect', color: c, stroke: style.stroke, ...b };
    };
    track(e, (x, y) => setGhost(mk(x, y)), (x, y) => {
      setGhost(null);
      let i = mk(x, y);
      const b = bounds(i);
      if (b.w < 4 && b.h < 4) { if (tool === 'formtext' || tool === 'formdate') i = { ...(i as any), w: 150, h: 22 }; else return; }
      add(i, tool === 'redact' ? 'redact' : 'select');
    });
  };
  const grab = (i: Item) => (e: React.PointerEvent) => {
    if (tool !== 'select' && !(tool === 'edittext' && i.type === 'textedit')) return;
    e.stopPropagation();
    if (sel !== i.id && e.pointerType === 'touch') { e.preventDefault(); return select(i.id); } // first tap selects, so scrolling never moves things
    select(i.id);
    const [x0, y0] = at(e);
    let first = true;
    track(e, (x, y) => { if (first && Math.hypot(x - x0, y - y0) * scale < 3) return; setItems((l) => l.map((k) => (k.id === i.id ? shifted(i, x - x0, y - y0) : k)), !first); first = false; }, () => {});
  };
  const resize = (i: Item, corner: string) => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!('w' in i)) return;
    let first = true;
    const r = ((i.rotate ?? 0) * Math.PI) / 180, cx = i.x + i.w / 2, cy = i.y + i.h / 2;
    const [sx, sy] = [corner.includes('w') ? 1 : -1, corner.includes('n') ? 1 : -1];
    // The opposite corner stays where it is on the page, even when the object is turned.
    const ax = cx + (sx * i.w * Math.cos(r) - sy * i.h * Math.sin(r)) / 2, ay = cy + (sx * i.w * Math.sin(r) + sy * i.h * Math.cos(r)) / 2;
    track(e, (x, y) => {
      const dx = x - ax, dy = y - ay;
      let w = Math.max(6, -sx * (dx * Math.cos(r) + dy * Math.sin(r))), h = Math.max(6, -sy * (-dx * Math.sin(r) + dy * Math.cos(r)));
      if (i.type === 'image' || i.type === 'text' || i.type === 'formcheck') { const k = Math.max(w / i.w, h / i.h); w = i.w * k; h = i.h * k; }
      const nx = ax + (-sx * w * Math.cos(r) + sy * h * Math.sin(r)) / 2, ny = ay + (-sx * w * Math.sin(r) - sy * h * Math.cos(r)) / 2;
      setItems((l) => l.map((k) => (k.id === i.id ? ({ ...i, x: nx - w / 2, y: ny - h / 2, w, h, ...(i.type === 'text' ? { size: (i.size * w) / i.w } : {}) } as Item) : k)), !first);
      first = false;
    }, () => {});
  };
  const spin = (i: Item) => (e: React.PointerEvent) => {
    e.stopPropagation();
    const b = bounds(i), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    let first = true;
    track(e, (x, y) => { let a = Math.round((Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90); if (Math.abs(((a % 90) + 90) % 90) < 4) a = Math.round(a / 90) * 90; setItems((l) => l.map((k) => (k.id === i.id ? ({ ...k, rotate: ((a % 360) + 360) % 360 } as Item) : k)), !first); first = false; }, () => {});
  };
  const c = p.crop, chosen = p.items.find((i) => i.id === sel), hs = 7 / scale, free = tool === 'select' || tool === 'edittext';
  return (
    <div id={`pg-${p.uid}`} data-page={n} className="relative scroll-mt-3" style={{ width: (turned ? p.h : p.w) * scale, height: (turned ? p.w : p.h) * scale }}>
      <div className="absolute top-1/2 left-1/2" style={{ transform: `translate(-50%,-50%) rotate(${p.rotate}deg)` }}>
        <PageCanvas pdf={pdf} page={p.page} width={p.w} height={p.h} scale={scale} blank={p.src === 'blank'}>
          <svg ref={svg} viewBox={`0 0 ${p.w} ${p.h}`} aria-label={`Page ${n + 1}`} role="img" className="absolute inset-0 size-full select-none" style={{ touchAction: free ? 'pan-x pan-y' : 'none', cursor: free ? 'default' : 'crosshair', overflow: 'visible' }} onPointerDown={down}>
            {p.items.map((i) => { const b = bounds(i); return <g key={i.id} data-item={i.type} onPointerDown={grab(i)} style={{ cursor: tool === 'select' ? 'move' : undefined, touchAction: sel === i.id ? 'none' : undefined, pointerEvents: free ? undefined : 'none' }}><Draw i={i} />{!['rect', 'ellipse'].includes(i.type) && <rect x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} fill="transparent" transform={'rotate' in i && i.rotate ? `rotate(${i.rotate} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined} />}</g>; })}
            {ghost && <g pointerEvents="none"><Draw i={ghost} /></g>}
            {spans?.filter((s) => !p.items.some((i) => i.type === 'textedit' && i.bbox.join() === s.bbox.join())).map((s, k) => <rect key={k} data-span={s.text} x={s.bbox[0] - 1} y={s.bbox[1]} width={s.bbox[2] - s.bbox[0] + 2} height={s.bbox[3] - s.bbox[1]} fill="#2f6bf2" fillOpacity={0.08} stroke="#2f6bf2" strokeOpacity={0.6} strokeWidth={0.7} style={{ cursor: 'text' }} onClick={() => { const id = uid(); setItems((l) => [...l, { ...s, id, type: 'textedit', original: s.text }]); select(id); }} />)}
            {c && <path d={`M0 0H${p.w}V${p.h}H0ZM${c.x * p.w} ${c.y * p.h}v${c.h * p.h}h${c.w * p.w}v${-c.h * p.h}Z`} fill="#14161b" fillOpacity={0.55} fillRule="evenodd" pointerEvents="none" />}
            {chosen && (() => { const b = bounds(chosen), rot = 'rotate' in chosen ? (chosen.rotate ?? 0) : 0; return (
              <g transform={rot ? `rotate(${rot} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined}>
                <rect x={b.x - 1} y={b.y - 1} width={b.w + 2} height={b.h + 2} fill="none" stroke="#2f6bf2" strokeWidth={1.5 / scale} strokeDasharray={`${4 / scale}`} pointerEvents="none" />
                {resizable(chosen) && ['nw', 'ne', 'sw', 'se'].map((k) => { const hx = k.includes('w') ? b.x : b.x + b.w, hy = k.includes('n') ? b.y : b.y + b.h; return <g key={k} onPointerDown={resize(chosen, k)} style={{ cursor: k === 'nw' || k === 'se' ? 'nwse-resize' : 'nesw-resize', touchAction: 'none' }} data-handle={k}><circle cx={hx} cy={hy} r={hs * 2.4} fill="transparent" /><circle cx={hx} cy={hy} r={hs} fill="#fff" stroke="#2f6bf2" strokeWidth={2 / scale} /></g>; })}
                {turnable(chosen) && <g onPointerDown={spin(chosen)} style={{ cursor: 'grab', touchAction: 'none' }} data-handle="turn"><line x1={b.x + b.w / 2} x2={b.x + b.w / 2} y1={b.y} y2={b.y - 24 / scale} stroke="#2f6bf2" strokeWidth={1.5 / scale} /><circle cx={b.x + b.w / 2} cy={b.y - 24 / scale} r={hs * 2.4} fill="transparent" /><circle cx={b.x + b.w / 2} cy={b.y - 24 / scale} r={hs} fill="#2f6bf2" /></g>}
              </g>); })()}
          </svg>
        </PageCanvas>
      </div>
    </div>
  );
}

function Inspector({ item: i, patch, remove, close, duplicate, toAll, style, setStyle }: { item: Item; patch: (p: any, merge?: boolean) => void; remove: () => void; close: () => void; duplicate: () => void; toAll?: () => void; style: { color: string; stroke: number; size: number; font: string }; setStyle: (s: any) => void }) {
  const text = (p: Partial<{ text: string; size: number; font: string; bold: boolean; italic: boolean }>) => {
    if (i.type !== 'text') return;
    const n = { ...i, ...p };
    patch({ ...p, ...measure(n.text, n.size, n.font, n.bold, n.italic) });
    if (p.size || p.font) setStyle({ ...style, size: n.size, font: n.font });
  };
  const colour = (c: string) => { patch({ color: c }); if (i.type !== 'highlight') setStyle({ ...style, color: c }); };
  const NAME: Record<string, string> = { text: 'Text', image: 'Image', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', highlight: 'Highlight', underline: 'Underline', strike: 'Strike through', ink: 'Drawing', note: 'Sticky note', stamp: 'Stamp', redact: 'Redaction', formtext: 'Text field', formcheck: 'Tick box', formdate: 'Date field', textedit: 'Existing text' };
  return (
    <aside aria-label="Properties" className="absolute inset-x-0 bottom-0 z-10 max-h-[46dvh] overflow-y-auto border-t border-line bg-surface p-4 pb-safe md:static md:max-h-none md:w-76 md:shrink-0 md:border-t-0 md:border-l">
      <div className="flex items-center justify-between -mt-1 mb-3"><h2 className="text-base">{NAME[i.type]}</h2><div className="flex">{i.type !== 'textedit' && <Button look="ghost" size="sm" icon={Copy} aria-label="Duplicate" onClick={duplicate} />}<Button look="ghost" size="sm" icon={Trash2} aria-label={i.type === 'textedit' ? 'Undo this text edit' : 'Delete'} onClick={remove} /><Button look="ghost" size="sm" icon={X} aria-label="Close properties" onClick={close} /></div></div>
      <div className="grid gap-4">
        {i.type === 'text' && <><textarea autoFocus aria-label="Text" className="field" rows={2} value={i.text} onFocus={(e) => i.text === 'Text' && e.currentTarget.select()} onChange={(e) => text({ text: e.target.value })} /><div className="flex gap-2"><select aria-label="Font" className="field flex-1" value={i.font} onChange={(e) => text({ font: e.target.value })}>{Object.keys(FAMILY).map((f) => <option key={f} value={f}>{{ sans: 'Sans', serif: 'Serif', mono: 'Typewriter' }[f]}</option>)}</select><input aria-label="Text size" type="number" className="field w-20!" min={4} max={300} value={Math.round(i.size * 10) / 10} onChange={(e) => Number(e.target.value) >= 1 && text({ size: Number(e.target.value) })} /><Button look={i.bold ? 'primary' : 'plain'} icon={Bold} aria-label="Bold" aria-pressed={!!i.bold} onClick={() => text({ bold: !i.bold })} /><Button look={i.italic ? 'primary' : 'plain'} icon={Italic} aria-label="Italic" aria-pressed={!!i.italic} onClick={() => text({ italic: !i.italic })} /></div>{i.text.includes('\n') && <select aria-label="Alignment" className="field" value={i.align ?? 'left'} onChange={(e) => patch({ align: e.target.value })}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select>}</>}
        {i.type === 'textedit' && <><input autoFocus aria-label="Text" className="field" value={i.text} onChange={(e) => patch({ text: e.target.value })} /><Note tone="info">{i.native ? 'The original characters are replaced inside the PDF, using the document’s own font where it has every letter you type.' : 'This font is not usable from the PDF. The original characters are removed, and your text is set in a similar font.'} Later words on the line do not move. Empty the box to delete the text.</Note></>}
        {i.type === 'stamp' && <Label text="Text"><input className="field" value={i.text} onChange={(e) => patch({ text: e.target.value })} /></Label>}
        {i.type.startsWith('form') && <Label text="Field name" help="Shown to people filling in the form."><input className="field" value={(i as any).name} onChange={(e) => patch({ name: e.target.value })} /></Label>}
        {['note', 'highlight', 'underline', 'strike'].includes(i.type) && <Label text={i.type === 'note' ? 'Note' : 'Comment'}><textarea className="field" autoFocus={i.type === 'note'} value={i.comment ?? ''} onChange={(e) => patch({ comment: e.target.value })} /></Label>}
        {i.type === 'redact' && <Note>When you save, the text and picture parts under this box are deleted from the new file and cannot be recovered from it.</Note>}
        {'color' in i && i.type !== 'textedit' && <Label text="Colour" htmlFor="ic"><div id="ic" className="flex flex-wrap gap-1">{COLOURS.map((c) => <button key={c} aria-label={`Colour ${c}`} aria-pressed={i.color === c} onClick={() => colour(c)} className={clsx('size-9 rounded-full border-2', i.color === c ? 'border-link' : 'border-line')} style={{ background: c }} />)}<input type="color" aria-label="Other colour" value={i.color} onChange={(e) => colour(e.target.value)} className="size-9 rounded-full" /></div></Label>}
        {(i.type === 'rect' || i.type === 'ellipse') && <Label row text="Fill" htmlFor="fl"><span className="flex items-center gap-2">{i.fill && <input aria-label="Fill colour" type="color" value={i.fill} onChange={(e) => patch({ fill: e.target.value })} className="h-9 w-12" />}<Toggle id="fl" on={!!i.fill} set={(v) => patch({ fill: v ? '#ffffff' : undefined })} /></span></Label>}
        {'stroke' in i && <div><span className="text-sm font-medium">Line width</span><Range label="Line width" min={i.type === 'rect' || i.type === 'ellipse' ? 0 : 0.5} max={20} step={0.5} value={i.stroke} set={(v) => { patch({ stroke: v }); setStyle({ ...style, stroke: v || 1 }); }} /></div>}
        {!['redact', 'textedit', 'formtext', 'formcheck', 'formdate'].includes(i.type) && <div><span className="text-sm font-medium">Opacity</span><Range label="Opacity" min={10} max={100} value={Math.round((i.opacity ?? 1) * 100)} set={(v) => patch({ opacity: v / 100 })} /></div>}
        {turnable(i) && <div><span className="text-sm font-medium">Turn: {(i as any).rotate ?? 0}°</span><Range label="Turn" min={0} max={359} value={(((i as any).rotate ?? 0) + 360) % 360} set={(v) => patch({ rotate: v })} /></div>}
        {toAll && <Button onClick={toAll}>Copy to every page</Button>}
      </div>
    </aside>
  );
}

function PageRail({ doc, pdf, extra, cur, goto, act, crop, insert, blank, reorder, extract, close }: { doc: Doc; pdf: PDFDocumentProxy; extra: PDFDocumentProxy[]; cur: number; goto: (i: number) => void; act: (ids: string[], fn: (p: Page) => Page | Page[] | null) => void; crop: (p: Page) => void; insert: () => void; blank: () => void; reorder: (ids: string[], to: number) => void; extract: (ids: string[]) => void; close: () => void }) {
  const [on, setOn] = useState<string[]>([]), [over, setOver] = useState<number | null>(null);
  const curId = doc.pages[cur]?.uid;
  const ids = useMemo(() => { const l = on.filter((u) => doc.pages.some((p) => p.uid === u)); return l.length ? l : curId ? [curId] : []; }, [on, doc.pages, curId]);
  const first = doc.pages.findIndex((p) => ids.includes(p.uid)), last = doc.pages.findLastIndex((p) => ids.includes(p.uid));
  const up = useRef<HTMLInputElement>(null);
  return (
    <aside aria-label="Pages" className="absolute inset-0 top-28 z-20 flex flex-col bg-surface md:static md:w-64 md:border-r md:border-line">
      <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
        <Button size="sm" look="ghost" icon={RotateCw} aria-label="Rotate right" title="Rotate right" onClick={() => act(ids, (p) => ({ ...p, rotate: (p.rotate + 90) % 360 }))} />
        <Button size="sm" look="ghost" icon={Copy} aria-label="Duplicate pages" title="Duplicate" onClick={() => act(ids, (p) => [p, { ...p, uid: uid(), items: p.items.map((i) => ({ ...i, id: uid() })) }])} />
        <Button size="sm" look="ghost" icon={Trash2} aria-label="Delete pages" title="Delete" onClick={() => { act(ids, () => null); setOn([]); }} />
        <Button size="sm" look="ghost" icon={ChevronLeft} aria-label="Move earlier" title="Move earlier" disabled={first <= 0} onClick={() => reorder(ids, first - 1)} />
        <Button size="sm" look="ghost" icon={ChevronRight} aria-label="Move later" title="Move later" disabled={last >= doc.pages.length - 1} onClick={() => reorder(ids, last + 2)} />
        <Menu align="start" trigger={<Button size="sm" look="ghost" icon={MoreHorizontal} aria-label="More page actions" />} items={[
          { label: 'Crop', icon: CropI, run: () => crop(doc.pages.find((p) => p.uid === ids[0])!) }, { label: 'Extract to a new PDF', icon: FileText, run: () => extract(ids) },
          { label: 'Insert blank page', icon: FilePlus2, run: blank }, { label: 'Insert a file from My Files', icon: FileInput, run: insert }, { label: 'Insert a file from this device', icon: FileInput, run: () => up.current!.click() },
          ...(['a4', 'letter', 'a5'] as const).map((s) => ({ label: `Resize to ${s === 'letter' ? 'Letter' : s.toUpperCase()}`, run: () => act(ids, (p) => ({ ...p, size: s })) })), { label: 'Keep original size', run: () => act(ids, (p) => ({ ...p, size: undefined })) },
          { label: 'Select all', run: () => setOn(doc.pages.map((p) => p.uid)) }, { label: 'Select odd pages', run: () => setOn(doc.pages.filter((_, i) => i % 2 === 0).map((p) => p.uid)) },
        ]} />
        <Button size="sm" look="ghost" className="md:hidden ml-auto" icon={X} aria-label="Close pages" onClick={close} />
        <input ref={up} hidden type="file" onChange={(e) => { const f = e.target.files?.[0]; if (f) addUploads([{ file: f }], { group: 'pdf-insert', temporary: true, onDone: () => { toast(`${f.name} is ready. Pick it from My Files.`, 'good'); insert(); } }); e.target.value = ''; }} />
      </div>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] content-start gap-3 overflow-y-auto p-3 flex-1 md:grid-cols-2">
        {doc.pages.map((p, i) => {
          const k = 92 / Math.max(p.w, p.h * 0.72), sel = on.includes(p.uid);
          return (
            <li key={p.uid} draggable onDragStart={(e) => { e.dataTransfer.setData('text/orbit', p.uid); e.dataTransfer.effectAllowed = 'move'; }} onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); setOver(null); const u = e.dataTransfer.getData('text/orbit'); if (u) { const from = doc.pages.findIndex((x) => x.uid === u); reorder(ids.includes(u) ? ids : [u], from < i ? i + 1 : i); } }} className={clsx('rounded-lg p-1.5', over === i && 'ring-2 ring-violet', i === cur ? 'bg-blue/15' : '')}>
              <button className="grid h-32 w-full place-items-center overflow-hidden" aria-label={`Go to page ${i + 1}`} aria-current={i === cur} onClick={() => goto(i)}>
                <span style={{ transform: `rotate(${p.rotate}deg) scale(${p.rotate % 180 ? 0.72 : 1})` }}><PageCanvas pdf={p.src === 'file' ? extra[p.file! - 1] : pdf} page={p.page} width={p.w} height={p.h} scale={k} blank={p.src === 'blank'}><svg viewBox={`0 0 ${p.w} ${p.h}`} className="absolute inset-0 size-full">{p.items.map((it) => <Draw key={it.id} i={it} />)}</svg></PageCanvas></span>
              </button>
              <label className="flex items-center justify-center gap-2 text-sm min-h-8"><input type="checkbox" className="size-4 accent-[#2f6bf2]" checked={sel} onChange={() => setOn(sel ? on.filter((u) => u !== p.uid) : [...on, p.uid])} aria-label={`Select page ${i + 1}`} />{i + 1}{p.size && ` ${p.size.toUpperCase()}`}</label>
            </li>
          );
        })}
      </ol>
      {on.length > 0 && <p className="border-t border-line p-2 text-sm text-soft flex justify-between items-center">{ids.length} selected<Button size="sm" look="ghost" onClick={() => setOn([])}>Clear</Button></p>}
    </aside>
  );
}
