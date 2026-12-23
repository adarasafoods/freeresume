'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { DropZone, Thumb } from '@/components/files';
import { ToolIcon } from '@/components/icons';
import { Head } from '@/components/ui';
import { byCat, toolHref, ToolWorkspace } from '@/components/workspace';
import { api, type FileT } from '@/lib/api';
import { IMAGE, OFFICE } from '@/shared/formats';
import { TOOL } from '@/shared/tools';
import { useOpenPdf } from '@/components/pdf/open';

export default function Page() {
  const p = useSearchParams();
  return p.get('tool') ? <ToolWorkspace title="PDF Studio" tools={byCat('pdf')} extra={<Link href="/pdf" className="inline-flex min-h-11 items-center px-3 text-link">Open the editor</Link>} /> : <Home />;
}
function Home() {
  const router = useRouter();
  const [open, busy] = useOpenPdf((id) => router.push(`/pdf/edit?file=${id}`));
  const { data } = useQuery<{ files: FileT[] }>({ queryKey: ['files', 'pdfs'], queryFn: () => api('/files?view=all&kind=pdf&limit=12') });
  return (
    <>
      <Head title="PDF Studio" text="Open a PDF to read, edit, mark up or rearrange it. The original file is never changed." />
      <DropZone big group="pdf-open" multiple={false} accept={['pdf', ...IMAGE, ...OFFICE]} title={busy || 'Open a PDF'} hint="Pictures and Office documents are turned into a PDF first." onFile={open} onLibrary={([f]) => open(f)} />
      {!!data?.files.length && <section className="mt-7"><h2 className="mb-3 text-lg">Your PDFs</h2><ul className="grid grid-cols-3 gap-4 sm:grid-cols-4 lg:grid-cols-6">{data.files.map((f) => <li key={f.id} className="min-w-0"><Link href={`/pdf/edit?file=${f.id}`}><Thumb file={f} className="aspect-[3/4] w-full" /><span className="mt-1.5 block truncate text-sm">{f.name}</span></Link></li>)}</ul></section>}
      <section className="mt-8"><h2 className="mb-3 text-lg">PDF tools</h2>
        <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">{[...byCat('pdf'), TOOL['ocr.run'], TOOL['doc.convert']].map((t) => <li key={t.id}><Link href={toolHref(t, t.id === 'doc.convert' ? '&format=docx' : '')} className="flex h-full items-start gap-3 border-t border-line py-3.5 hover:text-link"><ToolIcon name={t.icon} className="mt-0.5 size-5 shrink-0 text-link" /><span><strong className="font-medium">{t.id === 'doc.convert' ? 'PDF to Word' : t.name}</strong><span className="block text-sm text-soft">{t.id === 'doc.convert' ? 'Editable DOCX. Complex layouts may shift.' : t.desc}</span></span></Link></li>)}</ul>
      </section>
    </>
  );
}
