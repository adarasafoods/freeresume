'use client';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Empty, btn } from '@/components/ui';
import { api, type FileT } from '@/lib/api';

const PdfEditor = dynamic(() => import('@/components/pdf/editor').then((m) => m.PdfEditor), { ssr: false });
export default function Page() {
  const p = useSearchParams(), id = p.get('file');
  const { data, error } = useQuery<FileT>({ queryKey: ['file', id], queryFn: () => api(`/files/${id}`), enabled: !!id, staleTime: Infinity });
  if (!id || error || (data && data.ext !== 'pdf')) return <Empty title="That PDF is not here" text={error ? (error as Error).message : 'Choose one in PDF Studio.'}><Link href="/pdf" className={btn('primary')}>PDF Studio</Link></Empty>;
  return data ? <PdfEditor key={data.id} file={data} signMode={p.get('mode') === 'sign'} /> : <p className="text-soft">Opening…</p>;
}
