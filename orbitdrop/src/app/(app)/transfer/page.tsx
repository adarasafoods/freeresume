'use client';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Send } from '@/components/device/send';
import { DropZone, Thumb } from '@/components/files';
import { LinkButtons, Qr } from '@/components/share';
import { Button, Dialog, Empty, Head, Label, Menu, Note } from '@/components/ui';
import { api, date, DEVICE, until, type FileT } from '@/lib/api';
import { oops, toast, useSystem, useTray } from '@/lib/state';
import { bytes } from '@/shared/formats';

type Share = { id: string; title: string; message: string; visibility: string; hasPassword: boolean; expires: number | null; maxDownloads: number | null; downloads: number; views: number; created: number; state: string; url: string; files: FileT[] };
const EXP: [number, string][] = [[1, '1 hour'], [24, '1 day'], [72, '3 days'], [168, '1 week'], [720, '30 days'], [0, 'Never']];
const blank = { title: '', message: '', visibility: 'public', password: '', expiresHours: 168, maxDownloads: '' };

export default function Page() {
  return DEVICE ? <Send /> : <Links />;
}
function Links() {
  const qc = useQueryClient(), sys = useSystem();
  const [files, setFiles] = useState<FileT[]>([]), [o, setO] = useState(blank), [busy, setBusy] = useState(false), [made, setMade] = useState<Share | null>(null), [edit, setEdit] = useState<Share | null>(null);
  const { data } = useQuery<Share[]>({ queryKey: ['shares'], queryFn: () => api('/shares'), refetchInterval: 15_000 });
  const add = (l: FileT[]) => setFiles((x) => [...x, ...l.filter((f) => !x.some((y) => y.id === f.id))]);
  useEffect(() => { const t = useTray.getState().files; if (t.length) { add(t); useTray.setState({ files: [] }); } }, []);
  const again = () => qc.invalidateQueries({ queryKey: ['shares'] });
  const make = async () => {
    setBusy(true);
    try { const s = await api<Share>('/shares', 'POST', { ...o, maxDownloads: Number(o.maxDownloads) || 0, fileIds: files.map((f) => f.id) }); setMade(s); setFiles([]); setO(blank); void again(); } catch (e) { oops(e); }
    setBusy(false);
  };
  const act = (p: string, m = 'POST', b?: unknown, say?: string) => api(p, m, b).then(() => { if (say) toast(say, 'good'); void again(); }).catch(oops);
  const local = sys && /\/\/(localhost|127\.)/.test(sys.appUrl);
  return (
    <>
      <Head title="Transfer" text="Upload files of any type and send them with a link. Broken uploads carry on where they stopped." />
      {local && <div className="mb-4"><Note>Links start with {sys.appUrl}, which only opens on this computer. To reach them from a phone or send them to others, set APP_URL to an address they can open.</Note></div>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 gap-4">
          <DropZone big group="transfer" onFile={(f) => add([f])} onLibrary={add} hint={sys ? `Any type, up to ${bytes(sys.maxFileMb * 1048576)} each.` : undefined} />
          {files.length > 0 && <ul className="card divide-y divide-line px-4">{files.map((f) => <li key={f.id} className="flex items-center gap-3 py-2.5"><Thumb file={f} className="size-10" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-sm text-soft">{bytes(f.size)}</span><Button size="sm" look="ghost" icon={X} aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} /></li>)}</ul>}
        </div>
        <section className="card grid gap-4 p-5" aria-label="Link settings">
          <h2 className="text-lg">Link settings</h2>
          <Label text="Title"><input className="field" value={o.title} maxLength={120} placeholder={files[0]?.name ?? 'Shown to the recipient'} onChange={(e) => setO({ ...o, title: e.target.value })} /></Label>
          <Label text="Message"><textarea className="field min-h-18!" value={o.message} onChange={(e) => setO({ ...o, message: e.target.value })} /></Label>
          <div className="grid grid-cols-2 gap-3"><Label text="Expires"><select className="field" value={o.expiresHours} onChange={(e) => setO({ ...o, expiresHours: Number(e.target.value) })}>{EXP.map(([h, l]) => <option key={h} value={h}>{h ? `In ${l}` : l}</option>)}</select></Label><Label text="Download limit"><input className="field" type="number" min={1} placeholder="No limit" value={o.maxDownloads} onChange={(e) => setO({ ...o, maxDownloads: e.target.value })} /></Label></div>
          <Label text="Password"><input className="field" type="password" autoComplete="new-password" placeholder="Optional" value={o.password} onChange={(e) => setO({ ...o, password: e.target.value })} /></Label>
          <Label text="Who can open it"><select className="field" value={o.visibility} onChange={(e) => setO({ ...o, visibility: e.target.value })}><option value="public">Anyone with the link</option><option value="private">Only me, when signed in</option></select></Label>
          <Button look="primary" size="lg" busy={busy} disabled={!files.length} onClick={make}>Create link</Button>
        </section>
      </div>
      <h2 className="mt-9 mb-3 text-lg">Transfer history</h2>
      {data?.length ? <ul className="card divide-y divide-line">{data.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1 basis-60"><p className="truncate font-medium">{s.title}</p><p className="text-[13px] text-soft"><span className={clsx('font-medium', s.state === 'active' ? 'text-good' : 'text-soft')}>{{ active: 'Active', expired: 'Expired', revoked: 'Turned off', 'used up': 'Limit reached' }[s.state]}</span>, {s.files.length} {s.files.length === 1 ? 'file' : 'files'}, {s.downloads}{s.maxDownloads ? ` of ${s.maxDownloads}` : ''} downloads, {s.views} views{s.hasPassword ? ', password' : ''}{s.visibility === 'private' ? ', private' : ''}{s.state === 'active' ? (s.expires ? `, expires ${until(s.expires)}` : ', never expires') : `, made ${date(s.created, false)}`}</p></div>
          {s.state === 'active' && <LinkButtons size="sm" url={s.url} title={s.title} />}
          <Menu trigger={<Button size="sm" look="ghost" icon={MoreHorizontal} aria-label={`More for ${s.title}`} />} items={[s.state !== 'revoked' && { label: 'Change expiry, limit or password', run: () => setEdit(s) }, s.state === 'active' && { label: 'Turn off link', run: () => void act(`/shares/${s.id}/revoke`, 'POST', undefined, 'Link turned off') }, { label: 'Remove from history', danger: true, run: () => void act(`/shares/${s.id}`, 'DELETE', undefined, 'Removed. The link no longer works.') }]} />
        </li>))}</ul> : <Empty title="No links yet" text="Links you create are listed here with their downloads." />}
      <Dialog open={!!made} onClose={() => setMade(null)} title="Link ready">{made && <div className="grid gap-4"><Qr text={made.url} /><p className="rounded-xl bg-raised p-3 text-center text-sm break-all" data-testid="share-url">{made.url}</p><div className="flex flex-wrap justify-center gap-2"><LinkButtons url={made.url} title={made.title} /></div></div>}</Dialog>
      {edit && <EditShare s={edit} onClose={() => setEdit(null)} onSave={(b) => { void act(`/shares/${edit.id}`, 'PATCH', b, 'Link updated'); setEdit(null); }} />}
    </>
  );
}
function EditShare({ s, onClose, onSave }: { s: Share; onClose: () => void; onSave: (b: object) => void }) {
  const [e, setE] = useState(''), [m, setM] = useState(String(s.maxDownloads ?? '')), [p, setP] = useState(''), [clear, setClear] = useState(false);
  return <Dialog open onClose={onClose} title="Change link" footer={<Button look="primary" onClick={() => onSave({ ...(e !== '' ? { expiresHours: Number(e) } : {}), maxDownloads: Number(m) || 0, ...(p || clear ? { password: p } : {}) })}>Save</Button>}><div className="grid gap-4">
    <Label text="Expires"><select className="field" value={e} onChange={(x) => setE(x.target.value)}><option value="">Leave as it is</option>{EXP.map(([h, l]) => <option key={h} value={h}>{h ? `${l} from now` : l}</option>)}</select></Label>
    <Label text="Download limit" help={`${s.downloads} used so far.`}><input className="field" type="number" min={1} placeholder="No limit" value={m} onChange={(x) => setM(x.target.value)} /></Label>
    <Label text={s.hasPassword ? 'New password' : 'Add a password'}><input className="field" type="password" autoComplete="new-password" value={p} onChange={(x) => setP(x.target.value)} /></Label>
    {s.hasPassword && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5" checked={clear} onChange={(x) => setClear(x.target.checked)} />Remove the password</label>}
  </div></Dialog>;
}
