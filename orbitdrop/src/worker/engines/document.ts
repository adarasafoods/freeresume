import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { marked } from 'marked';
import { DOC_TARGETS } from '../../shared/formats';
import type { Ctx, EngineFn, Input } from '../context';
import { bin, Fail } from '../exec';
import { encode, rasterise } from './image';

const IN_FILTER: Record<string, string> = { txt: 'Text (encoded):UTF8', csv: 'CSV:44,34,76,1' };
const OUT_FILTER: Record<string, string> = { txt: 'txt:Text (encoded):UTF8', csv: 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1', docx: 'docx:MS Word 2007 XML', html: 'html:HTML (StarWriter):EmbedImages', xlsx: 'xlsx:Calc MS Excel 2007 XML' };

export async function soffice(c: Ctx, src: string, ext: string, to: string): Promise<string[]> {
  const dir = c.mkdir(), prof = c.mkdir();
  const input = path.join(c.mkdir(), `in.${ext}`);
  fs.copyFileSync(src, input);
  await c.exec(bin.soffice, [`-env:UserInstallation=${pathToFileURL(prof)}`, '--headless', '--norestore', '--nologo', '--nodefault', ...(IN_FILTER[ext] ? [`--infilter=${IN_FILTER[ext]}`] : ext === 'html' || ext === 'htm' ? ['--infilter=HTML (StarWriter)'] : []), '--convert-to', OUT_FILTER[to] ?? to, '--outdir', dir, input], { timeout: 300_000 });
  const files = fs.readdirSync(dir).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!files.length) throw new Fail('LibreOffice could not open this document. It may be damaged or password protected.');
  return files.map((f) => path.join(dir, f));
}

const PRINT = (paper: string) => `@page{size:${paper === 'letter' ? 'Letter' : 'A4'};margin:18mm}`;
const PROSE = `body{font:11pt/1.55 "Liberation Sans","Noto Sans",sans-serif;color:#1b1d23;max-width:46rem;margin:0 auto}h1,h2,h3{line-height:1.25;margin:1.5em 0 .5em}h1{font-size:22pt;margin-top:0}h2{font-size:16pt}h3{font-size:13pt}
pre{background:#f4f5f8;padding:.8em 1em;border-radius:6px;white-space:pre-wrap;font-size:9.5pt}code{font-family:"Liberation Mono",monospace;font-size:.92em}table{border-collapse:collapse;margin:1em 0}th,td{border:1px solid #ccd0da;padding:.35em .7em;text-align:left}th{background:#f4f5f8}blockquote{border-left:3px solid #c7ccd8;margin:1em 0;padding-left:1em;color:#555}img{max-width:100%}`;
/** Uploaded HTML can never load anything: no scripts, no remote pictures, no other files on this machine. */
const LOCK = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">`;

function readText(p: string) {
  const b = fs.readFileSync(p);
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le').slice(1);
  const s = b.toString('utf8').replace(/^\ufeff/, '');
  return s.includes('\ufffd') ? b.toString('latin1') : s;
}

async function page(c: Ctx, f: Input, paper: string) {
  const html = c.tmp('html');
  const raw = readText(f.path);
  fs.writeFileSync(html, f.ext === 'md' ? `<!doctype html>${LOCK}<title>${f.stem.replace(/[<&]/g, '')}</title><style>${PRINT(paper)}${PROSE}</style>${await marked.parse(raw)}` : `<!doctype html>${LOCK}<style>${PRINT(paper)}</style>${raw.replace(/^\s*<!doctype[^>]*>/i, '')}`);
  return html;
}

async function htmlToPdf(c: Ctx, f: Input, paper: string) {
  if (!bin.chromium) return (await soffice(c, await page(c, f, paper), 'html', 'pdf'))[0];
  const out = c.tmp('pdf');
  await c.exec(bin.chromium, ['--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', `--user-data-dir=${c.mkdir()}`, '--no-pdf-header-footer', `--print-to-pdf=${out}`, pathToFileURL(await page(c, f, paper)).href], { timeout: 120_000 });
  if (!fs.existsSync(out)) throw new Fail('The page could not be printed to PDF.');
  return out;
}

export async function toPdf(c: Ctx, f: Input, paper = 'a4'): Promise<string> {
  if (f.ext === 'pdf') return f.path;
  if (f.ext === 'html' || f.ext === 'htm' || f.ext === 'md') return htmlToPdf(c, f, paper);
  let src = f.path;
  if (f.ext === 'txt' || f.ext === 'csv') {
    src = c.tmp(f.ext);
    fs.writeFileSync(src, readText(f.path));
  }
  return (await soffice(c, src, f.ext, 'pdf'))[0];
}

const convert: EngineFn = async (c) => {
  const f = c.in, to = c.opts.format as string;
  if (!DOC_TARGETS[f.ext]?.includes(to)) throw new Fail(`${f.ext.toUpperCase()} cannot become ${to.toUpperCase()}. Try ${DOC_TARGETS[f.ext]?.map((x) => x.toUpperCase()).join(', ')}.`);
  if (to === f.ext) throw new Fail(`This file is already ${to.toUpperCase()}.`);
  c.status('converting');
  c.progress(10);
  if (to === 'pdf') return { files: [{ path: await toPdf(c, f, c.opts.paper), name: `${f.stem}.pdf` }] };
  if (f.ext === 'pdf') {
    if (to === 'jpg' || to === 'png') return pdfImages(c, to, { quality: 'high' });
    if (to === 'txt') return { files: [{ path: await pdfText(c, f, true), name: `${f.stem}.txt` }] };
    const docx = c.tmp('docx');
    const r = await c.py('docx_out.py', 'convert', { input: f.path, out: docx }, { from: 10, to: to === 'odt' ? 70 : 95 });
    const message = r.scanned ? 'This PDF is a scan, so the result holds pictures of the pages. Use Recognise text (OCR) to get editable words.' : 'Rebuilt from the PDF layout. Complex pages may need small fixes.';
    return { files: [{ path: to === 'odt' ? (await soffice(c, docx, 'docx', 'odt'))[0] : docx, name: `${f.stem}.${to}` }], message };
  }
  if (f.ext === 'md') {
    const html = await page(c, f, 'a4');
    return { files: [{ path: to === 'html' ? html : (await soffice(c, html, 'html', to))[0], name: `${f.stem}.${to}` }] };
  }
  const src = f.ext === 'html' || f.ext === 'htm' ? await page(c, f, 'a4') : f.ext === 'txt' || f.ext === 'csv' ? (() => { const p = c.tmp(f.ext); fs.writeFileSync(p, readText(f.path)); return p; })() : f.path;
  const outs = await soffice(c, src, f.ext, to);
  // A workbook becomes one CSV per sheet, named "in-Sheet.csv" by LibreOffice.
  return { files: outs.map((p) => ({ path: p, name: outs.length > 1 ? `${f.stem}-${path.basename(p, `.${to}`).replace(/^in-/, '')}.${to}` : `${f.stem}.${to}` })) };
};

export async function pdfText(c: Ctx, f: { path: string }, layout: boolean) {
  const out = c.tmp('txt');
  await c.exec('pdftotext', ['-enc', 'UTF-8', ...(layout ? ['-layout'] : []), f.path, out]).catch((e) => {
    throw /password/i.test(e.stderr ?? '') ? new Fail('This PDF is locked. Unlock it first.') : new Fail('This PDF could not be read.');
  });
  return out;
}
async function pdfImages(c: Ctx, fmt: string, o: Record<string, any>) {
  const r = await rasterise(c, c.in, o);
  const files = [];
  for (const p of r.pages) files.push({ path: await encode(c, p.path, fmt, o.dpi ? o : { ...o, dpi: 150 }), name: `${c.in.stem}-page-${String(p.page + 1).padStart(String(r.total).length, '0')}.${fmt}` });
  return { files };
}

const text: EngineFn = async (c) => {
  const f = c.in;
  c.status('processing');
  const direct = f.ext === 'txt' || f.ext === 'csv' || f.ext === 'md';
  const out = direct ? c.tmp('txt') : await pdfText(c, { path: await toPdf(c, f) }, c.opts.layout);
  if (direct) fs.writeFileSync(out, readText(f.path));
  if (!fs.readFileSync(out, 'utf8').trim()) throw new Fail('There is no text in this file. If it is a scan, use Recognise text (OCR).');
  return { files: [{ path: out, name: `${f.stem}.txt` }] };
};

const pages: EngineFn = async (c) => {
  c.status('processing');
  const pdf = await toPdf(c, c.in);
  const { pages: n } = await c.py('pdf.py', 'count', { inputs: [pdf] });
  const t = fs.readFileSync(await pdfText(c, { path: pdf }, false), 'utf8');
  return { result: { type: 'facts', rows: [['Pages', n], ['Words', t.split(/\s+/).filter(Boolean).length], ['Characters', t.replace(/\s/g, '').length]] } };
};

export const documentEngines: Record<string, EngineFn> = {
  'doc.convert': convert, 'doc.text': text, 'doc.pages': pages,
  'pdf.toimages': async (c) => {
    c.status('converting');
    return pdfImages(c, c.opts.format, c.opts);
  },
};
