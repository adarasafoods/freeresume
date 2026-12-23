import fs from 'node:fs';
import sharp from 'sharp';
import type { Ctx, EngineFn } from '../context';
import { Fail } from '../exec';
import { decode, encode, rasterise } from './image';

export type Word = { t: string; c: number; x: number; y: number; w: number; h: number };
export type OcrPage = { page: number; width: number; height: number; confidence: number; lines: { block: number; words: Word[] }[] };

export function parseTsv(tsv: string, W: number, H: number): OcrPage['lines'] {
  const lines: OcrPage['lines'] = [];
  let key = '';
  for (const row of tsv.split('\n').slice(1)) {
    const v = row.split('\t');
    if (v[0] !== '5' || !v[11]?.trim()) continue;
    const k = v.slice(2, 5).join('.');
    if (k !== key) lines.push({ block: Number(v[2]) * 1000 + Number(v[3]), words: [] });
    key = k;
    lines[lines.length - 1].words.push({ t: v[11].trim(), c: Math.round(Number(v[10])), x: +v[6] / W, y: +v[7] / H, w: +v[8] / W, h: +v[9] / H });
  }
  return lines;
}
export const plain = (pages: Pick<OcrPage, 'lines'>[]) =>
  pages.map((p) => p.lines.map((l, i) => (i && l.block !== p.lines[i - 1].block ? '\n' : '') + l.words.map((w) => w.t).join(' ')).join('\n')).join('\n\n\f\n').replace(/\f\n/g, '') + '\n';

async function write(c: Ctx, pages: OcrPage[], format: string, source?: string) {
  const f = c.in, out = c.tmp(format);
  if (format === 'txt') fs.writeFileSync(out, plain(pages));
  else if (format === 'docx') await c.py('pdf.py', 'ocr_docx', { pages, out });
  else {
    let src = source ?? f.path;
    if (f.ext !== 'pdf') src = await encode(c, source ?? (await decode(c, f)), 'jpg', { quality: 'high' });
    await c.py('pdf.py', 'ocr_pdf', { source: src, pages, out }, { from: 90 });
  }
  return { path: out, name: `${f.stem}${format === 'pdf' ? '-searchable' : ''}.${format}` };
}

const run: EngineFn = async (c) => {
  const o = c.opts, f = c.in;
  const have = (await c.exec('tesseract', ['--list-langs'])).stdout.split('\n');
  const missing = o.langs.split('+').find((l: string) => !have.includes(l));
  if (missing) throw new Fail(`The "${missing}" language pack is not installed on this server.`);
  c.status('processing', 'Preparing pages');
  let source: string | undefined, imgs: { page: number; path: string }[];
  if (f.ext === 'pdf') imgs = (await rasterise(c, f, { dpi: Number(o.dpi), pages: o.pages })).pages;
  else imgs = [{ page: 0, path: (source = await decode(c, f)) }];
  const pages: OcrPage[] = [];
  for (const [i, im] of imgs.entries()) {
    c.progress(20 + (65 * i) / imgs.length, `Reading page ${im.page + 1}`);
    // Tesseract expects letters around 30 px tall; small photos of text read far better enlarged.
    const m = await sharp(im.path).metadata();
    const k = Math.max(m.width!, m.height!) < 1500 ? 2 : 1;
    const p = c.tmp('png');
    const { width: W, height: H } = await sharp(im.path, { limitInputPixels: 400_000_000 }).flatten({ background: '#fff' }).grayscale().resize({ width: m.width! * k }).png({ compressionLevel: 1 }).toFile(p);
    const { stdout } = await c.exec('tesseract', [p, 'stdout', '-l', o.langs, '--psm', '3', 'tsv'], { timeout: 600_000 });
    const lines = parseTsv(stdout, W, H);
    const cs = lines.flatMap((l) => l.words.map((w) => w.c));
    pages.push({ page: im.page, width: m.width!, height: m.height!, confidence: cs.length ? Math.round(cs.reduce((a, b) => a + b, 0) / cs.length) : 0, lines });
  }
  if (!pages.some((p) => p.lines.length)) throw new Fail('No text was found. Check the language, or try a sharper scan.');
  c.status('finalising');
  const words = pages.flatMap((p) => p.lines.flatMap((l) => l.words));
  return { files: [await write(c, pages, o.format, source)], result: { type: 'ocr', pages, confidence: Math.round(words.reduce((n, w) => n + w.c, 0) / words.length), unsure: words.filter((w) => w.c < 70).length } };
};

const exportOcr: EngineFn = async (c) => {
  const pages = c.opts.data.pages as OcrPage[];
  if (!Array.isArray(pages) || !pages.length || !pages.every((p) => Number.isInteger(p.page) && Array.isArray(p.lines))) throw new Fail('There is no recognised text to export.');
  c.status('processing');
  const f = await write(c, pages, c.opts.format);
  return { files: [{ ...f, name: `${c.in.stem}-corrected.${c.opts.format}` }] };
};
export const ocrEngines: Record<string, EngineFn> = { 'ocr.run': run, 'ocr.export': exportOcr };
