'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Check, ChevronDown, Crop } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import { api, runTool, sleep, type FileT } from '@/lib/api';
import { useSystem } from '@/lib/state';
import { isShown, type Field, type Options, type Tool } from '@/shared/tools';
import { Picker, DropZone } from './files';
import { Button, Dialog, Label, Range, Toggle } from './ui';

type P = { tool: Tool; value: Options; set: (o: Options) => void; files: FileT[]; hide?: string[]; limit?: (f: Field) => Field };
/** Builds a tool's form from the registry, so every option shown is one the engine reads. */
export function OptionForm({ tool, value, set, files, hide = [], limit }: P) {
  const fields = tool.fields.filter((f) => !hide.includes(f.key)).map((f) => (limit ? limit(f) : f));
  const groups = [...new Set(fields.map((f) => f.group))];
  const draw = (f: Field) => isShown(f, value) && <One key={f.key} f={f} v={value[f.key]} set={(v) => set({ ...value, [f.key]: v })} files={files} />;
  return (
    <div className="grid gap-4">
      {fields.filter((f) => !f.group).map(draw)}
      {groups.filter(Boolean).map((g) => {
        const inside = fields.filter((f) => f.group === g);
        const changed = inside.filter((f) => isShown(f, value) && value[f.key] !== undefined && value[f.key] !== '' && value[f.key] !== f.default).length;
        return (
          <details key={g} className="group border-t border-line pt-1 -mb-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-medium [&::-webkit-details-marker]:hidden">
              <span>{g}{changed > 0 && <span className="ml-2 rounded-full bg-blue/15 px-2 py-0.5 text-xs text-link">{changed} set</span>}</span><ChevronDown className="size-4.5 text-soft transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="grid gap-4 pt-2 pb-4">{inside.map(draw)}</div>
          </details>
        );
      })}
    </div>
  );
}

function One({ f, v, set, files }: { f: Field; v: any; set: (v: any) => void; files: FileT[] }) {
  const id = useId();
  const sys = useSystem();
  switch (f.type) {
    case 'select':
      return f.options!.length <= 4 && f.options!.every((o) => o[1].length < 11)
        ? <Label text={f.label} help={f.help} htmlFor={id}><div id={id} role="radiogroup" aria-label={f.label} className="grid grid-flow-col auto-cols-fr gap-1 rounded-xl bg-raised border border-line p-1">{f.options!.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={v === k} onClick={() => set(k)} className={clsx('min-h-9 rounded-lg px-1 text-sm', v === k ? 'bg-blue text-white font-medium' : 'text-soft hover:text-ink')}>{l}</button>)}</div></Label>
        : <Label text={f.label} help={f.help}><select className="field" value={v} onChange={(e) => set(e.target.value)}>{f.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Label>;
    case 'toggle':
      return <div><Label row text={f.label} htmlFor={id}><Toggle id={id} on={!!v} set={set} /></Label>{f.help && <p className="text-[13px] text-soft">{f.help}</p>}</div>;
    case 'slider':
      return <div><div className="flex justify-between text-sm"><span className="font-medium">{f.label}</span><span className="text-soft tabular-nums">{v}{f.unit && ` ${f.unit}`}</span></div><Range label={f.label} value={Number(v)} set={set} min={f.min!} max={f.max!} step={f.step} />{f.help && <p className="text-[13px] text-soft">{f.help}</p>}</div>;
    case 'number':
      return <Label text={`${f.label}${f.unit ? ` (${f.unit})` : ''}`} help={f.help}><input className="field" type="number" inputMode="numeric" min={f.min} max={f.max} value={v ?? ''} onChange={(e) => set(e.target.value === '' ? undefined : Number(e.target.value))} /></Label>;
    case 'colour':
      return <Label row text={f.label} htmlFor={id}><input id={id} type="color" value={v} onChange={(e) => set(e.target.value)} className="h-10 w-16 rounded-lg border border-line bg-raised p-1" /></Label>;
    case 'textarea':
      return <Label text={f.label} help={f.help}><textarea className="field" value={v ?? ''} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} /></Label>;
    case 'crop':
      return <CropField f={f} v={v} set={set} files={files} />;
    case 'file':
      return <FileField f={f} v={v} set={set} />;
    case 'langs': {
      const on = String(v).split('+');
      const have = sys?.worker.langs ?? ['eng'];
      return <Label text={f.label} htmlFor={id} help="Pick up to 6. Fewer is more accurate."><div id={id} className="flex flex-wrap gap-2">{have.map((l) => <button key={l} type="button" aria-pressed={on.includes(l)} onClick={() => { const n = on.includes(l) ? on.filter((x) => x !== l) : [...on, l].slice(0, 6); if (n.length) set(n.join('+')); }} className={clsx('min-h-9 rounded-full border px-3 text-sm', on.includes(l) ? 'border-blue bg-blue/15 text-link' : 'border-line')}>{langName(l)}</button>)}</div></Label>;
    }
    default:
      if (f.key === 'cert') return <CertField f={f} v={v} set={set} />;
      return <Label text={f.label} help={f.help}><input className="field" type={f.type === 'password' ? 'password' : 'text'} autoComplete={f.type === 'password' ? 'new-password' : 'off'} value={v ?? ''} placeholder={f.placeholder} onChange={(e) => set(e.target.value)} /></Label>;
  }
}
const LANG: Record<string, string> = { eng: 'English', fra: 'French', deu: 'German', spa: 'Spanish', ita: 'Italian', por: 'Portuguese', nld: 'Dutch', sin: 'Sinhala', tam: 'Tamil', hin: 'Hindi', ara: 'Arabic', chi_sim: 'Chinese (simplified)', chi_tra: 'Chinese (traditional)', jpn: 'Japanese', kor: 'Korean', rus: 'Russian', vie: 'Vietnamese', tha: 'Thai', pol: 'Polish', tur: 'Turkish' };
export const langName = (l: string) => LANG[l] ?? l;

export type Cert = { id: string; name: string; subject: string; issuer: string; notAfter: number; selfSigned: boolean; created: number };
function CertField({ f, v, set }: { f: Field; v?: string; set: (v?: string) => void }) {
  const { data } = useQuery<Cert[]>({ queryKey: ['certs'], queryFn: () => api('/certificates') });
  useEffect(() => { if (!v && data?.[0]) set(data[0].id); }, [data, v, set]);
  if (data && !data.length) return <p className="text-sm">You have no certificate yet. <Link href="/sign?tab=certificates" className="text-link underline">Create or import one</Link></p>;
  return <Label text={f.label}><select className="field" value={v ?? ''} onChange={(e) => set(e.target.value)}>{data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Label>;
}
function FileField({ f, v, set }: { f: Field; v?: string; set: (v?: string) => void }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery<FileT>({ queryKey: ['file', v], queryFn: () => api(`/files/${v}`), enabled: !!v });
  return (
    <Label text={f.label} htmlFor={f.key}>
      {v ? <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{data?.name ?? '…'}</span><Button size="sm" onClick={() => set(undefined)}>Change</Button></div>
        : <><DropZone group={`opt-${f.key}`} accept={f.accept} multiple={false} title="Add an image" onFile={(x) => set(x.id)} /><Button size="sm" className="mt-2" onClick={() => setOpen(true)}>From My Files</Button><Picker open={open} onClose={() => setOpen(false)} accept={f.accept} multiple={false} onPick={([x]) => { set(x.id); setOpen(false); }} /></>}
    </Label>
  );
}

type Box = { x: number; y: number; w: number; h: number };
function CropField({ f, v, set, files }: { f: Field; v?: Box; set: (v?: Box) => void; files: FileT[] }) {
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState('');
  const [err, setErr] = useState('');
  const first = files[0];
  useEffect(() => {
    if (!open || !first) return;
    setSrc(''); setErr('');
    let stop = false;
    (async () => {
      try {
        if (first.kind === 'video') {
          for (let i = 0; i < 80; i++) {
            const r = await fetch(`/api/files/${first.id}/preview/thumb`);
            if (r.status === 200) return stop || setSrc(`/api/files/${first.id}/preview/thumb`);
            if (r.status !== 202) throw new Error('No preview is available for this video.');
            await sleep(400);
          }
        } else {
          const j = await runTool('image.preview', [first.id], {});
          if (!stop) setSrc(j.result.before);
        }
      } catch (e) { if (!stop) setErr((e as Error).message); }
    })();
    return () => { stop = true; };
  }, [open, first]);
  return (
    <Label text={f.label} htmlFor="crop">
      <div className="flex items-center gap-2">
        <Button size="sm" icon={Crop} disabled={!first} onClick={() => setOpen(true)}>{v ? `${Math.round(v.w * 100)}% × ${Math.round(v.h * 100)}% of picture` : 'Choose area'}</Button>
        {v && <Button size="sm" look="ghost" onClick={() => set(undefined)}>Reset</Button>}
      </div>
      <p className="text-[13px] text-soft mt-1.5">{first ? (files.length > 1 ? 'The same area is cut from every file.' : '') : 'Add a file first.'}</p>
      <Dialog open={open} onClose={() => setOpen(false)} title="Choose the area to keep" wide footer={<Button look="primary" icon={Check} onClick={() => setOpen(false)}>Use this area</Button>}>
        {err ? <p className="text-bad">{err}</p> : src ? <CropBox src={src} v={v ?? { x: 0, y: 0, w: 1, h: 1 }} set={set} /> : <p role="status" className="text-soft text-center py-16">Loading the picture…</p>}
      </Dialog>
    </Label>
  );
}
const RATIOS: [string, number][] = [['Free', 0], ['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16]];
export function CropBox({ src, v, set }: { src: string; v: Box; set: (b: Box) => void }) {
  const img = useRef<HTMLImageElement>(null);
  const [ratio, setRatio] = useState(0);
  const drag = (mode: string) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const r = img.current!.getBoundingClientRect(), s = { ...v }, x0 = e.clientX, y0 = e.clientY;
    const k = ratio ? ratio / (r.width / r.height) : 0; // wanted w/h in fractions
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height;
      if (mode === 'move') return set({ ...s, x: Math.min(1 - s.w, Math.max(0, s.x + dx)), y: Math.min(1 - s.h, Math.max(0, s.y + dy)) });
      let x1 = s.x, y1 = s.y, x2 = s.x + s.w, y2 = s.y + s.h;
      if (mode.includes('w')) x1 = Math.min(x2 - 0.03, Math.max(0, x1 + dx));
      if (mode.includes('e')) x2 = Math.max(x1 + 0.03, Math.min(1, x2 + dx));
      if (mode.includes('n')) y1 = Math.min(y2 - 0.03, Math.max(0, y1 + dy));
      if (mode.includes('s')) y2 = Math.max(y1 + 0.03, Math.min(1, y2 + dy));
      if (k) {
        let w = x2 - x1, h = w / k;
        const room = mode.includes('n') ? y2 : 1 - y1;
        if (h > room) { h = room; w = h * k; }
        if (mode.includes('w')) x1 = x2 - w; else x2 = x1 + w;
        if (mode.includes('n')) y1 = y2 - h; else y2 = y1 + h;
      }
      set({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  const pick = (q: number) => {
    setRatio(q);
    if (!q) return;
    const i = img.current!, k = q / (i.clientWidth / i.clientHeight);
    const w = Math.min(1, k), h = w / k;
    set({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };
  return (
    <div className="grid gap-3 justify-items-center">
      <div className="flex flex-wrap justify-center gap-2">{RATIOS.map(([l, q]) => <Button key={l} size="sm" aria-pressed={ratio === q} look={ratio === q ? 'primary' : 'plain'} onClick={() => pick(q)}>{l}</Button>)}</div>
      <div className="relative touch-none select-none">
        <img ref={img} src={src} alt="Picture being cropped" className="max-h-[58dvh] max-w-full block" draggable={false} />
        <div className="pointer-events-none absolute inset-0 overflow-hidden"><div className="absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]" style={{ left: `${v.x * 100}%`, top: `${v.y * 100}%`, width: `${v.w * 100}%`, height: `${v.h * 100}%` }} /></div>
        <div onPointerDown={drag('move')} className="absolute cursor-move border-2 border-white" style={{ left: `${v.x * 100}%`, top: `${v.y * 100}%`, width: `${v.w * 100}%`, height: `${v.h * 100}%` }}>
          {['nw', 'ne', 'sw', 'se'].map((c) => <span key={c} onPointerDown={drag(c)} className={clsx('absolute size-8 grid place-items-center', c.includes('n') ? '-top-4' : '-bottom-4', c.includes('w') ? '-left-4' : '-right-4', c === 'nw' || c === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize')}><i className="size-4 rounded-full bg-blue border-2 border-white" /></span>)}
        </div>
      </div>
    </div>
  );
}
