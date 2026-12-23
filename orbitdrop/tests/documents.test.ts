import fs from 'node:fs';
import http from 'node:http';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { at, boot, make, py, sh, tool, upload } from './helpers';

boot();
const d: Record<string, any> = {};
const text = (p: string) => sh('pdftotext', ['-layout', p, '-']);
const docx = (p: string) => JSON.parse(py(`import docx,sys,json
d=docx.Document(sys.argv[1]); print(json.dumps({"text":"\\n".join(p.text for p in d.paragraphs),"tables":[[c.text for c in r.cells] for t in d.tables for r in t.rows]}))`, p));

beforeAll(async () => {
  py(`import docx,sys
d=docx.Document(); d.add_heading("Quarterly report",0); p=d.add_paragraph("Some "); p.add_run("bold").bold=True; p.add_run(" words and naïve café.")
t=d.add_table(rows=2,cols=2); t.style="Table Grid"
for i,v in enumerate(["Item","Cost","Apples","42"]): t.cell(i//2,i%2).text=v
d.save(sys.argv[1])`, at('r.docx'));
  fs.writeFileSync(at('t.csv'), 'Name,Qty\n"Smith, J",3\nZoë,4\n');
  fs.writeFileSync(at('t.md'), '# Notes\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>document.body.innerHTML="SCRIPT RAN"</script>\n');
  fs.writeFileSync(at('t.txt'), 'Plain text\nÜber line two\n');
  fs.writeFileSync(at('t.rtf'), String.raw`{\rtf1\ansi Rich {\b text} here.}`);
  const so = (to: string, f: string) => sh('soffice', ['-env:UserInstallation=file://' + at('prof'), '--headless', '--convert-to', to, '--outdir', '.', f]);
  so('odt', 'r.docx'); so('doc', 'r.docx'); so('xls', 't.csv');
  for (const n of ['r.docx', 'r.odt', 'r.doc', 't.csv', 't.xls', 't.md', 't.txt', 't.rtf']) d[n] = await upload(at(n));
});

describe('documents', () => {
  it.each([['r.docx', 'Quarterly report'], ['r.odt', 'Quarterly report'], ['r.doc', 'Quarterly report'], ['t.rtf', 'Rich text here'], ['t.txt', 'Über line two'], ['t.csv', 'Smith, J'], ['t.xls', 'Zoë'], ['t.md', 'Notes']])('%s to PDF', async (n, want) => {
    const { paths } = await make('doc.convert', [d[n]], { format: 'pdf' });
    sh('qpdf', ['--check', paths[0]]);
    expect(text(paths[0])).toContain(want);
    expect(text(paths[0])).not.toContain('SCRIPT RAN');
  });
  it('PDF to Word with real paragraphs and tables, and to ODT and text', async () => {
    const pdf = await upload((await make('doc.convert', [d['r.docx']], { format: 'pdf' })).paths[0], 'r.pdf');
    const w = docx((await make('doc.convert', [pdf], { format: 'docx' })).paths[0]);
    expect(w.text).toMatch(/Quarterly report[\s\S]*café/);
    expect(w.tables).toEqual([['Item', 'Cost'], ['Apples', '42']]);
    const odt = (await make('doc.convert', [pdf], { format: 'odt' })).paths[0];
    expect(sh('unzip', ['-p', odt, 'content.xml'])).toContain('Quarterly report');
    expect(fs.readFileSync((await make('doc.convert', [pdf], { format: 'txt' })).paths[0], 'utf8')).toContain('Apples');
    expect((await make('doc.pages', [pdf])).job.result.rows[0]).toEqual(['Pages', 1]);
    expect((await make('doc.convert', [pdf], { format: 'png' })).paths.length).toBe(1);
  });
  it('CSV to XLSX and back keeps commas and accents', async () => {
    const x = await upload((await make('doc.convert', [d['t.csv']], { format: 'xlsx' })).paths[0], 'x.xlsx');
    const back = fs.readFileSync((await make('doc.convert', [x], { format: 'csv' })).paths[0], 'utf8');
    expect(back).toContain('"Smith, J",3');
    expect(back).toContain('Zoë,4');
  });
  it('presentations to PDF', async () => {
    py(`import zipfile,sys
# Smallest valid ODP, so the test does not depend on a presentation library.
z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("mimetype","application/vnd.oasis.opendocument.presentation")
z.writestr("META-INF/manifest.xml",'<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.presentation"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>')
z.writestr("content.xml",'<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.2"><office:body><office:presentation><draw:page draw:name="p1"><draw:frame svg:width="15cm" svg:height="3cm" svg:x="2cm" svg:y="2cm"><draw:text-box><text:p>Slide headline</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document-content>')
z.close()`, at('s.odp'));
    const odp = await upload(at('s.odp'));
    const pptx = await upload((await make('doc.convert', [odp], { format: 'pptx' })).paths[0], 's.pptx');
    expect(pptx.ext).toBe('pptx');
    expect(text((await make('doc.convert', [pptx], { format: 'pdf' })).paths[0])).toContain('Slide headline');
    fs.renameSync(at('s.odp'), at('gone.odp'));
    sh('soffice', ['-env:UserInstallation=file://' + at('prof'), '--headless', '--convert-to', 'ppt', '--outdir', '.', 'gone.odp']);
    expect(text((await make('doc.convert', [await upload(at('gone.ppt'))], { format: 'pdf' })).paths[0])).toContain('Slide headline');
  });
  it('HTML to PDF loads nothing from the network or this machine', async () => {
    let hits = 0;
    const s = http.createServer((_q, r) => (hits++, r.end('x'))).listen(0);
    const port = (s.address() as any).port;
    fs.writeFileSync(at('secret.txt'), 'LOCAL SECRET');
    fs.writeFileSync(at('evil.html'), `<!doctype html><html><head><link rel=stylesheet href="http://127.0.0.1:${port}/a.css"></head><body><h1>Visible heading</h1><img src="http://127.0.0.1:${port}/p.png"><iframe src="file://${at('secret.txt')}"></iframe><script>document.body.innerHTML='SCRIPT RAN'</script></body></html>`);
    const t = text((await make('doc.convert', [await upload(at('evil.html'))], { format: 'pdf' })).paths[0]);
    s.close();
    expect(t).toContain('Visible heading');
    expect(t).not.toMatch(/LOCAL SECRET|SCRIPT RAN/);
    expect(hits).toBe(0);
  });
  it('refuses impossible conversions with alternatives', async () => {
    expect((await tool('doc.convert', [d['t.csv']], { format: 'docx' }))[0].error).toMatch(/CSV cannot become DOCX. Try PDF/);
  });
});

describe('OCR', () => {
  let scan: any, scanPdf: any;
  const LINE = 'The quick brown fox jumps over 42 lazy dogs';
  beforeAll(async () => {
    await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1700" height="900"><rect width="1700" height="900" fill="#fff"/><text x="100" y="200" font-family="Liberation Serif" font-size="60">${LINE}</text><text x="100" y="500" font-family="Liberation Serif" font-size="60">Second paragraph here</text></svg>`)).jpeg().withMetadata({ density: 200 }).toFile(at('scan.jpg'));
    py('import pymupdf,sys\nd=pymupdf.open(); p=d.new_page(width=612,height=324); p.insert_image(p.rect,filename=sys.argv[1]); p.set_rotation(0); d.save(sys.argv[2])', at('scan.jpg'), at('scan.pdf'));
    [scan, scanPdf] = [await upload(at('scan.jpg')), await upload(at('scan.pdf'))];
  });
  it('makes pictures and scans searchable, with text sitting over the words', async () => {
    for (const f of [scan, scanPdf]) {
      const { paths, job } = await make('ocr.run', [f], { format: 'pdf', langs: 'eng' });
      expect(sh('pdftotext', [paths[0], '-'])).toContain(LINE);
      expect(job.result.confidence).toBeGreaterThan(80);
      const b = sh('pdftotext', ['-bbox', paths[0], '-']);
      const W = Number(b.match(/page width="([\d.]+)"/)![1]);
      const fox = b.match(/xMin="([\d.]+)"[^>]*>fox</)!;
      const word = job.result.pages[0].lines[0].words.find((w: any) => w.t === 'fox');
      expect(Number(fox[1]) / W).toBeCloseTo(word.x, 1);
    }
  });
  it('exports text and Word, and applies corrections', async () => {
    const r = await make('ocr.run', [scan], { format: 'txt', langs: 'eng+fra' });
    expect(fs.readFileSync(r.paths[0], 'utf8')).toMatch(new RegExp(`${LINE}\\n\\nSecond paragraph here`));
    const pages = r.job.result.pages;
    pages[0].lines[0].words[1].t = 'corrected';
    for (const format of ['pdf', 'docx', 'txt']) {
      const p = (await make('ocr.export', [scan], { format, data: { pages } })).paths[0];
      const t = format === 'pdf' ? sh('pdftotext', [p, '-']) : format === 'docx' ? docx(p).text : fs.readFileSync(p, 'utf8');
      expect(t).toContain('The corrected brown fox');
    }
  });
  it('says when there is nothing to read or a language is missing', async () => {
    await sharp({ create: { width: 800, height: 600, channels: 3, background: '#fff' } }).png().toFile(at('empty.png'));
    const e = await upload(at('empty.png'));
    expect((await tool('ocr.run', [e]))[0].error).toMatch(/No text/);
    expect((await tool('ocr.run', [e], { langs: 'xyz' }))[0].error).toMatch(/not installed/);
  });
});
