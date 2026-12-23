import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import bwipjs from 'bwip-js/node';
import { diffLines } from 'diff';
import sharp from 'sharp';
import { DOC_TARGETS } from '../../shared/formats';
import { putDerivative } from '../../server/storage';
import type { Ctx, EngineFn, Input } from '../context';
import { Fail } from '../exec';
import { decode, rasterise } from './image';
import { frame, probe } from './media';
import { pdfText, toPdf } from './document';

async function digest(p: string, algos: string[]) {
  const hs = algos.map((a) => crypto.createHash(a));
  for await (const b of fs.createReadStream(p)) hs.forEach((h) => h.update(b as Buffer));
  return hs.map((h) => h.digest('hex'));
}
const hash: EngineFn = async (c) => {
  c.status('processing');
  const a = ['md5', 'sha1', 'sha256', 'sha512'];
  const d = await digest(c.in.path, a);
  return { result: { type: 'facts', mono: true, rows: a.map((n, i) => [n.toUpperCase().replace(/^SHA/, 'SHA-'), d[i]]) } };
};
const metadata: EngineFn = async (c) => {
  c.status('processing');
  const [j] = JSON.parse((await c.exec('exiftool', ['-j', '-G1', '-a', '-u', '-api', 'LargeFileSupport=1', '-coordFormat', '%.6f', c.in.path], { codes: [0, 1] })).stdout || '[{}]');
  const skip = /^(SourceFile|System:|ExifTool:)/;
  const groups: Record<string, [string, string][]> = {};
  for (const [k, v] of Object.entries(j)) {
    if (skip.test(k)) continue;
    const [g, n] = k.split(':');
    (groups[g] ??= []).push([(n ?? g).replace(/([a-z])([A-Z])/g, '$1 $2'), typeof v === 'object' ? JSON.stringify(v) : String(v).slice(0, 500)]);
  }
  const claimed = path.extname(c.in.name).slice(1).toLowerCase();
  return { result: { type: 'metadata', gps: Object.keys(j).some((k) => /GPS(Latitude|Position|Coordinates)/.test(k)), identity: [['Name says', claimed ? `.${claimed}` : 'no extension'], ['Content is', `${(c.in.ext || 'unknown').toUpperCase()} (${c.in.mime})`]], groups } };
};
const duplicates: EngineFn = async (c) => {
  c.status('processing');
  const m = new Map<string, Input[]>();
  for (const [i, f] of c.inputs.entries()) {
    const [h] = await digest(f.path, ['sha256']);
    m.set(h, [...(m.get(h) ?? []), f]);
    c.progress((95 * (i + 1)) / c.inputs.length);
  }
  const sets = [...m.values()].filter((s) => s.length > 1);
  return { result: { type: 'duplicates', sets: sets.map((s) => s.map((f) => ({ id: f.id, name: f.name, size: f.size }))), wasted: sets.reduce((n, s) => n + (s.length - 1) * s[0].size, 0), checked: c.inputs.length } };
};
const readable = async (c: Ctx, f: Input) => {
  if (['txt', 'csv', 'md', 'html', 'json', 'xml', 'log', 'svg'].includes(f.ext)) return fs.readFileSync(f.path, 'utf8');
  if (f.ext in DOC_TARGETS) return fs.readFileSync(await pdfText(c, { path: await toPdf(c, f) }, true), 'utf8');
  return null;
};
const compare: EngineFn = async (c) => {
  const [a, b] = c.inputs;
  c.status('processing');
  const [[ha], [hb]] = [await digest(a.path, ['sha256']), await digest(b.path, ['sha256'])];
  const base = { type: 'compare', a: { name: a.name, size: a.size }, b: { name: b.name, size: b.size }, same: ha === hb };
  if (ha === hb) return { result: base };
  const [ta, tb] = [await readable(c, a), await readable(c, b)];
  if (ta !== null && tb !== null) {
    if (ta.length + tb.length > 4_000_000) throw new Fail('These files are too large to compare line by line.');
    const d = diffLines(ta, tb, { timeout: 20_000 });
    if (!d) throw new Fail('These files are too different to compare line by line.');
    const parts = d.map((p) => ({ kind: p.added ? 'add' : p.removed ? 'del' : 'same', lines: p.value.replace(/\n$/, '').split('\n') }));
    return { result: { ...base, textSame: d.every((p) => !p.added && !p.removed), added: parts.filter((p) => p.kind === 'add').reduce((n, p) => n + p.lines.length, 0), removed: parts.filter((p) => p.kind === 'del').reduce((n, p) => n + p.lines.length, 0), diff: parts.map((p) => (p.kind === 'same' && p.lines.length > 8 ? { ...p, lines: [...p.lines.slice(0, 3), `… ${p.lines.length - 6} unchanged lines …`, ...p.lines.slice(-3)] } : p)).slice(0, 1500) } };
  }
  const [fa, fb] = [fs.openSync(a.path, 'r'), fs.openSync(b.path, 'r')];
  const [x, y] = [Buffer.alloc(1 << 20), Buffer.alloc(1 << 20)];
  let at = 0, first = Math.min(a.size, b.size);
  for (;;) {
    const n = Math.min(fs.readSync(fa, x, 0, x.length, at), fs.readSync(fb, y, 0, y.length, at));
    if (!n) break;
    if (x.compare(y, 0, n, 0, n)) {
      let i = 0;
      while (x[i] === y[i]) i++;
      first = at + i;
      break;
    }
    at += n;
  }
  fs.closeSync(fa);
  fs.closeSync(fb);
  return { result: { ...base, firstDifference: first } };
};
const sizes: EngineFn = async (c) => {
  const kinds: Record<string, { n: number; size: number }> = {};
  for (const f of c.inputs) {
    const k = (kinds[f.ext || 'other'] ??= { n: 0, size: 0 });
    k.n++;
    k.size += f.size;
  }
  return { result: { type: 'sizes', total: c.inputs.reduce((n, f) => n + f.size, 0), kinds: Object.entries(kinds).map(([k, v]) => ({ kind: k, ...v })).sort((a, b) => b.size - a.size), largest: [...c.inputs].sort((a, b) => b.size - a.size).slice(0, 50).map((f) => ({ name: f.name, size: f.size })) } };
};
export function renamed(name: string, i: number, o: Record<string, any>, today = new Date().toISOString().slice(0, 10)) {
  const ext = path.extname(name);
  let stem = name.slice(0, name.length - ext.length);
  if (o.find) stem = stem.split(o.find).join(o.replace ?? '');
  let s = (o.pattern as string).replace(/\{(name|n|date)\}/g, (_, k) => (k === 'name' ? stem : k === 'n' ? String(o.start + i).padStart(o.pad, '0') : today));
  if (o.case === 'lower') s = s.toLowerCase();
  if (o.case === 'upper') s = s.toUpperCase();
  return s + ext;
}
const rename: EngineFn = async (c) => {
  const names = c.inputs.map((f, i) => renamed(f.name, i, c.opts));
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new Fail('That pattern gives two files the same name. Add {n} or {name}.');
  return { files: c.inputs.map((f, i) => ({ path: f.path, name: names[i] })) };
};
const barcode: EngineFn = async (c) => {
  const o = c.opts, square = ['qrcode', 'datamatrix', 'azteccode'].includes(o.type);
  const opt = { bcid: o.type, text: o.text, scale: o.scale, includetext: !square && o.label, textxalign: 'center' as const, barcolor: o.colour.slice(1), backgroundcolor: 'FFFFFF', padding: 4, ...(square ? {} : { height: 14 }) };
  const out = c.tmp(o.format);
  try {
    fs.writeFileSync(out, o.format === 'svg' ? bwipjs.toSVG(opt) : await bwipjs.toBuffer(opt));
  } catch (e) {
    throw new Fail(`That text does not work as ${o.type === 'qrcode' ? 'a QR code' : 'this barcode'}: ${(e as Error).message.replace(/^.*?:\s*/, '').replace(/^bwipp\.\w+#\d+:\s*/, '')}`);
  }
  return { files: [{ path: out, name: `${o.type === 'qrcode' ? 'QR code' : 'Barcode'}.${o.format}` }] };
};

/** Thumbnails, and browser-friendly versions of files a browser cannot show itself. */
const preview: EngineFn = async (c) => {
  const f = c.in, thumb = c.opts.kind === 'thumb';
  let img: string | null = null;
  const { TYPES } = await import('../../shared/formats');
  const kind = TYPES[f.ext]?.kind;
  if (kind === 'image') img = await decode(c, f);
  else if (kind === 'video') {
    img = c.tmp('jpg');
    if (!(await frame(c, f, Math.min(3, (await probe(c, f)).duration / 4), img))) img = null;
  } else if (kind === 'pdf' || kind === 'document' || kind === 'text') {
    const pdf = kind === 'text' && f.ext !== 'txt' ? await toPdf(c, { ...f, ext: 'txt' }) : await toPdf(c, f);
    if (!thumb) {
      await putDerivative(f.id, 'view', 'application/pdf', fs.createReadStream(pdf));
      return {};
    }
    img = (await rasterise(c, { ...f, path: pdf, ext: 'pdf' }, { dpi: 60, pages: '1' })).pages[0].path;
  }
  if (!img) throw new Fail('No preview for this file type.');
  const s = sharp(img, { limitInputPixels: 400_000_000 });
  const b = await (thumb ? s.resize(480, 480, { fit: 'inside', withoutEnlargement: true }) : s.resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })).webp({ quality: thumb ? 74 : 88 }).toBuffer();
  await putDerivative(f.id, c.opts.kind, 'image/webp', Readable.from([b]));
  return {};
};

export const utilEngines: Record<string, EngineFn> = { 'util.hash': hash, 'util.metadata': metadata, 'util.duplicates': duplicates, 'util.compare': compare, 'util.sizes': sizes, 'util.rename': rename, 'util.barcode': barcode, 'file.preview': preview };
