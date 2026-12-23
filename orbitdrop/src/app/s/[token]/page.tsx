'use client';
import { Download, Lock } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { KindIcon } from '@/components/icons';
import { Logo } from '@/components/logo';
import { Button, Label, Note } from '@/components/ui';
import { api, ApiError, until } from '@/lib/api';
import { bytes } from '@/shared/formats';

type S = { title: string; message: string; expires: number | null; left: number | null; files: { id: string; name: string; size: number; kind: string; thumb: string | null }[] };
/** What someone sees when they open a share link. */
export default function Page() {
  const { token } = useParams<{ token: string }>();
  const [s, setS] = useState<S | null>(null), [err, setErr] = useState<ApiError | null>(null), [pass, setPass] = useState(''), [pw, setPw] = useState(''), [bad, setBad] = useState('');
  const load = useCallback((p = '') => api<S>(`/share/${token}`, 'GET', undefined, p ? { 'x-share-pass': p } : {}).then((x) => { setS(x); setErr(null); }).catch(setErr), [token]);
  useEffect(() => { void load(); }, [load]);
  const get = async (fileId?: string) => {
    setBad('');
    try { const { url } = await api(`/share/${token}/download`, 'POST', { fileId }, pass ? { 'x-share-pass': pass } : {}); const a = document.createElement('a'); a.href = url; a.download = ''; a.click(); setTimeout(() => void load(pass), 2500); } catch (e) { setBad((e as Error).message); }
  };
  const unlock = async (e: React.FormEvent) => { e.preventDefault(); setBad(''); try { const r = await api(`/share/${token}/unlock`, 'POST', { password: pw }); setPass(r.pass); await load(r.pass); } catch (x) { setBad((x as Error).message); } };
  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center gap-4 p-4">
      <div className="card p-6 sm:p-8">
        <Logo className="size-11" />
        {err?.code === 'password' ? (
          <form onSubmit={unlock} className="mt-4 grid gap-4"><h1 className="flex items-center gap-2 text-2xl"><Lock className="size-6" aria-hidden />Password needed</h1><Label text="Password"><input className="field" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></Label><Button type="submit" look="primary" size="lg">Open</Button></form>
        ) : err ? (
          <><h1 className="mt-4 text-2xl">{err.message}</h1><p className="mt-2 text-soft">{err.code === 'signin' ? <a className="text-link underline" href={`/login?next=/s/${token}`}>Sign in</a> : 'Ask the person who sent it for a new link.'}</p></>
        ) : s ? (
          <>
            <h1 className="mt-4 text-2xl break-words">{s.title}</h1>
            {s.message && <p className="mt-2 break-words whitespace-pre-wrap">{s.message}</p>}
            <p className="mt-2 text-sm text-soft">{s.files.length} {s.files.length === 1 ? 'file' : 'files'}, {bytes(s.files.reduce((n, f) => n + f.size, 0))}{s.expires ? `. Link expires ${until(s.expires)}` : ''}{s.left !== null ? `. ${s.left} ${s.left === 1 ? 'download' : 'downloads'} left` : ''}</p>
            <ul className="mt-4 divide-y divide-line">{s.files.map((f) => <li key={f.id} className="flex items-center gap-3 py-2.5"><span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-raised">{f.thumb ? <img src={f.thumb} alt="" className="size-full object-cover" /> : <KindIcon kind={f.kind} className="size-5 text-soft" />}</span><span className="min-w-0 flex-1"><span className="block break-words">{f.name}</span><span className="text-[13px] text-soft">{bytes(f.size)}</span></span><Button icon={Download} aria-label={`Download ${f.name}`} onClick={() => get(f.id)} /></li>)}</ul>
            {s.files.length > 1 ? <Button look="primary" size="lg" className="mt-4 w-full" icon={Download} onClick={() => get()}>Download all as ZIP</Button> : s.files[0] && <Button look="primary" size="lg" className="mt-4 w-full" icon={Download} onClick={() => get(s.files[0].id)}>Download</Button>}
          </>
        ) : <p className="mt-4 text-soft" role="status">Opening the link…</p>}
        {bad && <div className="mt-4" role="alert"><Note tone="bad">{bad}</Note></div>}
      </div>
    </main>
  );
}
