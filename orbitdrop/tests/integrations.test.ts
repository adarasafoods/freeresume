import fs from 'node:fs';
import net from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { at, boot, json, upload } from './helpers';

/** Services OrbitDrop can use but does not ship: exercised here against small stand-ins speaking the real protocols. */
const mails: string[] = [];
let verdict = 'stream: OK';
let scanned = 0;
const clamd = net.createServer((s) => {
  let b = Buffer.alloc(0);
  s.on('error', () => {});
  s.on('data', (d) => {
    b = Buffer.concat([b, d as Buffer]);
    if (b.subarray(-4).equals(Buffer.alloc(4))) {
      expect(b.subarray(0, 10).toString()).toBe('zINSTREAM\0');
      scanned = b.length;
      s.end(`${verdict}\0`);
    }
  });
});
const smtp = net.createServer((s) => {
  let data = false, m = '';
  s.on('error', () => {});
  s.write('220 test\r\n');
  s.on('data', (d) => {
    if (data) {
      m += d;
      if (m.endsWith('\r\n.\r\n')) {
        mails.push(m);
        [data, m] = [false, ''];
        s.write('250 ok\r\n');
      }
      return;
    }
    for (const l of d.toString().split('\r\n').filter(Boolean)) {
      if (/^DATA/i.test(l)) data = true;
      s.write(/^DATA/i.test(l) ? '354 go\r\n' : /^QUIT/i.test(l) ? '221 bye\r\n' : '250 ok\r\n');
    }
  });
});
const listen = (s: net.Server) => new Promise<number>((r) => s.listen(0, '127.0.0.1', () => r((s.address() as net.AddressInfo).port)));
boot();
let config: typeof import('../src/server/config').config;
beforeAll(async () => {
  config = (await import('../src/server/config')).config;
  const [c, m] = [await listen(clamd), await listen(smtp)];
  Object.assign(config, { clamdHost: '127.0.0.1', clamdPort: c, smtp: { url: `smtp://127.0.0.1:${m}?ignoreTLS=true`, from: 'Orbit <o@example.com>' } });
});
afterAll(() => (clamd.close(), smtp.close(), vi.restoreAllMocks()));

it('scans uploads, blocks malware, and fails closed', async () => {
  fs.writeFileSync(at('f.txt'), 'x'.repeat(300_000));
  expect(((await upload(at('f.txt'))) as any).scan).toBe('clean');
  expect(scanned).toBeGreaterThan(300_000);
  const send = async () => {
    const u = (await json('POST', '/uploads', { name: 'f.txt', size: 3 })).body;
    const { call } = await import('./helpers');
    await call('PUT', `/uploads/${u.id}/0`, new Uint8Array([1, 2, 3]));
    return json('POST', `/uploads/${u.id}/complete`);
  };
  verdict = 'stream: Eicar-Test-Signature FOUND';
  const r = await send();
  expect([r.status, r.body.error]).toEqual([422, 'f.txt was blocked. The scanner found Eicar-Test-Signature.']);
  const port = config.clamdPort;
  config.clamdPort = 1;
  expect((await send()).status).toBe(503);
  config.clamdPort = port;
  verdict = 'stream: OK';
});
it('emails signers in turn', async () => {
  fs.writeFileSync(at('a.pdf'), '');
  const { py } = await import('./helpers');
  py('import pymupdf,sys\nd=pymupdf.open(); d.new_page(); d.save(sys.argv[1])', at('a.pdf'));
  const f = await upload(at('a.pdf'));
  const e = (await json('POST', '/envelopes', { fileId: f.id, title: 'Lease', ordered: true, recipients: [{ name: 'Ann', email: 'ann@example.com' }, { name: 'Bob', email: 'bob@example.com' }], fields: [0, 1].map((recipient) => ({ type: 'text', recipient, page: 0, x: 9, y: 9, w: 90, h: 20 })) })).body;
  const { sendMail } = await import('../src/server/mail');
  await sendMail();
  expect(mails).toHaveLength(1);
  expect(mails[0]).toMatch(/To: ann@example\.com/);
  const t = e.recipients[0].url.split('/sign/')[1];
  const v = (await json('GET', `/signing/${t}`)).body;
  await json('POST', `/signing/${t}`, { consent: true, values: { [v.fields[0].id]: 'hi' } });
  await sendMail();
  expect(mails[1]).toMatch(/To: bob@example\.com/);
});
