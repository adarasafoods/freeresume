import fs from 'node:fs';
import sharp from 'sharp';
import { beforeAll, expect, it } from 'vitest';
import { at, boot, make, sh, tool, upload } from './helpers';

boot();
const v: Record<string, any> = {};
const info = (p: string) => {
  const j = JSON.parse(sh('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', p]));
  const s = (t: string) => j.streams.find((x: any) => x.codec_type === t);
  return { dur: Number(j.format.duration), fmt: j.format.format_name as string, v: s('video'), a: s('audio'), size: Number(j.format.size) };
};
/** Decodes every frame, so a file that merely has a valid header does not pass. */
const plays = (p: string) => sh('ffmpeg', ['-v', 'error', '-xerror', '-i', p, '-f', 'null', '-']);

beforeAll(async () => {
  const src = ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=3', '-f', 'lavfi', '-i', 'sine=440:d=3:r=44100'];
  sh('ffmpeg', [...src, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'a.mov']);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', 'a.mov', '-c', 'copy', 'a.mkv']);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', 'a.mov', '-c:v', 'mpeg4', '-c:a', 'libmp3lame', 'a.avi']);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', 'a.mov', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', 'a.webm']);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', 'a.mov', '-c', 'copy', 'a.mp4']);
  sh('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=300:d=2:r=44100', 'a.wav']);
  sh('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=600:d=2:r=48000', '-ac', '2', 'b.flac']);
  sh('ffmpeg', ['-y', '-v', 'error', '-i', 'a.mov', '-an', '-c', 'copy', 'silent.mp4']);
  for (const n of ['a.mov', 'a.mkv', 'a.avi', 'a.webm', 'a.mp4', 'a.wav', 'b.flac', 'silent.mp4']) v[n] = await upload(at(n));
});

it.each([['a.mov', 'mp4'], ['a.mkv', 'mp4'], ['a.avi', 'mp4'], ['a.webm', 'mp4'], ['a.mp4', 'mov'], ['a.mp4', 'webm'], ['a.mp4', 'avi'], ['a.mp4', 'mkv'], ['a.mp4', 'm4v']])('%s to %s', async (s, format) => {
  const { paths } = await make('video.convert', [v[s]], { format, control: 'medium' });
  plays(paths[0]);
  const i = info(paths[0]);
  expect(i.dur).toBeCloseTo(3, 0);
  expect([i.v.width, i.v.height, !!i.a]).toEqual([640, 360, true]);
});
it('copies streams, trims, crops, rotates, resizes, changes rate and bitrate, mutes', async () => {
  plays((await make('video.convert', [v['a.mkv']], { format: 'mp4', control: 'copy' })).paths[0]);
  const i = info((await make('video.convert', [v['a.mp4']], { format: 'mp4', start: '0:01', end: '2.5', crop: { x: 0.25, y: 0, w: 0.5, h: 1 }, rotate: '90', fps: '15', mute: true })).paths[0]);
  expect(i.dur).toBeCloseTo(1.5, 0);
  expect([i.v.width, i.v.height, i.a, i.v.r_frame_rate]).toEqual([360, 320, undefined, '15/1']);
  const s = info((await make('video.convert', [v['a.mp4']], { format: 'mp4', preset: 'custom', width: 320, control: 'bitrate', vbitrate: 200 })).paths[0]);
  expect([s.v.width, s.v.height]).toEqual([320, 180]);
  expect(info((await make('video.convert', [v['a.mp4']], { format: 'mp4', preset: '1080' })).paths[0]).v.height).toBe(360); // never enlarges
  expect((await tool('video.convert', [v['a.mp4']], { control: 'copy', rotate: '90' }))[0].error).toMatch(/Copy streams cannot/);
  expect((await tool('video.convert', [v['a.mp4']], { start: '9' }))[0].error).toMatch(/past the end/);
});
it('makes GIFs, stills and audio', async () => {
  const gif = (await make('video.gif', [v['a.mp4']], { width: 200, fps: 8, end: '2' })).paths[0];
  const m = await sharp(gif, { animated: true }).metadata();
  expect([m.format, m.width, m.pages! >= 14]).toEqual(['gif', 200, true]);
  expect((await make('video.thumbs', [v['a.mp4']], { count: 3 })).paths.length).toBe(3);
  const a = info((await make('video.audio', [v['a.mp4']], { format: 'mp3', bitrate: '128' })).paths[0]);
  expect([a.a.codec_name, a.v]).toEqual(['mp3', undefined]);
  expect((await tool('video.audio', [v['silent.mp4']]))[0].error).toMatch(/no sound/);
});
it('compresses to a target size', async () => {
  sh('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=8', '-vf', 'noise=alls=40:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '15', '-pix_fmt', 'yuv420p', 'big.mp4']);
  const f = await upload(at('big.mp4'));
  const { paths, job } = await make('video.compress', [f], { level: 'target', mb: 2, preset: '480' });
  plays(paths[0]);
  expect(job.result.after).toBeLessThan(2.05e6);
});
it.each(['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'opus', 'aiff', 'wma'])('audio to %s and back', async (format) => {
  const { paths } = await make('audio.convert', [v['a.wav']], { format });
  plays(paths[0]);
  expect(info(paths[0]).dur).toBeCloseTo(2, 0);
  const again = await upload(paths[0], `x.${format}`);
  expect(again.kind).toBe('audio');
  plays((await make('audio.convert', [again], { format: 'wav' })).paths[0]);
});
it('trims, changes volume and rate, merges, compresses audio', async () => {
  const p = (await make('audio.convert', [v['a.wav']], { format: 'wav', start: '0.5', end: '1.5', volume: 50, rate: '22050', channels: '2' })).paths[0];
  const i = info(p);
  expect([i.a.sample_rate, i.a.channels]).toEqual(['22050', 2]);
  expect(i.dur).toBeCloseTo(1, 1);
  const n = info((await make('audio.convert', [v['a.wav']], { format: 'wav', normalise: true })).paths[0]);
  expect(n.a.sample_rate).toBe('44100');
  expect(info((await make('audio.merge', [v['a.wav'], v['b.flac']], { format: 'mp3' })).paths[0]).dur).toBeCloseTo(4, 0);
  expect((await make('audio.compress', [v['b.flac']], { format: 'opus', bitrate: '32' })).job.result.after).toBeLessThan(v['b.flac'].size);
});
it('explains a damaged recording', async () => {
  fs.writeFileSync(at('cut.mp4'), fs.readFileSync(at('a.mp4')).subarray(0, 20_000));
  expect((await tool('video.convert', [await upload(at('cut.mp4'))]))[0].error).toMatch(/damaged|incomplete/);
});
