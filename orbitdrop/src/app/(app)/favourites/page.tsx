'use client';
import clsx from 'clsx';
import { Star } from 'lucide-react';
import Link from 'next/link';
import { ToolIcon } from '@/components/icons';
import { Library } from '@/components/library';
import { Head } from '@/components/ui';
import { toolHref } from '@/components/workspace';
import { useSaveSettings, useSettings } from '@/lib/state';
import { visibleTools } from '@/shared/tools';
export default function Page() {
  const s = useSettings(), save = useSaveSettings(), fav = s?.favTools ?? [];
  return (
    <>
      <Head title="Favourites" />
      <h2 className="mb-3 text-lg">Files</h2><Library fixed="favourites" />
      <h2 className="mt-8 mb-3 text-lg">Tools</h2>
      <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">{[...visibleTools].sort((a, b) => Number(fav.includes(b.id)) - Number(fav.includes(a.id))).map((t) => { const on = fav.includes(t.id); return <li key={t.id} className="flex items-center border-t border-line"><Link href={toolHref(t)} className="flex min-h-13 min-w-0 flex-1 items-center gap-3 hover:text-link"><ToolIcon name={t.icon} className="size-4.5 shrink-0 text-link" /><span className="truncate">{t.name}</span></Link><button aria-label={`${on ? 'Remove' : 'Add'} ${t.name} ${on ? 'from' : 'to'} favourites`} aria-pressed={on} onClick={() => save({ favTools: on ? fav.filter((x) => x !== t.id) : [...fav, t.id] })} className="grid size-11 place-items-center"><Star className={clsx('size-5', on ? 'fill-current text-warn' : 'text-soft')} /></button></li>; })}</ul>
    </>
  );
}
