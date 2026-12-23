'use client';
/**
 * Answers the same requests as the self-hosted server's API, from this browser's own storage. The screens
 * do not know the difference. Only conversions leave the device: see jobs.ts and convert.ts.
 */
import { INLINE } from '@/shared/formats';
import { cleanName } from '@/shared/names';
import { Settings } from '@/shared/settings';
import { TOOL } from '@/shared/tools';
import { CERT_MAKE, CERT_READ } from '@/shared/wire';
import { ApiError, type FileT } from '../api';
import { convert, Dropped, unlock } from './convert';
import { all, blobOf, del, get, kv, newId, over, patch, put, setKv, tx, viewOf, type Cert, type FileRow, type Folder } from './db';
import { addFile, contents, destroy, live, settings, urlFor } from './files';
import { cancel, enqueue, retry, start, view } from './jobs';
import { local } from './preview';
import { zip } from './zip';

export { addFile, start, unlock };
export { backup, restore } from './backup';
export { kv, setKv } from './db';

const say = (message: string, status = 400) => new ApiError(message, status);
const by = <T>(k: (x: T) => string | number, dir = 1) => (a: T, b: T) => { const [x, y] = [k(a), k(b)]; return (typeof x === 'string' ? x.localeCompare(y as string, undefined, { sensitivity: 'base', numeric: true }) : x - (y as number)) * dir; };
const pub = ({ hidden: _h, ...f }: FileRow): FileT => f;
const ok = { ok: true };

async function certificate(tool: string, args: Record<string, unknown>) {
  const r = await convert({ tool, options: args, inputs: [], extra: [] }, [], AbortSignal.timeout(90_000), () => {}).catch((e) => { throw e instanceof ApiError ? e : say(e instanceof Dropped ? 'The converter cannot be reached. Check your connection.' : 'The converter took too long. Try again.', 503); });
  return r.meta.result as any;
}
async function saveCert(name: string, r: any, p12: string, pass: string) {
  const c: Cert = { id: newId(), name, subject: r.subject, issuer: r.issuer, notAfter: r.notAfter, selfSigned: !!r.selfSigned, created: Date.now(), p12, pass };
  await put('certs', c);
  return certView(c);
}
const certView = ({ p12: _p, pass: _s, ...c }: Cert) => c;
const me = async () => ({ name: '', company: '', email: '', ...((await kv('me')) ?? {}), passkeys: [], sessions: [] });

type Req = { m: string; q: URLSearchParams; b: any };
const routes: Record<string, (a: string[], r: Req) => Promise<unknown>> = {
  async files([id, sub], { m, q, b }) {
    if (m === 'POST') {
      const ids: string[] = b.ids;
      if (id === 'delete') {
        const rows = (await Promise.all(ids.map((i) => get('files', i)))).filter((f): f is FileRow => !!f);
        await destroy(...rows.filter((f) => b.forever || f.deletedAt).map((f) => f.id));
        await put('files', ...rows.filter((f) => !b.forever && !f.deletedAt).map((f) => ({ ...f, deletedAt: Date.now() })));
      } else if (id === 'restore') for (const i of ids) await patch('files', i, () => ({ deletedAt: null, expiresAt: null }));
      else if (id === 'keep') for (const i of ids) await patch('files', i, () => ({ expiresAt: null }));
      else if (id === 'move') {
        if (b.folderId && !(await get('folders', b.folderId))) throw say('That folder no longer exists.', 404);
        for (const i of ids) await patch('files', i, () => ({ folderId: b.folderId, updated: Date.now() }));
      }
      return ok;
    }
    if (id && !sub) {
      if (m === 'PATCH') await patch('files', id, (f) => ({ ...(b.name?.trim() ? { name: cleanName(b.name), updated: Date.now() } : {}), ...(b.favourite === undefined ? {} : { favourite: b.favourite, expiresAt: b.favourite ? null : f.expiresAt }) }));
      return pub(await live(id));
    }
    const v = q.get('view') ?? 'library', s = (q.get('q') ?? '').toLowerCase(), kind = q.get('kind'), folder = q.get('folder') || null, dir = q.get('dir') === 'asc' ? 1 : -1;
    const [files, folders] = [await all('files'), await all('folders')];
    const key = { name: (f: FileRow) => f.name, size: (f: FileRow) => f.size, type: (f: FileRow) => f.ext }[q.get('sort') ?? ''] ?? ((f: FileRow) => f.created);
    const hit = files.filter((f) => (v === 'trash') === !!f.deletedAt && (v !== 'favourites' || f.favourite) && (v !== 'library' || s || kind || f.folderId === folder) && (!s || f.name.toLowerCase().includes(s)) && (!kind || f.kind === kind)).sort(by(key, dir));
    const n = Number(q.get('limit')) || 100, off = Number(q.get('offset')) || 0;
    const dirs = v === 'library' && !kind && !off ? folders.filter((f) => (s ? f.name.toLowerCase().includes(s) : f.parentId === folder)).sort(by((f) => f.name)) : [];
    const path: Folder[] = [];
    for (let at = folder; at; ) { const f = folders.find((x) => x.id === at); if (!f || path.includes(f)) break; path.unshift(f); at = f.parentId; }
    return { files: hit.slice(off, off + n).map(pub), folders: dirs.map((f) => ({ id: f.id, name: f.name, created: f.created, count: files.filter((x) => x.folderId === f.id && !x.deletedAt).length })), total: hit.length, path };
  },
  async folders([id], { m, b }) {
    const rows = await all('folders');
    if (m === 'GET') return rows.sort(by((f) => f.name)).map(({ id: i, parentId, name }) => ({ id: i, parentId, name }));
    if (m === 'DELETE') {
      const tree = new Set([id]);
      for (let n = 0; n < tree.size; ) { n = tree.size; rows.forEach((f) => f.parentId && tree.has(f.parentId) && tree.add(f.id)); }
      const files = (await all('files')).filter((f) => f.folderId && tree.has(f.folderId));
      await tx(['files', 'folders'], 'readwrite', (g) => { files.forEach((f) => g('files').put({ ...f, folderId: null, deletedAt: f.deletedAt ?? Date.now() })); tree.forEach((f) => g('folders').delete(f)); });
      return ok;
    }
    if (!b.name?.trim()) throw say('Enter a folder name.');
    const name = cleanName(b.name).slice(0, 100);
    if (m === 'PATCH') return (await patch('folders', id, () => ({ name })), ok);
    const parentId = b.parentId ?? null;
    if (rows.some((f) => f.name === name && f.parentId === parentId)) throw say('There is already a folder with that name here.', 409);
    const f = { id: newId(), parentId, name, created: Date.now() };
    await put('folders', f);
    return { id: f.id };
  },
  async jobs([id, sub], { m, q, b }) {
    if (m === 'POST' && !id) {
      const s = await settings();
      const batch = await enqueue(b.tool, b.fileIds ?? [], b.options ?? {}, { privacy: b.privacy ?? s.privacy, label: b.label });
      return view(batch, await all('jobs'));
    }
    if (sub === 'cancel') return (await cancel(id), ok);
    if (sub === 'retry') return (await retry(id), ok);
    const [batches, jobs] = [(await all('batches')).sort((x, y) => y.created - x.created), await all('jobs')];
    if (m === 'DELETE') {
      const gone = batches.filter((x) => (id ? x.id === id : !x.internal) && !jobs.some((j) => j.batchId === x.id && !over(j.status) && !(id && j.status === 'waiting'))).map((x) => x.id);
      if (id && !gone.length) throw say('Cancel it first.', 409);
      await tx(['batches', 'jobs'], 'readwrite', (g) => { gone.forEach((x) => g('batches').delete(x)); jobs.filter((j) => gone.includes(j.batchId)).forEach((j) => g('jobs').delete(j.id)); });
      return ok;
    }
    if (id === 'active') return Promise.all(batches.filter((x) => !x.internal && jobs.some((j) => j.batchId === x.id && !over(j.status))).map((x) => view(x, jobs)));
    if (id === 'last') return batches.find((x) => x.tool === sub && !x.internal)?.options ?? null;
    if (id) {
      const x = batches.find((y) => y.id === id);
      if (!x) throw say('That job no longer exists.', 404);
      return view(x, jobs, true);
    }
    const s = (q.get('q') ?? '').toLowerCase(), n = Math.min(100, Number(q.get('limit')) || 30);
    const hit = batches.filter((x) => !x.internal && (!s || x.label.toLowerCase().includes(s) || jobs.some((j) => j.batchId === x.id && j.name.toLowerCase().includes(s))));
    return { items: await Promise.all(hit.slice(0, n).map((x) => view(x, jobs))), more: hit.length > n };
  },
  async presets([id], { m, b }) {
    if (m === 'GET') return (await all('presets')).filter((p) => p.tool === id).sort(by((p) => p.name)).map(({ id: i, name, options }) => ({ id: i, name, options }));
    if (m === 'DELETE') return (await del('presets', id), ok);
    if (!b.name?.trim()) throw say('Name the preset.');
    const options = Object.fromEntries(TOOL[b.tool].fields.filter((f) => !['password', 'json', 'file', 'crop'].includes(f.type) && b.options[f.key] !== undefined).map((f) => [f.key, b.options[f.key]]));
    await put('presets', { id: newId(), tool: b.tool, name: b.name.trim().slice(0, 60), options, created: Date.now() });
    return ok;
  },
  async signatures([id], { m, b }) {
    if (m === 'GET') return (await all('signatures')).sort(by((s) => s.created, -1));
    if (m === 'DELETE') return (await del('signatures', id), ok);
    const s = { id: newId(), kind: b.kind, name: b.name ?? '', png: b.png, created: Date.now() };
    await put('signatures', s);
    return { id: s.id };
  },
  async certificates([id], { m, b }) {
    if (m === 'GET') return (await all('certs')).sort(by((c) => c.created, -1)).map(certView);
    if (m === 'DELETE') return (await del('certs', id), ok);
    if (id === 'generate') {
      const p = await me(), name = (b.name ?? p.name).trim(), pass = newId();
      if (!name) throw say('Add your name in Settings first. It goes on the certificate.');
      const r = await certificate(CERT_MAKE, { name, company: b.company ?? p.company, email: p.email, pass });
      return saveCert(`${name} (self-signed)`, r, r.p12, pass);
    }
    const r = await certificate(CERT_READ, { p12: b.p12, pass: b.pass });
    return saveCert(b.name?.trim() || r.subject.match(/CN=([^,]+)/)?.[1] || 'Certificate', r, b.p12, b.pass);
  },
  async account(_a, { m, b }) {
    if (m === 'PATCH') await setKv('me', { name: String(b.name ?? '').trim(), company: String(b.company ?? '').trim(), email: String(b.email ?? '').trim() });
    return me();
  },
  async system([id, sub], { m, b }) {
    if (!id) {
      const c = await kv('caps');
      return { worker: { online: true, engines: c?.engines ?? {}, langs: c?.langs ?? [], isolated: c?.isolated ?? false }, mail: false, scanner: false, storage: 'device', tsa: !!c?.tsa, appUrl: location.origin, maxFileMb: c?.maxJobMb ?? 1024 };
    }
    if (id === 'settings') {
      if (m === 'PATCH') await setKv('settings', Settings.parse({ ...(await settings()), ...b }));
      return settings();
    }
    if (id === 'storage') {
      const files = await all('files'), kinds: Record<string, { kind: string; count: number; size: number }> = {};
      for (const f of files) if (!f.deletedAt) { const k = (kinds[f.kind] ??= { kind: f.kind, count: 0, size: 0 }); k.count++; k.size += f.size; }
      const e = await navigator.storage?.estimate?.().catch(() => undefined);
      return { used: files.reduce((n, f) => n + f.size, 0), quota: e?.quota ?? 0, trash: files.reduce((n, f) => n + (f.deletedAt ? f.size : 0), 0), kinds: Object.values(kinds).sort(by((k) => k.size, -1)) };
    }
    if (id === 'recent') return (await all('files')).filter((f) => !f.deletedAt).sort(by((f) => f.created, -1)).slice(0, 12).map(pub);
    if (id === 'notifications') {
      const rows = (await all('notes')).sort(by((n) => n.id, -1));
      if (sub === 'read') return (await put('notes', ...rows.filter((n) => !n.read).map((n) => ({ ...n, read: 1 }))), ok);
      return { unread: rows.filter((n) => !n.read).length, items: rows.slice(0, 40) };
    }
    return [];
  },
};
export async function device<T>(path: string, method: string, body: unknown): Promise<T> {
  const u = new URL(path, location.origin), [top, ...rest] = u.pathname.split('/').filter(Boolean), fn = routes[top];
  if (!fn) throw say('This needs the self-hosted version of OrbitDrop.', 404);
  const r = await fn(rest, { m: method, q: u.searchParams, b: body ?? {} });
  return JSON.parse(JSON.stringify(r === undefined ? {} : r)) as T;
}

/** A file, or a picture of it. 202 means that the converter is still making it. */
export async function raw(path: string): Promise<{ status: number; blob?: Blob; key?: string }> {
  const [, , id, what, kind] = path.split('/') as [string, string, string, string, 'thumb' | 'view'];
  const f = await get('files', id);
  if (!f) return { status: 404 };
  if (what === 'content') return { status: 200, blob: await contents(f), key: id };
  const key = `${id}:${kind}`, have = await viewOf(id, kind);
  if (have) return { status: 200, blob: have, key };
  if (kind === 'view' && INLINE.has(f.mime)) return { status: 200, blob: await contents(f), key: id };
  if (kind === 'view' && f.kind === 'text') return { status: 200, blob: (await contents(f)).slice(0, undefined, 'text/plain'), key: `${id}:text` };
  const made = await local(f, kind);
  if (made) return { status: 200, blob: made, key };
  // What this browser cannot draw goes to the converter. A document's icon is not worth sending the document for.
  if (!['image', 'video', 'document'].includes(f.kind) || (kind === 'thumb' && f.kind === 'document') || (kind === 'view' && f.kind === 'video')) return { status: 404 };
  const mine = (await all('jobs')).filter((j) => j.tool === 'file.preview' && j.inputs[0] === id).sort(by((j) => j.created, -1)), j = mine.find((x) => (x.options?.kind ?? kind) === kind);
  if (j?.status === 'failed') return { status: 404 };
  if (!j || over(j.status)) await enqueue('file.preview', [id], { kind }, { priority: kind === 'view' ? 6 : -5 });
  return { status: 202 };
}
export async function link(path: string) {
  const r = await raw(path);
  if (!r.blob) throw say('That file no longer exists.', 404);
  return urlFor(r.key!, r.blob);
}
export async function zipFiles(ids: string[]) {
  const list = [];
  for (const i of ids) { const f = await get('files', i), b = f && !f.deletedAt && (await blobOf(i)); if (f && b) list.push({ name: f.name, data: b, at: f.created }); }
  if (!list.length) throw say('There are no files to download.', 404);
  return zip(list);
}
