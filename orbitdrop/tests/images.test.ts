import fs from 'node:fs';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { at, boot, make, sh, tool, upload } from './helpers';

boot();
const files: Record<string, any> = {};

/** A picture whose corners differ, so a wrong rotation or flip cannot pass unnoticed: red TL, green TR, blue BL, white BR. */
async function corners(w = 640, h = 480) {
  const q = (c: string, left: number, top: number) => ({ input: { create: { width: w / 2, height: h / 2, channels: 3 as const, background: c } }, left, top });
  return sharp({ create: { width: w, height: h, channels: 3, background: '#fff' } }).composite([q('#ff0000', 0, 0), q('#00ff00', w / 2, 0), q('#0000ff', 0, h / 2)]).png().toBuffer();
}
const px = async (p: string | Buffer, fx: number, fy: number) => {
  const { data, info } = await sharp(p).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(fy * info.height) * info.width + Math.floor(fx * info.width)) * info.channels;
  return [...data.subarray(i, i + 3)];
};
const near = (a: number[], b: number[], t = 40) => a.every((v, i) => Math.abs(v - b[i]) <= t);
const RED = [255, 0, 0], GREEN = [0, 255, 0], BLUE = [0, 0, 255], WHITE = [255, 255, 255];
async function expectCorners(p: string | Buffer, tl: number[], tr: number[], bl: number[], br: number[]) {
  const got = [await px(p, 0.2, 0.2), await px(p, 0.8, 0.2), await px(p, 0.2, 0.8), await px(p, 0.8, 0.8)];
  expect([tl, tr, bl, br].every((w, i) => near(got[i], w)), JSON.stringify(got)).toBe(true);
}

beforeAll(async () => {
  const base = await corners();
  fs.writeFileSync(at('c.png'), base);
  // An iPhone-style photo: the sensor picture lies on its side and EXIF orientation 6 stands it up.
  await sharp(base).rotate(270).jpeg({ quality: 95 }).toFile(at('phone.jpg'));
  sh('exiftool', ['-q', '-overwrite_original', '-n', '-Orientation=6', '-Make=Apple', '-Model=iPhone 15', '-GPSLatitude=33.86', '-GPSLatitudeRef=S', '-GPSLongitude=151.2', '-GPSLongitudeRef=E', '-Artist=Someone', '-DateTimeOriginal=2026:01:02 03:04:05', 'phone.jpg']);
  sh('heif-enc', ['-q', '95', 'phone.jpg', '-o', 'phone.heic']);
  await sharp(base).webp().toFile(at('c.webp'));
  await sharp(base).avif().toFile(at('c.avif'));
  await sharp(base).tiff().toFile(at('c.tiff'));
  await sharp(base).gif().toFile(at('c.gif'));
  sh('convert', ['c.png', 'BMP3:c.bmp']);
  fs.writeFileSync(at('c.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480"><rect width="640" height="480" fill="#fff"/><rect width="320" height="240" fill="red"/><rect x="320" width="320" height="240" fill="#0f0"/><rect y="240" width="320" height="240" fill="#00f"/></svg>');
  await sharp({ create: { width: 200, height: 200, channels: 4, background: '#0000' } }).composite([{ input: { create: { width: 100, height: 100, channels: 4, background: '#f00' } }, left: 50, top: 50 }]).png().toFile(at('alpha.png'));
  sh('convert', ['alpha.png', 'c.ico']);
  for (const n of ['phone.heic', 'phone.jpg', 'c.png', 'c.webp', 'c.avif', 'c.tiff', 'c.gif', 'c.bmp', 'c.svg', 'c.ico', 'alpha.png']) files[n] = await upload(at(n));
});

const FMT: Record<string, string> = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'heif', gif: 'gif', tiff: 'tiff' };
describe('image conversion', () => {
  it('HEIC to JPG and PNG, upright, without GPS', async () => {
    for (const format of ['jpg', 'png']) {
      const { paths, job } = await make('image.convert', [files['phone.heic']], { format });
      const m = await sharp(paths[0]).metadata();
      expect([m.format, m.width, m.height, m.orientation ?? 1]).toEqual([FMT[format], 640, 480, 1]);
      await expectCorners(paths[0], RED, GREEN, BLUE, WHITE);
      expect(sh('exiftool', ['-GPS:all', '-Artist', paths[0]]).trim()).toBe('');
      expect(job.outputs[0].name).toBe(`phone.${format}`);
    }
  });
  it.each([['phone.jpg', 'png'], ['c.png', 'jpg'], ['phone.jpg', 'webp'], ['c.webp', 'jpg'], ['c.png', 'webp'], ['c.avif', 'jpg'], ['c.avif', 'png'], ['c.tiff', 'jpg'], ['c.bmp', 'png'], ['c.svg', 'png'], ['c.svg', 'jpg'], ['c.gif', 'png'], ['c.png', 'avif'], ['c.png', 'tiff'], ['c.png', 'gif']])('%s to %s', async (src, format) => {
    const { paths } = await make('image.convert', [files[src]], { format });
    const m = await sharp(paths[0]).metadata();
    expect(m.format).toBe(FMT[format]);
    expect(m.width! / m.height!).toBeCloseTo(4 / 3, 1);
    await expectCorners(paths[0], RED, GREEN, BLUE, WHITE);
  });
  it('writes HEIC, BMP, ICO, SVG and PDF that other programs open', async () => {
    const heic = (await make('image.convert', [files['c.png']], { format: 'heic' })).paths[0];
    sh('heif-convert', [heic, 'back.png']);
    await expectCorners(at('back.png'), RED, GREEN, BLUE, WHITE);
    const bmp = (await make('image.convert', [files['c.png']], { format: 'bmp' })).paths[0];
    expect(sh('identify', [bmp])).toMatch(/BMP3? 640x480/);
    const ico = (await make('image.convert', [files['c.png']], { format: 'ico' })).paths[0];
    expect(sh('identify', [ico]).split('\n').filter(Boolean).length).toBe(6);
    const svg = (await make('image.convert', [files['c.png']], { format: 'svg' })).paths[0];
    await expectCorners(await sharp(svg).png().toBuffer(), RED, GREEN, BLUE, WHITE);
    const pdf = (await make('image.convert', [files['c.png']], { format: 'pdf' })).paths[0];
    expect(sh('pdfinfo', [pdf])).toMatch(/Pages:\s+1/);
    expect((await make('image.convert', [files['c.ico']], { format: 'png' })).paths.length).toBe(1);
  });
  it('keeps metadata only when asked, and can drop just the location', async () => {
    const keep = (await make('image.convert', [files['phone.heic']], { format: 'jpg', metadata: 'keep' })).paths[0];
    expect(sh('exiftool', ['-n', '-s3', '-Model', '-GPSLatitude', keep])).toMatch(/iPhone 15[\s\S]*33\.86/);
    await expectCorners(await sharp(keep).autoOrient().toBuffer(), RED, GREEN, BLUE, WHITE);
    const safe = (await make('image.convert', [files['phone.heic']], { format: 'jpg', metadata: 'safe' })).paths[0];
    expect(sh('exiftool', ['-s3', '-Model', safe])).toMatch('iPhone 15');
    expect(sh('exiftool', ['-GPS:all', '-GPSPosition', '-Artist', safe]).trim()).toBe('');
    for (const f of ['phone.jpg', 'phone.heic']) {
      const p = (await make('image.metadata', [files[f]], { what: 'gps' })).paths[0];
      expect(sh('exiftool', ['-GPS:all', p]).trim()).toBe('');
      expect(sh('exiftool', ['-s3', '-Model', p])).toMatch('iPhone 15');
    }
  });
  it('resizes, crops, rotates and flips correctly', async () => {
    const size = async (p: string) => sharp(p).metadata().then((m) => [m.width, m.height]);
    const f = [files['c.png']];
    expect(await size((await make('image.convert', f, { format: 'png', resize: 'longest', longest: 320 })).paths[0])).toEqual([320, 240]);
    expect(await size((await make('image.convert', f, { format: 'png', resize: 'pixels', width: 100, height: 100, aspect: false })).paths[0])).toEqual([100, 100]);
    expect(await size((await make('image.convert', f, { format: 'png', resize: 'percent', percent: 25 })).paths[0])).toEqual([160, 120]);
    const crop = (await make('image.convert', f, { format: 'png', crop: { x: 0.5, y: 0, w: 0.5, h: 0.5 } })).paths[0];
    expect(await size(crop)).toEqual([320, 240]);
    expect(near(await px(crop, 0.5, 0.5), GREEN)).toBe(true);
    await expectCorners((await make('image.convert', f, { format: 'png', rotate: '90' })).paths[0], BLUE, RED, WHITE, GREEN);
    await expectCorners((await make('image.convert', f, { format: 'png', flipH: true })).paths[0], GREEN, RED, WHITE, BLUE);
    await expectCorners((await make('image.convert', f, { format: 'png', flipV: true })).paths[0], BLUE, WHITE, RED, GREEN);
  });
  it('adjusts tone, adds borders, text and watermarks', async () => {
    const f = [files['c.png']];
    const grey = await px((await make('image.convert', f, { format: 'png', tone: 'grey' })).paths[0], 0.2, 0.2);
    expect(Math.max(...grey) - Math.min(...grey)).toBeLessThan(3);
    const bw = await sharp((await make('image.convert', f, { format: 'png', tone: 'bw' })).paths[0]).removeAlpha().raw().toBuffer();
    expect(bw.every((v) => v === 0 || v === 255)).toBe(true);
    expect((await px((await make('image.convert', f, { format: 'png', brightness: 50 })).paths[0], 0.8, 0.8))[0]).toBeLessThan(200);
    // Mid-dark grey must get darker as contrast rises.
    await sharp({ create: { width: 40, height: 40, channels: 3, background: '#505050' } }).png().toFile(at('g.png'));
    expect((await px((await make('image.convert', [await upload(at('g.png'))], { format: 'png', contrast: 150 })).paths[0], 0.5, 0.5))[0]).toBeLessThan(70);
    const b = (await make('image.convert', f, { format: 'png', border: 20, borderColour: '#112233' })).paths[0];
    expect((await sharp(b).metadata()).width).toBe(680);
    expect(near(await px(b, 0.005, 0.5), [0x11, 0x22, 0x33], 3)).toBe(true);
    for (const o of [{ text: 'Hello <b> & "you"', textPos: 'center', textColour: '#ff00ff' }, { wm: 'text', wmText: 'DRAFT', wmPos: 'tile' }, { wm: 'image', wmImage: files['alpha.png'].id, wmPos: 'top-left' }, { sharpen: 4 }, { blur: 6 }, { saturation: 10 }]) {
      const p = (await make('image.convert', f, { format: 'png', ...o })).paths[0];
      const [x, y] = await Promise.all([sharp(p).removeAlpha().raw().toBuffer(), sharp(at('c.png')).removeAlpha().raw().toBuffer()]);
      expect(x.length).toBe(y.length);
      expect(x.equals(y), JSON.stringify(o)).toBe(false);
    }
  });
  it('keeps or fills transparency', async () => {
    const p = (await make('image.convert', [files['alpha.png']], { format: 'webp' })).paths[0];
    expect((await sharp(p).ensureAlpha().raw().toBuffer())[3]).toBe(0);
    const j = (await make('image.convert', [files['alpha.png']], { format: 'jpg', bg: 'fill', bgColour: '#00ff00' })).paths[0];
    expect(near(await px(j, 0.05, 0.05), GREEN)).toBe(true);
  });
  it('compresses without ever growing the file', async () => {
    for (const n of ['phone.jpg', 'c.png', 'c.webp', 'phone.heic']) {
      const { job } = await make('image.compress', [files[n]], { q: 50 });
      expect(job.result.after).toBeLessThanOrEqual(job.result.before);
    }
  });
  it('removes a background', async () => {
    fs.writeFileSync(at('subj.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#cfe3f2"/><ellipse cx="300" cy="470" rx="150" ry="140" fill="#224"/><circle cx="300" cy="220" r="110" fill="#d9a07a"/></svg>');
    await sharp(at('subj.svg')).jpeg().toFile(at('subj.jpg'));
    const { paths } = await make('image.removebg', [await upload(at('subj.jpg'))]);
    const { data, info } = await sharp(paths[0]).raw().toBuffer({ resolveWithObject: true });
    const a = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    expect(a(10, 10)).toBeLessThan(30);
    expect(a(300, 220)).toBeGreaterThan(200);
  });
  it('explains damaged and misnamed files', async () => {
    fs.writeFileSync(at('fake.jpg'), 'this is not a picture');
    const f = await upload(at('fake.jpg'));
    expect(f.mismatch).toBe(true);
    expect((await tool('image.convert', [f]))[0].error).toMatch(/named \.jpg, but its content is TXT/);
    fs.writeFileSync(at('cut.png'), fs.readFileSync(at('c.png')).subarray(0, 300));
    const [j] = await tool('image.convert', [await upload(at('cut.png'))]);
    expect([j.status, /damaged/.test(j.error)]).toEqual(['failed', true]);
  });
  it('previews edits', async () => {
    const { job } = await make('image.preview', [files['phone.heic']], { rotate: '90' });
    expect(job.result.after).toMatch(/^data:image\/webp/);
    expect(job.result.width).toBe(640);
  });
});
