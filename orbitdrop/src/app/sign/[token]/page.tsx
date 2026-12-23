'use client';
import clsx from 'clsx';
import { Check, Download } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { PageCanvas } from '@/components/pdf/core';
import { SignatureMaker } from '@/components/signature';
import { FIELD, usePages } from '@/components/sign-request';
import { Button, Dialog, Label, Note } from '@/components/ui';
import { api, ApiError, date } from '@/lib/api';

type F = { id: string; type: string; page: number; x: number; y: number; w: number; h: number; label: string; required: boolean; value: string | null; mine: boolean };
type S = { title: string; message: string; from: string; sealed: boolean; name: string; company: string; signed: number | null; status: string; final: { name: string; url: string } | null; fields: F[] };
/** The page a signer opens from their personal link. */
export default function Page() {
  const { token } = useParams<{ token: string }>();
  const [s, setS] = useState<S | null>(null), [err, setErr] = useState<ApiError | null>(null), [v, setV] = useState<Record<string, string>>({}), [pad, setPad] = useState<F | null>(null), [ok, setOk] = useState(false), [bad, setBad] = useState(''), [busy, setBusy] = useState(false), [no, setNo] = useState<string | null>(null);
  const load = useCallback(() => api<S>(`/signing/${token}`).then((x) => {
    setS(x);
    setV((o) => ({ ...Object.fromEntries(x.fields.filter((f) => f.mine && !f.value).map((f) => [f.id, f.type === 'date' ? new Date().toLocaleDateString() : f.type === 'name' ? x.name : f.type === 'company' ? x.company : ''])), ...o }));
  }).catch(setErr), [token]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!s?.signed || s.status === 'completed' || s.status === 'cancelled') return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [s, load]);
  const { pdf, sizes, err: perr, scale, box } = usePages(s && !s.signed ? `/api/signing/${token}/document` : null);
  if (err) return <Wrap><h1 className="mt-4 text-2xl">{err.message}</h1>{err.code !== 'wait' && <p className="mt-2 text-soft">Contact the person who sent you this link.</p>}</Wrap>;
  if (!s) return <Wrap><p role="status" className="mt-4 text-soft">Opening the document…</p></Wrap>;
  if (s.signed) return <Wrap><h1 className="mt-4 flex items-center gap-2 text-2xl"><Check className="size-7 text-good" aria-hidden />You have signed</h1><p className="mt-2">“{s.title}”, signed {date(s.signed)}.</p>{s.final ? <a href={s.final.url} download className="mt-5 inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-blue px-6 font-medium text-white"><Download className="size-5" aria-hidden />Download signed PDF</a> : <p className="mt-2 text-soft">The finished document appears here once everyone has signed. You can come back with the same link.</p>}</Wrap>;
  const mine = s.fields.filter((f) => f.mine), left = mine.filter((f) => f.required && (!v[f.id] || (f.type === 'checkbox' && v[f.id] !== 'true')));
  const next = () => { const f = left[0]; if (!f) return; document.getElementById(`f-${f.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (f.type === 'signature' || f.type === 'initials') setPad(f); else document.getElementById(`f-${f.id}`)?.focus(); };
  const send = async () => { setBusy(true); setBad(''); try { await api(`/signing/${token}`, 'POST', { consent: ok, values: Object.fromEntries(Object.entries(v).filter(([, x]) => x)) }); await load(); scrollTo(0, 0); } catch (e) { setBad((e as Error).message); } setBusy(false); };
  return (
    <div className="min-h-dvh pb-60">
      <header className="border-b border-line bg-surface px-4 py-4"><div className="mx-auto flex max-w-4xl items-start gap-3"><Logo className="size-10 shrink-0" /><div className="min-w-0"><h1 className="text-xl break-words">{s.title}</h1><p className="text-soft">{s.from} asks {s.name} to sign.</p>{s.message && <p className="mt-2 break-words whitespace-pre-wrap">{s.message}</p>}</div></div></header>
      <main className="mx-auto max-w-4xl p-3"><div ref={box} className="grid justify-items-center gap-4">
        {perr ? <Note tone="bad">{perr}</Note> : !pdf && <p className="py-10 text-soft">Opening the document…</p>}
        {pdf && sizes.map((z, i) => <PageCanvas key={i} pdf={pdf} page={i} width={z.w} height={z.h} scale={scale}>{s.fields.filter((f) => f.page === i).map((f) => {
          const st = { left: f.x * scale, top: f.y * scale, width: f.w * scale, height: f.h * scale }, val = f.mine ? v[f.id] : f.value, name = f.label || FIELD[f.type][0];
          const look = clsx('absolute border-2 text-[#111827]', !f.mine ? 'border-transparent' : val && val !== 'false' ? 'border-[#0b7a4b] bg-[#0b7a4b]/8' : f.required ? 'border-[#2f6bf2] bg-[#2f6bf2]/15' : 'border-dashed border-[#5a6275] bg-[#5a6275]/8');
          if (f.type === 'signature' || f.type === 'initials') return <button key={f.id} id={`f-${f.id}`} disabled={!f.mine} style={st} className={clsx(look, 'grid place-items-center text-xs font-semibold')} aria-label={val ? `Change ${name}` : `Add ${name}`} onClick={() => setPad(f)}>{val ? <img src={val} alt="" className="size-full object-contain" /> : name}</button>;
          if (f.type === 'checkbox') return <button key={f.id} id={`f-${f.id}`} role="checkbox" aria-checked={val === 'true'} aria-label={name} disabled={!f.mine} style={st} className={clsx(look, 'grid place-items-center after:absolute after:-inset-3')} onClick={() => setV({ ...v, [f.id]: val === 'true' ? '' : 'true' })}>{val === 'true' && <Check className="size-full" />}</button>;
          return <input key={f.id} id={`f-${f.id}`} aria-label={name} placeholder={name} disabled={!f.mine} maxLength={500} style={{ ...st, fontSize: Math.min(f.h * 0.6, 12) * scale }} className={clsx(look, 'exact px-1 leading-none')} value={val ?? ''} onChange={(e) => setV({ ...v, [f.id]: e.target.value })} />;
        })}</PageCanvas>)}
      </div></main>
      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3 pb-safe"><div className="mx-auto grid max-w-4xl gap-3">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#2f6bf2]" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>I agree to sign this document electronically and that my signature here means the same as signing on paper. {s.sealed ? 'The finished PDF is sealed with the sender’s certificate.' : 'This is an ordinary electronic signature, not a certificate-backed one.'}</span></label>
        {bad && <p role="alert" className="text-sm text-bad">{bad}</p>}
        <div className="flex gap-2"><Button size="lg" onClick={() => setNo('')}>Decline</Button>{left.length ? <Button look="primary" size="lg" className="flex-1" onClick={next}>Next field ({left.length} left)</Button> : <Button look="primary" size="lg" className="flex-1" busy={busy} disabled={!ok} onClick={send}>Finish signing</Button>}</div>
      </div></footer>
      <Dialog open={!!pad} onClose={() => setPad(null)} title={pad?.label || (pad?.type === 'initials' ? 'Your initials' : 'Your signature')}>{pad && <SignatureMaker kind={pad.type as 'signature'} name={s.name} saveToo={false} onDone={(png) => { setV((o) => ({ ...o, ...Object.fromEntries(mine.filter((f) => f.id === pad.id || (f.type === pad.type && !o[f.id])).map((f) => [f.id, png])) })); setPad(null); }} />}</Dialog>
      <Dialog open={no !== null} onClose={() => setNo(null)} title="Decline to sign?" footer={<Button look="danger" onClick={() => api(`/signing/${token}/decline`, 'POST', { reason: no ?? '' }).then(() => { setNo(null); setErr(new ApiError('You have declined to sign.', 0)); }).catch((e) => { setNo(null); setBad(e.message); })}>Decline</Button>}><Label text="Reason" help="The sender sees this. The request ends for everyone."><textarea className="field" value={no ?? ''} maxLength={500} onChange={(e) => setNo(e.target.value)} /></Label></Dialog>
    </div>
  );
}
const Wrap = ({ children }: { children: React.ReactNode }) => <main className="grid min-h-dvh place-items-center p-4"><div className="card w-full max-w-md p-6 sm:p-8"><Logo className="size-11" />{children}</div></main>;
