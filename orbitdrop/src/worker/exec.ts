import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../server/config';
import type { Engine } from '../shared/tools';

const ok = (cmd: string, args: string[]) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 20_000 }).status === 0;
const out = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20_000 });
  return r.error ? '' : `${r.stdout}${r.stderr}`;
};
const has = (cmd: string) => ok('sh', ['-c', `command -v "${cmd}"`]);

/**
 * Child processes run without network access where the kernel lets us make a namespace. In Docker the
 * worker container itself has no network, which covers the same ground.
 */
const canUnshare = ok('unshare', ['-rn', 'true']);
const canLimit = has('prlimit');
const chromium = config.chromium || ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', '/opt/pw-browsers/chromium'].find((c) => (c.startsWith('/') ? fs.existsSync(c) : has(c))) || '';
export const bin = { chromium, heif: has('heif-dec') ? 'heif-dec' : 'heif-convert', soffice: has('soffice') ? 'soffice' : 'libreoffice', magick: has('magick') ? 'magick' : 'convert', seven: has('7z') ? '7z' : '7zz' };

/** Either each engine gets its own empty network, or this whole container has none. */
export const isolated = () => canUnshare || Object.keys(os.networkInterfaces()).every((n) => n === 'lo');

export type Capabilities = { engines: Record<Engine, boolean>; langs: string[]; isolated: boolean };
export function probe(): Capabilities {
  const py = (m: string) => ok(config.python, ['-W', 'ignore', '-c', `import ${m}`]);
  const langs = out('tesseract', ['--list-langs']).split('\n').slice(1).map((s) => s.trim()).filter((s) => /^[a-z_A-Z]{3,}$/.test(s) && s !== 'osd');
  return {
    isolated: isolated(),
    langs,
    engines: {
      ffmpeg: has('ffmpeg') && has('ffprobe'), libreoffice: has(bin.soffice), heif: has(bin.heif) && has('heif-enc'), imagemagick: has(bin.magick), python: py('pymupdf, PIL'),
      pdf2docx: py('pdf2docx'), pyhanko: py('pyhanko'), qpdf: has('qpdf'), poppler: has('pdftoppm') && has('pdftotext'), tesseract: langs.length > 0, sevenzip: has(bin.seven),
      chromium: !!chromium, exiftool: has('exiftool'), bgmodel: fs.existsSync(path.join(config.modelDir, 'isnet.onnx')) && py('onnxruntime'),
    },
  };
}

const live = new Set<() => void>();
process.on('exit', () => live.forEach((k) => k()));

/** A failure whose text is meant for the user. */
export class Fail extends Error {}
export class Cancelled extends Error {}
/** What the user reads when a job fails. Anything unexpected goes to the log instead. */
export function explain(e: unknown, where: string) {
  const m = (e as Error).message;
  if (e instanceof Fail) return m;
  console.error(where, m);
  return /ENOSPC/.test(m) ? 'The server ran out of disk space.' : 'This file could not be processed. It may be damaged or use a feature the converter does not support.';
}

export type RunOpts = { cwd: string; signal: AbortSignal; input?: string; timeout?: number; onLine?: (line: string) => void; codes?: number[]; net?: boolean; maxOut?: number };

export function exec(cmd: string, args: string[], o: RunOpts): Promise<{ stdout: string; stderr: string; code: number }> {
  if (o.signal.aborted) return Promise.reject(new Cancelled());
  const full = [cmd, ...args];
  if (canLimit) full.unshift('prlimit', `--fsize=${config.maxFileBytes * 4}`, '--core=0', '--');
  if (canUnshare && !o.net) full.unshift('unshare', '-rn', '--');
  return new Promise((resolve, reject) => {
    const p = spawn(full[0], full.slice(1), {
      cwd: o.cwd,
      detached: true, // Own process group, so helpers spawned by LibreOffice or Chromium die with it.
      env: { NODE_ENV: 'production', PATH: process.env.PATH, HOME: o.cwd, TMPDIR: o.cwd, XDG_CONFIG_HOME: o.cwd, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', OMP_THREAD_LIMIT: '2', PYTHONDONTWRITEBYTECODE: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const max = o.maxOut ?? 64 * 1024 * 1024;
    let stdout = '', stderr = '', partial = '', timedOut = false, flooded = false;
    const kill = () => {
      try {
        process.kill(-p.pid!, 'SIGKILL');
      } catch {
        /* already gone */
      }
    };
    live.add(kill);
    const timer = setTimeout(() => ((timedOut = true), kill()), o.timeout ?? config.jobTimeoutMs);
    o.signal.addEventListener('abort', kill);
    p.stdout.setEncoding('utf8').on('data', (d: string) => {
      if (o.onLine) {
        const lines = (partial + d).split(/[\r\n]/);
        partial = lines.pop()!;
        lines.forEach(o.onLine);
      }
      if (stdout.length + d.length > max) {
        flooded = true;
        kill();
      } else stdout += d;
    });
    p.stderr.setEncoding('utf8').on('data', (d: string) => (stderr = (stderr + d).slice(-20_000)));
    p.stdin.on('error', () => {});
    p.stdin.end(o.input ?? '');
    const done = (fn: () => void) => {
      clearTimeout(timer);
      live.delete(kill);
      o.signal.removeEventListener('abort', kill);
      fn();
    };
    p.on('error', (e: NodeJS.ErrnoException) => done(() => reject(e.code === 'ENOENT' ? new Fail(`${cmd} is not installed on this server.`) : e)));
    p.on('close', (code) =>
      done(() => {
        if (partial) o.onLine?.(partial);
        if (o.signal.aborted) return reject(new Cancelled());
        if (timedOut) return reject(new Fail('Processing took too long and was stopped.'));
        if (flooded) return reject(new Fail('The file produced far more data than expected and was stopped.'));
        if ((o.codes ?? [0]).includes(code ?? -1)) return resolve({ stdout, stderr, code: code ?? -1 });
        const err = new Error(`${path.basename(cmd)} exited with ${code}: ${stderr.trim().slice(-600)}`) as Error & { stderr: string };
        err.stderr = stderr;
        reject(err);
      }),
    );
  });
}
