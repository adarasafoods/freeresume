'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { date, saveBlob } from '@/lib/api';
import { persist, persisted } from '@/lib/device/platform';
import { oops, toast } from '@/lib/state';
import { Button, Confirm, Note } from '../ui';

const lib = () => import('@/lib/device');
export function Backup() {
  const qc = useQueryClient(), file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState('');
  const { data: last } = useQuery<number>({ queryKey: ['backup'], queryFn: async () => (await (await lib()).kv('backup')) ?? 0 });
  const { data: safe } = useQuery<boolean>({ queryKey: ['persisted'], queryFn: persisted });
  const act = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); await fn().catch(oops); setBusy(''); };
  const make = () => act('make', async () => {
    const d = await lib(), t = Date.now();
    saveBlob(await d.backup(), `OrbitDrop backup ${new Date(t - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)}.zip`);
    await d.setKv('backup', t);
    void qc.invalidateQueries({ queryKey: ['backup'] });
  });
  return (
    <>
      <p className="text-sm text-soft">Files, signatures, certificates and settings exist only in this browser on this device. Deleting the app or clearing website data deletes them.</p>
      <p className="text-sm">{last ? `Last backup: ${date(last)}` : 'No backup made yet.'}</p>
      <div className="flex flex-wrap gap-2">
        <Button look="primary" icon={Download} busy={busy === 'make'} onClick={make}>Download backup</Button>
        <Button icon={Upload} busy={busy === 'back'} onClick={() => file.current!.click()}>Restore</Button>
      </div>
      <input ref={file} hidden type="file" accept=".zip,application/zip" data-testid="restore" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act('back', async () => { const n = await (await lib()).restore(f); await qc.invalidateQueries(); toast(n ? `${n} ${n === 1 ? 'file' : 'files'} restored` : 'Everything in this backup is already here', 'good'); }); }} />
      <p className="text-[13px] text-soft">The backup is an ordinary ZIP without a password. It includes your saved signatures and certificates, so keep it somewhere private. Use it to move to another device too.</p>
      {safe === false && <Note><span className="flex flex-wrap items-center justify-between gap-2"><span>The browser may clear OrbitDrop’s files when the device runs low on space.</span><Button size="sm" icon={DatabaseBackup} onClick={() => act('keep', async () => { const y = await persist(); await qc.invalidateQueries({ queryKey: ['persisted'] }); toast(y ? 'Your files are now protected' : 'The browser said no for now. Installing OrbitDrop on the Home Screen usually helps.', y ? 'good' : 'info'); })}>Protect files</Button></span></Note>}
      {safe && <p className="text-sm text-good">Protected from automatic clearing.</p>}
    </>
  );
}
export const Forget = () => (
  <Confirm title="Forget the access code on this device?" body="Your files stay here. You need the code to open OrbitDrop again." action="Forget" onYes={() => void lib().then((d) => d.setKv('code', null)).then(() => location.reload())} trigger={<Button className="justify-self-start">Forget access code</Button>} />
);
