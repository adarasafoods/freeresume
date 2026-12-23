import fs from 'node:fs';
import path from 'node:path';
import sharp, { type OverlayOptions, type ResizeOptions, type Sharp, type SharpOptions } from 'sharp';
// @ts-expect-error no types are published for this package
import ImageTracer from 'imagetracerjs';
import { config } from '../../server/config';
import { parsePages, type Options } from '../../shared/tools';
import type { Ctx, EngineFn, Input, Output } from '../context';
import { bin, Fail } from '../exec';

sharp.cache(false);
sharp.concurrency(2);
const open = (p: string, o: SharpOptions = {}) => sharp(p, { limitInputPixels: 400_000_000, failOn: 'error', ...o });
const PNG0 = { compressionLevel: 1 } as const;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const FONT = 'Liberation Sans, DejaVu Sans, Noto Sans, sans-serif';

/** Brings any supported picture to something sharp can read, right way up. */
export async function decode(c: Ctx, f: Input, dpi = 150): Promise<string> {
  try {
    if (f.ext === 'heic' || f.ext === 'heif') {
      const out = c.tmp('png');
      await c.exec(bin.heif, ['-q', '100', f.path, out], { timeout: 180_000 });
      if (fs.existsSync(out)) return out;
      // A HEIC holding several pictures is written as name-1.png, name-2.png; the first is the primary one.
      const first = out.replace(/\.png$/, '-1.png');
      if (fs.existsSync(first)) return first;
      throw new Error('no output');
    }
    if (f.ext === 'bmp' || f.ext === 'ico') {
      const dir = c.mkdir();
      await c.exec(bin.magick, [`${f.ext}:${f.path}`, `${dir}/%d.png`], { timeout: 120_000 });
      const all = await Promise.all(fs.readdirSync(dir).map(async (n) => ({ p: path.join(dir, n), w: (await open(path.join(dir, n)).metadata()).width ?? 0 })));
      return all.sort((a, b) => b.w - a.w)[0].p;
    }
    const out = c.tmp('png');
    const img = f.ext === 'svg' ? open(f.path, { density: dpi }) : open(f.path);
    const m = await img.metadata();
    if (f.ext !== 'svg' && (m.orientation ?? 1) === 1) return f.path;
    await img.autoOrient().keepIccProfile().png(PNG0).toFile(out);
    return out;
  } catch (e) {
    if (c.signal.aborted) throw e;
    if (/pixel limit/i.test((e as Error).message)) throw new Fail(`${f.name} has too many pixels to process safely.`);
    throw new Fail(`${f.name} could not be read. The image looks damaged or uses an unsupported variant.`);
  }
}

export async function removeBackground(c: Ctx, src: string) {
  const model = path.join(config.modelDir, 'isnet.onnx');
  if (!fs.existsSync(model)) throw new Fail('Background removal is awaiting configuration. Run "npm run fetch-model" on the server.');
  const inp = c.tmp('png');
  await open(src).toColourspace('srgb').png(PNG0).toFile(inp);
  const out = c.tmp('png');
  const r = await c.py('background.py', 'remove', { input: inp, out, model }, { from: 15, to: 75 });
  if (r.subject < 0.002) throw new Fail('No clear subject was found in this picture.');
  return out;
}

const place = (pos: string, W: number, H: number, w: number, h: number, m: number) => ({
  left: Math.round(pos.includes('left') ? m : pos.includes('right') ? W - w - m : (W - w) / 2),
  top: Math.round(pos.includes('top') ? m : pos.includes('bottom') ? H - h - m : (H - h) / 2),
});

async function textImage(text: string, height: number, colour: string, maxW: number, shadow = true) {
  const w = Math.ceil(text.length * height * 1.1 + height * 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${Math.ceil(height * 1.6)}"><text x="${height}" y="${height * 1.15}" font-family="${FONT}" font-weight="700" font-size="${height}" fill="${colour}"${shadow ? ` stroke="#000" stroke-opacity=".35" stroke-width="${height / 14}" paint-order="stroke"` : ''}>${esc(text)}</text></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).trim().png().toBuffer({ resolveWithObject: true });
  return info.width > maxW ? sharp(data).resize({ width: Math.floor(maxW) }).png().toBuffer({ resolveWithObject: true }) : { data, info };
}

/** Applies every edit in the order the form lists them. Returns a lossless PNG (or the source if nothing changed). */
async function applyEdits(c: Ctx, src: string, o: Options): Promise<string> {
  let cur = src;
  const step = async (fn: (s: Sharp, m: { width: number; height: number }) => Sharp | Promise<Sharp>) => {
    const s = open(cur);
    const m = await s.metadata();
    const out = c.tmp('png');
    let p = await fn(s, { width: m.width!, height: m.height! });
    if (o.profile === 'keep') p = p.keepIccProfile();
    await p.png(PNG0).toFile(out);
    cur = out;
  };
  const size = async () => {
    const m = await open(cur).metadata();
    return { width: m.width!, height: m.height! };
  };
  if (o.crop && (o.crop.w < 1 || o.crop.h < 1))
    await step((s, m) => {
      const left = Math.min(m.width - 1, Math.round(o.crop.x * m.width)), top = Math.min(m.height - 1, Math.round(o.crop.y * m.height));
      return s.extract({ left, top, width: Math.max(1, Math.min(m.width - left, Math.round(o.crop.w * m.width))), height: Math.max(1, Math.min(m.height - top, Math.round(o.crop.h * m.height))) });
    });
  if (o.rotate && o.rotate !== '0') await step((s) => s.rotate(Number(o.rotate)));
  if (o.flipH || o.flipV) await step((s) => (o.flipV ? (o.flipH ? s.flip().flop() : s.flip()) : s.flop()));
  if (o.resize && o.resize !== 'none') {
    const m = await size();
    const r: ResizeOptions =
      o.resize === 'percent' ? { width: Math.max(1, Math.round((m.width * o.percent) / 100)) }
      : o.resize === 'longest' ? (m.width >= m.height ? { width: o.longest } : { height: o.longest })
      : { width: o.width, height: o.height, fit: o.aspect ? 'inside' : 'fill' };
    if (!r.width && !r.height) throw new Fail('Enter a width or a height to resize to.');
    await step((s) => s.resize(r));
  }
  if (o.bg === 'remove' || o.bg === 'replace') cur = await removeBackground(c, cur);
  if (o.brightness !== 100 || o.saturation !== 100) await step((s) => s.modulate({ brightness: Math.max(0.001, o.brightness / 100), saturation: o.saturation / 100 }));
  if (o.contrast !== 100) await step((s) => s.linear(o.contrast / 100, 128 * (1 - o.contrast / 100)));
  if (o.sharpen > 0) await step((s) => s.sharpen({ sigma: 0.5 + o.sharpen / 5, m2: o.sharpen }));
  if (o.blur >= 0.3) await step((s) => s.blur(o.blur));
  if (o.tone === 'grey') await step((s) => s.grayscale());
  if (o.tone === 'bw') await step((s) => s.flatten({ background: '#fff' }).threshold(o.threshold));
  if (o.bg === 'fill' || o.bg === 'replace') await step((s) => s.flatten({ background: o.bgColour }));
  if (o.border > 0) await step((s) => s.extend({ top: o.border, bottom: o.border, left: o.border, right: o.border, background: o.borderColour }));
  const layers: OverlayOptions[] = [];
  const { width: W, height: H } = await size();
  const margin = Math.round(Math.min(W, H) * 0.03);
  if (o.wm === 'text' || o.wm === 'image') {
    const target = Math.max(1, Math.round((W * o.wmSize) / 100));
    let mark: Buffer;
    if (o.wm === 'text') {
      if (!o.wmText) throw new Fail('Enter the watermark text.');
      mark = (await textImage(o.wmText, 200, o.wmColour, 100_000)).data;
    } else {
      if (!c.files.wmImage) throw new Fail('Choose a watermark image.');
      mark = await open(await decode(c, c.files.wmImage)).png().toBuffer();
    }
    const { data, info } = await sharp(mark).ensureAlpha().resize({ width: Math.min(target, W), height: H, fit: 'inside' }).composite([{ input: Buffer.from([255, 255, 255, Math.round((o.wmOpacity / 100) * 255)]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: 'dest-in' }]).png().toBuffer({ resolveWithObject: true });
    if (o.wmPos === 'tile') {
      for (let y = margin, r = 0; y < H; y += Math.max(8, Math.round(info.height * 2.2)), r++)
        for (let x = r % 2 ? -Math.round(info.width * 0.6) : 0; x < W; x += Math.max(8, Math.round(info.width * 1.3))) layers.push({ input: data, left: x, top: y });
      if (layers.length > 3000) throw new Fail('The watermark is too small to repeat across this image. Make it larger.');
    } else layers.push({ input: data, ...place(o.wmPos, W, H, info.width, info.height, margin) });
  }
  if (o.text) {
    const t = await textImage(o.text, Math.max(6, (H * o.textSize) / 100), o.textColour, W - margin * 2);
    layers.push({ input: t.data, ...place(o.textPos, W, H, t.info.width, t.info.height, margin) });
  }
  if (layers.length) await step((s) => s.composite(layers));
  return cur;
}

export const qualityOf = (o: Options) => ({ original: 100, high: 90, medium: 75, low: 50, custom: o.q ?? 82 })[o.quality as string] ?? 90;

/** Writes one still in the target format. */
export async function encode(c: Ctx, src: string, fmt: string, o: Options): Promise<string> {
  const out = c.tmp(fmt);
  const q = qualityOf(o);
  const lossless = o.quality === 'original';
  let s = open(src);
  if (o.profile === 'keep') s = s.keepIccProfile();
  if (o.dpi) s = s.withMetadata({ density: o.dpi });
  const flat = () => s.flatten({ background: o.bgColour ?? '#ffffff' });
  switch (fmt) {
    case 'jpg':
      await flat().jpeg({ quality: q, mozjpeg: q < 95, chromaSubsampling: q >= 90 ? '4:4:4' : '4:2:0' }).toFile(out);
      break;
    case 'png':
      await (o.quality === 'low' || (o.quality === 'custom' && q < 60) ? s.png({ palette: true, quality: q, compressionLevel: 9 }) : s.png({ compressionLevel: 9 })).toFile(out);
      break;
    case 'webp':
      await s.webp({ quality: q, lossless }).toFile(out);
      break;
    case 'avif':
      await s.avif({ quality: lossless ? 100 : Math.max(1, Math.round(q * 0.75)), lossless, effort: 3 }).toFile(out);
      break;
    case 'gif':
      await s.gif().toFile(out);
      break;
    case 'tiff':
      await s.tiff({ compression: 'lzw', xres: o.dpi ? o.dpi / 25.4 : undefined, yres: o.dpi ? o.dpi / 25.4 : undefined }).toFile(out);
      break;
    case 'heic': {
      const p = c.tmp('png');
      await s.png(PNG0).toFile(p);
      await c.exec('heif-enc', [...(lossless ? ['-L'] : ['-q', String(q)]), p, '-o', out]);
      break;
    }
    case 'bmp': {
      const p = c.tmp('png');
      await flat().png(PNG0).toFile(p);
      await c.exec(bin.magick, [p, '-type', 'TrueColor', `BMP3:${out}`]);
      break;
    }
    case 'ico': {
      const m = await open(src).metadata();
      const top = Math.min(256, Math.max(m.width!, m.height!));
      const sizes = [16, 32, 48, 64, 128, 256].filter((n) => n <= Math.max(16, top));
      const pngs = await Promise.all(sizes.map((n) => open(src).resize(n, n, { fit: 'contain', background: '#0000' }).png().toBuffer()));
      const head = Buffer.alloc(6 + 16 * sizes.length);
      head.writeUInt16LE(1, 2);
      head.writeUInt16LE(sizes.length, 4);
      let at = head.length;
      pngs.forEach((b, i) => {
        const e = 6 + 16 * i;
        head[e] = head[e + 1] = sizes[i] % 256;
        head.writeUInt16LE(1, e + 4);
        head.writeUInt16LE(32, e + 6);
        head.writeUInt32LE(b.length, e + 8);
        head.writeUInt32LE(at, e + 12);
        at += b.length;
      });
      fs.writeFileSync(out, Buffer.concat([head, ...pngs]));
      break;
    }
    case 'svg': {
      const { data, info } = await open(src).resize({ width: 1000, height: 1000, fit: 'inside', withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      fs.writeFileSync(out, ImageTracer.imagedataToSVG({ width: info.width, height: info.height, data: new Uint8ClampedArray(data) }, { numberofcolors: 24, pathomit: 8, viewbox: true }));
      break;
    }
    default:
      throw new Fail(`Cannot write ${fmt.toUpperCase()}.`);
  }
  return out;
}

const PERSONAL = ['-gps:all=', '-XMP:Geotag=', '-MakerNotes:all=', '-OwnerName=', '-CameraOwnerName=', '-Artist=', '-Creator=', '-Author=', '-By-line=', '-SerialNumber=', '-BodySerialNumber=', '-LensSerialNumber=', '-InternalSerialNumber=', '-XMP-iptcExt:all=', '-XMP-iptcCore:all=', '-IPTC:all=', '-XMP-photoshop:all=', '-UserComment=', '-ImageUniqueID=', '-Location:all=', '-Keys:GPSCoordinates=', '-UserData:GPSCoordinates=', '-ItemList:GPSCoordinates='];
const TAGGABLE = new Set(['jpg', 'png', 'webp', 'avif', 'heic', 'tiff']);

async function copyMetadata(c: Ctx, from: string, to: string, fmt: string, mode: string) {
  if (mode === 'strip' || !TAGGABLE.has(fmt)) return;
  // Embedded thumbnails are left behind: they could show what a crop was meant to hide.
  await c.exec('exiftool', ['-q', '-q', '-m', '-overwrite_original', '-TagsFromFile', from, '-all:all', '--IFD1:all', '--ThumbnailImage', '--PreviewImage', '--Orientation', '--ImageWidth', '--ImageHeight', '--ExifImageWidth', '--ExifImageHeight', to]);
  if (mode === 'safe') await c.exec('exiftool', ['-q', '-q', '-m', '-overwrite_original', ...PERSONAL, to], { codes: [0, 1] });
}

export async function rasterise(c: Ctx, f: Input, o: { dpi?: number; pages?: string; password?: string }) {
  const pw = o.password ? ['-upw', o.password] : [];
  const info = await c.exec('pdfinfo', [...pw, f.path]).catch((e) => {
    throw /password/i.test(e.stderr ?? '') ? new Fail('This PDF is locked, and the password is missing or wrong.') : new Fail(`${f.name} could not be opened. It is damaged or not a PDF.`);
  });
  const total = Number(info.stdout.match(/^Pages:\s+(\d+)/m)?.[1] ?? 0);
  let pages: number[];
  try {
    pages = parsePages(o.pages, total);
  } catch (e) {
    throw new Fail((e as Error).message);
  }
  const out: { page: number; path: string }[] = [];
  for (const [i, p] of pages.entries()) {
    const base = c.tmp('pg');
    await c.exec('pdftoppm', [...pw, '-png', '-r', String(o.dpi ?? 150), '-f', String(p + 1), '-l', String(p + 1), '-singlefile', f.path, base], { timeout: 180_000 });
    out.push({ page: p, path: base + '.png' });
    c.progress((60 * (i + 1)) / pages.length, `Page ${p + 1}`);
  }
  return { total, pages: out };
}
const pad = (n: number, total: number) => String(n).padStart(String(total).length, '0');

const convert: EngineFn = async (c) => {
  const o = c.opts;
  const f = c.in;
  const fmt = o.format as string;
  c.status('processing');
  const files: Output[] = [];
  const toPdf = async (src: string, name: string) => {
    const j = await encode(c, src, (await open(src).metadata()).hasAlpha ? 'png' : 'jpg', { ...o, dpi: undefined });
    const out = c.tmp('pdf');
    await c.py('pdf.py', 'images', { images: [{ path: j, dpi: o.dpi }], out, size: 'fit' }, { from: 85 });
    files.push({ path: out, name });
  };
  if (f.ext === 'pdf') {
    const r = await rasterise(c, f, { dpi: o.dpi ?? 150, pages: o.pages });
    for (const p of r.pages) {
      const e = await applyEdits(c, p.path, o);
      const name = `${f.stem}-page-${pad(p.page + 1, r.total)}.${fmt}`;
      if (fmt === 'pdf') await toPdf(e, name);
      else files.push({ path: await encode(c, e, fmt, o), name });
      fs.rmSync(p.path, { force: true });
    }
    return { files };
  }
  c.progress(10);
  const animated = ['gif', 'webp'].includes(f.ext) && ['gif', 'webp'].includes(fmt) && ((await open(f.path).metadata()).pages ?? 1) > 1;
  if (animated && !o.crop && o.rotate === '0' && !o.flipH && !o.flipV && o.wm === 'none' && !o.text && !o.border && ['keep', 'fill'].includes(o.bg)) {
    let s = sharp(f.path, { animated: true, limitInputPixels: 400_000_000 });
    const w = o.resize === 'percent' ? Math.round(((await s.metadata()).width! * o.percent) / 100) : o.resize === 'longest' ? o.longest : o.resize === 'pixels' ? o.width : undefined;
    if (w) s = s.resize({ width: w });
    if (o.tone !== 'colour') s = s.grayscale();
    if (o.brightness !== 100 || o.saturation !== 100) s = s.modulate({ brightness: o.brightness / 100, saturation: o.saturation / 100 });
    const out = c.tmp(fmt);
    c.status('converting');
    await (fmt === 'gif' ? s.gif() : s.webp({ quality: qualityOf(o) })).toFile(out);
    return { files: [{ path: out, name: `${f.stem}.${fmt}` }] };
  }
  const src = await decode(c, f, o.dpi ?? 150);
  c.progress(30);
  const edited = await applyEdits(c, src, o);
  c.status('converting');
  c.progress(80);
  if (fmt === 'pdf') await toPdf(edited, `${f.stem}.pdf`);
  else {
    const out = await encode(c, edited, fmt, o);
    await copyMetadata(c, f.path, out, fmt, o.metadata);
    files.push({ path: out, name: `${f.stem}.${fmt}` });
  }
  return { files, message: animated ? 'Only the first frame was used, because these edits do not work on animations.' : undefined };
};

const preview: EngineFn = async (c) => {
  const o = { ...c.opts };
  let src: string;
  if (c.in.ext === 'pdf') src = (await rasterise(c, c.in, { dpi: 90, pages: '1' })).pages[0].path;
  else src = await decode(c, c.in);
  const full = await open(src).metadata();
  const k = Math.min(1, 1100 / Math.max(full.width!, full.height!));
  // Work on a small copy, scaling the pixel-based settings to match what the full image will get.
  const small = c.tmp('png');
  await open(src).resize({ width: Math.max(1, Math.round(full.width! * k)) }).png(PNG0).toFile(small);
  const base = await open(small).clone().webp({ quality: 80 }).toBuffer();
  for (const key of ['width', 'height', 'longest', 'border', 'blur']) if (o[key]) o[key] = Math.max(key === 'blur' ? 0 : 1, key === 'blur' ? o[key] * k : Math.round(o[key] * k));
  if (o.resize === 'percent' && o.percent > 100) o.percent = 100;
  const done = await applyEdits(c, small, o);
  let s = open(done);
  if (['jpg', 'bmp'].includes(o.format)) s = s.flatten({ background: o.bgColour });
  const b = await s.resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const uri = (x: Buffer) => `data:image/webp;base64,${x.toString('base64')}`;
  return { result: { before: uri(base), after: uri(b), width: full.width, height: full.height } };
};

const topdf: EngineFn = async (c) => {
  c.status('processing');
  const images: { path: string; dpi?: number }[] = [];
  for (const [i, f] of c.inputs.entries()) {
    const src = await decode(c, f, 200);
    const m = await open(src).metadata();
    // JPEGs already the right way up go in untouched, so there is no second round of compression.
    const p = src === f.path && f.ext === 'jpg' ? src : await encode(c, src, m.hasAlpha || f.ext === 'png' ? 'png' : 'jpg', { quality: 'custom', q: 93 });
    images.push({ path: p, dpi: m.density && m.density > 72 ? m.density : f.ext === 'svg' ? 200 : undefined });
    c.progress((60 * (i + 1)) / c.inputs.length);
  }
  c.status('converting');
  const make = async (imgs: typeof images, name: string) => {
    const out = c.tmp('pdf');
    await c.py('pdf.py', 'images', { ...c.opts, images: imgs, out }, { from: 60 });
    return { path: out, name };
  };
  if (c.opts.join === 'each') {
    const files: Output[] = [];
    for (const [i, im] of images.entries()) files.push(await make([im], `${c.inputs[i].stem}.pdf`));
    return { files };
  }
  return { files: [await make(images, `${c.opts.name || 'Images'}.pdf`)] };
};

const removebg: EngineFn = async (c) => {
  c.status('processing');
  let p = await removeBackground(c, await decode(c, c.in));
  c.status('converting');
  const o = c.opts;
  if (o.fill === 'colour' || o.format === 'jpg') {
    const q = c.tmp('png');
    await open(p).flatten({ background: o.colour }).png(PNG0).toFile(q);
    p = q;
  }
  return { files: [{ path: await encode(c, p, o.format, { quality: 'high' }), name: `${c.in.stem}-cutout.${o.format}` }] };
};

const compress: EngineFn = async (c) => {
  const f = c.in;
  const fmt = c.opts.format === 'same' ? ({ jpeg: 'jpg', heif: 'heic', tif: 'tiff', bmp: 'png' }[f.ext] ?? f.ext) : c.opts.format;
  c.status('processing');
  if (f.ext === 'gif' && fmt === 'gif') {
    const out = c.tmp('gif');
    let s = sharp(f.path, { animated: true });
    if (c.opts.max) s = s.resize({ width: c.opts.max, withoutEnlargement: true });
    await s.gif({ colours: Math.max(8, Math.round((c.opts.q / 100) * 256)), interFrameMaxError: 8 }).toFile(out);
    return smaller(c, f, out, 'gif');
  }
  let src = await decode(c, f);
  if (c.opts.max) {
    const p = c.tmp('png');
    await open(src).resize({ width: c.opts.max, height: c.opts.max, fit: 'inside', withoutEnlargement: true }).png(PNG0).toFile(p);
    src = p;
  }
  c.progress(50);
  c.status('converting');
  const q = c.opts.q;
  if (fmt === 'png') {
    const out = c.tmp('png');
    await open(src).png({ palette: true, quality: q, compressionLevel: 9, effort: 8 }).toFile(out);
    return smaller(c, f, out, fmt);
  }
  return smaller(c, f, await encode(c, src, fmt, { quality: 'custom', q }), fmt);
};

/** Never hands back a "compressed" file that is bigger than what came in. */
export function smaller(c: Ctx, f: Input, out: string, ext: string) {
  const after = fs.statSync(out).size;
  const kept = after >= f.size && ext === f.ext;
  return {
    files: [{ path: kept ? f.path : out, name: `${f.stem}-compressed.${ext}` }],
    result: { type: 'savings', before: f.size, after: kept ? f.size : after },
    message: kept ? 'Already as small as it gets at this setting, so the original was kept.' : undefined,
  };
}

const metadata: EngineFn = async (c) => {
  const f = c.in;
  c.status('processing');
  const out = c.tmp(f.ext);
  fs.copyFileSync(f.path, out);
  // Orientation and the colour profile stay: removing them would change how the picture looks.
  const args = c.opts.what === 'all' ? ['-all=', '-TagsFromFile', '@', '-Orientation', '-ICC_Profile', '-ColorSpaceTags'] : c.opts.what === 'gps' ? PERSONAL.filter((a) => /gps|geotag|location/i.test(a)).concat('-XMP-exif:GPS*=') : [...PERSONAL, '-XMP-exif:GPS*='];
  const read = async (p: string) => (await c.exec('exiftool', ['-j', '-G1', '-n', p])).stdout;
  await c.exec('exiftool', ['-q', '-q', '-m', '-overwrite_original', ...args, out], { codes: [0, 1] });
  if (f.ext === 'pdf') {
    // exiftool only appends to a PDF, leaving the old values recoverable. Rewriting the file drops them.
    const clean = c.tmp('pdf');
    await c.exec('qpdf', ['--object-streams=generate', out, clean], { codes: [0, 3] });
    fs.renameSync(clean, out);
  }
  if (/"[^"]*GPS(Latitude|Longitude|Coordinates|Position)"/i.test(await read(out))) throw new Fail('Some location data could not be removed from this file type. Convert it with "Photo metadata: Remove all" instead.');
  return { files: [{ path: out, name: `${f.stem}-clean.${f.ext}` }] };
};

export const imageEngines: Record<string, EngineFn> = { 'image.convert': convert, 'image.preview': preview, 'image.topdf': topdf, 'image.removebg': removebg, 'image.compress': compress, 'image.metadata': metadata };
