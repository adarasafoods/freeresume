'use client';
import { useQuery } from '@tanstack/react-query';
import { api, DEVICE } from '@/lib/api';
import { bytes } from '@/shared/formats';
import { Bar } from './ui';

export type Storage = { used: number; quota: number; trash: number; kinds: { kind: string; count: number; size: number }[] };
export const useStorage = () => useQuery<Storage>({ queryKey: ['storage'], queryFn: () => api('/system/storage') }).data;
const NAME: Record<string, string> = { image: 'Images', video: 'Videos', audio: 'Audio', pdf: 'PDFs', document: 'Documents', archive: 'Archives', text: 'Text', other: 'Other' };
export function StorageBar({ detail }: { detail?: boolean }) {
  const s = useStorage();
  if (!s) return <p className="text-soft">…</p>;
  return (
    <div className="grid gap-3">
      <p><strong className="text-xl font-semibold">{bytes(s.used)}</strong> <span className="text-soft">{s.quota ? `${DEVICE ? 'on this device, room for about' : 'of'} ${bytes(s.quota)}` : 'on this device'}</span></p>
      {s.quota > 0 && <Bar value={Math.min(100, (s.used / s.quota) * 100)} label="Storage used" tone={s.used / s.quota > 0.9 ? 'bad' : 'blue'} />}
      {s.kinds.length > 0 && <ul className="text-sm">{s.kinds.slice(0, detail ? 9 : 4).map((k) => <li key={k.kind} className="flex justify-between py-1"><span>{NAME[k.kind] ?? k.kind} <span className="text-soft">({k.count})</span></span><span className="text-soft">{bytes(k.size)}</span></li>)}{s.trash > 0 && <li className="flex justify-between py-1"><span>Trash</span><span className="text-soft">{bytes(s.trash)}</span></li>}</ul>}
    </div>
  );
}
