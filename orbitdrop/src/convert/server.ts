/**
 * The converter for the version that keeps files on the device. It has no database and no storage: each
 * connection brings one job, and its folder is deleted when the connection ends, however it ends.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer, type WebSocket } from 'ws';
import { config } from '../server/config';
import { cleanName } from '../shared/names';
import { parseOptions, TOOL } from '../shared/tools';
import { CERT_MAKE, CERT_READ, SLICE, type Asked, type AskMeta, type Caps, type TellMeta, type Told } from '../shared/wire';
import { Ctx, type Input, type Result } from '../worker/context';
import { portable } from '../worker/engines';
import { Cancelled, explain, Fail, isolated, probe } from '../worker/exec';

const CODE = process.env.ORBIT_ACCESS_CODE ?? '';
const MAX = (Number(process.env.MAX_JOB_MB) || 1024) * 1024 * 1024;
/** Vercel's free plan ends a connection after 300 seconds, so the job is stopped with an explanation just before. */
const LIMIT = (Number(process.env.JOB_SECONDS) || 285) * 1000;
const capsFile = path.join(config.root, 'caps.json');
const known = fs.existsSync(capsFile) ? JSON.parse(fs.readFileSync(capsFile, 'utf8')) : probe();
const caps: Caps = { engines: known.engines, langs: known.langs, isolated: isolated(), tsa: !!config.tsaUrl, maxJobMb: MAX / 1024 / 1024 };

const digest = (s: string) => crypto.createHash('sha256').update(s).digest();
const allowed = (s: unknown) => CODE.length >= 12 && typeof s === 'string' && crypto.timingSafeEqual(digest(s), digest(CODE));

// One shared processor: large engines run alone, small ones two at a time.
let load = 0;
const queue: { n: number; go: () => void }[] = [];
const next = () => {
  while (queue.length && load + queue[0].n <= 2) {
    const q = queue.shift()!;
    load += q.n;
    q.go();
  }
};
const HEAVY = new Set(['libreoffice', 'chromium', 'bgmodel', 'tesseract', 'ffmpeg', 'pdf2docx']);
async function turn<T>(n: number, signal: AbortSignal, fn: () => Promise<T>) {
  await new Promise<void>((res, rej) => {
    const q = { n, go: res };
    queue.push(q);
    signal.addEventListener('abort', () => {
      const i = queue.indexOf(q);
      if (i >= 0) queue.splice(i, 1);
      rej(new Cancelled());
    });
    next();
  });
  try {
    return await fn();
  } finally {
    load -= n;
    next();
  }
}

/** Collects the announced parts into files, slowing the sender down when the disk is slower. */
class Parts {
  private i = -1;
  private left = 0;
  private out: fs.WriteStream | null = null;
  private closed: Promise<unknown>[] = [];
  readonly paths: string[] = [];
  private finish!: () => void;
  private fail!: (e: Error) => void;
  readonly done = new Promise<void>((res, rej) => ([this.finish, this.fail] = [res, rej]));
  constructor(private dir: string, private bytes: number[], private ws: WebSocket) {
    this.done.catch(() => {});
    this.step();
  }
  private step() {
    this.out?.end();
    if (++this.i >= this.bytes.length) return void Promise.all(this.closed).then(this.finish);
    this.left = this.bytes[this.i];
    const p = path.join(this.dir, `part${this.i}`);
    this.paths.push(p);
    this.out = fs.createWriteStream(p, { mode: 0o600 });
    this.out.on('error', this.fail);
    this.closed.push(new Promise((r) => this.out!.once('close', r)));
    if (!this.left) this.step();
  }
  take(b: Buffer) {
    while (b.length) {
      if (this.i >= this.bytes.length) return this.fail(new Error('more data than announced'));
      const n = Math.min(this.left, b.length), out = this.out!;
      if (!out.write(b.subarray(0, n))) {
        // A stream that is about to end never drains, and a paused socket never reports that it closed.
        const go = () => { out.off('drain', go).off('close', go); this.ws.resume(); };
        this.ws.pause();
        out.once('drain', go).once('close', go);
      }
      b = b.subarray(n);
      if (!(this.left -= n)) this.step();
    }
  }
}

const wait = (ws: WebSocket) => new Promise<void>((r) => setTimeout(r, ws.bufferedAmount ? 10 : 0));
async function send(ws: WebSocket, parts: (string | Buffer)[]) {
  const size = (p: string | Buffer) => (typeof p === 'string' ? fs.statSync(p).size : p.length);
  ws.send(JSON.stringify({ bytes: parts.map(size) } satisfies Told));
  for (const p of parts) {
    const slices = typeof p === 'string' ? fs.createReadStream(p, { highWaterMark: SLICE }) : Array.from({ length: Math.ceil(p.length / SLICE) }, (_, i) => p.subarray(i * SLICE, (i + 1) * SLICE));
    for await (const b of slices) {
      if (ws.readyState !== ws.OPEN) throw new Cancelled();
      ws.send(b as Buffer);
      while (ws.bufferedAmount > 8 * SLICE && ws.readyState === ws.OPEN) await wait(ws);
    }
  }
}

async function work(ws: WebSocket, dir: string, got: Parts, signal: AbortSignal, tell: (t: Told) => void) {
  await got.done;
  const meta = JSON.parse(fs.readFileSync(got.paths[0], 'utf8')) as AskMeta;
  const cert = meta.tool === CERT_MAKE || meta.tool === CERT_READ, tool = TOOL[meta.tool];
  const engine = Object.hasOwn(portable, meta.tool) ? portable[meta.tool] : undefined;
  if (!cert && (!tool || !engine)) throw new Fail('Unknown tool.');
  const job = path.join(dir, 'job');
  fs.mkdirSync(job, { mode: 0o700 });
  const all = [...meta.inputs, ...meta.extra].map((f, i): Input => {
    const src = got.paths[i + 1], ext = /^[a-z0-9]{1,8}$/.test(f.ext) ? f.ext : '', p = path.join(job, `in${i}.${ext || 'bin'}`);
    if (!src) throw new Fail('A file is missing.');
    fs.renameSync(src, p);
    const name = cleanName(String(f.name)), e = path.extname(name);
    return { id: String(f.id), path: p, name, stem: name.slice(0, name.length - e.length) || 'file', ext, size: fs.statSync(p).size, mime: String(f.mime) };
  });
  let last = 0, preview: { mime: string; path: string } | undefined;
  const c = new Ctx(
    job, all.slice(0, meta.inputs.length), cert ? meta.options : options(meta), Object.fromEntries(meta.extra.map((f, i) => [f.key, all[meta.inputs.length + i]])), signal,
    (s, p, message) => {
      if (s) tell({ status: s, message });
      else if (Date.now() - last > 250) {
        last = Date.now();
        tell({ progress: p ?? 0, message });
      }
    },
    {
      cert: () => meta.cert,
      preview: async (_id, _kind, mime, data: Readable) => {
        const p = path.join(dir, 'preview');
        await pipeline(data, fs.createWriteStream(p));
        preview = { mime, path: p };
      },
    },
  );
  const heavy = tool?.needs.some((n) => HEAVY.has(n)) || ['document', 'video'].includes(tool?.cat) || meta.tool === 'file.preview';
  const r: Result = await turn(heavy ? 2 : 1, signal, async () => (cert ? { result: await c.py('sign.py', meta.tool === CERT_MAKE ? 'make' : 'read', meta.options) } : engine!(c)));
  if (signal.aborted) throw new Cancelled();
  tell({ status: 'finalising' });
  const files = r.files ?? [];
  const head: TellMeta = { files: files.map((f) => ({ name: f.name })), preview: preview && { mime: preview.mime }, result: r.result, message: r.message };
  await send(ws, [Buffer.from(JSON.stringify(head)), ...files.map((f) => f.path), ...(preview ? [preview.path] : [])]);
}
function options(m: AskMeta) {
  try {
    return parseOptions(TOOL[m.tool], m.options);
  } catch (e) {
    throw new Fail((e as Error).message);
  }
}

function connection(ws: WebSocket) {
  const stop = new AbortController(), dir = fs.mkdtempSync(path.join(config.tmpDir, 'job-'));
  let parts: Parts | null = null, late = false;
  const tell = (t: Told) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(t));
  const end = (t: Told) => (tell(t), ws.close());
  const beat = setInterval(() => tell({}), 10_000);
  const timer = setTimeout(() => {
    late = true;
    stop.abort();
    end({ error: `This took longer than the ${Math.round(LIMIT / 60_000)} minutes one conversion may take here. Try a smaller file, a shorter clip or a faster setting.` });
  }, LIMIT);
  ws.on('error', () => {});
  ws.on('close', () => {
    clearInterval(beat);
    clearTimeout(timer);
    stop.abort();
    // Engines are killed on abort; the second pass catches a file one of them was still writing.
    fs.rmSync(dir, { recursive: true, force: true });
    setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 1500);
  });
  ws.on('message', (data, binary) => {
    if (binary) return parts?.take(data as Buffer);
    if (parts || ws.readyState !== ws.OPEN) return;
    let a: Asked;
    try {
      a = JSON.parse(String(data));
    } catch {
      return ws.close();
    }
    if (!allowed(a?.code)) return end({ error: 'The access code is not right.', denied: true });
    if (!Array.isArray(a.bytes) || !a.bytes.length || a.bytes.length > 5002 || !a.bytes.every((n) => Number.isSafeInteger(n) && n >= 0)) return ws.close();
    if (a.bytes.reduce((x, y) => x + y, 0) > MAX || a.bytes[0] > 100e6) return end({ error: `One conversion can take up to ${Math.round(MAX / 1024 / 1024)} MB.` });
    parts = new Parts(dir, a.bytes, ws);
    work(ws, dir, parts, stop.signal, tell).then(
      () => ws.close(),
      (e) => {
        if (!late && !stop.signal.aborted) end({ error: explain(e, '[convert]') });
      },
    );
  });
}

const server = http.createServer((q, r) => {
  const out = (status: number, body: unknown) => {
    r.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    r.end(JSON.stringify(body));
  };
  if (q.url?.split('?')[0] !== '/convert') return out(404, { error: 'Not found.' });
  if (!CODE) return out(503, { error: 'The converter is awaiting configuration: set ORBIT_ACCESS_CODE.' });
  if (!allowed(q.headers['x-orbit-code'])) return out(401, { error: 'The access code is not right.' });
  out(200, caps);
});
const own = (process.env.APP_ORIGIN ?? '').split(',').filter(Boolean);
const wss = new WebSocketServer({
  server, path: '/convert', perMessageDeflate: false, maxPayload: 4 * SLICE,
  verifyClient: ({ origin, req }: { origin?: string; req: http.IncomingMessage }) => {
    // The code is what protects this; refusing other sites' pages costs nothing.
    if (!origin) return true;
    try {
      return own.includes(origin) || [req.headers['x-forwarded-host'], req.headers.host].includes(new URL(origin).host);
    } catch {
      return false;
    }
  },
});
wss.on('connection', connection);
for (const d of fs.readdirSync(config.tmpDir)) fs.rmSync(path.join(config.tmpDir, d), { recursive: true, force: true });
const port = Number(process.env.PORT) || 80;
server.listen(port, () => console.log(`Converter ready on ${port}.${caps.isolated ? ' Engines run without network access.' : ' Engines are NOT network-isolated.'}`));
process.on('SIGTERM', () => {
  server.close();
  setTimeout(() => process.exit(0), 28_000).unref();
});
