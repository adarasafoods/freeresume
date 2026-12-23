'use client';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type FileT } from '@/lib/api';
import { oops, useSystem } from '@/lib/state';
import type { Cert } from './options';
import { openPdf, PageCanvas } from './pdf/core';
import { Button, Label, Note, Toggle } from './ui';

export const FIELD: Record<string, [string, number, number]> = { signature: ['Signature', 170, 48], initials: ['Initials', 70, 36], date: ['Date', 100, 22], name: ['Name', 150, 22], company: ['Company', 150, 22], text: ['Text', 170, 22], checkbox: ['Tick box', 16, 16] };
export const TINT = ['#2f6bf2', '#c2273a', '#0b7a4b', '#7c4df0', '#b86b00', '#0c7d91'];
type F = { key: number; type: string; page: number; x: number; y: number; w: number; h: number; label: string; required: boolean; recipient: number };
type P = { name: string; email: string; company: string };

/** Pages at the width of the screen, used by both sides of a signing request. */
export function usePages(url: string | null) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null), [sizes, setSizes] = useState<{ w: number; h: number }[]>([]), [err, setErr] = useState(''), [scale, setScale] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!url) return;
    let stop = false;
    (async () => { const d = await openPdf(url); const s = []; for (let i = 1; i <= d.numPages; i++) { const v = (await d.getPage(i)).getViewport({ scale: 1 }); s.push({ w: v.width, h: v.height }); } if (!stop) { setSizes(s); setPdf(d); } })().catch(() => !stop && setErr('This PDF could not be opened. If it has a password, unlock it first.'));
    return () => { stop = true; };
  }, [url]);
  useEffect(() => {
    if (!box.current || !sizes.length) return;
    const max = Math.max(...sizes.map((s) => s.w));
    const o = new ResizeObserver(([e]) => setScale(Math.min(1.5, Math.max(0.2, (e.contentRect.width - 4) / max))));
    o.observe(box.current);
    return () => o.disconnect();
  }, [sizes]);
  return { pdf, sizes, err, scale, box };
}

export function RequestBuilder({ file, me, onClose, onSent }: { file: FileT; me: { name: string; email: string; company: string }; onClose: () => void; onSent: (id: string) => void }) {
  const sys = useSystem(), { data: certs } = useQuery<Cert[]>({ queryKey: ['certs'], queryFn: () => api('/certificates') });
  const { pdf, sizes, err, scale, box } = usePages(`/api/files/${file.id}/content`);
  const [people, setPeople] = useState<P[]>([{ name: '', email: '', company: '' }]), [fields, setFields] = useState<F[]>([]);
  const [who, setWho] = useState(0), [kind, setKind] = useState<string | null>(null), [sel, setSel] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const [o, setO] = useState({ title: file.name.replace(/\.pdf$/i, ''), message: '', ordered: false, certId: '', expiresDays: 30 });
  const n = useRef(0);
  const chosen = fields.find((f) => f.key === sel);
  const edit = (p: Partial<F>) => setFields((l) => l.map((f) => (f.key === sel ? { ...f, ...p } : f)));
  const place = (page: number) => (e: React.MouseEvent<HTMLDivElement>) => {
    if (!kind) return setSel(null);
    const r = e.currentTarget.getBoundingClientRect(), [, w, h] = FIELD[kind], s = sizes[page], key = ++n.current;
    setFields((l) => [...l, { key, type: kind, page, w, h, x: Math.min(s.w - w, Math.max(0, (e.clientX - r.left) / scale - w / 2)), y: Math.min(s.h - h, Math.max(0, (e.clientY - r.top) / scale - h / 2)), label: '', required: kind !== 'checkbox' && kind !== 'text', recipient: who }]);
    setSel(key); setKind(null);
  };
  const drag = (f: F, size: boolean) => (e: React.PointerEvent) => {
    e.stopPropagation(); e.preventDefault(); setSel(f.key);
    const x0 = e.clientX, y0 = e.clientY, s = sizes[f.page];
    const m = (v: PointerEvent) => { const dx = (v.clientX - x0) / scale, dy = (v.clientY - y0) / scale; setFields((l) => l.map((g) => (g.key !== f.key ? g : size ? { ...g, w: Math.min(s.w - f.x, Math.max(10, f.w + dx)), h: Math.min(s.h - f.y, Math.max(10, f.h + dy)) } : { ...g, x: Math.min(s.w - f.w, Math.max(0, f.x + dx)), y: Math.min(s.h - f.h, Math.max(0, f.y + dy)) }))); };
    const u = () => { removeEventListener('pointermove', m); removeEventListener('pointerup', u); removeEventListener('pointercancel', u); };
    addEventListener('pointermove', m); addEventListener('pointerup', u); addEventListener('pointercancel', u);
  };
  const send = async () => {
    setBusy(true);
    try { const r = await api('/envelopes', 'POST', { ...o, certId: o.certId || null, fileId: file.id, recipients: people, fields: fields.map(({ key: _k, ...f }) => f) }); onSent(r.id); } catch (e) { oops(e); }
    setBusy(false);
  };
  const drop = (i: number) => { setPeople(people.filter((_, k) => k !== i)); setFields(fields.filter((f) => f.recipient !== i).map((f) => ({ ...f, recipient: f.recipient > i ? f.recipient - 1 : f.recipient }))); setWho(0); };
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-bg">
      <header className="flex min-h-14 items-center gap-2 border-b border-line bg-surface px-2"><Button look="ghost" icon={X} aria-label="Close" onClick={onClose} /><h1 className="min-w-0 flex-1 truncate text-base">Request signatures: {file.name}</h1><Button look="primary" busy={busy} disabled={!fields.length} onClick={send}>Send</Button></header>
      <div className="min-h-0 flex-1 overflow-y-auto lg:flex lg:overflow-hidden">
        <div className="grid content-start gap-4 border-b border-line bg-surface p-4 lg:w-88 lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
          <Label text="Title"><input className="field" value={o.title} maxLength={120} onChange={(e) => setO({ ...o, title: e.target.value })} /></Label>
          <section className="grid gap-3"><h2 className="text-base">Signers</h2>
            {people.map((p, i) => <div key={i} className="grid gap-2 rounded-xl border-2 p-3" style={{ borderColor: `${TINT[i % 6]}88` }}><div className="flex items-center gap-2"><i className="grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold text-white not-italic" style={{ background: TINT[i % 6] }}>{i + 1}</i><input className="field" aria-label={`Signer ${i + 1} name`} placeholder="Full name" value={p.name} onChange={(e) => setPeople(people.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />{people.length > 1 && <Button size="sm" look="ghost" icon={Trash2} aria-label={`Remove signer ${i + 1}`} onClick={() => drop(i)} />}</div><input className="field" type="email" aria-label={`Signer ${i + 1} email`} placeholder={sys?.mail ? 'Email' : 'Email (optional)'} value={p.email} onChange={(e) => setPeople(people.map((x, k) => (k === i ? { ...x, email: e.target.value } : x)))} /></div>)}
            <div className="flex flex-wrap gap-2"><Button size="sm" icon={Plus} onClick={() => setPeople([...people, { name: '', email: '', company: '' }])}>Add signer</Button>{!people.some((p) => p.name === me.name) && <Button size="sm" onClick={() => { const p = { name: me.name, email: '', company: me.company }; setPeople(people.length === 1 && !people[0].name ? [p] : [...people, p]); }}>Add me</Button>}</div>
            {people.length > 1 && <Label row text="Sign in this order" htmlFor="ord"><Toggle id="ord" on={o.ordered} set={(ordered) => setO({ ...o, ordered })} /></Label>}
          </section>
          <section className="grid gap-2"><h2 className="text-base">Place fields</h2>
            {people.length > 1 && <select aria-label="Fields for" className="field" value={who} onChange={(e) => setWho(Number(e.target.value))}>{people.map((p, i) => <option key={i} value={i}>For {p.name || `signer ${i + 1}`}</option>)}</select>}
            <div className="flex flex-wrap gap-2">{Object.entries(FIELD).map(([k, [l]]) => <Button key={k} size="sm" look={kind === k ? 'primary' : 'plain'} aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>{l}</Button>)}</div>
            <p className="text-sm text-soft" role="status">{kind ? `Now tap the page where the ${FIELD[kind][0].toLowerCase()} belongs.` : 'Choose a field, then tap the page.'}</p>
            {chosen && <div className="grid gap-2 rounded-xl bg-raised p-3"><div className="flex items-center justify-between"><strong className="font-medium">{FIELD[chosen.type][0]}, page {chosen.page + 1}</strong><Button size="sm" look="ghost" icon={Trash2} aria-label="Delete field" onClick={() => { setFields(fields.filter((f) => f.key !== sel)); setSel(null); }} /></div>{people.length > 1 && <select aria-label="Belongs to" className="field" value={chosen.recipient} onChange={(e) => edit({ recipient: Number(e.target.value) })}>{people.map((p, i) => <option key={i} value={i}>{p.name || `Signer ${i + 1}`}</option>)}</select>}<input className="field" aria-label="Field label" placeholder="Label, for example Job title" value={chosen.label} onChange={(e) => edit({ label: e.target.value })} /><Label row text="Must be filled in" htmlFor="rq"><Toggle id="rq" on={chosen.required} set={(required) => edit({ required })} /></Label></div>}
          </section>
          <Label text="Message"><textarea className="field" value={o.message} onChange={(e) => setO({ ...o, message: e.target.value })} /></Label>
          <div className="grid grid-cols-2 gap-3"><Label text="Expires"><select className="field" value={o.expiresDays} onChange={(e) => setO({ ...o, expiresDays: Number(e.target.value) })}>{[[7, 'In 7 days'], [30, 'In 30 days'], [90, 'In 90 days'], [0, 'Never']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Label><Label text="Seal when finished"><select className="field" value={o.certId} onChange={(e) => setO({ ...o, certId: e.target.value })}><option value="">No certificate</option>{certs?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Label></div>
          {!sys?.mail && <Note tone="info">Email is awaiting configuration, so nobody is emailed. You get a personal link for each signer to send yourself.</Note>}
        </div>
        <div className="stage min-w-0 flex-1 p-3 lg:overflow-y-auto lg:p-6"><div ref={box} className="mx-auto grid max-w-4xl justify-items-center gap-4">
          {err ? <Note tone="bad">{err}</Note> : !pdf && <p className="text-soft">Opening…</p>}
          {pdf && sizes.map((s, i) => (
            <PageCanvas key={i} pdf={pdf} page={i} width={s.w} height={s.h} scale={scale}>
              <div className={clsx('absolute inset-0', kind && 'cursor-crosshair')} onClick={place(i)} data-place={i}>
                {fields.filter((f) => f.page === i).map((f) => <div key={f.key} onClick={(e) => e.stopPropagation()} onPointerDown={drag(f, false)} className={clsx('absolute grid cursor-move touch-none place-items-center overflow-visible border-2 text-center text-[11px] leading-none font-medium select-none', sel === f.key ? 'border-solid' : 'border-dashed')} style={{ left: f.x * scale, top: f.y * scale, width: f.w * scale, height: f.h * scale, borderColor: TINT[f.recipient % 6], background: `${TINT[f.recipient % 6]}26`, color: TINT[f.recipient % 6] }}><span className="truncate">{f.type === 'checkbox' ? '' : f.label || FIELD[f.type][0]}</span>{sel === f.key && <span onPointerDown={drag(f, true)} aria-label="Resize field" className="absolute -right-4 -bottom-4 grid size-8 cursor-nwse-resize touch-none place-items-center"><i className="size-3.5 rounded-full border-2 border-white" style={{ background: TINT[f.recipient % 6] }} /></span>}</div>)}
              </div>
            </PageCanvas>))}
        </div></div>
      </div>
    </div>
  );
}
