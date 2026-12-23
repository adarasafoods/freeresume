import { Hono } from 'hono';
import { z, ZodError } from 'zod';
import { config } from '../config';
import { all, get, kvGet, run, type FileRow } from '../db';
import { id } from '../crypto';
import { enqueue, publicJob, UserError, type JobRow } from '../jobs';
import { mailReady } from '../mail';
import { scanReady } from '../scan';
import { settings, updateSettings } from '../settings';
import { publicFile, storageUsed } from '../storage';
import { parseOptions, TOOL } from '../../shared/tools';
import { account, publicAuth } from './auth';
import { files, folders, uploads, zipDownload } from './files';
import { downloads, publicShare, shares } from './shares';
import { certificates, envelopes, publicSign, signatures } from './signing';
import { Http, isId, session } from './util';

type Worker = { engines: Record<string, boolean>; langs: string[]; isolated: boolean; at: number };
const worker = () => {
  const w = kvGet<Worker>('worker');
  return { online: !!w && Date.now() - w.at < 20_000, engines: w?.engines ?? {}, langs: w?.langs ?? [], isolated: !!w?.isolated };
};
const batchView = (b: any, results = false) => ({
  id: b.id, tool: b.tool, label: b.label, options: JSON.parse(b.options), privacy: !!b.privacy, created: b.created,
  jobs: all<JobRow>('SELECT * FROM jobs WHERE batch_id=? ORDER BY created', b.id).map((j) => publicJob(j, results)),
});

const jobs = new Hono()
  .post('/', async (c) => {
    const b = z.object({ tool: z.string(), fileIds: z.array(z.string().refine(isId)).max(5000).default([]), options: z.record(z.string(), z.unknown()).default({}), privacy: z.boolean().optional(), label: z.string().max(80).optional() }).parse(await c.req.json());
    const w = worker();
    const miss = TOOL[b.tool]?.needs.filter((n) => w.online && !w.engines[n]);
    if (miss?.length) throw new Http(503, `${TOOL[b.tool].name} is awaiting configuration: ${miss.join(', ')} is not installed on the server.`);
    const bid = enqueue(b.tool, b.fileIds, b.options, { privacy: b.privacy ?? settings().privacy, label: b.label });
    return c.json(batchView(get('SELECT * FROM batches WHERE id=?', bid)));
  })
  .get('/active', (c) => c.json(all(`SELECT * FROM batches WHERE internal=0 AND id IN (SELECT batch_id FROM jobs WHERE status NOT IN ('completed','failed','cancelled')) ORDER BY created DESC`).map((b) => batchView(b))))
  .get('/', (c) => {
    const q = c.req.query('q') ?? '', n = Math.min(100, Number(c.req.query('limit')) || 30), off = Number(c.req.query('offset')) || 0;
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = all(`SELECT * FROM batches WHERE internal=0 AND (?='' OR label LIKE ? ESCAPE '\\' OR id IN (SELECT batch_id FROM jobs WHERE input_name LIKE ? ESCAPE '\\')) ORDER BY created DESC LIMIT ? OFFSET ?`, q, like, like, n + 1, off);
    return c.json({ items: rows.slice(0, n).map((b) => batchView(b)), more: rows.length > n });
  })
  .get('/last/:tool', (c) => c.json(JSON.parse(get<{ options: string }>('SELECT options FROM batches WHERE tool=? AND internal=0 ORDER BY created DESC LIMIT 1', c.req.param('tool'))?.options ?? 'null')))
  .get('/:id', (c) => {
    const b = get('SELECT * FROM batches WHERE id=?', c.req.param('id'));
    if (!b) throw new Http(404, 'That job no longer exists.');
    return c.json(batchView(b, true));
  })
  .post('/:id/cancel', (c) => {
    const now = Date.now(), x = c.req.param('id');
    run(`UPDATE jobs SET status='cancelled', finished=? WHERE status='waiting' AND (id=? OR batch_id=?)`, now, x, x);
    run(`UPDATE jobs SET cancel=1 WHERE status NOT IN ('completed','failed','cancelled') AND (id=? OR batch_id=?)`, x, x);
    return c.json({ ok: true });
  })
  .post('/:id/retry', (c) => {
    const x = c.req.param('id');
    const r = run(`UPDATE jobs SET status='waiting', error=NULL, message=NULL, progress=0, attempts=0, cancel=0, started=NULL, finished=NULL WHERE status IN ('failed','cancelled') AND length(options)>0 AND (id=? OR batch_id=?)`, x, x);
    if (!r.changes) throw new Http(409, 'Nothing can be retried. Settings of older jobs are cleared after a day: start it again from the tool.');
    return c.json({ ok: true });
  })
  .delete('/:id', (c) => {
    const x = c.req.param('id');
    if (get(`SELECT 1 FROM jobs WHERE batch_id=? AND status NOT IN ('completed','failed','cancelled','waiting')`, x)) throw new Http(409, 'Cancel it first.');
    run('DELETE FROM batches WHERE id=?', x);
    return c.json({ ok: true });
  })
  .delete('/', (c) => {
    run(`DELETE FROM batches WHERE internal=0 AND NOT EXISTS (SELECT 1 FROM jobs WHERE batch_id=batches.id AND status NOT IN ('completed','failed','cancelled'))`);
    return c.json({ ok: true });
  });

const presets = new Hono()
  .get('/:tool', (c) => c.json(all('SELECT id,name,options FROM presets WHERE tool=? ORDER BY name', c.req.param('tool')).map((p) => ({ ...p, options: JSON.parse(p.options) }))))
  .post('/', async (c) => {
    const b = z.object({ tool: z.string(), name: z.string().trim().min(1, 'Name the preset.').max(60), options: z.record(z.string(), z.unknown()) }).parse(await c.req.json());
    const t = TOOL[b.tool];
    if (!t) throw new Http(400, 'Unknown tool.');
    const clean: Record<string, unknown> = {};
    for (const f of t.fields) if (!['password', 'json', 'file', 'crop'].includes(f.type) && b.options[f.key] !== undefined) clean[f.key] = b.options[f.key];
    parseOptions({ ...t, fields: t.fields.map((f) => ({ ...f, required: false })) }, clean);
    run('INSERT INTO presets(id,tool,name,options,created) VALUES(?,?,?,?,?)', id(), b.tool, b.name, JSON.stringify(clean), Date.now());
    return c.json({ ok: true });
  })
  .delete('/:id', (c) => {
    run('DELETE FROM presets WHERE id=?', c.req.param('id'));
    return c.json({ ok: true });
  });

const system = new Hono()
  .get('/', (c) => c.json({ worker: worker(), mail: mailReady(), scanner: scanReady(), storage: config.s3 ? 's3' : 'local', tsa: !!config.tsaUrl, appUrl: config.appUrl, maxFileMb: Math.round(config.maxFileBytes / 1024 / 1024) }))
  .get('/storage', (c) => c.json({ used: storageUsed(), quota: config.storageQuotaBytes, trash: get('SELECT COALESCE(SUM(size),0) n FROM files WHERE deleted_at IS NOT NULL')!.n, kinds: all('SELECT kind, COUNT(*) count, SUM(size) size FROM files WHERE deleted_at IS NULL AND hidden=0 GROUP BY kind ORDER BY size DESC') }))
  .get('/notifications', (c) => c.json({ unread: get('SELECT COUNT(*) n FROM notifications WHERE read=0')!.n, items: all('SELECT * FROM notifications ORDER BY id DESC LIMIT 40') }))
  .post('/notifications/read', (c) => {
    run('UPDATE notifications SET read=1 WHERE read=0');
    return c.json({ ok: true });
  })
  .get('/audit', (c) => c.json(all('SELECT at,event,detail,ip FROM audit ORDER BY id DESC LIMIT 200')))
  .get('/recent', (c) => c.json(all<FileRow>('SELECT * FROM files WHERE hidden=0 AND deleted_at IS NULL ORDER BY created DESC LIMIT 12').map(publicFile)))
  .get('/settings', (c) => c.json(settings()))
  .patch('/settings', async (c) => c.json(updateSettings(await c.req.json())));

const guarded = new Hono()
  .use('*', async (c, next) => {
    if (!session(c)) throw new Http(401, 'Please sign in.', 'signin');
    await next();
  })
  .route('/account', account).route('/uploads', uploads).route('/files', files).route('/folders', folders).route('/jobs', jobs).route('/presets', presets).route('/shares', shares)
  .route('/signatures', signatures).route('/certificates', certificates).route('/envelopes', envelopes).route('/system', system);

const own = new URL(config.appUrl);
export const api = new Hono().basePath('/api');
api.use('*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    // CSRF: SameSite cookies, plus a header no cross-site form can send, plus an Origin check.
    const o = c.req.header('origin');
    if (c.req.header('x-orbit') !== '1' || (o && new URL(o).host !== c.req.header('host') && new URL(o).host !== own.host)) throw new Http(403, 'This request came from another site and was refused.');
  }
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});
api.get('/health', (c) => c.json({ ok: !!get('SELECT 1 ok'), worker: worker().online }));
api.route('/auth', publicAuth).route('/share', publicShare).route('/signing', publicSign).route('/dl', downloads).route('/zip', zipDownload);
api.route('/', guarded);
api.notFound((c) => c.json({ error: 'Not found.' }, 404));
api.onError((e, c) => {
  if (e instanceof Http) return c.json({ error: e.message, code: e.code }, e.status);
  if (e instanceof UserError) return c.json({ error: e.message }, 400);
  if (e instanceof ZodError) return c.json({ error: e.issues[0]?.message ?? 'That request is not valid.' }, 400);
  if (e instanceof SyntaxError) return c.json({ error: 'That request is not valid.' }, 400);
  console.error('[api]', c.req.method, c.req.path, e);
  return c.json({ error: 'Something went wrong on the server. Try again.' }, 500);
});
