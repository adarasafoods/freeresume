'use client';
import { create } from 'zustand';
import { api, ApiError, DEVICE, sleep, type FileT } from './api';

export type Up = { key: string; name: string; size: number; sent: number; status: 'waiting' | 'uploading' | 'paused' | 'finishing' | 'done' | 'failed' | 'cancelled'; error?: string; speed: number; file?: FileT; group: string };
type Opt = { group: string; folderId?: string | null; temporary?: boolean; onDone?: (f: FileT, at: number) => void };
type Item = { src: File; rel: string; o: Opt; at: number; ctl?: AbortController; id?: string; parts?: Map<number, number>; preview?: string };

const items = new Map<string, Item>();
let parallel = 3;
export const setParallel = (n: number) => (parallel = n);
export const useUploads = create<{ list: Up[] }>(() => ({ list: [] }));
const set = (key: string, p: Partial<Up>) => useUploads.setState((s) => ({ list: s.list.map((u) => (u.key === key ? { ...u, ...p } : u)) }));
const stat = (key: string) => useUploads.getState().list.find((u) => u.key === key)?.status;
/** Remembers half-finished uploads, so choosing the same file again after a reload continues where it stopped. */
const memo = (f: File, rel: string) => `orbit-up:${rel || f.name}:${f.size}:${f.lastModified}`;

function put(url: string, body: Blob, signal: AbortSignal, onSent: (n: number) => void) {
  return new Promise<void>((res, rej) => {
    const x = new XMLHttpRequest(); // fetch cannot report upload progress
    x.open('PUT', url);
    x.setRequestHeader('x-orbit', '1');
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.timeout = 300_000;
    x.upload.onprogress = (e) => onSent(e.loaded);
    x.onload = () => (x.status < 300 ? res() : rej(new ApiError((() => { try { return JSON.parse(x.responseText).error; } catch { return 'Upload failed.'; } })(), x.status)));
    x.onerror = x.ontimeout = () => rej(new ApiError('The connection dropped.', 0));
    x.onabort = () => rej(new DOMException('', 'AbortError'));
    signal.addEventListener('abort', () => x.abort());
    x.send(body);
  });
}

/** With storage on the device there is nothing to send: the browser copies the file into its own store. */
async function keep(key: string) {
  const it = items.get(key)!;
  set(key, { status: 'finishing', error: undefined });
  try {
    const f = await (await import('./device')).addFile(it.src, { name: it.src.name || 'Pasted file', rel: it.rel, folderId: it.o.folderId, temporary: !!it.o.temporary });
    set(key, { status: 'done', sent: it.src.size, file: f });
    it.o.onDone?.(f, it.at);
    items.delete(key);
  } catch (e) {
    set(key, { status: 'failed', error: (e as Error).message });
  } finally {
    pump();
  }
}
async function run(key: string) {
  if (DEVICE) return keep(key);
  const it = items.get(key)!;
  const ctl = (it.ctl = new AbortController());
  const m = memo(it.src, it.rel);
  set(key, { status: 'uploading', error: undefined });
  try {
    let meta: { id: string; chunkSize: number; chunks: number; received?: number[] } | undefined;
    const old = it.id ?? localStorage.getItem(m);
    if (old) meta = await api(`/uploads/${old}`).catch((e) => { if (e.status === 404) return undefined; throw e; });
    meta ??= await api('/uploads', 'POST', { name: it.src.name || 'Pasted file', size: it.src.size, folderId: it.o.folderId, relPath: it.rel, temporary: !!it.o.temporary });
    it.id = meta!.id;
    try { localStorage.setItem(m, it.id); } catch { /* private browsing */ }
    const { chunkSize, chunks } = meta!;
    const size = (n: number) => Math.min(chunkSize, it.src.size - n * chunkSize);
    const done = new Set(meta!.received ?? []);
    const live = (it.parts = new Map<number, number>());
    let t0 = performance.now(), b0 = [...done].reduce((a, n) => a + size(n), 0);
    const tick = () => {
      const sent = [...done].reduce((a, n) => a + size(n), 0) + [...live.values()].reduce((a, b) => a + b, 0);
      const dt = (performance.now() - t0) / 1000;
      set(key, { sent: Math.min(sent, it.src.size), ...(dt > 1 ? { speed: Math.max(0, (sent - b0) / dt) } : {}) });
      if (dt > 4) [t0, b0] = [performance.now(), sent];
    };
    const todo = Array.from({ length: chunks }, (_, i) => i).filter((i) => !done.has(i));
    const lane = async () => {
      for (let n = todo.shift(); n !== undefined; n = todo.shift()) {
        for (let tries = 0; ; tries++) {
          try {
            await put(`/api/uploads/${it.id}/${n}`, it.src.slice(n * chunkSize, n * chunkSize + size(n)), ctl.signal, (b) => (live.set(n!, Math.min(b, size(n!))), tick()));
            break;
          } catch (e) {
            live.delete(n);
            if (ctl.signal.aborted || tries >= 4 || (e as ApiError).status === 404) throw e;
            await sleep(600 * 2 ** tries);
          }
        }
        live.delete(n);
        done.add(n);
        tick();
      }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, todo.length) }, lane));
    set(key, { status: 'finishing', sent: it.src.size });
    const f = await api<FileT>(`/uploads/${it.id}/complete`, 'POST');
    localStorage.removeItem(m);
    set(key, { status: 'done', file: f });
    it.o.onDone?.(f, it.at);
    items.delete(key);
  } catch (e) {
    const s = stat(key);
    if (s === 'paused' || s === 'cancelled') return;
    ctl.abort();
    set(key, { status: 'failed', error: (e as Error).message });
  } finally {
    pump();
  }
}
function pump() {
  const { list } = useUploads.getState();
  let room = 2 - list.filter((u) => u.status === 'uploading' || u.status === 'finishing').length;
  for (const u of list) if (room > 0 && u.status === 'waiting') { room--; void run(u.key); }
}
export function addUploads(files: { file: File; rel?: string }[], o: Opt) {
  const now = Date.now();
  const ups = files.filter((f) => !/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(f.file.name)).map(({ file, rel }, i) => {
    const key = `${now}-${i}-${Math.random().toString(36).slice(2, 7)}`;
    items.set(key, { src: file, rel: rel ?? '', o, at: now + i });
    return { key, name: file.name || 'Pasted file', size: file.size, sent: 0, status: 'waiting' as const, speed: 0, group: o.group };
  });
  useUploads.setState((s) => ({ list: [...s.list, ...ups] }));
  pump();
}
export const pause = (k: string) => { set(k, { status: 'paused', speed: 0 }); items.get(k)?.ctl?.abort(); pump(); };
export const resume = (k: string) => { set(k, { status: 'waiting', error: undefined }); pump(); };
export const cancel = (k: string) => {
  const it = items.get(k);
  set(k, { status: 'cancelled' });
  it?.ctl?.abort();
  if (it?.id) { localStorage.removeItem(memo(it.src, it.rel)); void api(`/uploads/${it.id}`, 'DELETE').catch(() => {}); }
  items.delete(k);
  dismiss(k);
  pump();
};
export const dismiss = (k: string) => useUploads.setState((s) => ({ list: s.list.filter((u) => u.key !== k) }));
export const clearDone = (group: string) => useUploads.setState((s) => ({ list: s.list.filter((u) => u.group !== group || !['done', 'cancelled'].includes(u.status)) }));

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (useUploads.getState().list.some((u) => u.status === 'uploading' || u.status === 'finishing')) e.preventDefault(); });

/** Reads a drop, walking into folders where the browser allows it. */
export async function readDrop(dt: DataTransfer): Promise<{ file: File; rel?: string }[]> {
  const entries = [...dt.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.() ?? i.getAsFile());
  const out: { file: File; rel?: string }[] = [];
  const walk = async (e: any, base: string): Promise<void> => {
    if (e.isFile) out.push({ file: await new Promise<File>((r, j) => e.file(r, j)), rel: base ? `${base}${e.name}` : undefined });
    else {
      const rd = e.createReader();
      for (;;) {
        const part: any[] = await new Promise((r, j) => rd.readEntries(r, j));
        if (!part.length) break;
        for (const x of part) await walk(x, `${base}${e.name}/`);
      }
    }
  };
  for (const e of entries) if (e) e instanceof File ? out.push({ file: e }) : await walk(e, '');
  return out;
}
