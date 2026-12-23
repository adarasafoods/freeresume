import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform, type TransformCallback } from 'node:stream';
import { config } from './config';

/**
 * Encryption at rest. Every blob has its own random 256-bit key, stored wrapped by the master key.
 * Blobs are a sequence of AES-256-GCM frames: 64 KiB of ciphertext + 16 byte tag. The nonce is the
 * frame index plus a "last frame" flag, so reordering, truncation and extension are all detected,
 * and a byte range can be decrypted without reading the whole file.
 */
export const FRAME = 64 * 1024;
const TAG = 16;

function loadMaster(): Buffer {
  if (config.masterKey) {
    const k = Buffer.from(config.masterKey, 'base64');
    if (k.length !== 32) throw new Error('ORBIT_MASTER_KEY must be 32 random bytes, base64 encoded (openssl rand -base64 32).');
    return k;
  }
  const file = path.join(config.dataDir, 'master.key');
  try {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  return Buffer.from(fs.readFileSync(file, 'utf8'), 'base64');
}
const master = loadMaster();
const derive = (label: string) => Buffer.from(crypto.hkdfSync('sha256', master, 'orbitdrop', label, 32));
const wrapKey = derive('wrap');
const signKey = derive('signed-url');

export function seal(data: Buffer | string): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', wrapKey, iv);
  return Buffer.concat([iv, c.update(data as Buffer), c.final(), c.getAuthTag()]);
}
export function open(data: Buffer): Buffer {
  const d = crypto.createDecipheriv('aes-256-gcm', wrapKey, data.subarray(0, 12));
  d.setAuthTag(data.subarray(-16));
  return Buffer.concat([d.update(data.subarray(12, -16)), d.final()]);
}

export const token = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
export const id = () => crypto.randomBytes(12).toString('hex');
export const sha256 = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');
export const hmac = (s: string) => crypto.createHmac('sha256', signKey).update(s).digest('base64url');
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt);
  return `s1$${salt.toString('base64')}$${h.toString('base64')}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  return safeEqual((await scrypt(pw, Buffer.from(salt, 'base64'))).toString('base64'), hash);
}
const scrypt = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((res, rej) =>
    crypto.scrypt(pw.normalize('NFKC'), salt, 32, { N: 1 << 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k))),
  );

const nonce = (index: number, last: boolean) => {
  const n = Buffer.alloc(12);
  n.writeBigUInt64BE(BigInt(index), 0);
  n[11] = last ? 1 : 0;
  return n;
};

export const cipherSize = (plain: number) => plain + Math.max(1, Math.ceil(plain / FRAME)) * TAG;

export class Encryptor extends Transform {
  private parts: Buffer[] = [];
  private held = 0;
  private index = 0;
  constructor(private key: Buffer) {
    super();
  }
  private frame(data: Buffer, last: boolean) {
    const c = crypto.createCipheriv('aes-256-gcm', this.key, nonce(this.index++, last));
    this.push(Buffer.concat([c.update(data), c.final(), c.getAuthTag()]));
  }
  _transform(chunk: Buffer, _e: BufferEncoding, cb: TransformCallback) {
    this.parts.push(chunk);
    this.held += chunk.length;
    // Keep one full frame back: only _flush knows which frame is the last.
    if (this.held > FRAME) {
      const all = Buffer.concat(this.parts);
      let at = 0;
      while (all.length - at > FRAME) {
        this.frame(all.subarray(at, at + FRAME), false);
        at += FRAME;
      }
      this.parts = [all.subarray(at)];
      this.held = all.length - at;
    }
    cb();
  }
  _flush(cb: TransformCallback) {
    this.frame(Buffer.concat(this.parts), true);
    cb();
  }
}

/** Byte range of the ciphertext that covers plaintext [start, end] (inclusive). */
export function cipherRange(size: number, start: number, end: number) {
  const first = Math.floor(start / FRAME);
  const last = Math.floor(end / FRAME);
  return { first, start: first * (FRAME + TAG), end: Math.min((last + 1) * (FRAME + TAG), cipherSize(size)) - 1 };
}

export class Decryptor extends Transform {
  private buf: Buffer = Buffer.alloc(0);
  private index: number;
  private skip: number;
  private left: number;
  private frames: number;
  constructor(private key: Buffer, size: number, start = 0, end = size - 1) {
    super();
    this.index = Math.floor(start / FRAME);
    this.skip = start - this.index * FRAME;
    this.left = Math.max(0, end - start + 1);
    this.frames = Math.max(1, Math.ceil(size / FRAME));
  }
  private frame(data: Buffer) {
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, nonce(this.index, this.index === this.frames - 1));
    d.setAuthTag(data.subarray(-TAG));
    let out = Buffer.concat([d.update(data.subarray(0, -TAG)), d.final()]);
    this.index++;
    if (this.skip) {
      out = out.subarray(this.skip);
      this.skip = 0;
    }
    if (out.length > this.left) out = out.subarray(0, this.left);
    this.left -= out.length;
    if (out.length) this.push(out);
  }
  _transform(chunk: Buffer, _e: BufferEncoding, cb: TransformCallback) {
    try {
      this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
      let at = 0;
      while (this.buf.length - at >= FRAME + TAG) {
        this.frame(this.buf.subarray(at, at + FRAME + TAG));
        at += FRAME + TAG;
      }
      this.buf = this.buf.subarray(at);
      cb();
    } catch {
      cb(new Error('Stored file failed its integrity check.'));
    }
  }
  _flush(cb: TransformCallback) {
    try {
      if (this.buf.length) this.frame(this.buf);
      if (this.left > 0) throw new Error('short');
      cb();
    } catch {
      cb(new Error('Stored file failed its integrity check.'));
    }
  }
}
