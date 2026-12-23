'use client';
import { all, blobOf, kv, setKv, tx, type FileRow } from './db';
import { unzip, zip, type Entry } from './zip';

const LIST = 'orbitdrop.json';
/** One ordinary ZIP: every file under its own name, plus a list that lets Restore put things back. */
export async function backup(): Promise<Blob> {
  const files = (await all('files')).filter((f) => !f.deletedAt), out: Entry[] = [];
  const paths: Record<string, string> = {}, used = new Set<string>();
  for (const f of files) {
    const b = await blobOf(f.id);
    if (!b) continue;
    paths[f.id] = used.has(f.name.toLowerCase()) || f.name === LIST ? `files/${f.id}/${f.name}` : `files/${f.name}`;
    used.add(f.name.toLowerCase());
    out.push({ name: paths[f.id], data: b, at: f.created });
  }
  const list = { orbitdrop: 1, made: Date.now(), paths, files, folders: await all('folders'), presets: await all('presets'), signatures: await all('signatures'), certs: await all('certs'), settings: await kv('settings'), me: await kv('me') };
  return zip([{ name: LIST, data: new Blob([JSON.stringify(list)]) }, ...out]);
}
/** Adds what the backup holds. Files that are still here are left alone. */
export async function restore(b: Blob) {
  const z = await unzip(b), raw = z.get(LIST);
  if (!raw) throw new Error('This is not an OrbitDrop backup.');
  const l = JSON.parse(await raw.text());
  if (l.orbitdrop !== 1) throw new Error('This backup was made by a newer version of OrbitDrop.');
  const have = new Set((await all('files')).map((f) => f.id));
  let n = 0;
  for (const f of l.files as FileRow[]) {
    const data = z.get(l.paths[f.id]);
    if (have.has(f.id) || !data) continue;
    // Restored files are kept until they are deleted by hand, even if they were about to expire.
    await tx(['files', 'blobs'], 'readwrite', (g) => { g('files').put({ ...f, expiresAt: null }); g('blobs').put(data, f.id); });
    n++;
  }
  await tx(['folders', 'presets', 'signatures', 'certs'], 'readwrite', (g) => { for (const s of ['folders', 'presets', 'signatures', 'certs'] as const) for (const r of l[s] ?? []) g(s).put(r); });
  if (l.settings && !(await kv('settings'))) await setKv('settings', l.settings);
  if (l.me && !(await kv('me'))?.name) await setKv('me', l.me);
  return n;
}
