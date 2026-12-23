'use client';
export type FileT = { id: string; folderId: string | null; name: string; ext: string; mime: string; kind: string; size: number; sha256: string; origin: string; favourite: boolean; scan: string; created: number; updated: number; deletedAt: number | null; expiresAt: number | null; mismatch?: boolean };
export type OutT = Pick<FileT, 'id' | 'name' | 'ext' | 'mime' | 'kind' | 'size' | 'expiresAt'>;
export type JobT = { id: string; batchId: string; tool: string; inputs: string[]; name: string; size: number; status: string; progress: number; message: string | null; error: string | null; eta: number | null; created: number; started: number | null; finished: number | null; outputs: OutT[]; result: any };
export type BatchT = { id: string; tool: string; label: string; options: Record<string, any>; privacy: boolean; created: number; jobs: JobT[] };

/** True in the build that keeps everything in this browser and has no server but the converter. */
export const DEVICE = process.env.NEXT_PUBLIC_DEVICE === '1';
const local = () => import('./device');

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}
export async function api<T = any>(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  if (DEVICE) return (await local()).device<T>(path, method, body);
  let r: Response;
  try {
    r = await fetch(`/api${path}`, { method, headers: { 'x-orbit': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('OrbitDrop cannot be reached. Check your connection.', 0);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && j.code === 'signin' && !/^\/(s|sign)\/|^\/login/.test(location.pathname)) location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    throw new ApiError(j.error ?? 'Something went wrong. Try again.', r.status, j.code);
  }
  return j;
}
/** Fetches a file, or a preview of one. `src` is an address that <img>, <video> and PDF.js can open. 202 means "ask again soon". */
export async function look(path: string): Promise<{ status: number; type: string; src: string; blob: () => Promise<Blob> }> {
  if (DEVICE) {
    const d = await local(), r = await d.raw(path);
    return { status: r.status, type: r.blob?.type ?? '', src: r.blob ? await d.link(path) : '', blob: async () => r.blob! };
  }
  const r = await fetch(`/api${path}`).catch(() => null);
  return { status: r?.status ?? 0, type: r?.headers.get('content-type') ?? '', src: `/api${path}`, blob: () => r!.blob() };
}
/** The address of a file's contents. */
export const source = async (id: string) => (DEVICE ? (await local()).link(`/files/${id}/content`) : `/api/files/${id}/content`);
export const over = (s: string) => s === 'completed' || s === 'failed' || s === 'cancelled';
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs a tool to the end and returns its first job. Used by the editors, which wait for one answer. */
export async function runTool(tool: string, fileIds: string[], options: object, o: { label?: string; onProgress?: (j: JobT) => void } = {}): Promise<JobT> {
  let b = await api<BatchT>('/jobs', 'POST', { tool, fileIds, options, label: o.label });
  while (!b.jobs.every((j) => over(j.status))) {
    await sleep(250);
    b = await api<BatchT>(`/jobs/${b.id}`);
    o.onProgress?.(b.jobs[0]);
  }
  if (b.jobs[0].status !== 'completed') throw new Error(b.jobs[0].error ?? 'Cancelled.');
  return b.jobs[0];
}
function go(url: string, name = '') {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}
export async function download(id: string, name?: string, ask = false) {
  const url = DEVICE ? await source(id) : (await api<{ url: string }>(`/files/${id}/link`)).url;
  if (DEVICE) name ??= (await api<FileT>(`/files/${id}`)).name;
  const pick = (window as any).showSaveFilePicker;
  if (ask && pick) {
    try {
      const h = await pick({ suggestedName: name });
      await (await fetch(url)).body!.pipeTo(await h.createWritable());
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  go(url, DEVICE ? name : '');
}
/** Hands a file made in the page to the browser's download list. */
export function saveBlob(b: Blob, name: string) {
  const u = URL.createObjectURL(b);
  go(u, name);
  setTimeout(() => URL.revokeObjectURL(u), 600_000);
}
export async function downloadZip(ids: string[]) {
  if (DEVICE) return saveBlob(await (await local()).zipFiles(ids), 'OrbitDrop files.zip');
  go((await api<{ url: string }>('/files/zip', 'POST', { ids })).url);
}
/** Opens the phone's share sheet with the real file. */
export async function shareSheet(...list: { id: string; name: string; mime: string }[]) {
  const files = await Promise.all(list.map(async (f) => new File([await (await look(`/files/${f.id}/content`)).blob()], f.name, { type: f.mime })));
  if (!navigator.canShare?.({ files })) throw new Error(`This browser cannot share ${files.length > 1 ? 'these files' : 'this type of file'}. Download ${files.length > 1 ? 'them' : 'it'} instead.`);
  await navigator.share({ files }).catch((e) => {
    if (e.name !== 'AbortError') throw e;
  });
}
export const canShareFiles = () => typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [new File(['x'], 'x.png', { type: 'image/png' })] });
let locale = 'en-AU';
export const setLocale = (l: string) => (locale = l);
export const date = (t: number, time = true) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}) }).format(t);
export function until(t: number) {
  const m = Math.round((t - Date.now()) / 60_000);
  return m <= 0 ? 'now' : m < 60 ? `in ${m} min` : m < 2880 ? `in ${Math.round(m / 60)} h` : `in ${Math.round(m / 1440)} days`;
}
export const secs = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);
