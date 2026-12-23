'use client';
/** Everything OrbitDrop keeps lives in this browser's IndexedDB. File contents are separate from their details, so lists stay quick. */
import type { FileT } from '../api';
import type { Settings } from '@/shared/settings';
import type { Caps } from '@/shared/wire';

export type FileRow = FileT & { hidden?: boolean };
export type Folder = { id: string; parentId: string | null; name: string; created: number };
export type Batch = { id: string; tool: string; label: string; options: Record<string, any>; internal: boolean; privacy: boolean; created: number };
export type Job = {
  id: string; batchId: string; tool: string; inputs: string[]; name: string; size: number; options: Record<string, any> | null; status: string; priority: number; progress: number; message: string | null; error: string | null;
  outputs: string[]; result: any; tries: number; created: number; started: number | null; finished: number | null;
};
export type Cert = { id: string; name: string; subject: string; issuer: string; notAfter: number; selfSigned: boolean; created: number; p12: string; pass: string };
export type Note = { id: number; kind: string; title: string; body: string; link: string; at: number; read: number };
export type Preset = { id: string; tool: string; name: string; options: Record<string, any>; created: number };
export type Signature = { id: string; kind: string; name: string; png: string; created: number };
type Rows = { files: FileRow; folders: Folder; batches: Batch; jobs: Job; presets: Preset; signatures: Signature; certs: Cert; notes: Note };
export type Kv = { settings: Partial<Settings>; me: { name: string; company: string; email: string }; code: string; caps: Caps & { at: number }; backup: number };
export type Store = keyof Rows;
const STORES: Store[] = ['files', 'folders', 'batches', 'jobs', 'presets', 'signatures', 'certs', 'notes'];

export const over = (s: string) => s === 'completed' || s === 'failed' || s === 'cancelled';
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

let opening: Promise<IDBDatabase> | undefined;
export const db = () =>
  (opening ??= new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open('orbitdrop', 1);
    r.onupgradeneeded = () => {
      for (const s of STORES) r.result.createObjectStore(s, { keyPath: 'id' });
      r.result.createObjectStore('blobs'); // file id -> contents
      r.result.createObjectStore('views'); // "file id:thumb" or "file id:view" -> picture or PDF
      r.result.createObjectStore('kv');
    };
    r.onsuccess = () => {
      r.result.onclose = () => (opening = undefined); // iOS closes it when the app has slept for long
      r.result.onversionchange = () => r.result.close();
      res(r.result);
    };
    r.onerror = () => { opening = undefined; rej(new Error('This browser does not let OrbitDrop keep files. Turn off private browsing and try again.')); };
  }));

type Any = Store | 'blobs' | 'views' | 'kv';
/** Runs `fn` in one transaction and resolves once it is safely written. */
export async function tx<T = void>(stores: Any[], mode: IDBTransactionMode, fn: (get: (s: Any) => IDBObjectStore) => IDBRequest<T> | void, again = true): Promise<T> {
  let t: IDBTransaction;
  try {
    t = (await db()).transaction(stores, mode);
  } catch (e) {
    if (!again) throw e;
    opening = undefined;
    return tx(stores, mode, fn, false);
  }
  return new Promise((res, rej) => {
    const r = fn((s) => t.objectStore(s));
    const bad = () => rej(t.error?.name === 'QuotaExceededError' || (r as IDBRequest)?.error?.name === 'QuotaExceededError' ? new Error('This device has no room left for OrbitDrop. Delete some files and empty the trash.') : (t.error ?? new Error('The file could not be saved on this device.')));
    t.oncomplete = () => res((r as IDBRequest<T>)?.result);
    t.onabort = bad;
    t.onerror = bad;
  });
}
export const all = <S extends Store>(s: S) => tx<Rows[S][]>([s], 'readonly', (g) => g(s).getAll());
export const get = <S extends Store>(s: S, id: string) => tx<Rows[S] | undefined>([s], 'readonly', (g) => g(s).get(id));
export const put = <S extends Store>(s: S, ...rows: Rows[S][]) => tx([s], 'readwrite', (g) => void rows.forEach((r) => g(s).put(r)));
export const del = (s: Store, ...ids: (string | number)[]) => tx([s], 'readwrite', (g) => void ids.forEach((i) => g(s).delete(i)));
/** Reads and writes one row without letting another tab in between. */
export async function patch<S extends Store>(s: S, id: string, fn: (r: Rows[S]) => Partial<Rows[S]> | void) {
  let next: Rows[S] | undefined;
  await tx([s], 'readwrite', (g) => {
    const r = g(s).get(id);
    r.onsuccess = () => {
      const p = r.result && fn(r.result);
      if (p) g(s).put((next = { ...r.result, ...p }));
    };
  });
  return next;
}
export const kv = <K extends keyof Kv>(k: K) => tx<Kv[K] | undefined>(['kv'], 'readonly', (g) => g('kv').get(k));
export const setKv = <K extends keyof Kv>(k: K, v: Kv[K] | null) => tx(['kv'], 'readwrite', (g) => void (v === null ? g('kv').delete(k) : g('kv').put(v, k)));
export const blobOf = (id: string) => tx<Blob | undefined>(['blobs'], 'readonly', (g) => g('blobs').get(id));
export const viewOf = (id: string, kind: string) => tx<Blob | undefined>(['views'], 'readonly', (g) => g('views').get(`${id}:${kind}`));
export const putView = (id: string, kind: string, b: Blob) => tx(['views'], 'readwrite', (g) => void g('views').put(b, `${id}:${kind}`));
