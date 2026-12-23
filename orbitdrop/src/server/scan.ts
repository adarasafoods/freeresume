import net from 'node:net';
import type { Readable } from 'node:stream';
import { config } from './config';

export type Scan = 'clean' | 'infected' | 'not_scanned';
export const scanReady = () => !!config.clamdHost;

/** ClamAV INSTREAM. If a scanner is configured but unreachable, this throws: files are never waved through. */
export function scan(src: Readable): Promise<{ status: Scan; name?: string }> {
  if (!config.clamdHost) {
    src.destroy();
    return Promise.resolve({ status: 'not_scanned' });
  }
  return new Promise((resolve, reject) => {
    const s = net.connect(config.clamdPort, config.clamdHost);
    let reply = '';
    const fail = () => {
      src.destroy();
      s.destroy();
      reject(new Error('The malware scanner is not answering, so this file was not accepted. Try again shortly.'));
    };
    s.setTimeout(300_000, fail);
    s.on('error', () => (reply ? undefined : fail()));
    s.on('data', (d) => (reply += d));
    s.on('close', () => {
      src.destroy();
      const m = reply.match(/stream: (.+?) FOUND/);
      if (m) resolve({ status: 'infected', name: m[1] });
      else if (/stream: OK/.test(reply)) resolve({ status: 'clean' });
      else if (/size limit exceeded/i.test(reply)) resolve({ status: 'not_scanned' });
      else fail();
    });
    s.on('connect', async () => {
      try {
        s.write('zINSTREAM\0');
        for await (const c of src) {
          const len = Buffer.alloc(4);
          len.writeUInt32BE((c as Buffer).length);
          s.write(len);
          if (!s.write(c as Buffer)) await new Promise<void>((r) => { s.once('drain', r); s.once('close', () => r()); });
          if (s.destroyed) return;
        }
        s.write(Buffer.alloc(4));
      } catch {
        fail();
      }
    });
  });
}
