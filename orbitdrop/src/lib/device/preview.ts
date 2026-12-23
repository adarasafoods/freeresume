'use client';
/** Thumbnails are drawn on the device where the browser can read the file, so most pictures never leave it just to be shown. */
import { blobOf, putView, viewOf, type FileRow } from './db';

const THUMB = 480;
let room = 2;
const line: (() => void)[] = [];
async function turn<T>(fn: () => Promise<T>) {
  if (room > 0) room--; else await new Promise<void>((r) => line.push(r));
  try { return await fn(); } finally { const n = line.shift(); if (n) n(); else room++; }
}
const canvasBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', q));
async function draw(src: CanvasImageSource, w: number, h: number, max: number, q: number) {
  if (!w || !h) return null;
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  const b = await canvasBlob(c, q);
  c.width = c.height = 0;
  return b;
}
async function picture(b: Blob, mime: string, max: number, q: number) {
  const url = URL.createObjectURL(b.slice(0, b.size, mime)), i = new Image();
  try {
    i.src = url;
    await i.decode();
    return await draw(i, i.naturalWidth || 480, i.naturalHeight || 480, max, q);
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
async function pdfPage(b: Blob) {
  const { openPdf } = await import('@/components/pdf/core'), url = URL.createObjectURL(b);
  try {
    const d = await openPdf(url), p = await d.getPage(1), v0 = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: THUMB / Math.max(v0.width, v0.height) }), c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    await p.render({ canvas: c, viewport: vp }).promise;
    const out = await canvasBlob(c, 0.8);
    void d.loadingTask.destroy();
    return out;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
async function videoFrame(b: Blob, mime: string) {
  const url = URL.createObjectURL(b.slice(0, b.size, mime)), v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  const on = (n: string) => new Promise<void>((res, rej) => { const t = setTimeout(rej, 6000); v.addEventListener(n, () => { clearTimeout(t); res(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); rej(); }, { once: true }); });
  try {
    const ready = on('loadeddata');
    v.src = url; v.load();
    await ready;
    const there = on('seeked');
    v.currentTime = Math.min(3, (Number.isFinite(v.duration) ? v.duration : 1) / 4);
    await there;
    return await draw(v, v.videoWidth, v.videoHeight, THUMB, 0.76);
  } catch { return null; } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
const busy = new Map<string, Promise<Blob | null>>();
/** Returns null when this browser cannot read the file. */
export function local(f: FileRow, kind: 'thumb' | 'view'): Promise<Blob | null> {
  const key = `${f.id}:${kind}`;
  if (!busy.has(key)) busy.set(key, turn(async () => {
    const b = await blobOf(f.id);
    let out: Blob | null = null;
    if (b && f.kind === 'image') out = await picture(b, f.mime, kind === 'thumb' ? THUMB : 2400, kind === 'thumb' ? 0.76 : 0.88);
    else if (b && kind === 'thumb' && f.kind === 'pdf') out = await pdfPage(b);
    else if (b && kind === 'thumb' && f.kind === 'video') out = await videoFrame(b, f.mime);
    else if (kind === 'thumb' && f.kind === 'document') { const v = await viewOf(f.id, 'view'); if (v) out = await pdfPage(v); }
    if (out) await putView(f.id, kind, out);
    return out;
  }).finally(() => setTimeout(() => busy.delete(key), 500)));
  return busy.get(key)!;
}
