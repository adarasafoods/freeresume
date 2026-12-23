'use client';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, ChevronRight, Download, FilePen, Folder, FolderInput, FolderPlus, LayoutGrid, List, MoreHorizontal, Pencil, PenLine, RotateCcw, Send, Star, Trash2, Wand2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, date, download, downloadZip, until, type FileT } from '@/lib/api';
import { hand, oops, toast, useSettings } from '@/lib/state';
import { bytes } from '@/shared/formats';
import { accepts, visibleTools } from '@/shared/tools';
import { DropZone, PreviewDialog, Thumb } from './files';
import { Button, Confirm, Dialog, Empty, Label, Menu, type Entry } from './ui';
import { toolHref } from './workspace';
import { ToolIcon } from './icons';

type Dir = { id: string; name: string; count?: number };
type Data = { files: FileT[]; folders: Dir[]; total: number; path: Dir[] };
export function Library({ fixed }: { fixed?: 'favourites' }) {
  const p = useSearchParams(), router = useRouter(), qc = useQueryClient(), s = useSettings();
  const folder = fixed ? null : p.get('folder'), trash = !fixed && p.get('view') === 'trash';
  const [q, setQ] = useState(''), [kind, setKind] = useState(''), [sort, setSort] = useState('date:desc'), [grid, setGrid] = useState(false), [n, setN] = useState(100);
  const [on, setOn] = useState<string[]>([]), [show, setShow] = useState<FileT | null>(null), [name, setName] = useState<{ id?: string; dir?: boolean; old: string; ext?: string } | null>(null), [moving, setMoving] = useState<string[] | null>(null), [using, setUsing] = useState<FileT[] | null>(null);
  const [by, dir] = sort.split(':'), view = fixed ?? (trash ? 'trash' : 'library');
  const { data } = useQuery<Data>({ queryKey: ['files', view, folder, q, kind, sort, n], queryFn: () => api(`/files?${new URLSearchParams({ view, ...(folder ? { folder } : {}), q, kind, sort: by, dir, limit: String(n) })}`), placeholderData: (o) => o });
  useEffect(() => { setOn([]); }, [view, folder, q, kind]);
  useEffect(() => { try { setGrid(localStorage.getItem('orbit-grid') === '1'); } catch { /* ignore */ } }, []);
  const files = data?.files ?? [], picked = files.filter((f) => on.includes(f.id));
  const again = () => { void qc.invalidateQueries({ queryKey: ['files'] }); void qc.invalidateQueries({ queryKey: ['storage'] }); void qc.invalidateQueries({ queryKey: ['recent'] }); };
  const act = (path: string, body: object, say?: string, undo?: () => void) => api(path, 'POST', body).then(() => { again(); setOn([]); if (say) toast(say, 'good', undo && { label: 'Undo', run: undo }); }).catch(oops);
  const bin = (ids: string[]) => act('/files/delete', { ids }, ids.length > 1 ? `${ids.length} files moved to trash` : 'Moved to trash', () => void act('/files/restore', { ids }));
  const star = (f: FileT) => api(`/files/${f.id}`, 'PATCH', { favourite: !f.favourite }).then(again).catch(oops);
  const use = (l: FileT[], h: string) => { hand(l); router.push(h); };
  const saveName = async (v: string) => { try { if (name!.dir) await (name!.id ? api(`/folders/${name!.id}`, 'PATCH', { name: v }) : api('/folders', 'POST', { name: v, parentId: folder })); else await api(`/files/${name!.id}`, 'PATCH', { name: v }); setName(null); again(); } catch (e) { oops(e); } };
  const menu = (f: FileT): Entry[] => trash ? [{ label: 'Restore', icon: RotateCcw, run: () => void act('/files/restore', { ids: [f.id] }, 'Restored') }] : [
    f.ext === 'pdf' && { label: 'Edit PDF', icon: FilePen, run: () => router.push(`/pdf/edit?file=${f.id}`) }, f.ext === 'pdf' && { label: 'Sign', icon: PenLine, run: () => router.push(`/pdf/edit?file=${f.id}&mode=sign`) },
    { label: 'Convert or process', icon: Wand2, run: () => setUsing([f]) }, { label: 'Download', icon: Download, run: () => void download(f.id, f.name, s?.download === 'ask').catch(oops) }, { label: 'Share', icon: Send, run: () => use([f], '/transfer') },
    { label: f.favourite ? 'Remove from favourites' : 'Add to favourites', icon: Star, run: () => void star(f) }, { label: 'Rename', icon: Pencil, run: () => setName({ id: f.id, old: f.name }) }, { label: 'Move', icon: FolderInput, run: () => setMoving([f.id]) },
    !!f.expiresAt && { label: 'Keep', icon: Bookmark, run: () => void act('/files/keep', { ids: [f.id] }, 'Kept') }, { label: 'Move to trash', icon: Trash2, danger: true, run: () => void bin([f.id]) }];
  const go = (id: string | null) => router.push(id ? `/files?folder=${id}` : '/files');
  const info = (f: FileT) => `${f.ext.toUpperCase() || 'File'}, ${bytes(f.size)}${trash && f.deletedAt ? `, deleted ${date(f.deletedAt, false)}` : `, ${date(f.created, false)}`}${f.expiresAt && !trash ? `, deletes ${until(f.expiresAt)}` : ''}`;
  const tick = (f: FileT) => <input type="checkbox" aria-label={`Select ${f.name}`} className="size-5 shrink-0 accent-[#2f6bf2]" checked={on.includes(f.id)} onChange={() => setOn(on.includes(f.id) ? on.filter((x) => x !== f.id) : [...on, f.id])} />;
  return (
    <div className="grid gap-4">
      {!fixed && !trash && <DropZone group="library" temporary={false} folderId={folder} title="Add to this folder" onFile={again} />}
      <div className="flex flex-wrap items-center gap-2">
        <input className="field min-w-40 flex-1 sm:max-w-72" type="search" placeholder="Search" aria-label="Search files" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Type" className="field w-auto!" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{[['image', 'Images'], ['pdf', 'PDFs'], ['document', 'Documents'], ['video', 'Videos'], ['audio', 'Audio'], ['archive', 'Archives'], ['text', 'Text']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select aria-label="Sort" className="field w-auto!" value={sort} onChange={(e) => setSort(e.target.value)}>{[['date:desc', 'Newest'], ['date:asc', 'Oldest'], ['name:asc', 'Name'], ['size:desc', 'Largest'], ['type:asc', 'File type']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <Button icon={grid ? List : LayoutGrid} aria-label={grid ? 'Show as list' : 'Show as grid'} onClick={() => { setGrid(!grid); try { localStorage.setItem('orbit-grid', grid ? '0' : '1'); } catch { /* ignore */ } }} />
        {!fixed && !trash && <Button icon={FolderPlus} onClick={() => setName({ dir: true, old: '' })}>New folder</Button>}
        {!fixed && <Button look={trash ? 'primary' : 'plain'} icon={Trash2} onClick={() => router.push(trash ? '/files' : '/files?view=trash')}>{trash ? 'Close trash' : 'Trash'}</Button>}
      </div>
      {folder && <nav aria-label="Folder" className="flex flex-wrap items-center gap-1"><button className="min-h-9 px-1 text-link" onClick={() => go(null)}>My Files</button>{data?.path.map((d, i) => <span key={d.id} className="flex items-center gap-1"><ChevronRight className="size-4 text-soft" aria-hidden />{i === data.path.length - 1 ? <strong className="font-medium">{d.name}</strong> : <button className="min-h-9 px-1 text-link" onClick={() => go(d.id)}>{d.name}</button>}</span>)}</nav>}
      {trash && files.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-soft">Files are deleted for good after {s?.trashDays ?? 30} days here.</p><Confirm title="Delete everything shown here for good?" body="The encryption keys are destroyed, so nothing can be recovered." action="Delete for good" onYes={() => void act('/files/delete', { ids: files.map((f) => f.id), forever: true }, 'Deleted for good')} trigger={<Button>Empty trash</Button>} /></div>}
      {on.length > 0 && <div role="toolbar" aria-label="Selected files" className="card sticky top-16 z-10 flex flex-wrap items-center gap-2 p-2 pl-4"><span className="mr-auto font-medium">{on.length} selected</span>
        {trash ? <><Button size="sm" onClick={() => act('/files/restore', { ids: on }, 'Restored')}>Restore</Button><Confirm title={`Delete ${on.length} for good?`} body="This cannot be undone." action="Delete for good" onYes={() => void act('/files/delete', { ids: on, forever: true }, 'Deleted for good')} trigger={<Button size="sm">Delete for good</Button>} /></>
          : <><Button size="sm" icon={Wand2} onClick={() => setUsing(picked)}>Process</Button><Button size="sm" icon={Send} onClick={() => use(picked, '/transfer')}>Share</Button><Button size="sm" icon={Download} onClick={() => downloadZip(on).catch(oops)}>ZIP</Button><Button size="sm" icon={FolderInput} onClick={() => setMoving(on)}>Move</Button><Button size="sm" icon={Trash2} onClick={() => bin(on)}>Trash</Button></>}
        <Button size="sm" onClick={() => setOn(files.map((f) => f.id))}>All</Button><Button size="sm" look="ghost" icon={X} aria-label="Clear selection" onClick={() => setOn([])} /></div>}
      {!!data?.folders.length && <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{data.folders.map((d) => <li key={d.id} className="card flex items-center pr-1"><button className="flex min-h-13 min-w-0 flex-1 items-center gap-3 px-4 text-left" onClick={() => { setQ(''); go(d.id); }}><Folder className="size-5 shrink-0 text-link" aria-hidden /><span className="truncate font-medium">{d.name}</span>{d.count !== undefined && <span className="ml-auto text-sm text-soft">{d.count}</span>}</button><Menu trigger={<Button size="sm" look="ghost" icon={MoreHorizontal} aria-label={`More for folder ${d.name}`} />} items={[{ label: 'Rename', icon: Pencil, run: () => setName({ id: d.id, dir: true, old: d.name }) }, { label: 'Delete, files go to trash', icon: Trash2, danger: true, run: () => void api(`/folders/${d.id}`, 'DELETE').then(() => { again(); toast('Folder deleted. Its files are in the trash.'); }).catch(oops) }]} /></li>)}</ul>}
      {files.length === 0 && !data?.folders.length ? <Empty title={q || kind ? 'Nothing matches' : trash ? 'Trash is empty' : fixed ? 'No favourite files' : 'This folder is empty'} text={fixed && !q ? 'Use the star in a file’s menu to keep it here.' : undefined} />
        : grid ? <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{files.map((f) => <li key={f.id} className={clsx('relative min-w-0 rounded-2xl p-2', on.includes(f.id) && 'bg-blue/15')}><button className="w-full" aria-label={`Preview ${f.name}`} onClick={() => setShow(f)}><Thumb file={f} className="aspect-[4/3] w-full" /></button><div className="mt-2 flex items-center gap-1">{tick(f)}<div className="min-w-0 flex-1 pl-1"><p className="truncate text-sm font-medium">{f.name}</p></div><Menu trigger={<Button size="sm" look="ghost" icon={MoreHorizontal} aria-label={`More for ${f.name}`} />} items={menu(f)} /></div></li>)}</ul>
        : files.length > 0 && <ul className="card divide-y divide-line">{files.map((f) => <li key={f.id} className={clsx('flex items-center gap-3 px-3 py-2 sm:px-4', on.includes(f.id) && 'bg-blue/10')}>{tick(f)}<button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setShow(f)}><Thumb file={f} /><span className="min-w-0"><span className="block truncate font-medium">{f.name}</span><span className="block truncate text-[13px] text-soft">{info(f)}</span></span></button>{f.favourite && <Star className="size-4 shrink-0 fill-current text-warn" aria-label="Favourite" />}<Menu trigger={<Button size="sm" look="ghost" icon={MoreHorizontal} aria-label={`More for ${f.name}`} />} items={menu(f)} /></li>)}</ul>}
      {data && data.total > files.length && n < 200 && <Button className="justify-self-center" onClick={() => setN(200)}>Show more</Button>}
      {data && data.total > files.length && n >= 200 && <p className="text-center text-soft">Showing {files.length} of {data.total}. Search or filter to find the rest.</p>}
      <PreviewDialog file={show} onClose={() => setShow(null)} />
      {name && <NameDialog key={name.id ?? 'new'} title={name.id ? 'Rename' : 'New folder'} old={name.old} onClose={() => setName(null)} onSave={saveName} />}
      {moving && <MoveDialog onClose={() => setMoving(null)} onPick={(folderId) => { void act('/files/move', { ids: moving, folderId }, 'Moved'); setMoving(null); }} />}
      <Dialog open={!!using} onClose={() => setUsing(null)} title="Convert or process">{using && <div className="grid gap-1">{visibleTools.filter((t) => t.mode !== 'none' && using.every((f) => accepts(t, f.ext)) && using.length >= (t.min ?? 1) && (!t.max || using.length <= t.max)).map((t) => <button key={t.id} onClick={() => use(using, toolHref(t))} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left hover:bg-raised"><ToolIcon name={t.icon} className="size-4.5 shrink-0 text-link" />{t.name}</button>)}</div>}</Dialog>
    </div>
  );
}
function NameDialog({ title, old, onClose, onSave }: { title: string; old: string; onClose: () => void; onSave: (s: string) => void }) {
  const [v, set] = useState(old);
  return <Dialog open onClose={onClose} title={title} footer={<Button look="primary" disabled={!v.trim()} onClick={() => onSave(v)}>Save</Button>}><form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSave(v); }}><Label text="Name"><input className="field" autoFocus value={v} onFocus={(e) => { const d = v.lastIndexOf('.'); e.target.setSelectionRange(0, d > 0 ? d : v.length); }} onChange={(e) => set(e.target.value)} /></Label></form></Dialog>;
}
function MoveDialog({ onClose, onPick }: { onClose: () => void; onPick: (id: string | null) => void }) {
  const { data = [] } = useQuery<{ id: string; parentId: string | null; name: string }[]>({ queryKey: ['folders'], queryFn: () => api('/folders'), staleTime: 0 });
  const tree = (parent: string | null, depth: number): React.ReactNode[] => data.filter((d) => d.parentId === parent).flatMap((d) => [<button key={d.id} onClick={() => onPick(d.id)} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left hover:bg-raised" style={{ paddingLeft: 12 + depth * 20 }}><Folder className="size-4.5 text-link" aria-hidden />{d.name}</button>, ...tree(d.id, depth + 1)]);
  return <Dialog open onClose={onClose} title="Move to"><div className="grid gap-1"><button onClick={() => onPick(null)} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left hover:bg-raised"><Folder className="size-4.5 text-link" aria-hidden />My Files</button>{tree(null, 1)}</div></Dialog>;
}
