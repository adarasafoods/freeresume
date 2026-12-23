import fs from 'node:fs';
import type { Options } from '../../shared/tools';
import type { Ctx, EngineFn, Input } from '../context';
import { Fail } from '../exec';
import { smaller } from './image';

export type Probe = { duration: number; video: { w: number; h: number; codec: string; fps: number } | null; audio: { codec: string; rate: number } | null };
const SAFE = ['-protocol_whitelist', 'file,pipe'];

export async function probe(c: Ctx, f: Input): Promise<Probe> {
  let j: any;
  try {
    j = JSON.parse((await c.exec('ffprobe', ['-v', 'error', ...SAFE, '-print_format', 'json', '-show_format', '-show_streams', f.path], { timeout: 60_000 })).stdout);
  } catch (e) {
    if (c.signal.aborted) throw e;
    throw new Fail(`${f.name} could not be read. The recording looks damaged or incomplete.`);
  }
  const v = j.streams.find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = j.streams.find((s: any) => s.codec_type === 'audio');
  const turn = Math.abs(Number(v?.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
  const [n, d] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number);
  return {
    duration: Number(j.format?.duration ?? v?.duration ?? a?.duration ?? 0),
    video: v ? { w: turn ? v.height : v.width, h: turn ? v.width : v.height, codec: v.codec_name, fps: d ? n / d : 0 } : null,
    audio: a ? { codec: a.codec_name, rate: Number(a.sample_rate) } : null,
  };
}

export function seconds(s: string | undefined, label: string): number | null {
  if (!s?.trim()) return null;
  const p = s.trim().split(':').map(Number);
  if (p.length > 3 || p.some((n) => !Number.isFinite(n) || n < 0)) throw new Fail(`${label} should look like 12, 1:30 or 1:02:03.`);
  return p.reduce((t, n) => t * 60 + n, 0);
}
function trimOf(o: Options, dur: number) {
  const start = seconds(o.start, 'Start') ?? 0;
  const end = seconds(o.end, 'End') ?? dur;
  if (dur && start >= dur) throw new Fail(`The start is past the end of the file (${dur.toFixed(1)} s).`);
  if (end && end <= start) throw new Fail('The end must be after the start.');
  const length = (dur ? Math.min(end, dur) : end) - start;
  return { args: start > 0 ? ['-ss', String(start)] : [], len: o.end || start > 0 ? ['-t', String(length)] : [], length, active: !!(start > 0 || o.end) };
}

async function ffmpeg(c: Ctx, pre: string[], input: string[], args: string[], out: string, length: number, from = 5, to = 95) {
  try {
    await c.exec('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-progress', 'pipe:1', ...pre, ...input.flatMap((p) => [...SAFE, '-i', p]), ...args, out], {
      onLine: (l) => {
        const m = l.match(/^out_time_us=(\d+)/);
        if (m && length > 0) c.progress(from + (to - from) * Math.min(1, Number(m[1]) / 1e6 / length));
      },
    });
  } catch (e) {
    const err = (e as { stderr?: string }).stderr ?? '';
    if (/could not find tag for codec|codec not currently supported in container|incorrect codec parameters/i.test(err)) throw new Fail('The new format cannot hold the original streams. Choose a quality other than "Copy streams".');
    if (/Invalid data found|moov atom not found/i.test(err)) throw new Fail('The recording is damaged or incomplete.');
    throw e;
  }
  if (!fs.existsSync(out) || fs.statSync(out).size === 0) throw new Fail('Nothing was produced. Check the trim times.');
}

function filters(o: Options, v: NonNullable<Probe['video']>, even = true) {
  const f: string[] = [];
  let { w, h } = v;
  const e = (n: number) => (even ? Math.max(2, Math.round(n / 2) * 2) : Math.max(1, Math.round(n)));
  if (o.crop && (o.crop.w < 1 || o.crop.h < 1)) {
    const cw = Math.min(e(o.crop.w * w), w), ch = Math.min(e(o.crop.h * h), h);
    f.push(`crop=${cw}:${ch}:${Math.min(w - cw, Math.round(o.crop.x * w))}:${Math.min(h - ch, Math.round(o.crop.y * h))}`);
    w = cw;
    h = ch;
  }
  if (o.rotate === '90') f.push('transpose=1');
  if (o.rotate === '270') f.push('transpose=2');
  if (o.rotate === '180') f.push('hflip', 'vflip');
  if (o.rotate === '90' || o.rotate === '270') [w, h] = [h, w];
  if (o.preset === 'custom') {
    if (!o.width && !o.height) throw new Fail('Enter a width or a height.');
    f.push(`scale=${o.width ? e(o.width) : -2}:${o.height ? e(o.height) : -2}`);
  } else if (o.preset && o.preset !== 'original') {
    // "1080p" names the short side, so portrait phone video keeps its shape. Never enlarges.
    const p = Number(o.preset);
    if (Math.min(w, h) > p) f.push(w >= h ? `scale=-2:${p}` : `scale=${p}:-2`);
  }
  if (o.fps && o.fps !== 'keep') f.push(`fps=${o.fps}`);
  return f;
}

const CRF = { high: [19, 24], medium: [24, 32], low: [30, 38] } as Record<string, number[]>;
function videoCodec(fmt: string, o: Options): string[] {
  const br = o.control === 'bitrate' ? `${o.vbitrate}k` : null;
  const [x, vp] = CRF[o.control] ?? CRF.high;
  if (fmt === 'webm') return ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-cpu-used', '4', '-deadline', 'good', ...(br ? ['-b:v', br] : ['-crf', String(vp), '-b:v', '0']), '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-b:a', '128k'];
  if (fmt === 'avi') return ['-c:v', 'mpeg4', '-vtag', 'xvid', ...(br ? ['-b:v', br] : ['-q:v', { high: '3', medium: '6', low: '12' }[o.control as string] ?? '4']), '-c:a', 'libmp3lame', '-b:a', '192k'];
  return ['-c:v', 'libx264', '-preset', 'medium', ...(br ? ['-b:v', br, '-maxrate', br, '-bufsize', `${o.vbitrate * 2}k`] : ['-crf', String(x)]), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', ...(['mp4', 'mov', 'm4v'].includes(fmt) ? ['-movflags', '+faststart'] : [])];
}

const convert: EngineFn = async (c) => {
  const o = c.opts, f = c.in, fmt = o.format as string;
  const p = await probe(c, f);
  if (!p.video) throw new Fail('This file has no picture. Use the Audio Converter instead.');
  const t = trimOf(o, p.duration);
  const vf = filters(o, p.video);
  const out = c.tmp(fmt);
  c.status('converting');
  const maps = ['-map', '0:v:0', ...(o.mute ? [] : ['-map', '0:a:0?']), '-map_metadata', '0', '-sn', '-dn'];
  if (o.control === 'copy') {
    if (vf.length) throw new Fail('Copy streams cannot crop, rotate, resize or change the frame rate. Choose another quality.');
    await ffmpeg(c, t.args, [f.path], [...t.len, ...maps, '-c', 'copy', ...(fmt === 'mkv' || fmt === 'webm' || fmt === 'avi' ? [] : ['-movflags', '+faststart'])], out, t.length);
  } else {
    if (!vf.length) vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2'); // H.264 needs even sides.
    await ffmpeg(c, t.args, [f.path], [...t.len, ...maps, '-vf', vf.join(','), ...videoCodec(fmt, o), ...(o.mute ? ['-an'] : [])], out, t.length);
  }
  return { files: [{ path: out, name: `${f.stem}.${fmt}` }], message: t.active && o.control === 'copy' ? 'Copied streams can only start at a keyframe, so the start may be slightly early.' : undefined };
};

const compress: EngineFn = async (c) => {
  const o = c.opts, f = c.in;
  const p = await probe(c, f);
  if (!p.video) throw new Fail('This file has no picture.');
  const out = c.tmp('mp4');
  const vf = [...filters(o, p.video), 'scale=trunc(iw/2)*2:trunc(ih/2)*2'].join(',');
  const base = ['-map', '0:v:0', '-map', '0:a:0?', '-vf', vf, '-pix_fmt', 'yuv420p'];
  c.status('converting');
  if (o.level === 'target') {
    const total = (o.mb * 8000 * 0.97) / Math.max(0.1, p.duration);
    const ab = p.audio ? Math.min(128, Math.max(32, Math.round(total * 0.15))) : 0;
    const vb = Math.floor(total - ab);
    if (vb < 40) throw new Fail(`${o.mb} MB is too small for a video this long. Try at least ${Math.ceil(((40 + 32) * p.duration) / 8000 / 0.97)} MB.`);
    const log = `${c.dir}/pass`;
    const x = ['-c:v', 'libx264', '-preset', 'medium', '-b:v', `${vb}k`, '-passlogfile', log];
    await c.exec('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-v', 'error', ...SAFE, '-i', f.path, ...base.slice(0, 2), '-vf', vf, '-pix_fmt', 'yuv420p', ...x, '-pass', '1', '-an', '-f', 'null', '/dev/null']);
    c.progress(45);
    await ffmpeg(c, [], [f.path], [...base, ...x, '-pass', '2', '-c:a', 'aac', '-b:a', `${ab}k`, '-movflags', '+faststart'], out, p.duration, 45);
  } else {
    const [crf, ab] = { low: ['23', '160k'], medium: ['28', '128k'], high: ['33', '80k'] }[o.level as string]!;
    await ffmpeg(c, [], [f.path], [...base, '-c:v', 'libx264', '-preset', 'medium', '-crf', crf, '-c:a', 'aac', '-b:a', ab, '-movflags', '+faststart'], out, p.duration);
  }
  return smaller(c, f, out, 'mp4');
};

const gif: EngineFn = async (c) => {
  const o = c.opts, f = c.in;
  const p = await probe(c, f);
  if (!p.video) throw new Fail('This file has no picture.');
  const t = trimOf(o, p.duration);
  if (t.length > 120) throw new Fail('GIFs are limited to 2 minutes. Set a start and end under Trim.');
  const vf = [...filters({ crop: o.crop, rotate: o.rotate }, p.video, false), `fps=${o.fps}`, `scale='min(${o.width},iw)':-1:flags=lanczos`, 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle'].join(',');
  const out = c.tmp('gif');
  c.status('converting');
  await ffmpeg(c, t.args, [f.path], [...t.len, '-filter_complex', `[0:v:0]${vf}`, '-loop', '0'], out, t.length);
  return { files: [{ path: out, name: `${f.stem}.gif` }] };
};

export function audioCodec(fmt: string, o: Options): string[] {
  const b = ['-b:a', `${o.bitrate ?? 192}k`];
  const c = { mp3: ['-c:a', 'libmp3lame', ...b], wav: ['-c:a', 'pcm_s16le'], aac: ['-c:a', 'aac', ...b, '-f', 'adts'], m4a: ['-c:a', 'aac', ...b, '-movflags', '+faststart', '-f', 'ipod'], flac: ['-c:a', 'flac'], ogg: ['-c:a', 'libvorbis', ...b], opus: ['-c:a', 'libopus', '-b:a', `${Math.min(256, Number(o.bitrate ?? 128))}k`], aiff: ['-c:a', 'pcm_s16be'], wma: ['-c:a', 'wmav2', ...b] }[fmt];
  if (!c) throw new Fail('Unknown audio format.');
  const r = o.rate && o.rate !== 'keep' ? o.rate : null;
  // Opus only runs at 48 kHz-family rates, and MP3/WMA stop at 48 kHz.
  const rate = fmt === 'opus' ? '48000' : r && ['mp3', 'wma', 'aac', 'm4a'].includes(fmt) && Number(r) > 48000 ? '48000' : r;
  return [...c, ...(rate ? ['-ar', rate] : []), ...(o.channels && o.channels !== 'keep' ? ['-ac', o.channels] : [])];
}

const audio: EngineFn = async (c) => {
  const o = c.opts, f = c.in, fmt = o.format as string;
  const p = await probe(c, f);
  if (!p.audio) throw new Fail(`${f.name} has no sound.`);
  const t = trimOf(o, p.duration);
  const af = [...(o.volume !== undefined && o.volume !== 100 ? [`volume=${o.volume / 100}`] : []), ...(o.normalise ? ['loudnorm=I=-16:TP=-1.5:LRA=11'] : [])];
  // loudnorm works at 192 kHz internally; without a rate the file would come out that way.
  const opt = o.normalise && (!o.rate || o.rate === 'keep') ? { ...o, rate: String(Math.min(48000, p.audio.rate || 48000)) } : o;
  const out = c.tmp(fmt);
  c.status('converting');
  await ffmpeg(c, t.args, [f.path], [...t.len, '-map', '0:a:0', '-map_metadata', '0', '-vn', ...(af.length ? ['-af', af.join(',')] : []), ...audioCodec(fmt, opt)], out, t.length);
  return { files: [{ path: out, name: `${f.stem}.${fmt}` }] };
};

const audioCompress: EngineFn = async (c) => {
  const p = await probe(c, c.in);
  if (!p.audio) throw new Fail(`${c.in.name} has no sound.`);
  const out = c.tmp(c.opts.format);
  c.status('converting');
  await ffmpeg(c, [], [c.in.path], ['-map', '0:a:0', '-vn', '-map_metadata', '0', ...audioCodec(c.opts.format, c.opts)], out, p.duration);
  return smaller(c, c.in, out, c.opts.format);
};

const merge: EngineFn = async (c) => {
  const ps = [];
  for (const f of c.inputs) {
    const p = await probe(c, f);
    if (!p.audio) throw new Fail(`${f.name} has no sound.`);
    ps.push(p);
  }
  const rate = c.opts.rate !== 'keep' ? c.opts.rate : String(Math.max(...ps.map((p) => p.audio!.rate || 44100)));
  const n = c.inputs.length;
  const fc = `${c.inputs.map((_, i) => `[${i}:a:0]aresample=${rate},aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`).join(';')};${c.inputs.map((_, i) => `[a${i}]`).join('')}concat=n=${n}:v=0:a=1[o]`;
  const out = c.tmp(c.opts.format);
  c.status('converting');
  await ffmpeg(c, [], c.inputs.map((f) => f.path), ['-filter_complex', fc, '-map', '[o]', ...audioCodec(c.opts.format, c.opts)], out, ps.reduce((s, p) => s + p.duration, 0));
  return { files: [{ path: out, name: `${c.opts.name || 'Merged audio'}.${c.opts.format}` }] };
};

export async function frame(c: Ctx, f: Input, at: number, out: string) {
  await c.exec('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-ss', String(at), ...SAFE, '-i', f.path, '-frames:v', '1', '-q:v', '2', out], { timeout: 120_000 });
  return fs.existsSync(out);
}
const thumbs: EngineFn = async (c) => {
  const o = c.opts, f = c.in;
  const p = await probe(c, f);
  if (!p.video) throw new Fail('This file has no picture.');
  const at = o.how === 'at' ? [seconds(o.at, 'Time') ?? 0] : Array.from({ length: o.count }, (_, i) => (p.duration * (i + 0.5)) / o.count);
  if (at[0] >= p.duration && p.duration) throw new Fail(`The video is only ${p.duration.toFixed(1)} s long.`);
  c.status('processing');
  const files = [];
  for (const [i, s] of at.entries()) {
    const out = c.tmp(o.format);
    if (await frame(c, f, s, out)) files.push({ path: out, name: `${f.stem}-${String(i + 1).padStart(2, '0')}.${o.format}` });
    c.progress((95 * (i + 1)) / at.length);
  }
  if (!files.length) throw new Fail('No frame could be read at that time.');
  return { files };
};

export const mediaEngines: Record<string, EngineFn> = { 'video.convert': convert, 'video.compress': compress, 'video.gif': gif, 'video.audio': audio, 'video.thumbs': thumbs, 'audio.convert': audio, 'audio.compress': audioCompress, 'audio.merge': merge };
