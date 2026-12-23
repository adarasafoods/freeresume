import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../server/config';
import type { Ctx, EngineFn, Input } from '../context';
import { bin, Fail } from '../exec';

export const LIMITS = { entries: 20_000, bytes: Math.min(config.maxFileBytes * 2, 20 * 1024 ** 3), ratio: 1000, outputs: 2_000 };
export type Entry = { path: string; size: number; packed: number; dir: boolean; encrypted: boolean; link: boolean; modified: string };

export function unsafePath(p: string) {
  const s = p.replace(/\\/g, '/');
  return !s || s.startsWith('/') || /^[a-z]:/i.test(s) || s.split('/').includes('..') || /[\u0000-\u001f]/.test(s);
}

/** Passwords go in through 7-Zip's prompt, which keeps them out of the process list. Only "a" needs -p to ask. */
async function seven(c: Ctx, args: string[], password: string | undefined, o: Parameters<Ctx['exec']>[2] = {}) {
  try {
    return await c.exec(bin.seven, [...args, '-y', '-bd', '-sccUTF-8', ...(password && args[0] === 'a' ? ['-p'] : [])], { input: password ? `${password}\n${password}\n` : '\n', ...o });
  } catch (e) {
    const err = `${(e as { stderr?: string }).stderr ?? ''} ${(e as Error).message}`;
    if (/E_INVALIDARG/.test(err) && /[^\x20-\x7e]/.test(password ?? '')) throw new Fail('ZIP passwords can only use plain letters, digits and symbols. Choose 7Z for accented characters.');
    if (/password|encrypted/i.test(err)) throw new Fail(password ? 'That password is not correct.' : 'This archive is locked. Enter its password.');
    if (/cannot open the file as|is not archive|headers error|unexpected end|data error|crc failed/i.test(err)) throw new Fail('This archive is damaged or incomplete.');
    throw e;
  }
}

export async function list(c: Ctx, file: string, password?: string): Promise<Entry[]> {
  const { stdout } = await seven(c, ['l', '-slt', file], password, { timeout: 120_000 });
  const body = stdout.split(/^-{10}\s*$/m)[1] ?? '';
  return body.split(/\r?\n\r?\n/).filter((b) => /^Path = /m.test(b)).map((b) => {
    const v = (k: string) => b.match(new RegExp(`^${k} = (.*)$`, 'm'))?.[1]?.trim() ?? '';
    const attr = v('Attributes');
    return { path: v('Path'), size: Number(v('Size')) || 0, packed: Number(v('Packed Size')) || 0, dir: v('Folder') === '+' || /^D/.test(attr), encrypted: v('Encrypted') === '+', link: !!v('Symbolic Link') || !!v('Hard Link') || /\bl[rwx-]{9}/.test(attr), modified: v('Modified').slice(0, 19) };
  });
}

export function check(entries: Entry[], packed: number, limits = LIMITS) {
  if (entries.length > limits.entries) throw new Fail(`This archive has ${entries.length.toLocaleString('en')} entries. The limit is ${limits.entries.toLocaleString('en')}.`);
  const total = entries.reduce((n, e) => n + e.size, 0);
  if (total > limits.bytes) throw new Fail('This archive would unpack to more data than the limit allows.');
  if (total > 50 * 1024 * 1024 && total / Math.max(1, packed) > limits.ratio) throw new Fail('This looks like an archive bomb: a tiny file that unpacks to an enormous one. It was not opened.');
  const bad = entries.find((e) => unsafePath(e.path));
  if (bad) throw new Fail(`This archive tries to write outside its folder ("${bad.path.slice(0, 80)}"). It was not opened.`);
  return total;
}

function sizeOf(dir: string): number {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) if (e.isFile()) n += fs.lstatSync(path.join(e.parentPath, e.name)).size;
  return n;
}

/** Declared sizes can lie, so the real size on disk is watched while unpacking. */
async function unpackTo(c: Ctx, file: string, password?: string) {
  const dir = c.mkdir();
  const stop = new AbortController();
  c.signal.addEventListener('abort', () => stop.abort());
  let over = false;
  const watch = setInterval(() => {
    try {
      if (sizeOf(dir) > LIMITS.bytes) {
        over = true;
        stop.abort();
      }
    } catch {
      /* files move while 7-Zip works */
    }
  }, 500);
  try {
    await seven(c, ['x', file, `-o${dir}`, '-snl-'], password, { signal: stop.signal });
  } catch (e) {
    if (over) throw new Fail('This archive unpacks to more data than it claims. It was stopped.');
    throw e;
  } finally {
    clearInterval(watch);
  }
  return dir;
}

/** For .tgz and .tar.gz: unwraps the gzip layer so the tar inside is what gets listed and unpacked. */
async function inner(c: Ctx, f: Input, password?: string): Promise<string> {
  if (f.ext !== 'gz' && f.ext !== 'tgz') return f.path;
  const dir = await unpackTo(c, f.path, password);
  const [one] = fs.readdirSync(dir);
  if (!one) throw new Fail('This archive is empty.');
  const p = path.join(dir, one);
  const fd = fs.openSync(p, 'r');
  const h = Buffer.alloc(262);
  fs.readSync(fd, h, 0, 262, 0);
  fs.closeSync(fd);
  if (h.toString('latin1', 257, 262) === 'ustar') {
    const t = c.tmp('tar');
    fs.renameSync(p, t);
    return t;
  }
  return f.path;
}

export function walk(root: string) {
  const out: { path: string; rel: string }[] = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue; // Links, devices and pipes are never followed or kept.
    const p = path.join(e.parentPath, e.name);
    if (!fs.realpathSync(p).startsWith(fs.realpathSync(root) + path.sep)) continue;
    if (fs.lstatSync(p).nlink > 1) continue;
    out.push({ path: p, rel: path.relative(root, p) });
  }
  return out;
}

const extract: EngineFn = async (c) => {
  const pw = c.opts.password;
  const src = await inner(c, c.in, pw);
  const entries = await list(c, src, pw);
  check(entries, c.in.size);
  if (entries.filter((e) => !e.dir).length > LIMITS.outputs) throw new Fail(`This archive has more than ${LIMITS.outputs} files, too many to add to the library at once.`);
  c.status('processing', `${entries.length} entries`);
  c.progress(30);
  const dir = await unpackTo(c, src, pw);
  const found = walk(dir);
  const skipped = entries.filter((e) => !e.dir).length - found.length;
  if (!found.length) throw new Fail('There are no files in this archive.');
  c.progress(80);
  return { files: found.map((f) => ({ path: f.path, name: f.rel.split(path.sep).join(' - ') })), message: skipped > 0 ? `${skipped} links or special entries were skipped for safety.` : undefined };
};

const preview: EngineFn = async (c) => {
  const entries = await list(c, await inner(c, c.in, c.opts.password), c.opts.password);
  return { result: { type: 'entries', total: entries.reduce((n, e) => n + e.size, 0), count: entries.length, unsafe: entries.filter((e) => unsafePath(e.path) || e.link).length, entries: entries.slice(0, 2000) } };
};

/** Lays inputs out in a folder under their own names, numbering clashes. */
function stage(c: Ctx, files: Input[]) {
  const dir = c.mkdir();
  const used = new Set<string>();
  for (const f of files) {
    let n = f.name;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${f.stem} (${i})${path.extname(f.name)}`;
    used.add(n.toLowerCase());
    fs.linkSync(f.path, path.join(dir, n));
  }
  return dir;
}
const KIND: Record<string, string[]> = { zip: ['-tzip', '-mcu=on'], '7z': ['-t7z'], tar: ['-ttar'] };

async function pack(c: Ctx, dir: string, fmt: string, level: string, password?: string) {
  const out = c.tmp(fmt === 'tgz' ? 'tar' : fmt);
  const kind = KIND[fmt === 'tgz' ? 'tar' : fmt];
  await seven(c, ['a', ...kind, ...(kind[0] === '-ttar' ? [] : [`-mx=${level}`]), ...(password && fmt === 'zip' ? ['-mem=AES256'] : []), ...(password && fmt === '7z' ? ['-mhe=on'] : []), out, './.'], password, { cwd: dir });
  if (fmt !== 'tgz') return out;
  const gz = c.tmp('tgz');
  await seven(c, ['a', '-tgzip', `-mx=${level === '0' ? '1' : level}`, gz, out], undefined);
  return gz;
}

const create: EngineFn = async (c) => {
  const o = c.opts;
  c.status('processing');
  c.progress(20);
  if (o.format === 'gz') {
    if (c.inputs.length > 1) throw new Fail('GZ holds one file. Choose TGZ or ZIP for several.');
    const out = c.tmp('gz');
    await seven(c, ['a', '-tgzip', `-mx=${o.level === '0' ? '1' : o.level}`, out, path.join(stage(c, c.inputs), c.in.name)], undefined);
    return { files: [{ path: out, name: `${c.in.name}.gz` }] };
  }
  const pw = o.format === 'zip' || o.format === '7z' ? o.password : undefined;
  return { files: [{ path: await pack(c, stage(c, c.inputs), o.format, o.level, pw), name: `${o.name || 'Archive'}.${o.format}` }] };
};

async function modify(c: Ctx, arc: Input, change: (tar: string, kind: string) => Promise<unknown>) {
  const fmt = arc.ext;
  if (!['zip', '7z', 'tar', 'tgz', 'gz'].includes(fmt)) throw new Fail('This archive type cannot be changed.');
  const src = await inner(c, arc, c.opts.password);
  if (fmt === 'gz' && src === arc.path) throw new Fail('A GZ file holds a single file, so nothing can be added or removed.');
  check(await list(c, src, c.opts.password), arc.size);
  const tarred = fmt === 'tgz' || fmt === 'gz';
  const work = c.tmp(tarred ? 'tar' : fmt);
  fs.copyFileSync(src, work);
  await change(work, tarred ? 'tar' : fmt);
  if (!tarred) return work;
  const gz = c.tmp('tgz');
  await seven(c, ['a', '-tgzip', gz, work], undefined);
  return gz;
}
const add: EngineFn = async (c) => {
  const arc = c.inputs.find((f) => ['zip', '7z', 'tar', 'tgz', 'gz'].includes(f.ext));
  if (!arc) throw new Fail('Add the archive as well as the files to put in it.');
  c.status('processing');
  const dir = stage(c, c.inputs.filter((f) => f !== arc));
  const out = await modify(c, arc, (p, k) => seven(c, ['a', ...KIND[k], ...(c.opts.password && k === 'zip' ? ['-mem=AES256'] : []), p, './.'], c.opts.password, { cwd: dir }));
  return { files: [{ path: out, name: arc.name }] };
};
const remove: EngineFn = async (c) => {
  c.status('processing');
  const names = (c.opts.names as string).split('\n').map((s) => s.trim()).filter(Boolean);
  const out = await modify(c, c.in, async (p) => {
    const have = new Set((await list(c, p, c.opts.password)).map((e) => e.path));
    const missing = names.find((n) => !have.has(n));
    if (missing) throw new Fail(`"${missing}" is not in this archive.`);
    const lf = c.tmp('lst');
    fs.writeFileSync(lf, names.join('\n'));
    await seven(c, ['d', p, '-spd', '-scsUTF-8', `@${lf}`], c.opts.password);
  });
  return { files: [{ path: out, name: c.in.name }] };
};

export const archiveEngines: Record<string, EngineFn> = { 'archive.create': create, 'archive.extract': extract, 'archive.list': preview, 'archive.add': add, 'archive.remove': remove };
