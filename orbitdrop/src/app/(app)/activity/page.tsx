'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Repeat, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PreviewDialog } from '@/components/files';
import { ToolIcon } from '@/components/icons';
import { BatchPanel, toolHref, useBatch } from '@/components/workspace';
import { Button, Confirm, Empty, Head } from '@/components/ui';
import { api, date, over, type BatchT, type FileT, type OutT } from '@/lib/api';
import { hand, oops } from '@/lib/state';
import { TOOL } from '@/shared/tools';

export default function Page() {
  const qc = useQueryClient(), router = useRouter(), [q, setQ] = useState(''), [n, setN] = useState(30), [open, setOpen] = useState<string | null>(null), [show, setShow] = useState<OutT | null>(null);
  const { data } = useQuery<{ items: BatchT[]; more: boolean }>({ queryKey: ['history', q, n], queryFn: () => api(`/jobs?limit=${n}&q=${encodeURIComponent(q)}`), refetchInterval: (x) => (x.state.data?.items.some((b) => b.jobs.some((j) => !over(j.status))) ? 1500 : 15_000), placeholderData: (o) => o });
  const again = () => qc.invalidateQueries({ queryKey: ['history'] });
  // Runs the same tool on the same files; the tool page can then restore the last settings used.
  const repeat = async (b: BatchT) => { const l = await Promise.all([...new Set(b.jobs.flatMap((j) => j.inputs))].map((i) => api<FileT>(`/files/${i}`).catch(() => null))); hand(l.filter((f): f is FileT => !!f)); router.push(toolHref(TOOL[b.tool])); };
  return (
    <>
      <Head title="Recent Activity" text="Every conversion and edit, with its results."><input className="field w-56!" type="search" placeholder="Search" aria-label="Search activity" value={q} onChange={(e) => setQ(e.target.value)} />{!!data?.items.length && <Confirm title="Clear finished activity?" body="Your files stay in My Files." action="Clear" onYes={() => api('/jobs', 'DELETE').then(again).catch(oops)} trigger={<Button>Clear</Button>} />}</Head>
      {data?.items.length ? <ul className="card divide-y divide-line">{data.items.map((b) => { const c = (s: string) => b.jobs.filter((j) => j.status === s).length, live = b.jobs.filter((j) => !over(j.status)).length, t = TOOL[b.tool]; return (
        <li key={b.id}><div className="flex items-center gap-2 pr-2"><button aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"><ToolIcon name={t?.icon} className="size-5 shrink-0 text-link" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.label}{b.jobs[0]?.name && `: ${b.jobs[0].name}`}{b.jobs.length > 1 && ` and ${b.jobs.length - 1} more`}</span><span className="text-[13px] text-soft">{date(b.created)}, {live ? `${live} in progress` : c('failed') ? `${c('completed')} done, ${c('failed')} failed` : c('cancelled') === b.jobs.length ? 'cancelled' : 'completed'}{b.privacy ? ', private' : ''}</span></span><ChevronDown className={`size-4.5 shrink-0 text-soft transition-transform ${open === b.id ? 'rotate-180' : ''}`} aria-hidden /></button>
          {t && !t.internal && t.mode !== 'none' && <Button size="sm" look="ghost" icon={Repeat} aria-label={`Do ${b.label} again`} onClick={() => repeat(b).catch(oops)} />}<Button size="sm" look="ghost" icon={Trash2} aria-label={`Remove ${b.label} from history`} onClick={() => api(`/jobs/${b.id}`, 'DELETE').then(again).catch(oops)} /></div>
          {open === b.id && <div className="p-3 pt-0"><Open id={b.id} onShow={setShow} /></div>}</li>); })}</ul> : <Empty title={q ? 'Nothing matches' : 'Nothing here yet'} />}
      {data?.more && n < 100 && <div className="mt-4 text-center"><Button onClick={() => setN(100)}>Show more</Button></div>}
      <PreviewDialog file={show} onClose={() => setShow(null)} />
    </>
  );
}
function Open({ id, onShow }: { id: string; onShow: (f: OutT) => void }) {
  const b = useBatch(id);
  return b ? <BatchPanel compact batch={b} onShow={onShow} /> : null;
}
