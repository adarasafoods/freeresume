'use client';
import { accepts, parseOptions, TOOL, type Options } from '@/shared/tools';
import type { AskMeta } from '@/shared/wire';
import { ApiError, type BatchT, type JobT } from '../api';
import { convert, Dropped, Stopped } from './convert';
import { all, blobOf, get, newId, over, patch, put, putView, tx, type Batch, type FileRow, type Job } from './db';
import { addFile, cleanup, DAY, destroy, settings } from './files';

const SECRET = new Set(['password', 'user', 'owner']);
const SPACE = 3600_000;
const running = new Map<string, AbortController>();
const bus = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('orbit-jobs');
if (bus) bus.onmessage = (e) => running.get(e.data.cancel)?.abort();

export async function enqueue(toolId: string, ids: string[], raw: unknown, o: { privacy?: boolean; priority?: number; label?: string } = {}) {
  const t = TOOL[toolId];
  if (!t || toolId === 'sign.finalise') throw new ApiError('Unknown tool.', 400);
  let options: Options;
  try { options = parseOptions(t, raw); } catch (e) { throw new ApiError((e as Error).message, 400); }
  const files: FileRow[] = [];
  for (const i of new Set(ids)) {
    const f = await get('files', i);
    if (!f || f.deletedAt) throw new ApiError('One of the files no longer exists.', 404);
    files.push(f);
  }
  if (t.mode !== 'none') {
    if (!files.length) throw new ApiError('Add a file first.', 400);
    if (files.length < (t.min ?? 1)) throw new ApiError(`${t.name} needs at least ${t.min} files.`, 400);
    if (t.mode === 'all' && t.max && files.length > t.max) throw new ApiError(`${t.name} takes ${t.max} files.`, 400);
    for (const f of files) if (!accepts(t, f.ext)) {
      const named = f.name.split('.').pop()?.toLowerCase();
      throw new ApiError(named && named !== f.ext && accepts(t, named) ? `${f.name} is named .${named}, but its content is ${f.ext ? f.ext.toUpperCase() : 'not a known format'}. It may be damaged or misnamed.` : `${t.name} cannot open ${f.name}.`, 400);
    }
  }
  const now = Date.now(), batch: Batch = {
    id: newId(), tool: t.id, label: o.label ?? t.name, options: Object.fromEntries(Object.entries(options).filter(([k, v]) => !SECRET.has(k) && typeof v !== 'object')), internal: !!t.internal && !o.label, privacy: !!o.privacy, created: now,
  };
  const jobs = (t.mode === 'each' ? files.map((f) => [f]) : [files]).map((set, i): Job => ({
    id: newId(), batchId: batch.id, tool: t.id, inputs: set.map((f) => f.id), name: set.length > 1 ? `${set.length} files` : (set[0]?.name ?? t.name), size: set.reduce((n, f) => n + f.size, 0), options, status: 'waiting', priority: o.priority ?? (t.internal ? 5 : 0),
    progress: 0, message: null, error: null, outputs: [], result: null, tries: 0, created: now + i, started: null, finished: null,
  }));
  await tx(['batches', 'jobs'], 'readwrite', (g) => { g('batches').put(batch); jobs.forEach((j) => g('jobs').put(j)); });
  void pump();
  return batch;
}
export async function view(b: Batch, jobs: Job[], results = false): Promise<BatchT> {
  const out: JobT[] = [];
  for (const j of jobs.filter((x) => x.batchId === b.id).sort((x, y) => x.created - y.created)) {
    const files = (await Promise.all(j.outputs.map((f) => get('files', f)))).filter((f): f is FileRow => !!f && !f.deletedAt);
    const spent = j.started && !j.finished ? (Date.now() - j.started) / 1000 : 0;
    out.push({
      id: j.id, batchId: j.batchId, tool: j.tool, inputs: j.inputs, name: j.name, size: j.size, status: j.status, progress: Math.round(j.progress), message: j.message, error: j.error, eta: j.progress >= 10 && spent > 2 ? Math.round((spent / j.progress) * (100 - j.progress)) : null,
      created: j.created, started: j.started, finished: j.finished, outputs: files.map(({ id, name, ext, mime, kind, size, expiresAt }) => ({ id, name, ext, mime, kind, size, expiresAt })), result: results ? j.result : null,
    });
  }
  return { id: b.id, tool: b.tool, label: b.label, options: b.options, privacy: b.privacy, created: b.created, jobs: out };
}
const mine = (x: string) => (j: Job) => j.id === x || j.batchId === x;
export async function cancel(x: string) {
  for (const j of (await all('jobs')).filter(mine(x)).filter((j) => !over(j.status))) {
    await patch('jobs', j.id, (r) => (r.status === 'waiting' ? { status: 'cancelled', finished: Date.now() } : undefined));
    running.get(j.id)?.abort();
    bus?.postMessage({ cancel: j.id });
  }
}
export async function retry(x: string) {
  let n = 0;
  for (const j of (await all('jobs')).filter(mine(x))) if (await patch('jobs', j.id, (r) => (['failed', 'cancelled'].includes(r.status) && r.options ? { status: 'waiting', error: null, message: null, progress: 0, tries: 0, started: null, finished: null } : undefined))) n++;
  if (!n) throw new ApiError('Nothing can be retried. Settings of older jobs are cleared after a day: start it again from the tool.', 409);
  void pump();
}
export const notify = (kind: string, title: string, body: string, link = '') => put('notes', { id: Date.now() + Math.random(), kind, title, body, link, at: Date.now(), read: 0 });

/** Resolves when the app is in front and online again. */
function awake(signal: AbortSignal) {
  const ready = () => document.visibilityState === 'visible' && navigator.onLine;
  return new Promise<void>((res, rej) => {
    const look = () => { if (signal.aborted) { off(); rej(new Stopped()); } else if (ready()) { off(); setTimeout(res, 800); } };
    const off = () => { document.removeEventListener('visibilitychange', look); removeEventListener('online', look); signal.removeEventListener('abort', look); };
    document.addEventListener('visibilitychange', look); addEventListener('online', look); signal.addEventListener('abort', look);
    look();
  });
}
async function run(j: Job, signal: AbortSignal) {
  const set = (p: Partial<Job>) => patch('jobs', j.id, () => p);
  const batch = (await get('batches', j.batchId))!;
  const made: string[] = [];
  let last = 0, top = 0;
  try {
    if (!j.options) throw new Error('The settings of this job have been cleared. Start it again from the tool.');
    const t = TOOL[j.tool], blobs: Blob[] = [];
    const attach = async (id: string, why: string) => {
      const f = await get('files', id), b = f && (await blobOf(id));
      if (!f || !b) throw new Error(why);
      blobs.push(b);
      return { id, name: f.name, ext: f.ext, mime: f.mime };
    };
    const meta: AskMeta = { tool: j.tool, options: j.options, inputs: [], extra: [] };
    for (const i of j.inputs) meta.inputs.push(await attach(i, 'The file was deleted before it could be processed.'));
    for (const f of t.fields) if (f.type === 'file' && j.options[f.key]) meta.extra.push({ key: f.key, ...(await attach(j.options[f.key], `${f.label}: that file no longer exists.`)) });
    if (j.tool === 'pdf.certsign') {
      const c = await get('certs', j.options.cert);
      if (c) meta.cert = { p12: c.p12, pass: c.pass, subject: c.subject, self_signed: c.selfSigned ? 1 : 0 };
    }
    let r: Awaited<ReturnType<typeof convert>> | undefined;
    for (let n = 0; !r; n++) {
      try {
        r = await convert(meta, blobs, signal, (m) => {
          if (m.status) void set({ status: m.status, message: m.message || null });
          else if (m.message !== undefined || m.progress !== undefined) {
            if (Date.now() - last < 200) return;
            last = Date.now();
            top = Math.max(top, m.progress ?? 0);
            void set({ progress: top, ...(m.message !== undefined ? { message: m.message } : {}) });
          }
        });
      } catch (e) {
        if (!(e instanceof Dropped)) throw e;
        if (n >= 3) throw new Error('The connection to the converter kept dropping. Check your connection, keep OrbitDrop open while it works, and try again.');
        await set({ message: navigator.onLine ? 'reconnecting' : 'waiting for a connection' });
        await awake(signal);
      }
    }
    if (signal.aborted) throw new Stopped();
    await set({ status: 'finalising', message: null });
    const s = await settings(), expires = batch.privacy ? Date.now() + SPACE : s.autoDeleteDays ? Date.now() + s.autoDeleteDays * DAY : null;
    for (const [i, f] of r.meta.files.entries()) {
      if (signal.aborted) throw new Stopped();
      made.push((await addFile(r.files[i], { name: f.name, origin: 'output', expires })).id);
    }
    if (r.meta.preview) await putView(j.inputs[0], j.options.kind, r.files[r.meta.files.length].slice(0, undefined, r.meta.preview.mime));
    // A job that is done needs its options no longer, and they may hold a password.
    await set({ status: 'completed', progress: 100, message: r.meta.message ?? null, outputs: made, result: r.meta.result ?? null, finished: Date.now(), options: null });
  } catch (e) {
    if (made.length) await destroy(...made);
    const stopped = e instanceof Stopped || signal.aborted;
    await set({ status: stopped ? 'cancelled' : 'failed', message: null, error: stopped ? null : (e as Error).message, finished: Date.now() });
  }
  const sib = (await all('jobs')).filter((x) => x.batchId === batch.id);
  if (batch.internal || sib.some((x) => !over(x.status))) return;
  const ok = sib.filter((x) => x.status === 'completed').length, bad = sib.filter((x) => x.status === 'failed').length;
  if (ok || bad) await notify(bad ? 'error' : 'done', `${batch.label}: ${ok ? `${ok} done` : ''}${ok && bad ? ', ' : ''}${bad ? `${bad} failed` : ''}`, j.name, '/activity');
  if (batch.privacy && !bad) {
    // Privacy mode: originals go as soon as everything that needed them has finished.
    const busy = new Set((await all('jobs')).filter((x) => !over(x.status)).flatMap((x) => x.inputs));
    await destroy(...new Set(sib.flatMap((x) => x.inputs).filter((f) => !busy.has(f))));
  }
}
/** Holding a lock per job tells other tabs that it is being looked after. When a tab dies, its jobs are picked up again. */
const hold = (id: string, fn: () => Promise<void>) => (navigator.locks ? navigator.locks.request(`orbit-job-${id}`, { ifAvailable: true }, async (l) => { if (l) await fn(); }) : fn());
let pumping = false, again = false;
export async function pump() {
  if (pumping) return void (again = true);
  pumping = true;
  try {
    do {
      again = false;
      const todo = (await all('jobs')).filter((j) => !over(j.status) && !running.has(j.id)).sort((a, b) => b.priority - a.priority || a.created - b.created);
      for (const j of todo) {
        if (running.size >= 2) break;
        const ctl = new AbortController();
        running.set(j.id, ctl);
        void hold(j.id, async () => {
          const now = await get('jobs', j.id);
          if (!now || over(now.status)) return;
          if (now.tries >= 3) return void (await patch('jobs', j.id, () => ({ status: 'failed', finished: Date.now(), error: 'OrbitDrop was closed several times before this finished. Keep it open while it works.' })));
          const next = await patch('jobs', j.id, (r) => (over(r.status) ? undefined : { status: 'analysing', started: Date.now(), finished: null, progress: 0, message: null, error: null, tries: r.tries + 1 }));
          if (next) await run(next, ctl.signal);
        }).catch((e) => console.error('[jobs]', e)).finally(() => { running.delete(j.id); void pump(); });
      }
    } while (again);
  } finally { pumping = false; }
}
let started = false;
/** Called once per page: carries on with unfinished work and removes what has expired. */
export function start() {
  if (started) return;
  started = true;
  const tidy = () => (navigator.locks ? navigator.locks.request('orbit-tidy', { ifAvailable: true }, async (l) => { if (l) await cleanup(); }) : cleanup()).catch(() => {});
  void tidy(); void pump();
  setInterval(() => { if (document.visibilityState === 'visible') { void tidy(); void pump(); } }, 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void pump(); });
  addEventListener('beforeunload', (e) => { if (running.size) e.preventDefault(); });
}
