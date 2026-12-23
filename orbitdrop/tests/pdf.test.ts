import fs from 'node:fs';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { at, boot, json, make, py, sh, tool, upload } from './helpers';

boot();
let doc: any, photo: any, png: any;
const text = (p: string, ...a: string[]) => sh('pdftotext', [...a, p, '-']);
const pageCount = (p: string) => Number(sh('pdfinfo', [p]).match(/Pages:\s+(\d+)/)![1]);
const sound = (p: string) => sh('qpdf', ['--check', p]);
const colourAt = async (p: string, page: number, fx: number, fy: number) => {
  sh('pdftoppm', ['-png', '-r', '72', '-f', String(page), '-l', String(page), '-singlefile', p, 'shot']);
  const { data, info } = await sharp(at('shot.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(fy * info.height) * info.width + Math.floor(fx * info.width)) * 3;
  return [...data.subarray(i, i + 3)];
};
const dataUrl = async (c: string) => `data:image/png;base64,${(await sharp({ create: { width: 200, height: 80, channels: 4, background: c } }).png().toBuffer()).toString('base64')}`;

beforeAll(async () => {
  py(`import pymupdf,sys
d=pymupdf.open()
for i in range(5):
    p=d.new_page(width=595,height=842); p.insert_text((72,100),f"Page {i+1} original wording",fontsize=16); p.insert_text((72,140),f"Second line {i+1} stays",fontsize=12)
d[2].set_rotation(90)
d.set_metadata({"title":"Fixture","author":"Tester"}); d.set_toc([[1,"Start",1],[1,"Later",4]])
d.save(sys.argv[1])`, at('doc.pdf'));
  const noise = await sharp({ create: { width: 2400, height: 1800, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).blur(1.2).jpeg({ quality: 97 }).toBuffer();
  fs.writeFileSync(at('photo.jpg'), noise);
  py(`import pymupdf,sys
d=pymupdf.open(); p=d.new_page(); p.insert_image(p.rect,filename=sys.argv[1]); p.insert_text((72,72),"Caption stays text",fontsize=14,color=(1,0,0)); d.save(sys.argv[2])`, at('photo.jpg'), at('photo.pdf'));
  await sharp({ create: { width: 300, height: 200, channels: 3, background: '#0044ff' } }).png().toFile(at('blue.png'));
  [doc, photo, png] = [await upload(at('doc.pdf')), await upload(at('photo.pdf')), await upload(at('blue.png'))];
});

describe('organising', () => {
  it('merges PDFs, pictures and text files in order', async () => {
    fs.writeFileSync(at('note.txt'), 'A plain note: café');
    const { paths } = await make('pdf.merge', [doc, png, await upload(at('note.txt')), photo], { name: 'All' });
    expect(pageCount(paths[0])).toBe(8);
    sound(paths[0]);
    expect(text(paths[0], '-f', '7', '-l', '7')).toContain('café');
    expect(await colourAt(paths[0], 6, 0.5, 0.5)).toEqual([0, 68, 255].map((v) => expect.closeTo(v, -1)));
  });
  it('splits every way', async () => {
    expect((await make('pdf.split', [doc], { how: 'each' })).paths.length).toBe(5);
    const every = await make('pdf.split', [doc], { how: 'every', every: 2 });
    expect(every.paths.map(pageCount)).toEqual([2, 2, 1]);
    const ranges = await make('pdf.split', [doc], { how: 'ranges', ranges: '2-3, 5' });
    expect(ranges.paths.map(pageCount)).toEqual([2, 1]);
    expect(text(ranges.paths[1])).toContain('Page 5');
    const ex = await make('pdf.split', [doc], { how: 'extract', pages: '4, 1' });
    expect(text(ex.paths[0], '-f', '1', '-l', '1')).toContain('Page 4');
    expect((await tool('pdf.split', [doc], { how: 'ranges', ranges: '9' }))[0].error).toMatch(/outside this document \(5 pages\)/);
  });
  it('resizes pages and changes orientation', async () => {
    const { paths } = await make('pdf.resize', [doc], { size: 'a5', orientation: 'landscape' });
    expect(sh('pdfinfo', [paths[0]])).toMatch(/Page size:\s+595 x 420/);
    expect(text(paths[0])).toContain('Page 1 original wording');
  });
  it('stamps numbers, header and watermark', async () => {
    const { paths } = await make('pdf.stamp', [doc], { numbers: 'of', header: 'Confidential Ω', wm: 'text', wmText: 'DRAFT' });
    const t = text(paths[0]);
    expect(t).toContain('3 of 5');
    expect(t).toContain('Confidential Ω');
    await make('pdf.stamp', [doc], { numbers: 'none', wm: 'image', wmImage: png.id, wmPos: 'tile', wmSize: 20 });
  });
  it('turns pages into pictures and pictures into pages', async () => {
    const im = await make('pdf.toimages', [doc], { format: 'png', dpi: 72, pages: '1-2' });
    expect(im.paths.length).toBe(2);
    expect((await sharp(im.paths[0]).metadata()).width).toBe(595);
    const { paths } = await make('image.topdf', [png], { size: 'a4' });
    expect(sh('pdfinfo', [paths[0]])).toMatch(/842 x 595|595 x 842/);
  });
});

describe('compression', () => {
  it('shrinks photos, keeps text, reports honestly', async () => {
    const sizes: number[] = [];
    for (const level of ['low', 'medium', 'high']) {
      const { paths, job } = await make('pdf.compress', [photo], { level });
      sound(paths[0]);
      expect(text(paths[0])).toContain('Caption stays text');
      expect(job.result.after).toBe(fs.statSync(paths[0]).size);
      sizes.push(job.result.after);
    }
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
    expect(sizes[1]).toBeGreaterThan(sizes[2]);
    expect(sizes[2]).toBeLessThan(photo.size / 3);
  });
  it('converts to grayscale and linearises', async () => {
    const { paths } = await make('pdf.compress', [photo], { level: 'medium', grey: true });
    expect(sh('qpdf', ['--check', paths[0]])).toMatch(/linearized/);
    sh('pdftoppm', ['-png', '-r', '72', '-singlefile', paths[0], 'grey']);
    const s = await sharp(at('grey.png')).removeAlpha().raw().toBuffer();
    let spread = 0;
    for (let i = 0; i < s.length; i += 3) spread = Math.max(spread, Math.max(s[i], s[i + 1], s[i + 2]) - Math.min(s[i], s[i + 1], s[i + 2]));
    expect(spread).toBeLessThan(6);
  });
});

describe('security', () => {
  it('encrypts, refuses wrong passwords, unlocks', async () => {
    const { paths } = await make('pdf.protect', [doc], { user: 'open sésame', owner: 'boss', print: false, copy: false });
    expect(() => sh('pdfinfo', [paths[0]])).toThrow();
    const info = sh('qpdf', ['--show-encryption', '--password=boss', paths[0]]);
    expect(info).toMatch(/AESv3/);
    expect(info).toMatch(/print low resolution: not allowed/);
    const locked = await upload(paths[0], 'locked.pdf');
    expect((await tool('pdf.unlock', [locked], { password: 'nope' }))[0].error).toMatch(/not correct/);
    expect((await tool('pdf.split', [locked]))[0].error).toMatch(/locked/i);
    const un = await make('pdf.unlock', [locked], { password: 'boss' });
    expect(text(un.paths[0])).toContain('Page 1');
    const ins = await make('pdf.inspect', [locked], { password: 'open sésame' });
    expect(ins.job.result.permissions).toEqual({ print: false, copy: false, edit: true });
  });
  it('needs the owner password to lift restrictions', async () => {
    const { paths } = await make('pdf.protect', [doc], { owner: 'boss', edit: false });
    const r = await upload(paths[0], 'limited.pdf');
    expect((await tool('pdf.unlock', [r], {}))[0].error).toMatch(/owner password/);
    await make('pdf.unlock', [r], { password: 'boss' });
  });
  it('does not keep passwords in history', async () => {
    const hist = JSON.stringify((await json('GET', '/jobs?limit=100')).body);
    expect(hist).not.toMatch(/sésame|boss/);
  });
});

describe('editor', () => {
  const orig = (page: number, extra = {}) => ({ src: 'orig', page, ...extra });
  it('replaces existing text for real, not by covering it', async () => {
    const { job } = await make('pdf.inspect', [doc], { page: 0 });
    const s = job.result.spans.find((x: any) => x.text.includes('original'));
    const pages = [orig(0, { items: [{ type: 'textedit', ...s, original: s.text, text: 'Page 1 new wording' }] }), orig(1), orig(2), orig(3), orig(4)];
    const r = await make('pdf.edit', [doc], { spec: { pages } });
    const t = text(r.paths[0], '-l', '1');
    expect(t).toContain('Page 1 new wording');
    expect(t).not.toContain('original');
    expect(t).toContain('Second line 1 stays');
    expect(r.job.result.edits[0].how).toBe('substitute');
    sound(r.paths[0]);
  });
  it('reuses an embedded font when it has the letters', async () => {
    py(`import pymupdf,sys
d=pymupdf.open(); p=d.new_page(); p.insert_text((72,100),"Embedded words",fontsize=16,fontname="L",fontfile="/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf"); d.save(sys.argv[1])`, at('emb.pdf'));
    const f = await upload(at('emb.pdf'));
    const s = (await make('pdf.inspect', [f], { page: 0 })).job.result.spans[0];
    expect(s.native).toBe(true);
    const r = await make('pdf.edit', [f], { spec: { pages: [orig(0, { items: [{ type: 'textedit', ...s, text: 'Changed words' }] })] } });
    expect(r.job.result.edits[0].how).toBe('native');
    expect(text(r.paths[0])).toContain('Changed words');
  });
  it('adds every kind of object where it was placed, on a turned page too', async () => {
    const items = [
      { type: 'text', x: 50, y: 300, w: 200, h: 30, text: 'Added líne\nand two', size: 14, color: '#0000ff' }, { type: 'text', x: 300, y: 300, w: 120, h: 20, text: 'Turned', size: 14, rotate: 30 },
      { type: 'rect', x: 50, y: 400, w: 100, h: 60, color: '#000000', fill: '#ff0000', stroke: 1 }, { type: 'ellipse', x: 200, y: 400, w: 100, h: 60, color: '#00aa00', stroke: 3 },
      { type: 'line', x1: 50, y1: 500, x2: 200, y2: 500, color: '#000000', stroke: 2 }, { type: 'arrow', x1: 250, y1: 500, x2: 400, y2: 480, color: '#ff0000', stroke: 3 },
      { type: 'ink', points: [[[50, 550], [80, 520], [120, 560]]], color: '#222222', stroke: 2 }, { type: 'image', x: 350, y: 400, w: 100, h: 40, img: await dataUrl('#00ff00') },
      { type: 'image', x: 350, y: 560, w: 100, h: 40, img: await dataUrl('#00ff00'), rotate: 45, opacity: 0.5 }, { type: 'highlight', rects: [[72, 85, 180, 20]], color: '#ffee00', comment: 'Check this' },
      { type: 'note', x: 500, y: 60, comment: 'A sticky note', color: '#ffcc00' }, { type: 'stamp', x: 50, y: 600, w: 160, h: 50, text: 'APPROVED', color: '#008800', rotate: -8 },
      { type: 'formtext', id: 'a', x: 50, y: 680, w: 150, h: 20, name: 'Full name' }, { type: 'formcheck', id: 'b', x: 220, y: 680, w: 16, h: 16 }, { type: 'formdate', id: 'c', x: 260, y: 680, w: 90, h: 20 },
    ];
    const r = await make('pdf.edit', [doc], { spec: { author: 'Me', pages: [orig(0, { items }), orig(1), orig(2, { items: [{ type: 'rect', x: 700, y: 20, w: 100, h: 60, color: '#ff00ff', fill: '#ff00ff', stroke: 0 }] })] } });
    sound(r.paths[0]);
    expect(pageCount(r.paths[0])).toBe(3);
    expect(text(r.paths[0])).toMatch(/Added líne[\s\S]*and two/);
    expect(await colourAt(r.paths[0], 1, 100 / 595, 430 / 842)).toEqual([255, 0, 0]);
    expect(await colourAt(r.paths[0], 1, 400 / 595, 420 / 842)).toEqual([0, 255, 0]);
    // Page 3 is displayed turned, 842 wide: the box must land top right as seen.
    expect(await colourAt(r.paths[0], 3, 750 / 842, 50 / 595)).toEqual([255, 0, 255]);
    const seen = JSON.parse(py(`import pymupdf,sys,json
d=pymupdf.open(sys.argv[1]); print(json.dumps([[a.type[1] for a in d[0].annots()],[a.info["content"] for a in d[0].annots()],[w.field_type_string for w in d[0].widgets()]]))`, r.paths[0]));
    expect(seen[0]).toEqual(['Highlight', 'Text']);
    expect(seen[1]).toEqual(['Check this', 'A sticky note']);
    expect(seen[2].sort()).toEqual(['CheckBox', 'Text', 'Text']);
  });
  it('reorders, duplicates, deletes, rotates, crops, resizes and inserts pages', async () => {
    const box = { type: 'rect', x: 0, y: 0, w: 595, h: 842, color: '#ff0000', fill: '#ff0000', stroke: 0 };
    const r = await make('pdf.edit', [doc, photo], { spec: { pages: [orig(3), orig(0, { items: [box] }), orig(0), { src: 'blank', w: 300, h: 300 }, orig(1, { rotate: 90 }), orig(4, { crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }), { src: 'file', file: 1, page: 0 }, orig(1, { size: 'a5' })] } });
    sound(r.paths[0]);
    expect(pageCount(r.paths[0])).toBe(8);
    expect(text(r.paths[0], '-f', '1', '-l', '1')).toContain('Page 4');
    expect(await colourAt(r.paths[0], 2, 0.5, 0.9)).toEqual([255, 0, 0]);
    expect(await colourAt(r.paths[0], 3, 0.5, 0.9)).toEqual([255, 255, 255]); // The copy must not share the edit.
    const s = sh('pdfinfo', ['-f', '1', '-l', '8', r.paths[0]]);
    expect(s).toMatch(/Page\s+4 size:\s+300 x 300/);
    expect(s).toMatch(/Page\s+5 rot:\s+90/);
    expect(s).toMatch(/Page\s+8 size:\s+420 x 595/);
    expect(text(r.paths[0], '-f', '7', '-l', '7')).toContain('Caption');
  });
  it('really removes redacted content', async () => {
    const r = await make('pdf.edit', [doc], { spec: { pages: [orig(0, { items: [{ type: 'redact', x: 60, y: 80, w: 300, h: 30 }] })] } });
    expect(text(r.paths[0])).not.toContain('original wording');
    expect(text(r.paths[0])).toContain('Second line 1');
    expect(await colourAt(r.paths[0], 1, 200 / 595, 95 / 842)).toEqual([0, 0, 0]);
  });
});

describe('certificate signatures', () => {
  it('signs, validates, and notices tampering', async () => {
    const cert = (await json('POST', '/certificates/generate', { name: 'Test Signer' })).body;
    expect(cert.selfSigned).toBe(true);
    const one = await make('pdf.certsign', [doc], { cert: cert.id, reason: 'Approval' });
    sound(one.paths[0]);
    const signed = await upload(one.paths[0], 'signed.pdf');
    const v = (await make('pdf.validate', [signed])).job.result.signatures;
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ intact: true, valid: true, trusted: false, selfSigned: true, wholeFile: true });
    const two = await make('pdf.certsign', [signed], { cert: cert.id });
    const v2 = (await make('pdf.validate', [await upload(two.paths[0], 'twice.pdf')])).job.result.signatures;
    expect(v2.map((s: any) => s.intact && !s.changedAfter)).toEqual([true, true]);
    const bytes = fs.readFileSync(one.paths[0]);
    const i = bytes.indexOf('/Author');
    bytes[(i > 0 ? i : 400) + 10] ^= 1;
    fs.writeFileSync(at('bad.pdf'), bytes);
    const v3 = (await make('pdf.validate', [await upload(at('bad.pdf'))])).job.result.signatures;
    expect(v3[0].intact).toBe(false);
    expect((await make('pdf.edit', [signed], { spec: { pages: [{ src: 'orig', page: 0 }] } })).job.message).toMatch(/no longer valid/);
    expect((await make('pdf.validate', [doc])).job.result.signatures).toEqual([]);
  });
  it('imports a .p12 and rejects a wrong password', async () => {
    sh('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'k.pem', '-out', 'c.pem', '-days', '30', '-subj', '/CN=Imported']);
    sh('openssl', ['pkcs12', '-export', '-inkey', 'k.pem', '-in', 'c.pem', '-out', 'c.p12', '-passout', 'pass:abc']);
    const p12 = fs.readFileSync(at('c.p12')).toString('base64');
    expect((await json('POST', '/certificates/import', { p12, pass: 'wrong' })).body.error).toMatch(/could not be opened/);
    const c = await json('POST', '/certificates/import', { p12, pass: 'abc' });
    expect(c.body.name).toBe('Imported');
    await make('pdf.certsign', [doc], { cert: c.body.id });
  });
});

it('rejects a damaged PDF with a clear reason', async () => {
  fs.writeFileSync(at('broken.pdf'), '%PDF-1.7\nnothing useful');
  expect((await tool('pdf.compress', [await upload(at('broken.pdf'))]))[0].error).toMatch(/damaged|no pages/);
});
