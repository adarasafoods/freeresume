import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect } from 'vitest';
import { api } from '../src/server/api';

export const work = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-fx-'));
export const at = (n: string) => path.join(work, n);
export const sh = (cmd: string, args: string[], input?: string) => execFileSync(cmd, args, { encoding: 'utf8', cwd: work, input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
export const py = (code: string, ...args: string[]) => sh(path.resolve('.venv/bin/python'), ['-W', 'ignore', '-c', code, ...args]);

let cookie = '';
export const jar = { get: () => cookie, set: (s: string) => (cookie = s) };
export async function call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const raw = body instanceof Uint8Array;
  const r = await api.fetch(new Request(`http://localhost:3000/api${url}`, { method, headers: { 'x-orbit': '1', host: 'localhost:3000', ...(cookie ? { cookie } : {}), ...(body && !raw ? { 'content-type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body) }));
  const set = r.headers.get('set-cookie');
  if (set?.startsWith('orbit_session=')) cookie = set.split(';')[0];
  return r;
}
export const json = async (method: string, url: string, body?: unknown, headers?: Record<string, string>) => {
  const r = await call(method, url, body, headers);
  return { status: r.status, body: (await r.json()) as any };
};
export async function upload(file: string, name = path.basename(file), extra: object = {}) {
  const data = fs.readFileSync(file);
  const u = (await json('POST', '/uploads', { name, size: data.length, ...extra })).body;
  expect(u.id, JSON.stringify(u)).toBeTruthy();
  for (let i = 0; i < u.chunks; i++) expect((await call('PUT', `/uploads/${u.id}/${i}`, new Uint8Array(data.subarray(i * u.chunkSize, (i + 1) * u.chunkSize)))).status).toBe(200);
  const r = await json('POST', `/uploads/${u.id}/complete`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body as { id: string; name: string; ext: string; kind: string; size: number; sha256: string; mismatch: boolean };
}
const DONE = ['completed', 'failed', 'cancelled'];
export async function wait(batch: string, ms = 80_000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    const b = (await json('GET', `/jobs/${batch}`)).body;
    if (b.jobs.every((j: any) => DONE.includes(j.status))) return b.jobs as any[];
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error('timed out');
}
export async function tool(id: string, files: { id: string }[], options: object = {}) {
  const r = await json('POST', '/jobs', { tool: id, fileIds: files.map((f) => f.id), options });
  if (r.status !== 200) return [{ status: 'refused', error: r.body.error, outputs: [] }] as any[];
  return wait(r.body.id);
}
let n = 0;
export async function save(o: { id: string; name: string; ext: string }) {
  const r = await call('GET', `/files/${o.id}/content`);
  expect(r.status).toBe(200);
  const p = at(`out${n++}.${o.ext}`);
  fs.writeFileSync(p, Buffer.from(await r.arrayBuffer()));
  return p;
}
/** Runs a tool on one input and returns its output paths, failing loudly if it did not complete. */
export async function make(id: string, files: { id: string }[], options: object = {}) {
  const [j] = await tool(id, files, options);
  expect(j.status, `${id} ${JSON.stringify(options)}: ${j.error}`).toBe('completed');
  return { job: j, paths: await Promise.all(j.outputs.map(save)) as string[] };
}
export function boot() {
  let w: ChildProcess;
  beforeAll(async () => {
    await json('POST', '/auth/setup', { email: 'me@example.com', name: 'Test Owner', password: 'correct horse battery' });
    w = startWorker();
    for (let i = 0; i < 400 && !(await json('GET', '/system')).body.worker?.online; i++) await new Promise((r) => setTimeout(r, 100));
  });
  afterAll(() => {
    w?.kill('SIGKILL');
    fs.rmSync(work, { recursive: true, force: true });
  });
  return { kill: () => w.kill('SIGKILL'), restart: () => (w = startWorker()) };
}
export const startWorker = () => spawn(process.execPath, ['--import', 'tsx', 'src/worker/index.ts'], { stdio: ['ignore', process.env.DEBUG ? 'inherit' : 'ignore', 'inherit'], env: process.env });
