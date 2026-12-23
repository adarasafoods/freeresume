import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from './config';
import { all, get, run, type FileRow } from './db';
import { cipherRange, Decryptor, Encryptor, id, open, seal } from './crypto';
import { detect } from './detect';

export interface Driver {
  put(key: string, body: Readable): Promise<void>;
  get(key: string, start: number, end: number): Promise<Readable>;
  del(key: string): Promise<void>;
}

class LocalDriver implements Driver {
  private at(key: string) {
    if (!/^[a-f0-9]{24}$/.test(key)) throw new Error('Bad blob key');
    return path.join(config.blobDir, key.slice(0, 2), key);
  }
  async put(key: string, body: Readable) {
    const p = this.at(key);
    await fs.promises.mkdir(path.dirname(p), { recursive: true, mode: 0o700 });
    try {
      await pipeline(body, fs.createWriteStream(p + '.part', { mode: 0o600 }));
      await fs.promises.rename(p + '.part', p);
    } catch (e) {
      await fs.promises.rm(p + '.part', { force: true });
      throw e;
    }
  }
  async get(key: string, start: number, end: number) {
    return fs.createReadStream(this.at(key), { start, end });
  }
  async del(key: string) {
    await fs.promises.rm(this.at(key), { force: true });
  }
}

class S3Driver implements Driver {
  private client: Promise<import('@aws-sdk/client-s3').S3Client>;
  constructor(private o: NonNullable<typeof config.s3>) {
    this.client = import('@aws-sdk/client-s3').then(
      ({ S3Client }) =>
        new S3Client({
          region: o.region,
          endpoint: o.endpoint,
          forcePathStyle: !!o.endpoint,
          credentials: { accessKeyId: o.accessKeyId, secretAccessKey: o.secretAccessKey },
        }),
    );
  }
  async put(key: string, body: Readable) {
    const { Upload } = await import('@aws-sdk/lib-storage');
    await new Upload({ client: await this.client, params: { Bucket: this.o.bucket, Key: key, Body: body } }).done();
  }
  async get(key: string, start: number, end: number) {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    const r = await (await this.client).send(new GetObjectCommand({ Bucket: this.o.bucket, Key: key, Range: `bytes=${start}-${end}` }));
    return r.Body as Readable;
  }
  async del(key: string) {
    const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.client).send(new DeleteObjectCommand({ Bucket: this.o.bucket, Key: key }));
  }
}

export const driver: Driver = config.s3 ? new S3Driver(config.s3) : new LocalDriver();

export type Blob = { blob_key: string; wrapped_key: Buffer; size: number };

export async function putBlob(source: Readable, limit = Infinity): Promise<Blob & { sha256: string; head: Buffer }> {
  const key = crypto.randomBytes(32);
  const blob_key = id();
  const hash = crypto.createHash('sha256');
  let size = 0;
  const heads: Buffer[] = [];
  const tap = new Transform({
    transform(c: Buffer, _e, cb) {
      if (size < 8192) heads.push(c.subarray(0, 8192));
      size += c.length;
      if (size > limit) return cb(new Error('File is larger than the allowed size.'));
      hash.update(c);
      cb(null, c);
    },
  });
  const enc = new Encryptor(key);
  const feeding = pipeline(source, tap, enc);
  try {
    await Promise.all([feeding, driver.put(blob_key, enc)]);
  } catch (e) {
    enc.destroy();
    await feeding.catch(() => {});
    await driver.del(blob_key).catch(() => {});
    throw e;
  }
  return { blob_key, wrapped_key: seal(key), size, sha256: hash.digest('hex'), head: Buffer.concat(heads) };
}

export async function readBlob(b: Blob, start = 0, end = b.size - 1): Promise<Readable> {
  const key = open(b.wrapped_key);
  const r = b.size === 0 ? { start: 0, end: 15 } : cipherRange(b.size, start, end);
  const src = await driver.get(b.blob_key, r.start, r.end);
  const dec = new Decryptor(key, b.size, start, end);
  src.on('error', (e) => dec.destroy(e));
  dec.on('close', () => src.destroy());
  return src.pipe(dec);
}
export async function blobBuffer(b: Blob) {
  const parts: Buffer[] = [];
  for await (const c of await readBlob(b)) parts.push(c as Buffer);
  return Buffer.concat(parts);
}

export const cleanName = (n: string) => {
  const s = n.normalize('NFC').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[/\\]/g, '_').trim();
  const t = s.replace(/^\.+$/, '') || 'file';
  if (t.length <= 200) return t;
  const e = path.extname(t).slice(0, 12);
  return t.slice(0, 200 - e.length) + e;
};

export async function createFile(
  source: Readable,
  o: { name: string; folderId?: string | null; origin?: string; jobId?: string; expires?: number | null; hidden?: boolean; scan?: string },
): Promise<FileRow> {
  const b = await putBlob(source, config.maxFileBytes);
  const name = cleanName(o.name);
  const t = await detect(name, b.head);
  const now = Date.now();
  const fid = id();
  run(
    `INSERT INTO files(id,folder_id,name,ext,mime,kind,size,sha256,blob_key,wrapped_key,origin,job_id,hidden,scan,created,updated,expires_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    fid, o.folderId ?? null, name, t.ext, t.mime, t.kind, b.size, b.sha256, b.blob_key, b.wrapped_key, o.origin ?? 'upload', o.jobId ?? null,
    o.hidden ? 1 : 0, o.scan ?? 'not_scanned', now, now, o.expires ?? null,
  );
  return getFile(fid)!;
}

export const getFile = (fid: string) => get<FileRow>('SELECT * FROM files WHERE id=?', fid);

/** Deletes the row (and with it the only copy of the key) before the ciphertext, so a crash can only leave unreadable bytes. */
export async function destroyFile(fid: string) {
  const f = getFile(fid);
  if (!f) return;
  const blobs = [f.blob_key, ...all<{ blob_key: string }>('SELECT blob_key FROM derivatives WHERE file_id=?', fid).map((d) => d.blob_key)];
  run('DELETE FROM files WHERE id=?', fid);
  for (const k of blobs) await driver.del(k).catch(() => {});
}

export async function putDerivative(fileId: string, kind: string, mime: string, src: Readable) {
  const b = await putBlob(src);
  const old = get<{ blob_key: string }>('SELECT blob_key FROM derivatives WHERE file_id=? AND kind=?', fileId, kind);
  run('INSERT OR REPLACE INTO derivatives(file_id,kind,mime,size,blob_key,wrapped_key) VALUES(?,?,?,?,?,?)', fileId, kind, mime, b.size, b.blob_key, b.wrapped_key);
  if (old) await driver.del(old.blob_key).catch(() => {});
}

export const storageUsed = () =>
  get<{ n: number }>('SELECT (SELECT COALESCE(SUM(size),0) FROM files) + (SELECT COALESCE(SUM(size),0) FROM derivatives) + (SELECT COALESCE(SUM(size),0) FROM upload_chunks) n')!.n;

export const publicFile = (f: FileRow) => ({
  id: f.id, folderId: f.folder_id, name: f.name, ext: f.ext, mime: f.mime, kind: f.kind, size: f.size, sha256: f.sha256, origin: f.origin,
  favourite: !!f.favourite, scan: f.scan, created: f.created, updated: f.updated, deletedAt: f.deleted_at, expiresAt: f.expires_at,
});
