'use client';
import { INLINE } from '@/shared/formats';
import { detect } from '@/shared/detect';
import { cleanName } from '@/shared/names';
import { Settings } from '@/shared/settings';
import { ApiError, type FileT } from '../api';
import { all, blobOf, get, kv, newId, over, put, tx, type FileRow, type Folder } from './db';

export const DAY = 86400_000;
export const settings = async () => {
  const p = Settings.safeParse((await kv('settings')) ?? {});
  return p.success ? p.data : Settings.parse({});
};
export async function live(id: string) {
  const f = await get('files', id);
  if (!f) throw new ApiError('That file no longer exists.', 404);
  return f;
}

/** Creates the folders of a dropped directory as needed and returns the innermost. */
let making: Promise<unknown> = Promise.resolve();
function folderFor(rel: string, parent: string | null): Promise<string | null> {
  const names = rel.split('/').slice(0, -1).filter((s) => s && s !== '.' && s !== '..').slice(0, 20).map(cleanName);
  if (!names.length) return Promise.resolve(parent);
  const run = making.then(async () => {
    const have = await all('folders'), fresh: Folder[] = [];
    let at = parent;
    for (const name of names) {
      let f = [...have, ...fresh].find((x) => x.name === name && x.parentId === at);
      if (!f) fresh.push((f = { id: newId(), parentId: at, name, created: Date.now() }));
      at = f.id;
    }
    if (fresh.length) await put('folders', ...fresh);
    return at;
  });
  making = run.catch(() => {});
  return run;
}

export async function addFile(b: Blob, o: { name: string; rel?: string; folderId?: string | null; origin?: string; temporary?: boolean; expires?: number | null }): Promise<FileT> {
  const s = await settings(), name = cleanName(o.name), now = Date.now();
  if (o.origin !== 'output') {
    if (!b.size) throw new ApiError(`${name} is empty.`, 400);
    if (b.size > s.maxFileMb * 1048576) throw new ApiError(`${name} is larger than the ${s.maxFileMb.toLocaleString('en')} MB limit. You can raise it in Settings.`, 413);
  }
  // A picked file can become unreadable later, for example when it comes from a cloud drive.
  const head = await b.slice(0, 8192).arrayBuffer().catch(() => { throw new ApiError(`${name} could not be read. If it is stored in a cloud drive, download it to this device first.`, 400); });
  const t = await detect(name, new Uint8Array(head));
  const f: FileRow = {
    id: newId(), folderId: o.rel ? await folderFor(o.rel, o.folderId ?? null) : (o.folderId ?? null), name, ext: t.ext, mime: t.mime, kind: t.kind, size: b.size, sha256: '', origin: o.origin ?? 'upload', favourite: false, scan: 'not_scanned',
    created: now, updated: now, deletedAt: null, expiresAt: o.expires !== undefined ? o.expires : o.temporary || s.privacy ? now + DAY : s.autoDeleteDays ? now + s.autoDeleteDays * DAY : null,
  };
  await tx(['files', 'blobs'], 'readwrite', (g) => { g('files').put(f); g('blobs').put(b, f.id); });
  return { ...f, mismatch: t.mismatch };
}
const urls = new Map<string, string>();
/** An address the page can show, play or download. The browser reads from the stored file; nothing is copied. */
export function urlFor(key: string, b: Blob) {
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(b));
  return urls.get(key)!;
}
export async function destroy(...ids: string[]) {
  await tx(['files', 'blobs', 'views'], 'readwrite', (g) => {
    for (const id of ids) {
      g('files').delete(id);
      g('blobs').delete(id);
      g('views').delete(`${id}:thumb`);
      g('views').delete(`${id}:view`);
    }
  });
  for (const id of ids) for (const k of [id, `${id}:thumb`, `${id}:view`]) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)!); urls.delete(k); }
}
export async function contents(f: FileRow) {
  const b = await blobOf(f.id);
  if (!b) throw new ApiError(`${f.name} is missing on this device. The browser may have cleared it.`, 404);
  // Pages from other sites or files must not run here, so only types that are safe to show keep their type.
  const type = INLINE.has(f.mime) ? f.mime : 'application/octet-stream';
  return b.type === type ? b : b.slice(0, b.size, type);
}
/** Everything that expires, in one place. */
export async function cleanup(now = Date.now()) {
  const [files, jobs, batches, notes, s] = [await all('files'), await all('jobs'), await all('batches'), await all('notes'), await settings()];
  const busy = new Set(jobs.filter((j) => !over(j.status)).flatMap((j) => j.inputs));
  const old = files.filter((f) => !busy.has(f.id) && ((f.expiresAt && f.expiresAt < now) || (f.deletedAt && f.deletedAt < now - s.trashDays * DAY)));
  if (old.length) await destroy(...old.map((f) => f.id));
  const running = new Set(jobs.filter((j) => !over(j.status)).map((j) => j.batchId));
  const gone = new Set(batches.filter((b) => b.internal && b.created < now - DAY / 4 && !running.has(b.id)).map((b) => b.id));
  const stale = jobs.filter((j) => j.options && j.finished && j.finished < now - DAY && !gone.has(j.batchId));
  if (gone.size || stale.length || notes.some((n) => n.at < now - 60 * DAY)) await tx(['jobs', 'batches', 'notes'], 'readwrite', (g) => {
    gone.forEach((b) => g('batches').delete(b));
    jobs.filter((j) => gone.has(j.batchId)).forEach((j) => g('jobs').delete(j.id));
    stale.forEach((j) => g('jobs').put({ ...j, options: null }));
    notes.filter((n) => n.at < now - 60 * DAY).forEach((n) => g('notes').delete(n.id));
  });
}
