'use client';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Copy, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { DropZone, FileActions } from '@/components/files';
import type { Cert } from '@/components/options';
import { useOpenPdf } from '@/components/pdf/open';
import { Report } from '@/components/results';
import { copy } from '@/components/share';
import { SavedSignatures } from '@/components/signature';
import { RequestBuilder } from '@/components/sign-request';
import { Button, Confirm, Dialog, Empty, Head, Label, Note, Toggle } from '@/components/ui';
import { api, date, DEVICE, runTool, until, type FileT, type JobT, type OutT } from '@/lib/api';
import { oops, toast, useSystem } from '@/lib/state';
import { IMAGE, OFFICE } from '@/shared/formats';

type Person = { id: string; name: string; email: string; status: string; signed: number | null; viewed: number | null; reason: string | null; emailed: boolean; canSign: boolean; url: string };
type Env = { id: string; title: string; message: string; status: string; ordered: boolean; created: number; completed: number | null; expires: number | null; fileId: string; finalFileId: string | null; sealed: boolean; recipients: Person[]; sha256?: string; chainIntact?: boolean; events?: { at: number; actor: string; event: string; detail: string; ip: string }[] };
const TABS = [['self', 'Sign a document'], ['request', 'Request signatures'], ['tracking', 'Tracking'], ['certificates', 'Certificates'], ['saved', 'Saved signatures']].filter(([k]) => !DEVICE || !['request', 'tracking'].includes(k));
const WORD: Record<string, string> = { sent: 'Waiting for signatures', finishing: 'Finishing', completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired' };
const PERSON: Record<string, string> = { signed: 'Signed', declined: 'Declined', viewed: 'Opened', waiting: 'Not opened yet', queued: 'Waiting for their turn' };

export default function Page() {
  const router = useRouter(), p = useSearchParams(), qc = useQueryClient();
  const reqId = DEVICE ? null : p.get('request'), seal = p.get('seal');
  const tab = reqId ? 'tracking' : seal ? 'certificates' : (p.get('tab') ?? 'self');
  const [open, busy] = useOpenPdf((id) => router.push(`/pdf/edit?file=${id}&mode=sign`));
  const [ask, setAsk] = useState<FileT | null>(null);
  const [openReq, busyReq] = useOpenPdf((id) => void api<FileT>(`/files/${id}`).then(setAsk).catch(oops));
  const { data: me } = useQuery<{ name: string; email: string; company: string }>({ queryKey: ['me'], queryFn: () => api('/account') });
  const { data: env } = useQuery<{ mail: boolean; items: Env[] }>({ queryKey: ['envelopes'], queryFn: () => api('/envelopes'), refetchInterval: 10_000, enabled: !DEVICE });
  return (
    <>
      <Head title="Sign Documents" />
      <div role="tablist" aria-label="Signing" className="scroll-x -mx-4 mb-5 flex gap-1 border-b border-line px-4 sm:mx-0 sm:px-0">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => router.replace(`/sign?tab=${k}`, { scroll: false })} className={clsx('min-h-11 shrink-0 border-b-2 px-3', tab === k ? 'border-link font-medium text-link' : 'border-transparent text-soft')}>{l}</button>)}</div>
      {tab === 'self' && <><DropZone big multiple={false} group="sign-self" accept={['pdf', ...IMAGE, ...OFFICE]} title={busy || 'Choose a document to sign'} hint="Add your signature, initials, date, name or company, then save a signed copy." onFile={open} onLibrary={([f]) => open(f)} /><Kinds /></>}
      {tab === 'request' && <><DropZone big multiple={false} temporary={false} group="sign-ask" accept={['pdf', ...IMAGE, ...OFFICE]} title={busyReq || 'Choose a document for others to sign'} hint="Name the signers, place their fields, and send each person their own link." onFile={openReq} onLibrary={([f]) => openReq(f)} /><Kinds /></>}
      {tab === 'tracking' && (env?.items.length ? <ul className="card divide-y divide-line">{env.items.map((e) => <li key={e.id}><button onClick={() => router.replace(`/sign?request=${e.id}`, { scroll: false })} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left hover:bg-raised"><span className="min-w-0 flex-1 basis-60"><span className="block truncate font-medium">{e.title}</span><span className="text-[13px] text-soft">{e.recipients.map((r) => r.name).join(', ')}</span></span><span className={clsx('text-sm', e.status === 'completed' ? 'text-good' : e.status === 'declined' ? 'text-bad' : 'text-soft')}>{WORD[e.status]}{e.status === 'sent' && `: ${e.recipients.filter((r) => r.signed).length} of ${e.recipients.length}`}</span></button></li>)}</ul> : <Empty title="No signing requests" text="Requests you send are tracked here until everyone has signed." />)}
      {tab === 'certificates' && <Certificates seal={seal} />}
      {tab === 'saved' && <section className="card p-5"><SavedSignatures name={me?.name} /></section>}
      {ask && me && <RequestBuilder file={ask} me={me} onClose={() => setAsk(null)} onSent={(id) => { setAsk(null); void qc.invalidateQueries({ queryKey: ['envelopes'] }); router.replace(`/sign?request=${id}`); }} />}
      {reqId && <Detail id={reqId} onClose={() => router.replace('/sign?tab=tracking', { scroll: false })} />}
    </>
  );
}
const Kinds = () => <div className="mt-6 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2"><p><strong className="block text-[15px]">Electronic signature</strong>A drawn, typed or uploaded signature placed on the page. It shows intent, but the picture alone does not prove who signed or that nothing changed.</p><p><strong className="block text-[15px]">Certificate signature</strong>A cryptographic seal. Any later change can be detected. A self-signed certificate proves the file is unchanged, not your identity, and neither kind made here is a qualified signature under eIDAS or similar law.</p></div>;

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient(), sys = useSystem();
  const { data: e } = useQuery<Env>({ queryKey: ['envelopes', id], queryFn: () => api(`/envelopes/${id}`), refetchInterval: 5000 });
  const { data: fin } = useQuery<OutT>({ queryKey: ['file', e?.finalFileId], queryFn: () => api(`/files/${e!.finalFileId}`), enabled: !!e?.finalFileId });
  const again = () => qc.invalidateQueries({ queryKey: ['envelopes'] });
  return (
    <Dialog open onClose={onClose} title={e?.title ?? 'Signing request'} wide footer={e && <>{e.status === 'sent' && <Confirm title="Cancel this request?" body="The links stop working. Signatures already given are discarded." action="Cancel request" onYes={() => api(`/envelopes/${id}/cancel`, 'POST').then(again).catch(oops)} trigger={<Button>Cancel request</Button>} />}{e.status === 'sent' && <Button disabled={!sys?.mail} title={sys?.mail ? '' : 'Email is awaiting configuration'} onClick={() => api(`/envelopes/${id}/remind`, 'POST').then(() => toast('Reminder queued', 'good')).catch(oops)}>Send reminder</Button>}{!['sent', 'finishing'].includes(e.status) && <Confirm title="Delete this request?" body="Its audit history is deleted too. The signed PDF stays in My Files." action="Delete" onYes={() => api(`/envelopes/${id}`, 'DELETE').then(() => { onClose(); void again(); }).catch(oops)} trigger={<Button>Delete</Button>} />}{fin && <FileActions file={fin} />}</>}>
      {e && <div className="grid gap-5">
        <p><strong>{WORD[e.status]}</strong>{e.status === 'sent' && e.expires ? <span className="text-soft">, expires {until(e.expires)}</span> : ''}{e.completed ? <span className="text-soft">, {date(e.completed)}</span> : ''}</p>
        <ol className="divide-y divide-line rounded-xl border border-line px-4">{e.recipients.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-3 py-3"><div className="min-w-0 flex-1 basis-48"><p className="font-medium">{r.name}</p><p className={clsx('text-[13px]', r.status === 'signed' ? 'text-good' : r.status === 'declined' ? 'text-bad' : 'text-soft')}>{PERSON[r.status]}{r.signed ? `, ${date(r.signed)}` : ''}{r.reason ? `: ${r.reason}` : ''}{r.emailed ? ', invitation emailed' : ''}</p></div>{e.status === 'sent' && !r.signed && <Button size="sm" icon={Copy} onClick={() => copy(r.url, `Link for ${r.name}`)} data-url={r.url}>{r.canSign ? 'Copy their link' : 'Copy link (not yet active)'}</Button>}</li>)}</ol>
        <section><h3 className="mb-1 text-base">Audit history</h3><p className="mb-2 text-sm text-soft">{e.chainIntact ? 'Complete: every entry is linked to the one before it.' : 'Warning: this history has been altered.'}</p><ul className="divide-y divide-line text-sm">{e.events?.map((v, i) => <li key={i} className="py-2"><span className="text-soft">{date(v.at)}</span> {v.actor}: {v.event}{v.detail && <span className="block break-all text-soft">{v.detail}</span>}{v.ip && <span className="block text-soft">from {v.ip}</span>}</li>)}</ul></section>
      </div>}
    </Dialog>
  );
}

function Certificates({ seal }: { seal: string | null }) {
  const qc = useQueryClient(), sys = useSystem(), file = useRef<HTMLInputElement>(null);
  const { data: certs } = useQuery<Cert[]>({ queryKey: ['certs'], queryFn: () => api('/certificates') });
  const { data: target } = useQuery<FileT>({ queryKey: ['file', seal], queryFn: () => api(`/files/${seal}`), enabled: !!seal });
  const [imp, setImp] = useState<{ p12: string; name: string } | null>(null), [pass, setPass] = useState(''), [busy, setBusy] = useState(''), [made, setMade] = useState<OutT | null>(null), [check, setCheck] = useState<JobT | null>(null);
  const [o, setO] = useState({ cert: '', reason: '', location: '', visible: true });
  const again = () => qc.invalidateQueries({ queryKey: ['certs'] });
  const act = async (label: string, fn: () => Promise<unknown>) => { setBusy(label); try { await fn(); } catch (e) { oops(e); } setBusy(''); };
  const cert = o.cert || certs?.[0]?.id || '';
  const sign = (f: { id: string }) => act('sign', async () => { const j = await runTool('pdf.certsign', [f.id], { ...o, cert }, { label: 'Certificate signature' }); setMade(j.outputs[0]); });
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="card grid gap-4 p-5"><h2 className="text-lg">Seal a PDF</h2>
        {!certs?.length ? <p className="text-soft">Create or import a certificate first.</p> : <>
          <Label text="Certificate"><select className="field" value={cert} onChange={(e) => setO({ ...o, cert: e.target.value })}>{certs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Label>
          <Label text="Reason"><input className="field" placeholder="Optional" value={o.reason} onChange={(e) => setO({ ...o, reason: e.target.value })} /></Label>
          <Label row text="Show a signature box on the last page" htmlFor="vis"><Toggle id="vis" on={o.visible} set={(visible) => setO({ ...o, visible })} /></Label>
          {target ? <Button look="primary" size="lg" icon={BadgeCheck} busy={busy === 'sign'} onClick={() => sign(target)}>Seal {target.name}</Button> : <DropZone multiple={false} group="cert" accept={['pdf']} title={busy === 'sign' ? 'Signing…' : 'Choose a PDF to seal'} onFile={sign} onLibrary={([f]) => void sign(f)} />}
          {made && <Note tone="good"><span className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words">{made.name} is sealed.</span><FileActions file={made} size="sm" /></span></Note>}
          <p className="text-[13px] text-soft">{sys?.tsa ? 'Signing times come from your timestamp server.' : 'Signing times come from this server’s clock. A trusted timestamp service is awaiting configuration (ORBIT_TSA_URL).'}</p></>}
      </section>
      <div className="grid gap-6">
        <section className="card grid gap-3 p-5"><h2 className="text-lg">Your certificates</h2>
          {certs?.length ? <ul className="divide-y divide-line">{certs.map((c) => <li key={c.id} className="flex items-center gap-3 py-2"><div className="min-w-0 flex-1"><p className="font-medium">{c.name}</p><p className="text-[13px] text-soft">{c.selfSigned ? 'Self-signed' : `Issued by ${c.issuer.match(/CN=([^,]+)/)?.[1] ?? c.issuer}`}, valid until {date(c.notAfter, false)}</p></div><Confirm title="Delete this certificate?" body="PDFs already signed with it stay valid. If you have no other copy, it cannot be recovered." action="Delete" onYes={() => api(`/certificates/${c.id}`, 'DELETE').then(again).catch(oops)} trigger={<Button size="sm" look="ghost" icon={Trash2} aria-label={`Delete ${c.name}`} />} /></li>)}</ul> : <p className="text-soft">None yet. Create one here for tamper detection, or import a .p12 file from a certificate authority.</p>}
          <div className="flex flex-wrap gap-2"><Button busy={busy === 'make'} onClick={() => act('make', () => api('/certificates/generate', 'POST', {}).then(again))}>Create self-signed</Button><Button onClick={() => file.current!.click()}>Import .p12 or .pfx</Button></div>
          <input ref={file} hidden type="file" accept=".p12,.pfx" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; if (f.size > 250_000) return toast('That file is too large to be a certificate.', 'bad'); const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); setImp({ p12: btoa(s), name: f.name.replace(/\.\w+$/, '') }); setPass(''); }} />
        </section>
        <section className="card grid gap-4 p-5"><h2 className="text-lg">Check a signed PDF</h2><DropZone multiple={false} group="check" accept={['pdf']} title={busy === 'check' ? 'Checking…' : 'Choose a signed PDF'} onFile={(f) => void act('check', async () => setCheck(await runTool('pdf.validate', [f.id], {})))} onLibrary={([f]) => void act('check', async () => setCheck(await runTool('pdf.validate', [f.id], {})))} />{check && <Report job={check} />}</section>
      </div>
      <Dialog open={!!imp} onClose={() => setImp(null)} title="Import certificate" footer={<Button look="primary" onClick={() => api('/certificates/import', 'POST', { ...imp, pass }).then(() => { setImp(null); void again(); toast('Certificate imported', 'good'); }).catch(oops)}>Import</Button>}><Label text={`Password for ${imp?.name}`} help="The certificate is stored encrypted on this server."><input className="field" type="password" autoFocus autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} /></Label></Dialog>
    </div>
  );
}
