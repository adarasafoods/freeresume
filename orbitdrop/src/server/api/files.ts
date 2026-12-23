import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { z } from 'zod';
import { INLINE } from '../../shared/formats';
import { config } from '../config';
import { all, audit, get, notify, run, tx, type FileRow } from '../db';
import { id, sha256 } from '../crypto';
import { dropUpload } from '../cleanup';
import { enqueue } from '../jobs';
import { scan } from '../scan';
import { settings } from '../settings';
import { cleanName, createFile, destroyFile, driver, getFile, publicFile, putBlob, readBlob, storageUsed, type Blob } from '../storage';
import { detect } from '../../shared/detect';
import { serve, zip } from './serve';
import { folderPath, Http, isId, session, signUrl } from './util';

const Ids = z.object({ ids: z.array(z.string().refine(isId)).min(1).max(5000) });
const live = (fid: string) => {
  const f = isId(fid) && getFile(fid);
  if (!f || f.hidden) throw new Http(404, 'That file no longer exists.');
  return f;
};

/** Creates the folders of a dropped directory as needed and returns the innermost. */
function ensureFolders(rel: string, parent: string | null) {
  return tx(() => {
    let at = parent;
    for (const seg of rel.split('/').slice(0, -1).filter((s) => s && s !== '.' && s !== '..').slice(0, 20)) {
      const name = cleanName(seg);
      const f = get<{ id: string }>('SELECT id FROM folders WHERE name=? AND parent_id IS ?', name, at);
      if (f) at = f.id;
      else {
        const n = id();
        run('INSERT INTO folders(id,parent_id,name,created) VALUES(?,?,?,?)', n, at, name, Date.now());
        at = n;
      }
    }
    return at;
  });
}

/** Files for a single task go after a day; kept files follow the automatic deletion setting. */
const expiry = (temporary: boolean) => {
  const s = settings();
  return temporary || s.privacy ? Date.now() + 86400_000 : s.autoDeleteDays ? Date.now() + s.autoDeleteDays * 86400_000 : null;
};

export const uploads = new Hono()
  .post('/', async (c) => {
    const b = z.object({ name: z.string().min(1).max(1000), size: z.number().int().min(0), folderId: z.string().nullish(), relPath: z.string().max(4000).default(''), temporary: z.boolean().default(false) }).parse(await c.req.json());
    const max = Math.min(config.maxFileBytes, settings().maxFileMb * 1024 * 1024);
    if (b.size > max) throw new Http(413, `${b.name} is larger than the ${Math.round(max / 1024 / 1024).toLocaleString('en')} MB limit. You can raise it in Settings.`);
    if (b.size === 0) throw new Http(400, `${b.name} is empty.`);
    if (storageUsed() + b.size > config.storageQuotaBytes) throw new Http(507, 'Your storage is full. Delete some files first.');
    if (b.folderId && !get('SELECT 1 FROM folders WHERE id=?', b.folderId)) throw new Http(404, 'That folder no longer exists.');
    const chunks = Math.max(1, Math.ceil(b.size / config.chunkBytes));
    const u = id();
    run('INSERT INTO uploads(id,name,size,folder_id,rel_path,chunk_size,chunks,temporary,created,expires) VALUES(?,?,?,?,?,?,?,?,?,?)', u, cleanName(b.name), b.size, b.folderId ?? null, b.relPath, config.chunkBytes, chunks, b.temporary ? 1 : 0, Date.now(), Date.now() + 7 * 86400_000);
    return c.json({ id: u, chunkSize: config.chunkBytes, chunks });
  })
  .get('/:id', (c) => {
    const u = get('SELECT * FROM uploads WHERE id=?', c.req.param('id'));
    if (!u) throw new Http(404, 'This upload has expired. Start it again.');
    return c.json({ id: u.id, chunkSize: u.chunk_size, chunks: u.chunks, received: all<{ n: number }>('SELECT n FROM upload_chunks WHERE upload_id=? ORDER BY n', u.id).map((r) => r.n) });
  })
  .put('/:id/:n', async (c) => {
    const u = get('SELECT * FROM uploads WHERE id=?', c.req.param('id'));
    if (!u) throw new Http(404, 'This upload has expired. Start it again.');
    const n = Number(c.req.param('n'));
    if (!Number.isInteger(n) || n < 0 || n >= u.chunks) throw new Http(400, 'Unknown part.');
    const want = n === u.chunks - 1 ? u.size - n * u.chunk_size : u.chunk_size;
    if (!c.req.raw.body) throw new Http(400, 'The part is empty.');
    const b = await putBlob(Readable.fromWeb(c.req.raw.body as any), want).catch(() => {
      throw new Http(400, 'The part did not arrive completely.');
    });
    const sum = c.req.header('x-sha256');
    if (b.size !== want || (sum && sum !== b.sha256)) {
      await driver.del(b.blob_key);
      throw new Http(400, 'The part did not arrive intact.');
    }
    const old = get<{ blob_key: string }>('SELECT blob_key FROM upload_chunks WHERE upload_id=? AND n=?', u.id, n);
    try {
      run('INSERT OR REPLACE INTO upload_chunks(upload_id,n,size,blob_key,wrapped_key) VALUES(?,?,?,?,?)', u.id, n, b.size, b.blob_key, b.wrapped_key);
    } catch {
      await driver.del(b.blob_key); // Cancelled while this part was on its way.
      throw new Http(404, 'This upload was cancelled.');
    }
    if (old) await driver.del(old.blob_key);
    return c.json({ ok: true });
  })
  .post('/:id/complete', async (c) => {
    // Claiming the row first makes a repeated "complete" harmless.
    const u = get('SELECT * FROM uploads WHERE id=?', c.req.param('id'));
    if (!u) throw new Http(404, 'This upload has expired. Start it again.');
    const parts = all<Blob>('SELECT * FROM upload_chunks WHERE upload_id=? ORDER BY n', u.id);
    if (parts.length !== u.chunks) throw new Http(409, `${u.chunks - parts.length} parts are still missing.`);
    if (!run('UPDATE uploads SET expires=-1 WHERE id=? AND expires>0', u.id).changes) throw new Http(409, 'This upload is already being finished.');
    async function* joined() {
      for (const p of parts) yield* await readBlob(p);
    }
    let f: FileRow;
    try {
      const s = await scan(Readable.from(joined()));
      if (s.status === 'infected') {
        audit('Malware blocked', `${u.name}: ${s.name}`);
        notify('error', `Blocked: ${u.name}`, `The scanner found ${s.name}. The file was deleted.`);
        await dropUpload(u.id);
        throw new Http(422, `${u.name} was blocked. The scanner found ${s.name}.`);
      }
      f = await createFile(Readable.from(joined()), { name: u.name, folderId: ensureFolders(u.rel_path, u.folder_id), scan: s.status, expires: expiry(!!u.temporary) });
    } catch (e) {
      run('UPDATE uploads SET expires=? WHERE id=?', Date.now() + 86400_000, u.id);
      throw e instanceof Http ? e : new Http(503, (e as Error).message);
    }
    await dropUpload(u.id);
    const mismatch = (await detect(u.name, await head(f))).mismatch;
    return c.json({ ...publicFile(f), mismatch });
  })
  .delete('/:id', async (c) => {
    await dropUpload(c.req.param('id'));
    return c.json({ ok: true });
  });

async function head(f: FileRow) {
  const parts: Buffer[] = [];
  if (f.size) for await (const b of await readBlob(f, 0, Math.min(f.size, 8192) - 1)) parts.push(b as Buffer);
  return Buffer.concat(parts);
}

const SORT: Record<string, string> = { name: 'name COLLATE NOCASE', date: 'created', size: 'size', type: 'ext' };
export const files = new Hono()
  .get('/', (c) => {
    const q = c.req.query();
    const w = ['hidden=0'], p: unknown[] = [];
    const view = q.view ?? 'library';
    if (view === 'trash') w.push('deleted_at IS NOT NULL');
    else {
      w.push('deleted_at IS NULL');
      if (view === 'favourites') w.push('favourite=1');
      if (view === 'library' && !q.q && !q.kind) {
        w.push('folder_id IS ?');
        p.push(q.folder || null);
      }
    }
    if (q.q) {
      w.push(`name LIKE ? ESCAPE '\\'`);
      p.push(`%${q.q.replace(/[\\%_]/g, '\\$&')}%`);
    }
    if (q.kind) {
      w.push('kind=?');
      p.push(q.kind);
    }
    const n = Math.min(200, Number(q.limit) || 100), off = Math.max(0, Number(q.offset) || 0);
    const rows = all<FileRow>(`SELECT * FROM files WHERE ${w.join(' AND ')} ORDER BY ${SORT[q.sort ?? ''] ?? 'created'} ${q.dir === 'asc' ? 'ASC' : 'DESC'}, id LIMIT ? OFFSET ?`, ...p, n, off);
    const total = get<{ n: number }>(`SELECT COUNT(*) n FROM files WHERE ${w.join(' AND ')}`, ...p)!.n;
    const showFolders = view === 'library' && !q.kind;
    const folders = !showFolders || off ? [] : q.q ? all(`SELECT id,name,created FROM folders WHERE name LIKE ? ESCAPE '\\' ORDER BY name COLLATE NOCASE LIMIT 100`, `%${q.q.replace(/[\\%_]/g, '\\$&')}%`) : all('SELECT id,name,created,(SELECT COUNT(*) FROM files WHERE folder_id=folders.id AND deleted_at IS NULL) count FROM folders WHERE parent_id IS ? ORDER BY name COLLATE NOCASE', q.folder || null);
    return c.json({ files: rows.map(publicFile), folders, total, path: folderPath(q.folder || null) });
  })
  .post('/zip', async (c) => c.json({ url: zipTicket(Ids.parse(await c.req.json()).ids.map((x) => live(x).id)) }))
  .post('/delete', async (c) => {
    const { ids, forever } = Ids.extend({ forever: z.boolean().default(false) }).parse(await c.req.json());
    let n = 0;
    for (const x of ids) {
      const f = getFile(x);
      if (!f) continue;
      if (get(`SELECT 1 FROM envelopes WHERE file_id=? AND status='sent'`, x)) throw new Http(409, `${f.name} is out for signing. Cancel the request first.`);
      if (forever || f.deleted_at) await destroyFile(x);
      else run('UPDATE files SET deleted_at=? WHERE id=?', Date.now(), x);
      n++;
    }
    audit(forever ? 'Files deleted permanently' : 'Files moved to trash', `${n}`);
    return c.json({ ok: true });
  })
  .post('/restore', async (c) => {
    for (const x of Ids.parse(await c.req.json()).ids) run('UPDATE files SET deleted_at=NULL, expires_at=NULL WHERE id=?', x);
    return c.json({ ok: true });
  })
  .post('/move', async (c) => {
    const { ids, folderId } = Ids.extend({ folderId: z.string().nullable() }).parse(await c.req.json());
    if (folderId && !get('SELECT 1 FROM folders WHERE id=?', folderId)) throw new Http(404, 'That folder no longer exists.');
    for (const x of ids) run('UPDATE files SET folder_id=?, updated=? WHERE id=?', folderId, Date.now(), x);
    return c.json({ ok: true });
  })
  .post('/keep', async (c) => {
    for (const x of Ids.parse(await c.req.json()).ids) run('UPDATE files SET expires_at=NULL WHERE id=?', x);
    return c.json({ ok: true });
  })
  .get('/:id', (c) => c.json(publicFile(live(c.req.param('id')))))
  .patch('/:id', async (c) => {
    const f = live(c.req.param('id'));
    const b = z.object({ name: z.string().trim().min(1).max(200), favourite: z.boolean() }).partial().parse(await c.req.json());
    if (b.name) run('UPDATE files SET name=?, updated=? WHERE id=?', cleanName(b.name), Date.now(), f.id);
    if (b.favourite !== undefined) run('UPDATE files SET favourite=?, expires_at=CASE WHEN ? THEN NULL ELSE expires_at END WHERE id=?', b.favourite ? 1 : 0, b.favourite ? 1 : 0, f.id); // a favourite is kept
    return c.json(publicFile(getFile(f.id)!));
  })
  .get('/:id/link', (c) => c.json({ url: signUrl(live(c.req.param('id')).id, { ttl: 3600_000 }) }))
  .get('/:id/content', (c) => serve(c.req.raw, live(c.req.param('id')), { inline: true }))
  /** Answers with the image, or 202 while the worker is still making it. */
  .get('/:id/preview/:kind', (c) => {
    const f = live(c.req.param('id'));
    const kind = c.req.param('kind') === 'view' ? 'view' : 'thumb';
    const d = get('SELECT * FROM derivatives WHERE file_id=? AND kind=?', f.id, kind);
    if (d) return serve(c.req.raw, { ...d, name: `${f.name}.${kind === 'view' && d.mime === 'application/pdf' ? 'pdf' : 'webp'}` }, { inline: true, cache: true });
    if (kind === 'view' && INLINE.has(f.mime)) return serve(c.req.raw, f, { inline: true });
    if (!['image', 'pdf', 'video', 'document', 'text'].includes(f.kind) || (kind === 'thumb' && f.kind === 'text')) throw new Http(404, 'No preview for this file type.');
    const j = get<{ status: string }>(`SELECT j.status FROM jobs j, json_each(j.inputs) e WHERE j.tool='file.preview' AND e.value=? AND j.input_name=? ORDER BY j.created DESC LIMIT 1`, f.id, f.name);
    if (j?.status === 'failed') throw new Http(404, 'This file could not be previewed.');
    if (!j || j.status === 'completed' || j.status === 'cancelled') enqueue('file.preview', [f.id], { kind }, { priority: kind === 'view' ? 6 : -5 });
    return c.json({ pending: true }, 202);
  });

/** ZIP downloads are plain navigations, so the file list travels in a short-lived server-side ticket. */
const tickets = ((globalThis as any).__tickets ??= new Map<string, { ids: string[]; exp: number; name: string; shared: boolean }>()) as Map<string, { ids: string[]; exp: number; name: string; shared: boolean }>;
export function zipTicket(ids: string[], name = 'OrbitDrop files.zip', shared = false) {
  const t = id();
  for (const [k, v] of tickets) if (v.exp < Date.now()) tickets.delete(k);
  tickets.set(sha256(t), { ids, exp: Date.now() + 5 * 60_000, name, shared });
  return `/api/zip/${t}`;
}
export const zipDownload = new Hono().get('/:t', (c) => {
  const t = tickets.get(sha256(c.req.param('t')));
  if (!t || t.exp < Date.now()) throw new Http(410, 'This download link has expired. Start the download again.');
  if (!session(c) && !t.shared) throw new Http(401, 'Sign in first.');
  return zip(t.ids.map(getFile).filter((f): f is FileRow => !!f && !f.deleted_at), t.name);
});

export const folders = new Hono()
  .get('/', (c) => c.json(all('SELECT id,parent_id parentId,name FROM folders ORDER BY name COLLATE NOCASE')))
  .post('/', async (c) => {
    const b = z.object({ name: z.string().trim().min(1, 'Enter a folder name.').max(100), parentId: z.string().nullish() }).parse(await c.req.json());
    if (get('SELECT 1 FROM folders WHERE name=? AND parent_id IS ?', b.name, b.parentId ?? null)) throw new Http(409, 'There is already a folder with that name here.');
    const f = id();
    run('INSERT INTO folders(id,parent_id,name,created) VALUES(?,?,?,?)', f, b.parentId ?? null, cleanName(b.name), Date.now());
    return c.json({ id: f });
  })
  .patch('/:id', async (c) => {
    const b = z.object({ name: z.string().trim().min(1).max(100) }).parse(await c.req.json());
    run('UPDATE folders SET name=? WHERE id=?', cleanName(b.name), c.req.param('id'));
    return c.json({ ok: true });
  })
  /** Files inside go to the trash (at top level), never straight to deletion. */
  .delete('/:id', (c) => {
    const tree = `WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT f.id FROM folders f JOIN t ON f.parent_id=t.id)`;
    tx(() => {
      run(`${tree} UPDATE files SET deleted_at=COALESCE(deleted_at,?), folder_id=NULL WHERE folder_id IN (SELECT id FROM t)`, c.req.param('id'), Date.now());
      run('DELETE FROM folders WHERE id=?', c.req.param('id'));
    });
    return c.json({ ok: true });
  });
