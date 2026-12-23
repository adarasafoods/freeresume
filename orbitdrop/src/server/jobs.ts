import { all, get, run, tx, type FileRow } from './db';
import { id, open, seal } from './crypto';
import { accepts, parseOptions, TOOL, type Options } from '../shared/tools';

export type JobRow = {
  id: string; batch_id: string; tool: string; inputs: string; input_name: string; input_size: number; options: Buffer; status: string; progress: number;
  message: string | null; error: string | null; outputs: string; result: Buffer | null; cancel: number; attempts: number; lease: number | null;
  created: number; started: number | null; finished: number | null;
};
export class UserError extends Error {}

const SECRET = new Set(['password', 'user', 'owner']);

/** Options are sealed in the queue because they can hold passwords, and history keeps a copy without them. */
export function enqueue(toolId: string, fileIds: string[], raw: unknown, o: { privacy?: boolean; priority?: number; label?: string } = {}) {
  const t = TOOL[toolId];
  if (!t) throw new UserError('Unknown tool.');
  let options: Options;
  try {
    options = parseOptions(t, raw);
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  const files = [...new Set(fileIds)].map((f) => {
    const r = get<FileRow>('SELECT * FROM files WHERE id=? AND deleted_at IS NULL', f);
    if (!r) throw new UserError('One of the files no longer exists.');
    return r;
  });
  if (t.mode !== 'none') {
    if (!files.length) throw new UserError('Add a file first.');
    if (files.length < (t.min ?? 1)) throw new UserError(`${t.name} needs at least ${t.min} files.`);
    if (t.mode === 'all' && t.max && files.length > t.max) throw new UserError(`${t.name} takes ${t.max} files.`);
    for (const f of files) {
      if (!accepts(t, f.ext)) {
        const named = f.name.split('.').pop()?.toLowerCase();
        throw new UserError(
          named && named !== f.ext && accepts(t, named)
            ? `${f.name} is named .${named}, but its content is ${f.ext ? f.ext.toUpperCase() : 'not a known format'}. It may be damaged or misnamed.`
            : `${t.name} cannot open ${f.name}.`,
        );
      }
    }
  }
  const batch = id();
  const now = Date.now();
  const shown = Object.fromEntries(Object.entries(options).filter(([k, v]) => !SECRET.has(k) && typeof v !== 'object'));
  tx(() => {
    run('INSERT INTO batches(id,tool,label,options,internal,privacy,created) VALUES(?,?,?,?,?,?,?)', batch, t.id, o.label ?? t.name, JSON.stringify(shown), t.internal && !o.label ? 1 : 0, o.privacy ? 1 : 0, now);
    const sets = t.mode === 'each' ? files.map((f) => [f]) : [files];
    sets.forEach((set, i) =>
      run(
        `INSERT INTO jobs(id,batch_id,tool,inputs,input_name,input_size,options,status,priority,created) VALUES(?,?,?,?,?,?,?,'waiting',?,?)`,
        id(), batch, t.id, JSON.stringify(set.map((f) => f.id)), set.length > 1 ? `${set.length} files` : (set[0]?.name ?? t.name), set.reduce((n, f) => n + f.size, 0),
        seal(JSON.stringify(options)), o.priority ?? (t.internal ? 5 : 0), now + i,
      ),
    );
  });
  return batch;
}

export function claim(leaseMs: number): JobRow | undefined {
  const now = Date.now();
  return get<JobRow>(
    `UPDATE jobs SET status='analysing', started=?, lease=?, attempts=attempts+1, progress=0, message=NULL, error=NULL
     WHERE id=(SELECT id FROM jobs WHERE status='waiting' ORDER BY priority DESC, created LIMIT 1) RETURNING *`,
    now, now + leaseMs,
  );
}

/** A worker that died stops renewing its lease. Its jobs go back in the queue once, then fail with a reason. */
export function recoverLost() {
  const now = Date.now();
  const busy = `status IN ('analysing','processing','converting','finalising') AND lease < ${now}`;
  run(`UPDATE jobs SET status='failed', finished=?, error='Processing stopped twice before finishing. The file may be too large for this machine.' WHERE ${busy} AND attempts>=2`, now);
  run(`UPDATE jobs SET status='waiting', message='Restarted after an interruption', lease=NULL WHERE ${busy}`);
}

/** Median speed of the last runs of the same tool, so the estimate reflects this machine. */
export function eta(j: JobRow): number | null {
  if (!j.started || j.finished) return null;
  const spent = (Date.now() - j.started) / 1000;
  if (j.progress >= 10 && spent > 2) return Math.round((spent / j.progress) * (100 - j.progress));
  const past = all<{ r: number }>(
    `SELECT (finished-started)*1.0/MAX(input_size,1) r FROM jobs WHERE tool=? AND status='completed' AND finished>started ORDER BY finished DESC LIMIT 15`, j.tool,
  ).map((x) => x.r).sort((a, b) => a - b);
  if (past.length < 3) return null;
  return Math.max(1, Math.round((past[past.length >> 1] * j.input_size) / 1000 - spent));
}

export function publicJob(j: JobRow, withResult = true) {
  const outs = (JSON.parse(j.outputs) as string[]).map((f) => get<FileRow>('SELECT * FROM files WHERE id=? AND deleted_at IS NULL', f)).filter((f) => !!f);
  return {
    id: j.id, batchId: j.batch_id, tool: j.tool, inputs: JSON.parse(j.inputs) as string[], name: j.input_name, size: j.input_size, status: j.status, progress: Math.round(j.progress),
    message: j.message, error: j.error, eta: eta(j), created: j.created, started: j.started, finished: j.finished,
    outputs: outs.map((f) => ({ id: f.id, name: f.name, ext: f.ext, mime: f.mime, kind: f.kind, size: f.size, expiresAt: f.expires_at })),
    result: withResult && j.result ? JSON.parse(open(j.result).toString()) : null,
  };
}
export const jobOptions = (j: JobRow): Options => JSON.parse(open(j.options).toString());
