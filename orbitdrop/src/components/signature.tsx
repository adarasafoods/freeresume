'use client';
import '@fontsource/caveat/600.css';
import '@fontsource/dancing-script/500.css';
import '@fontsource/great-vibes/400.css';
import '@fontsource/homemade-apple/400.css';
import '@fontsource/sacramento/400.css';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eraser, Trash2, Undo2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { oops, toast } from '@/lib/state';
import { Button, Confirm, Dialog, Label, Toggle } from './ui';

export type Sig = { id: string; kind: 'signature' | 'initials'; name: string; png: string };
const FONTS = ['Caveat', 'Dancing Script', 'Great Vibes', 'Sacramento', 'Homemade Apple'];
const INKS = ['#14181f', '#1b3fae', '#0b6b4f'];
type Pt = [number, number, number];

/** Cuts empty space off, so the signature fills the box it is placed in. */
function trimmed(c: HTMLCanvasElement): string | null {
  const x = c.getContext('2d')!, { data, width: W, height: H } = x.getImageData(0, 0, c.width, c.height);
  let [l, t, r, b] = [W, H, -1, -1];
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) if (data[(y * W + i) * 4 + 3] > 12) { if (i < l) l = i; if (i > r) r = i; if (y < t) t = y; if (y > b) b = y; }
  if (r < 0) return null;
  const p = 6, o = document.createElement('canvas');
  o.width = r - l + 1 + p * 2; o.height = b - t + 1 + p * 2;
  o.getContext('2d')!.drawImage(c, l, t, r - l + 1, b - t + 1, p, p, r - l + 1, b - t + 1);
  return o.toDataURL('image/png');
}
function Pad({ ink, onChange }: { ink: string; onChange: (png: string | null) => void }) {
  const cv = useRef<HTMLCanvasElement>(null), strokes = useRef<Pt[][]>([]);
  const [n, setN] = useState(0);
  const paint = () => {
    const c = cv.current!, x = c.getContext('2d')!, k = c.width / c.clientWidth;
    x.setTransform(k, 0, 0, k, 0, 0);
    x.clearRect(0, 0, c.width, c.height);
    x.strokeStyle = x.fillStyle = ink; x.lineCap = x.lineJoin = 'round';
    for (const s of strokes.current) {
      if (s.length === 1) { x.beginPath(); x.arc(s[0][0], s[0][1], 1.6, 0, 7); x.fill(); continue; }
      for (let i = 1; i < s.length; i++) {
        const [a, b, p] = [s[i - 1], s[i], s[i - 2] ?? s[i - 1]];
        x.lineWidth = (a[2] + b[2]) / 2;
        x.beginPath(); x.moveTo((p[0] + a[0]) / 2, (p[1] + a[1]) / 2); x.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); x.stroke();
      }
    }
  };
  const done = () => { paint(); onChange(trimmed(cv.current!)); setN(strokes.current.length); };
  useEffect(() => {
    const c = cv.current!;
    const fit = () => { const k = Math.max(2, devicePixelRatio); c.width = c.clientWidth * k; c.height = c.clientHeight * k; paint(); };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (strokes.current.length) done(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ink]);
  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    const c = cv.current!;
    c.setPointerCapture(e.pointerId);
    const at = (m: { clientX: number; clientY: number }): [number, number] => { const r = c.getBoundingClientRect(); return [m.clientX - r.left, m.clientY - r.top]; };
    const s: Pt[] = [[...at(e), 3]];
    strokes.current.push(s);
    let t = e.timeStamp;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      for (const q of m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m]) {
        const [px, py] = at(q), l = s[s.length - 1], d = Math.hypot(px - l[0], py - l[1]);
        if (d < 1) continue;
        // Faster strokes are thinner, like a pen; a stylus reports real pressure.
        const w = m.pointerType === 'pen' && q.pressure ? 1 + q.pressure * 4 : Math.max(1.3, 4 - d / Math.max(1, q.timeStamp - t) / 0.9);
        s.push([px, py, l[2] * 0.7 + w * 0.3]);
        t = q.timeStamp;
      }
      paint();
    };
    const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); done(); };
    c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  };
  return (
    <div>
      <div className="relative rounded-xl border border-line bg-white overflow-hidden">
        <canvas ref={cv} onPointerDown={down} className="block h-48 w-full touch-none cursor-crosshair" aria-label="Draw here with a finger, pen or mouse" role="img" data-testid="sig-pad" />
        <div className="pointer-events-none absolute inset-x-6 bottom-11 border-b border-[#c3c8d4]" />
        {!n && <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-[#5a6275]">Sign above the line</p>}
      </div>
      <div className="flex gap-2 mt-2"><Button size="sm" icon={Undo2} disabled={!n} onClick={() => { strokes.current.pop(); done(); }}>Undo</Button><Button size="sm" icon={Eraser} disabled={!n} onClick={() => { strokes.current = []; done(); }}>Clear</Button></div>
    </div>
  );
}
async function typed(text: string, font: string, ink: string) {
  await document.fonts.load(`120px "${font}"`, text).catch(() => {});
  const c = document.createElement('canvas'), x = c.getContext('2d')!;
  x.font = `120px "${font}"`;
  c.width = Math.min(4000, x.measureText(text).width + 160); c.height = 300;
  x.font = `120px "${font}"`; x.fillStyle = ink; x.textBaseline = 'middle';
  x.fillText(text, 80, 150);
  return trimmed(c);
}
/** Turns a photo of a signature on paper into ink on a clear background. */
async function fromPhoto(f: File, clear: boolean, ink: string) {
  const b = await createImageBitmap(f).catch(() => { throw new Error('That picture could not be opened. Use a PNG or JPG.'); });
  const k = Math.min(1, 1200 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d')!;
  x.drawImage(b, 0, 0, c.width, c.height);
  if (!clear) return c.toDataURL('image/png');
  const d = x.getImageData(0, 0, c.width, c.height), lum = (i: number) => d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11;
  const hist = new Array(256).fill(0);
  for (let i = 0; i < d.data.length; i += 4) hist[Math.round(lum(i))]++;
  let paper = 255, seen = 0;
  while (paper > 1 && (seen += hist[paper]) < d.data.length / 4 / 2) paper--; // the median is the paper
  const [r, g, bl] = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16));
  for (let i = 0; i < d.data.length; i += 4) {
    const a = Math.min(1, Math.max(0, (paper * 0.82 - lum(i)) / (paper * 0.35))) * (d.data[i + 3] / 255);
    d.data.set([r, g, bl, Math.round(a * 255)], i);
  }
  x.putImageData(d, 0, 0);
  return trimmed(c);
}

export function SignatureMaker({ kind, name = '', onDone, saveToo = true }: { kind: 'signature' | 'initials'; name?: string; onDone: (png: string, save: boolean) => void; saveToo?: boolean }) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [ink, setInk] = useState(INKS[0]), [png, setPng] = useState<string | null>(null), [save, setSave] = useState(saveToo);
  const [text, setText] = useState(kind === 'initials' ? name.split(/\s+/).map((w) => w[0]).join('').toUpperCase() : name), [font, setFont] = useState(FONTS[0]);
  const [photo, setPhoto] = useState<File | null>(null), [clear, setClear] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { setPng(null); }, [tab]);
  useEffect(() => { if (tab === 'type') void (text.trim() ? typed(text.trim(), font, ink) : Promise.resolve(null)).then(setPng); }, [tab, text, font, ink]);
  useEffect(() => { if (tab === 'upload' && photo) fromPhoto(photo, clear, ink).then(setPng).catch(oops); }, [tab, photo, clear, ink]);
  return (
    <div className="grid gap-4">
      <div role="tablist" className="grid grid-cols-3 gap-1 rounded-xl bg-raised border border-line p-1">{(['draw', 'type', 'upload'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={clsx('min-h-10 rounded-lg capitalize', tab === t ? 'bg-blue text-white font-medium' : 'text-soft')}>{t}</button>)}</div>
      {tab === 'draw' && <Pad ink={ink} onChange={setPng} />}
      {tab === 'type' && <><Label text={kind === 'initials' ? 'Initials' : 'Name'}><input className="field" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} /></Label><div className="grid gap-2 sm:grid-cols-2">{FONTS.map((f) => <button key={f} aria-pressed={font === f} aria-label={`Style ${f}`} onClick={() => setFont(f)} className={clsx('h-18 rounded-xl border-2 bg-white px-3 text-3xl truncate', font === f ? 'border-blue' : 'border-line')} style={{ fontFamily: `"${f}"`, color: ink }}>{text || 'Your name'}</button>)}</div></>}
      {tab === 'upload' && <><input ref={file} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /><Button icon={Upload} onClick={() => file.current!.click()}>{photo ? 'Choose another picture' : 'Choose a picture'}</Button>{png && <img src={png} alt="Your signature" className="max-h-40 mx-auto rounded-lg bg-white p-3 border border-line" />}<Label row text="Remove the paper background" htmlFor="clr"><Toggle id="clr" on={clear} set={setClear} /></Label></>}
      <div className="flex items-center justify-between"><span className="text-sm font-medium">Ink</span><div className="flex gap-1">{INKS.map((c, i) => <button key={c} aria-label={['Black', 'Blue', 'Green'][i]} aria-pressed={ink === c} onClick={() => setInk(c)} className="size-11 grid place-items-center"><i className={clsx('size-7 rounded-full border-2', ink === c ? 'border-link ring-2 ring-link/40' : 'border-line')} style={{ background: c }} /></button>)}</div></div>
      {saveToo && <Label row text="Save for next time" htmlFor="svs"><Toggle id="svs" on={save} set={setSave} /></Label>}
      <Button look="primary" size="lg" disabled={!png} onClick={() => png && onDone(png, save && saveToo)}>Use {kind === 'initials' ? 'initials' : 'signature'}</Button>
    </div>
  );
}
export const useSignatures = () => useQuery<Sig[]>({ queryKey: ['signatures'], queryFn: () => api('/signatures') }).data ?? [];
/** Pick a saved signature or make one. */
export function SignatureDialog({ kind, open, onClose, onPick, name }: { kind: 'signature' | 'initials'; open: boolean; onClose: () => void; onPick: (png: string) => void; name?: string }) {
  const saved = useSignatures().filter((s) => s.kind === kind), qc = useQueryClient();
  return (
    <Dialog open={open} onClose={onClose} title={kind === 'initials' ? 'Initials' : 'Signature'}>
      {saved.length > 0 && <div className="mb-5"><h3 className="text-sm mb-2">Saved</h3><ul className="grid grid-cols-2 gap-2">{saved.map((s) => <li key={s.id}><button aria-label={`Use saved ${kind}`} onClick={() => onPick(s.png)} className="h-20 w-full rounded-xl border border-line bg-white p-2 hover:border-blue"><img src={s.png} alt="" className="size-full object-contain" /></button></li>)}</ul></div>}
      <SignatureMaker kind={kind} name={name} onDone={(png, save) => { onPick(png); if (save) void api('/signatures', 'POST', { kind, name: name ?? '', png }).then(() => qc.invalidateQueries({ queryKey: ['signatures'] })).catch(oops); }} />
    </Dialog>
  );
}
export function SavedSignatures({ name }: { name?: string }) {
  const all = useSignatures(), qc = useQueryClient();
  const [make, setMake] = useState<'signature' | 'initials' | null>(null);
  const again = () => qc.invalidateQueries({ queryKey: ['signatures'] });
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2"><Button onClick={() => setMake('signature')}>New signature</Button><Button onClick={() => setMake('initials')}>New initials</Button></div>
      {all.length > 0 && <ul className="grid grid-cols-2 sm:grid-cols-3 gap-3">{all.map((s) => <li key={s.id} className="rounded-xl border border-line bg-white relative h-28 p-3 pb-9"><img src={s.png} alt={s.kind} className="size-full object-contain" /><span className="absolute left-3 bottom-2 text-xs text-[#5a6275] capitalize">{s.kind}</span><Confirm title={`Delete this ${s.kind}?`} body="Documents already signed with it do not change." action="Delete" onYes={() => api(`/signatures/${s.id}`, 'DELETE').then(again).catch(oops)} trigger={<button aria-label={`Delete ${s.kind}`} className="absolute right-0 bottom-0 size-11 grid place-items-center text-[#c2273a]"><Trash2 className="size-4" /></button>} /></li>)}</ul>}
      <Dialog open={!!make} onClose={() => setMake(null)} title={make === 'initials' ? 'New initials' : 'New signature'}>{make && <SignatureMaker kind={make} name={name} saveToo={false} onDone={(png) => api('/signatures', 'POST', { kind: make, name: name ?? '', png }).then(() => { setMake(null); toast('Saved', 'good'); void again(); }).catch(oops)} />}</Dialog>
    </div>
  );
}
