import fs from 'node:fs';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { at, boot, make, py, sh, tool, upload } from './helpers';
import { unsafePath } from '../src/worker/engines/archive';

boot();
let a: any, b: any;
beforeAll(async () => {
  fs.writeFileSync(at('one.txt'), 'first file\n'.repeat(200));
  fs.writeFileSync(at('zwei ü.txt'), 'second');
  [a, b] = [await upload(at('one.txt')), await upload(at('zwei ü.txt'))];
});
describe('archives', () => {
  it.each(['zip', '7z', 'tar', 'tgz'])('creates, lists and extracts %s', async (format) => {
    const { paths } = await make('archive.create', [a, b], { format, name: 'Pack' });
    if (format === 'zip') sh('unzip', ['-t', paths[0]]);
    if (format === 'tgz') expect(sh('tar', ['tzf', paths[0]])).toContain('one.txt');
    const f = await upload(paths[0], `Pack.${format}`);
    const l = (await make('archive.list', [f])).job.result;
    expect(l.entries.filter((e: any) => !e.dir).map((e: any) => e.path.replace(/^\.\//, '')).sort()).toEqual(['one.txt', 'zwei ü.txt']);
    const x = await make('archive.extract', [f]);
    expect(x.job.outputs.map((o: any) => o.name).sort()).toEqual(['one.txt', 'zwei ü.txt']);
    expect(x.paths.map((p) => fs.readFileSync(p, 'utf8').length).sort((p, q) => p - q)).toEqual([6, 2200]);
  });
  it('gzips one file', async () => {
    const { paths } = await make('archive.create', [a], { format: 'gz' });
    expect(sh('gzip', ['-dc', paths[0]])).toContain('first file');
    expect((await make('archive.extract', [await upload(paths[0], 'one.txt.gz')])).paths.length).toBe(1);
  });
  it.each(['zip', '7z'])('locks %s with a password', async (format) => {
    const password = format === '7z' ? 'pä ss "1' : 'p$ ss "1';
    if (format === 'zip') expect((await tool('archive.create', [a], { format, password: 'pä' }))[0].error).toMatch(/Choose 7Z/);
    const { paths } = await make('archive.create', [a], { format, password });
    const f = await upload(paths[0], `locked.${format}`);
    expect((await tool('archive.extract', [f]))[0].error).toMatch(/locked/);
    expect((await tool('archive.extract', [f], { password: 'no' }))[0].error).toMatch(/not correct/);
    expect(fs.readFileSync((await make('archive.extract', [f], { password })).paths[0], 'utf8')).toContain('first file');
  });
  it('adds and removes entries', async () => {
    const z = await upload((await make('archive.create', [a], { format: 'zip' })).paths[0], 'z.zip');
    const added = await upload((await make('archive.add', [z, b])).paths[0], 'z.zip');
    const names = async (f: any) => (await make('archive.list', [f])).job.result.entries.map((e: any) => e.path).sort();
    expect(await names(added)).toEqual(['one.txt', 'zwei ü.txt']);
    expect(await names(await upload((await make('archive.remove', [added], { names: 'one.txt' })).paths[0], 'z.zip'))).toEqual(['zwei ü.txt']);
    expect((await tool('archive.remove', [added], { names: 'nope' }))[0].error).toMatch(/not in this archive/);
  });
  it('refuses traversal, bombs, links and damage', async () => {
    py(`import zipfile,sys,tarfile,io
z=zipfile.ZipFile(sys.argv[1]+"/slip.zip","w"); z.writestr("../../evil.txt","x"); z.close()
z=zipfile.ZipFile(sys.argv[1]+"/bomb.zip","w",zipfile.ZIP_DEFLATED,compresslevel=9)
with z.open("zeros","w",force_zip64=True) as f:
    for _ in range(100): f.write(bytes(1<<20))
z.close()
t=tarfile.open(sys.argv[1]+"/link.tar","w"); i=tarfile.TarInfo("passwd"); i.type=tarfile.SYMTYPE; i.linkname="/etc/passwd"; t.addfile(i)
h=tarfile.TarInfo("ok.txt"); h.size=2; t.addfile(h,io.BytesIO(b"ok")); t.close()`, at('.').replace(/\/\.?$/, ''));
    expect((await tool('archive.extract', [await upload(at('slip.zip'))]))[0].error).toMatch(/outside its folder/);
    expect((await tool('archive.extract', [await upload(at('bomb.zip'))]))[0].error).toMatch(/archive bomb/);
    const l = await make('archive.extract', [await upload(at('link.tar'))]);
    expect(l.job.outputs.map((o: any) => o.name)).toEqual(['ok.txt']);
    fs.writeFileSync(at('cut.7z'), Buffer.concat([Buffer.from('377abcaf271c0004', 'hex'), Buffer.alloc(40, 7)]));
    expect((await tool('archive.extract', [await upload(at('cut.7z'))]))[0].error).toMatch(/damaged/);
    expect(['/abs', 'a/../../b', 'C:\\x', '..\\x', 'a/b.txt', 'dots..ok'].map(unsafePath)).toEqual([true, true, true, true, false, false]);
  });
});
describe('utilities', () => {
  it('hashes, finds duplicates, compares, renames, measures', async () => {
    const h = (await make('util.hash', [a])).job.result.rows;
    expect(h[2][1]).toBe(sh('sha256sum', ['one.txt']).split(' ')[0]);
    const copy = await upload(at('one.txt'), 'copy.txt');
    const dup = (await make('util.duplicates', [a, b, copy])).job.result;
    expect(dup.sets).toHaveLength(1);
    expect(dup.wasted).toBe(2200);
    expect((await make('util.compare', [a, copy])).job.result.same).toBe(true);
    const c = (await make('util.compare', [a, b])).job.result;
    expect([c.same, c.added, c.removed]).toEqual([false, 1, 200]);
    expect((await make('util.rename', [a, b], { pattern: 'Doc {n}', start: 5, pad: 3 })).job.outputs.map((o: any) => o.name)).toEqual(['Doc 005.txt', 'Doc 006.txt']);
    expect((await tool('util.rename', [a, b], { pattern: 'same' }))[0].error).toMatch(/same name/);
    expect((await make('util.sizes', [a, b])).job.result.kinds[0]).toMatchObject({ kind: 'txt', n: 2 });
  });
  it('reads metadata', async () => {
    const m = (await make('util.metadata', [a])).job.result;
    expect(m.identity[1][1]).toContain('TXT');
  });
  it('draws codes that scan', async () => {
    const { paths } = await make('util.barcode', [], { text: 'https://example.com/ä', format: 'png' });
    const r = py('import cv2,sys\nprint(cv2.QRCodeDetector().detectAndDecode(cv2.imread(sys.argv[1]))[0])', paths[0]).trim();
    expect(r).toBe('https://example.com/ä');
    expect((await sharp((await make('util.barcode', [], { type: 'ean13', text: '5901234123457', format: 'svg' })).paths[0]).metadata()).format).toBe('svg');
    expect((await tool('util.barcode', [], { type: 'ean13', text: 'abc' }))[0].error).toMatch(/does not work/);
  });
});
