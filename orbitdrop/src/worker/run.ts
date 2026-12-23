import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from '../server/config';
import { get, notify, run, tx, type FileRow } from '../server/db';
import { seal } from '../server/crypto';
import { jobOptions, type JobRow } from '../server/jobs';
import { createFile, destroyFile, getFile, readBlob } from '../server/storage';
import { settings } from '../server/settings';
import { completeEnvelope } from '../server/envelopes';
import { TOOL } from '../shared/tools';
import { Ctx, type EngineFn, type Input, type Status } from './context';
import { Cancelled, Fail } from './exec';
import { archiveEngines } from './engines/archive';
import { documentEngines } from './engines/document';
import { imageEngines } from './engines/image';
import { mediaEngines } from './engines/media';
import { ocrEngines } from './engines/ocr';
import { pdfEngines } from './engines/pdf';
import { utilEngines } from './engines/util';

export const engines: Record<string, EngineFn> = { ...imageEngines, ...mediaEngines, ...documentEngines, ...pdfEngines, ...archiveEngines, ...ocrEngines, ...utilEngines };
export const LEASE = 30_000;

async function fetchInput(f: FileRow, dir: string, i: number): Promise<Input> {
  const p = path.join(dir, `in${i}.${f.ext || 'bin'}`);
  await pipeline(await readBlob(f), fs.createWriteStream(p, { mode: 0o600 }));
  const e = path.extname(f.name);
  return { id: f.id, path: p, name: f.name, stem: f.name.slice(0, f.name.length - e.length) || 'file', ext: f.ext, size: f.size, mime: f.mime };
}

export async function runJob(j: JobRow) {
  const stop = new AbortController();
  const dir = fs.mkdtempSync(path.join(config.tmpDir, `job-${j.id}-`));
  let cancelled = false, last = 0;
  // The lease doubles as the cancel check: one small write a second.
  const beat = setInterval(() => {
    const r = get<{ cancel: number }>(`UPDATE jobs SET lease=? WHERE id=? RETURNING cancel`, Date.now() + LEASE, j.id);
    if (!r || r.cancel) {
      cancelled = true;
      stop.abort();
    }
  }, 1000);
  const set = run.bind(null);
  const report = (s: Status | null, p: number | null, m?: string) => {
    if (s) set('UPDATE jobs SET status=?, message=? WHERE id=?', s, m || null, j.id);
    else if (Date.now() - last > 200) {
      last = Date.now();
      set('UPDATE jobs SET progress=MAX(progress,?), message=COALESCE(?,message) WHERE id=?', p, m ?? null, j.id);
    }
  };
  const batch = get<{ privacy: number; internal: number; label: string }>('SELECT * FROM batches WHERE id=?', j.batch_id)!;
  const made: string[] = [];
  try {
    const opts = jobOptions(j);
    const ids = JSON.parse(j.inputs) as string[];
    const inputs: Input[] = [];
    for (const [i, f] of ids.entries()) {
      const row = getFile(f);
      if (!row) throw new Fail('The file was deleted before it could be processed.');
      inputs.push(await fetchInput(row, dir, i));
    }
    const extra: Record<string, Input> = {};
    for (const f of TOOL[j.tool].fields.filter((x) => x.type === 'file' && opts[x.key])) {
      const row = getFile(opts[f.key]);
      if (!row) throw new Fail(`${f.label}: that file no longer exists.`);
      extra[f.key] = await fetchInput(row, dir, 1000 + Object.keys(extra).length);
    }
    const c = new Ctx(dir, inputs, opts, extra, stop.signal, report);
    const r = await engines[j.tool](c);
    if (cancelled) throw new Cancelled();
    report('finalising', null);
    const cfg = settings();
    const expires = batch.privacy ? Date.now() + 3600_000 : cfg.autoDeleteDays ? Date.now() + cfg.autoDeleteDays * 86400_000 : null;
    for (const f of r.files ?? []) {
      if (cancelled) throw new Cancelled();
      made.push((await createFile(fs.createReadStream(f.path), { name: f.name, origin: 'output', jobId: j.id, expires })).id);
    }
    tx(() => {
      set(`UPDATE jobs SET status='completed', progress=100, message=?, outputs=?, result=?, finished=?, lease=NULL WHERE id=?`, r.message ?? null, JSON.stringify(made), r.result === undefined ? null : seal(JSON.stringify(r.result)), Date.now(), j.id);
      if (j.tool === 'sign.finalise') completeEnvelope(opts.envelope, made[0]);
    });
  } catch (e) {
    for (const f of made) await destroyFile(f);
    if (e instanceof Cancelled || cancelled) set(`UPDATE jobs SET status='cancelled', message=NULL, finished=?, lease=NULL WHERE id=?`, Date.now(), j.id);
    else {
      const known = e instanceof Fail;
      if (!known) console.error(`[job ${j.id} ${j.tool}]`, (e as Error).message);
      const text = known ? (e as Error).message : /ENOSPC/.test((e as Error).message) ? 'The server ran out of disk space.' : 'This file could not be processed. It may be damaged or use a feature the converter does not support.';
      set(`UPDATE jobs SET status='failed', error=?, finished=?, lease=NULL WHERE id=?`, text, Date.now(), j.id);
    }
  } finally {
    clearInterval(beat);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await batchDone(j, batch);
}

async function batchDone(j: JobRow, b: { privacy: number; internal: number; label: string }) {
  const open = get<{ n: number }>(`SELECT COUNT(*) n FROM jobs WHERE batch_id=? AND status NOT IN ('completed','failed','cancelled')`, j.batch_id)!.n;
  if (open || b.internal) return;
  const s = get<{ ok: number; bad: number }>(`SELECT SUM(status='completed') ok, SUM(status='failed') bad FROM jobs WHERE batch_id=?`, j.batch_id)!;
  if (s.ok || s.bad) notify(s.bad ? 'error' : 'done', `${b.label}: ${s.ok ? `${s.ok} done` : ''}${s.ok && s.bad ? ', ' : ''}${s.bad ? `${s.bad} failed` : ''}`, j.input_name, '/activity');
  if (b.privacy && !s.bad) {
    // Privacy mode: originals go as soon as everything that needed them has finished.
    const ids = new Set(JSON.parse(get<{ v: string }>(`SELECT json_group_array(value) v FROM jobs, json_each(jobs.inputs) WHERE batch_id=?`, j.batch_id)!.v) as string[]);
    for (const f of ids) {
      const busy = get(`SELECT 1 FROM jobs, json_each(jobs.inputs) e WHERE e.value=? AND status NOT IN ('completed','failed','cancelled')`, f);
      if (!busy) await destroyFile(f);
    }
  }
}
