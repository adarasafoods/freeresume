'use client';
import { Download, FileArchive, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { canShareFiles, download, downloadZip, shareSheet, type FileT } from '@/lib/api';
import { oops, useTray } from '@/lib/state';
import { bytes } from '@/shared/formats';
import { DropZone, Thumb } from '../files';
import { Button, Head, Note } from '../ui';

/** Without a server there are no links to send, so files go out through the device's own share sheet. */
export function Send() {
  const [files, setFiles] = useState<FileT[]>([]), [can, setCan] = useState(false), [busy, setBusy] = useState('');
  const add = (l: FileT[]) => setFiles((x) => [...x, ...l.filter((f) => !x.some((y) => y.id === f.id))]);
  useEffect(() => { setCan(canShareFiles()); const t = useTray.getState().files; if (t.length) { add(t); useTray.setState({ files: [] }); } }, []);
  const act = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); await fn().catch(oops); setBusy(''); };
  const total = files.reduce((n, f) => n + f.size, 0);
  return (
    <>
      <Head title="Share" text="Send files to AirDrop, Messages, Mail or any other app on this device, or save them." />
      <div className="mx-auto grid max-w-3xl gap-4">
        <DropZone big group="transfer" onFile={(f) => add([f])} onLibrary={add} />
        {files.length > 0 && <>
          <ul className="card divide-y divide-line px-4">{files.map((f) => <li key={f.id} className="flex items-center gap-3 py-2.5"><Thumb file={f} className="size-10" /><span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-sm text-soft">{bytes(f.size)}</span><Button size="sm" look="ghost" icon={X} aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} /></li>)}</ul>
          <div className="flex flex-wrap gap-2">
            {can && <Button look="primary" size="lg" icon={Share2} busy={busy === 'share'} onClick={() => act('share', () => shareSheet(...files))}>Share {files.length === 1 ? 'file' : `${files.length} files`}</Button>}
            {files.length === 1 ? <Button look={can ? 'plain' : 'primary'} size="lg" icon={Download} onClick={() => act('dl', () => download(files[0].id, files[0].name))}>Download</Button> : <Button look={can ? 'plain' : 'primary'} size="lg" icon={FileArchive} busy={busy === 'zip'} onClick={() => act('zip', () => downloadZip(files.map((f) => f.id)))}>Download as ZIP</Button>}
          </div>
          {can && total > 200e6 && <Note tone="info">Phones often refuse to share very large files. Download them instead if that happens.</Note>}
          {!can && <Note tone="info">This browser cannot open a share sheet for files. Download them and attach them where you need them.</Note>}
        </>}
      </div>
    </>
  );
}
