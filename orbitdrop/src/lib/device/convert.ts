'use client';
import { SLICE, type AskMeta, type Caps, type TellMeta, type Told } from '@/shared/wire';
import { ApiError } from '../api';
import { kv, setKv } from './db';

/** The connection ended without an answer: the phone slept, or the network changed. Worth another try. */
export class Dropped extends Error {}
export class Stopped extends Error {}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function unlock(code: string) {
  let r: Response;
  try {
    r = await fetch('/convert', { headers: { 'x-orbit-code': code }, cache: 'no-store' });
  } catch {
    throw new ApiError('The converter cannot be reached. Check your connection.', 0);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error ?? 'The converter did not answer. Try again in a moment.', r.status);
  await setKv('caps', { ...(j as Caps), at: Date.now() });
  await setKv('code', code);
  return j as Caps;
}

/** Sends one job to the converter and collects what comes back. Nothing is kept there. */
export async function convert(meta: AskMeta, blobs: Blob[], signal: AbortSignal, on: (t: Told) => void): Promise<{ meta: TellMeta; files: Blob[] }> {
  const code = await kv('code');
  if (!code) throw new ApiError('Enter your access code first.', 401);
  if (!navigator.onLine) throw new Dropped('offline');
  const parts = [new Blob([JSON.stringify(meta)]), ...blobs], total = parts.reduce((n, b) => n + b.size, 0);
  const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/convert`);
  ws.binaryType = 'arraybuffer';
  return new Promise((res, rej) => {
    let settled = false, sizes: number[] | null = null, i = 0, need = 0, bufs: BlobPart[] = [], held = 0, loose = 0, heard = Date.now();
    const got: Blob[] = [];
    const end = (fn: () => void) => { if (settled) return; settled = true; clearInterval(watch); signal.removeEventListener('abort', stop); ws.close(); fn(); };
    const stop = () => end(() => rej(new Stopped()));
    // The converter speaks at least every ten seconds. Silence means that the connection is dead.
    const watch = setInterval(() => { if (Date.now() - heard > 45_000) end(() => rej(new Dropped('silent'))); }, 5000);
    signal.addEventListener('abort', stop);
    if (signal.aborted) return stop();
    const fold = () => { if (loose > 1) bufs = [new Blob(bufs)]; loose = held = 0; };
    const close = () => {
      while (sizes && i < sizes.length && !need) {
        got.push(new Blob(bufs));
        bufs = []; loose = held = 0;
        need = sizes[++i] ?? 0;
      }
      if (sizes && i >= sizes.length) end(() => void got[0].text().then((t) => res({ meta: JSON.parse(t), files: got.slice(1) }), rej));
    };
    ws.onmessage = (e) => {
      heard = Date.now();
      if (typeof e.data === 'string') {
        const t = JSON.parse(e.data) as Told;
        if (t.denied) void setKv('code', null);
        if (t.error) return end(() => rej(new ApiError(t.error!, t.denied ? 401 : 400)));
        if (t.bytes) { sizes = t.bytes; need = sizes[0]; close(); } else on(t);
        return;
      }
      bufs.push(e.data); loose++;
      need -= e.data.byteLength; held += e.data.byteLength;
      if (held > 16 * 1048576) fold(); // handing it to the browser frees the page's memory
      close();
    };
    ws.onerror = ws.onclose = () => end(() => rej(new Dropped('closed')));
    ws.onopen = async () => {
      try {
        ws.send(JSON.stringify({ code, bytes: parts.map((p) => p.size) }));
        let sent = 0, told = 0;
        for (const p of parts) for (let at = 0; at < p.size; at += SLICE) {
          const b = await p.slice(at, at + SLICE).arrayBuffer();
          while (ws.bufferedAmount > 8 * SLICE && !settled) { heard = Date.now(); await pause(15); }
          if (settled) return;
          ws.send(b);
          heard = Date.now();
          sent += b.byteLength;
          if (total > 4e6 && Date.now() - told > 300) { told = Date.now(); on({ message: `sending, ${Math.floor((Math.max(0, sent - ws.bufferedAmount) / total) * 100)}%` }); }
        }
      } catch { end(() => rej(new ApiError('A file could not be read from this device.', 400))); }
    };
  });
}
