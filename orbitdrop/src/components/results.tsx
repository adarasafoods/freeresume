'use client';
import clsx from 'clsx';
import { Copy, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { bytes } from '@/shared/formats';
import type { JobT } from '@/lib/api';
import { toast } from '@/lib/state';
import { Bar, Button, Note } from './ui';

const Rows = ({ rows, mono }: { rows: [string, string | number][]; mono?: boolean }) => (
  <dl className="divide-y divide-line">
    {rows.map(([k, v], i) => (
      <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-0.5 py-2">
        <dt className="text-soft text-sm w-40 shrink-0">{k}</dt>
        <dd className={clsx('min-w-0 flex-1 break-all', mono && 'font-mono text-[13px]')}>{v}</dd>
        {mono && <Button size="sm" look="ghost" icon={Copy} aria-label={`Copy ${k}`} onClick={() => navigator.clipboard.writeText(String(v)).then(() => toast(`${k} copied`, 'good'))} />}
      </div>
    ))}
  </dl>
);
/** Reports: tools that answer a question instead of making a file. */
export function Report({ job }: { job: JobT }) {
  const r = job.result;
  switch (r?.type) {
    case 'savings': {
      const saved = 1 - r.after / r.before;
      return <p className="text-sm"><span className="text-soft">{bytes(r.before)}</span> → <strong>{bytes(r.after)}</strong> <span className={saved > 0 ? 'text-good' : 'text-soft'}>{saved > 0 ? `${Math.round(saved * 100)}% saved` : saved < 0 ? `${Math.round(-saved * 100)}% larger` : 'no change'}</span></p>;
    }
    case 'facts':
      return <Rows rows={r.rows} mono={r.mono} />;
    case 'metadata':
      return (
        <div className="grid gap-4">
          {r.gps && <Note tone="warn"><MapPin className="inline size-4 mr-1" aria-hidden />This file says where it was made. <Link className="text-link underline" href={`/tools?tool=image.metadata&files=${job.inputs[0]}`}>Remove the location</Link></Note>}
          <Rows rows={r.identity} />
          {Object.entries(r.groups as Record<string, [string, string][]>).map(([g, rows]) => <details key={g} className="border-t border-line"><summary className="py-2 cursor-pointer font-medium">{g} <span className="text-soft font-normal">({rows.length})</span></summary><Rows rows={rows} /></details>)}
        </div>
      );
    case 'duplicates':
      return r.sets.length ? (
        <div className="grid gap-3"><p>{r.sets.length} {r.sets.length === 1 ? 'set' : 'sets'} of identical files, using {bytes(r.wasted)} more than needed.</p>
          {r.sets.map((s: any[], i: number) => <ul key={i} className="rounded-xl border border-line px-4 py-2">{s.map((f, k) => <li key={f.id} className="flex justify-between gap-3 py-1"><span className="truncate">{f.name}</span><span className="text-soft text-sm">{k ? 'copy' : 'first'}, {bytes(f.size)}</span></li>)}</ul>)}</div>
      ) : <p>No duplicates in {r.checked} files.</p>;
    case 'compare':
      if (r.same) return <Note tone="good">These files are identical, byte for byte.</Note>;
      return (
        <div className="grid gap-3">
          <p>{r.a.name} ({bytes(r.a.size)}) and {r.b.name} ({bytes(r.b.size)}) differ.{r.textSame ? ' Their text is the same.' : r.diff ? ` ${r.added} lines added, ${r.removed} removed.` : ` The first difference is at byte ${r.firstDifference.toLocaleString()}.`}</p>
          {r.diff && !r.textSame && <pre className="max-h-96 overflow-auto rounded-xl border border-line text-[13px] py-2">{r.diff.flatMap((p: any, i: number) => p.lines.map((l: string, k: number) => <div key={`${i}.${k}`} className={clsx('px-3 whitespace-pre-wrap', p.kind === 'add' && 'bg-good/15', p.kind === 'del' && 'bg-bad/15')}>{p.kind === 'add' ? '+ ' : p.kind === 'del' ? '− ' : '  '}{l}</div>))}</pre>}
        </div>
      );
    case 'sizes':
      return (
        <div className="grid gap-4"><p>{bytes(r.total)} in total.</p>
          <ul className="grid gap-3">{r.kinds.map((k: any) => <li key={k.kind}><div className="flex justify-between text-sm mb-1"><span>{k.kind.toUpperCase()} <span className="text-soft">({k.n})</span></span><span>{bytes(k.size)}</span></div><Bar label={k.kind} value={(k.size / r.total) * 100} /></li>)}</ul>
          <Rows rows={r.largest.slice(0, 10).map((f: any) => [bytes(f.size), f.name])} /></div>
      );
    case 'entries':
      return (
        <div><p className="mb-2">{r.count.toLocaleString()} entries, {bytes(r.total)} unpacked.</p>
          {r.unsafe > 0 && <Note tone="bad">{r.unsafe} entries are links or point outside the archive. Extraction will refuse or skip them.</Note>}
          <ul className="max-h-96 overflow-auto divide-y divide-line text-sm">{r.entries.map((e: any, i: number) => <li key={i} className="flex justify-between gap-4 py-1.5"><span className="break-all">{e.path}{e.dir && '/'}{e.encrypted && ' 🔒'}</span>{!e.dir && <span className="text-soft shrink-0">{bytes(e.size)}</span>}</li>)}</ul></div>
      );
    case 'signatures':
      if (!r.signatures.length) return <Note tone="info">This PDF has no digital signatures. A drawn or typed signature is part of the page and cannot be validated.</Note>;
      return <ul className="grid gap-3">{r.signatures.map((s: any, i: number) => {
        const good = s.intact && s.valid && !s.changedAfter;
        return (
          <li key={i} className={clsx('rounded-xl border p-4', good ? 'border-good/40' : 'border-bad/50')}>
            <p className="flex items-center gap-2 font-medium">{good ? <ShieldCheck className="size-5 text-good" aria-hidden /> : <ShieldAlert className="size-5 text-bad" aria-hidden />}{good ? 'Unchanged since it was signed' : 'Changed after signing, or damaged'}</p>
            {s.error ? <p className="text-sm text-soft mt-1">{s.error}</p> : <Rows rows={[['Signer', s.signer], ['Identity', s.trusted ? 'Confirmed by a certificate you trust' : s.selfSigned ? 'Not confirmed: the certificate is self-signed' : 'Not confirmed: its issuer is not in your trusted list'], ['Issued by', s.issuer], ['Time', s.time ? `${new Date(s.time).toLocaleString()} ${s.timestamped ? '(timestamp server)' : '(signer’s own clock)'}` : 'Not stated'], ['Covers', s.wholeFile ? 'The whole file' : 'An earlier version; later additions followed']]} />}
          </li>
        );
      })}</ul>;
    case 'ocr':
      return <p className="text-sm">Confidence {r.confidence}%{r.unsure ? `, ${r.unsure} uncertain words` : ''}. <Link href={`/ocr?batch=${job.batchId}&job=${job.id}`} className="text-link underline">Check and correct the text</Link></p>;
    default:
      return null;
  }
}
