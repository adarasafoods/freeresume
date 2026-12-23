import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { beforeAll, describe, expect, it } from 'vitest';
import { cleanup } from '../src/server/cleanup';
import { cipherSize } from '../src/server/crypto';
import { all, get, run } from '../src/server/db';
import { blobBuffer, createFile, putBlob, readBlob } from '../src/server/storage';
import { defaults, parseOptions, parsePages, TOOL, TOOLS } from '../src/shared/tools';
import { api } from '../src/server/api';
import { at, boot, call, jar, json, make, tool, upload, wait } from './helpers';

const w = boot();
const dataDir = process.env.ORBIT_DATA_DIR!;
let txt: any;
beforeAll(async () => {
  fs.writeFileSync(at('hello.txt'), 'hello world, this is a secret sentence');
  txt = await upload(at('hello.txt'));
});

describe('encryption at rest', () => {
  it.each([0, 1, 65535, 65536, 65537, 200_000])('round-trips %i bytes, including ranges', async (n) => {
    const d = crypto.randomBytes(n);
    const b = await putBlob(Readable.from(d.length ? [d.subarray(0, n >> 1), d.subarray(n >> 1)] : []));
    expect(b.size).toBe(n);
    expect((await blobBuffer(b)).equals(d)).toBe(true);
    expect(fs.statSync(path.join(dataDir, 'blobs', b.blob_key.slice(0, 2), b.blob_key)).size).toBe(cipherSize(n));
    for (const [s, e] of [[0, 0], [n >> 1, n - 1], [65530, 65541], [n - 1, n - 1]].filter(([s, e]) => s >= 0 && e < n && s <= e)) {
      const got: Buffer[] = [];
      for await (const c of await readBlob(b, s, e)) got.push(c as Buffer);
      expect(Buffer.concat(got).equals(d.subarray(s, e + 1)), `${s}-${e}`).toBe(true);
    }
  });
  it('leaves no plain text on disk and detects changes', async () => {
    const f = get('SELECT * FROM files WHERE id=?', txt.id)!;
    const p = path.join(dataDir, 'blobs', f.blob_key.slice(0, 2), f.blob_key);
    const raw = fs.readFileSync(p);
    expect(raw.includes('secret sentence')).toBe(false);
    for (const bad of [Buffer.concat([raw.subarray(0, 5), Buffer.from([raw[5] ^ 1]), raw.subarray(6)]), raw.subarray(0, -1)]) {
      fs.writeFileSync(p, bad);
      await expect(blobBuffer(f as any)).rejects.toThrow(/integrity/);
    }
    fs.writeFileSync(p, raw);
  });
});

describe('tool registry', () => {
  it('has an engine for every tool, and working defaults', async () => {
    const { engines } = await import('../src/worker/run');
    expect(TOOLS.filter((t) => !engines[t.id]).map((t) => t.id)).toEqual([]);
    expect(Object.keys(engines).filter((k) => !TOOL[k])).toEqual([]);
    for (const t of TOOLS) for (const f of t.fields) if (f.show) expect(t.fields.some((x) => x.key === f.show![0]), `${t.id}.${f.key}`).toBe(true);
    for (const t of TOOLS.filter((x) => !x.fields.some((f) => f.required))) expect(parseOptions(t, {})).toEqual(defaults(t));
  });
  it('rejects bad options and page ranges', () => {
    const t = TOOL['image.convert'];
    for (const o of [{ q: 900 }, { format: 'exe' }, { bgColour: 'red;' }, { crop: { x: -1, y: 0, w: 1, h: 1 } }, { width: 'x' }, { wmImage: '../x' }]) expect(() => parseOptions(t, o), JSON.stringify(o)).toThrow();
    expect(parseOptions(t, { q: '50', unknown: 1 })).not.toHaveProperty('unknown');
    expect(parsePages('1-3, 5, 8-', 9)).toEqual([0, 1, 2, 4, 7, 8]);
    expect(parsePages('-2', 4)).toEqual([0, 1]);
    for (const s of ['0', '3-2', '10', 'a', '1,,2']) expect(() => parsePages(s, 9), s).toThrow();
  });
});

describe('sign-in', () => {
  it('allows one owner, and protects everything', async () => {
    expect((await json('POST', '/auth/setup', { email: 'x@y.zz', name: 'X', password: 'another password' })).status).toBe(409);
    const c = jar.get();
    jar.set('');
    for (const [m, u] of [['GET', '/files'], ['GET', `/files/${txt.id}/content`], ['POST', '/uploads'], ['GET', '/system/settings'], ['GET', '/signatures'], ['GET', '/jobs'], ['GET', '/shares']]) expect((await call(m, u, m === 'POST' ? {} : undefined)).status, u).toBe(401);
    expect((await json('POST', '/auth/login', { email: 'me@example.com', password: 'wrong' })).status).toBe(401);
    expect((await json('POST', '/auth/login', { email: 'ME@example.com', password: 'correct horse battery' })).status).toBe(200);
    expect(jar.get()).not.toBe(c);
    expect((await call('POST', '/account/logout', {})).status).toBe(200);
    expect((await call('GET', '/files')).status).toBe(401);
    jar.set(c);
  });
  it('limits guessing', async () => {
    const c = jar.get();
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await call('POST', '/auth/login', { email: 'me@example.com', password: 'no' })).status;
    expect(last).toBe(429);
    run('DELETE FROM rate');
    jar.set(c);
  });
  it('refuses cross-site requests', async () => {
    const r = (h: Record<string, string>) => api.fetch(new Request('http://localhost:3000/api/folders', { method: 'POST', headers: { cookie: jar.get(), host: 'localhost:3000', 'content-type': 'application/json', ...h }, body: '{"name":"x1"}' }));
    expect((await r({})).status).toBe(403);
    expect((await r({ 'x-orbit': '1', origin: 'https://evil.example' })).status).toBe(403);
    expect((await r({ 'x-orbit': '1', origin: 'http://localhost:3000' })).status).toBe(200);
  });
});

describe('uploads', () => {
  it('resumes after an interruption and in any order', async () => {
    const d = crypto.randomBytes(3_500_000);
    const u = (await json('POST', '/uploads', { name: 'big.bin', size: d.length })).body;
    expect(u.chunks).toBe(4);
    const put = (i: number, b = d.subarray(i * u.chunkSize, (i + 1) * u.chunkSize), h = {}) => call('PUT', `/uploads/${u.id}/${i}`, new Uint8Array(b), h);
    await put(3);
    await put(0);
    expect((await json('GET', `/uploads/${u.id}`)).body.received).toEqual([0, 3]);
    expect((await json('POST', `/uploads/${u.id}/complete`)).status).toBe(409);
    expect((await put(1, d.subarray(0, 10))).status).toBe(400);
    expect((await put(1, undefined, { 'x-sha256': 'bad' })).status).toBe(400);
    expect((await put(9)).status).toBe(400);
    await put(1);
    await put(2);
    const f = await json('POST', `/uploads/${u.id}/complete`);
    expect(f.body.sha256).toBe(crypto.createHash('sha256').update(d).digest('hex'));
    expect(all('SELECT * FROM upload_chunks')).toHaveLength(0);
    const r = await call('GET', `/files/${f.body.id}/content`, undefined, { range: 'bytes=1000000-1000099' });
    expect([r.status, r.headers.get('content-range'), Buffer.from(await r.arrayBuffer()).equals(d.subarray(1_000_000, 1_000_100))]).toEqual([206, `bytes 1000000-1000099/${d.length}`, true]);
    expect((await call('GET', `/files/${f.body.id}/content`, undefined, { range: 'bytes=99999999-' })).status).toBe(416);
  });
  it('enforces limits, cancels, and cleans names', async () => {
    expect((await json('POST', '/uploads', { name: 'x', size: 6000 * 1024 * 1024 })).body.error).toMatch(/larger than the 5,120 MB limit/);
    expect((await json('POST', '/uploads', { name: 'x', size: 0 })).body.error).toMatch(/empty/);
    const u = (await json('POST', '/uploads', { name: 'c.txt', size: 5 })).body;
    await call('DELETE', `/uploads/${u.id}`);
    expect((await call('GET', `/uploads/${u.id}`)).status).toBe(404);
    fs.writeFileSync(at('n.txt'), 'x1');
    expect((await upload(at('n.txt'), '../../etc/pass\u202ewd.txt')).name).toBe('.._.._etc_passwd.txt');
  });
  it('recreates dropped folders', async () => {
    await upload(at('hello.txt'), 'deep.txt', { relPath: 'Trip/Day 1/deep.txt' });
    await upload(at('hello.txt'), 'deep2.txt', { relPath: 'Trip/Day 1/deep2.txt' });
    const f = (await json('GET', '/folders')).body;
    expect(f.filter((x: any) => x.name === 'Day 1')).toHaveLength(1);
    const day = f.find((x: any) => x.name === 'Day 1');
    const l = (await json('GET', `/files?folder=${day.id}`)).body;
    expect([l.files.length, l.path.map((p: any) => p.name)]).toEqual([2, ['Trip', 'Day 1']]);
    await call('DELETE', `/folders/${f.find((x: any) => x.name === 'Trip').id}`);
    expect((await json('GET', '/files?view=trash')).body.files.map((x: any) => x.name).sort()).toEqual(['deep.txt', 'deep2.txt']);
  });
});

describe('library', () => {
  it('renames, favourites, searches, trashes, restores, destroys', async () => {
    const f = await upload(at('hello.txt'), '100%_real.txt');
    await call('PATCH', `/files/${f.id}`, { favourite: true, name: '100%_renamed.txt' });
    expect((await json('GET', '/files?q=%25_ren')).body.files).toHaveLength(1);
    expect((await json('GET', '/files?q=zzz')).body.files).toHaveLength(0);
    expect((await json('GET', '/files?view=favourites')).body.files[0].id).toBe(f.id);
    await call('POST', '/files/delete', { ids: [f.id] });
    expect((await json('GET', '/files?view=favourites')).body.files).toHaveLength(0);
    await call('POST', '/files/restore', { ids: [f.id] });
    const row = get('SELECT * FROM files WHERE id=?', f.id)!;
    await call('POST', '/files/delete', { ids: [f.id], forever: true });
    expect(get('SELECT 1 FROM files WHERE id=?', f.id)).toBeUndefined();
    expect(fs.existsSync(path.join(dataDir, 'blobs', row.blob_key.slice(0, 2), row.blob_key))).toBe(false);
  });
  it('never serves HTML or SVG scripts as a page', async () => {
    fs.writeFileSync(at('x.html'), '<!doctype html><script>alert(1)</script>');
    const r = await call('GET', `/files/${(await upload(at('x.html'))).id}/content`);
    expect([r.headers.get('content-type'), r.headers.get('content-disposition')?.split(';')[0]]).toEqual(['application/octet-stream', 'attachment']);
    expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
  it('signs download addresses', async () => {
    const { url } = (await json('GET', `/files/${txt.id}/link`)).body;
    const c = jar.get();
    jar.set('');
    const p = url.replace('/api', '');
    expect(await (await call('GET', p)).text()).toContain('secret sentence');
    expect((await call('GET', p.replace(/e=\d/, 'e=9'))).status).toBe(403);
    expect((await call('GET', p.replace(txt.id, 'a'.repeat(24)))).status).toBe(403);
    jar.set(c);
  });
  it('makes thumbnails and zips', async () => {
    await call('GET', `/files/${txt.id}/preview/view`);
    fs.writeFileSync(at('p.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="red"/></svg>');
    const f = await upload(at('p.svg'));
    let r = await call('GET', `/files/${f.id}/preview/thumb`);
    for (let i = 0; i < 100 && r.status === 202; i++) {
      await new Promise((x) => setTimeout(x, 100));
      r = await call('GET', `/files/${f.id}/preview/thumb`);
    }
    expect([r.status, r.headers.get('content-type')]).toEqual([200, 'image/webp']);
    const z = (await json('POST', '/files/zip', { ids: [txt.id, f.id, (await upload(at('hello.txt'))).id] })).body.url;
    fs.writeFileSync(at('all.zip'), Buffer.from(await (await call('GET', z.replace('/api', ''))).arrayBuffer()));
    const { execFileSync } = await import('node:child_process');
    expect(execFileSync('unzip', ['-l', at('all.zip')], { encoding: 'utf8' })).toMatch(/hello\.txt[\s\S]*hello \(2\)\.txt/);
  });
});

describe('sharing', () => {
  const share = async (o: object) => (await json('POST', '/shares', { fileIds: [txt.id], ...o })).body;
  const tokenOf = (s: any) => s.url.split('/s/')[1];
  const asGuest = async <T>(fn: () => Promise<T>) => {
    const c = jar.get();
    jar.set('');
    try {
      return await fn();
    } finally {
      jar.set(c);
    }
  };
  it('needs the password, counts downloads once each, and stops at the limit', async () => {
    const s = await share({ password: 'letmein', maxDownloads: 1 });
    const t = tokenOf(s);
    await asGuest(async () => {
      expect((await json('GET', `/share/${t}`)).body.code).toBe('password');
      expect((await json('POST', `/share/${t}/unlock`, { password: 'x' })).status).toBe(403);
      const h = { 'x-share-pass': (await json('POST', `/share/${t}/unlock`, { password: 'letmein' })).body.pass };
      expect((await json('GET', `/share/${t}`, undefined, h)).body.files[0].name).toBe('hello.txt');
      const url = (await json('POST', `/share/${t}/download`, { fileId: txt.id }, h)).body.url.replace('/api', '');
      const url2 = (await json('POST', `/share/${t}/download`, { fileId: txt.id }, h)).body.url.replace('/api', '');
      expect((await call('GET', url)).status).toBe(200);
      expect((await call('GET', url, undefined, { range: 'bytes=5-' })).status).toBe(206); // resuming is free
      expect((await call('GET', url2)).status).toBe(410);
      expect((await json('GET', `/share/${t}`, undefined, h)).body.error).toMatch(/download limit/);
    });
    expect(JSON.stringify(all('SELECT * FROM shares'))).not.toContain(t);
  });
  it('honours expiry, revocation and private links', async () => {
    const [e, r, p] = [await share({}), await share({}), await share({ visibility: 'private' })];
    const url = await asGuest(async () => (await json('POST', `/share/${tokenOf(r)}/download`, { fileId: txt.id })).body.url.replace('/api', ''));
    run('UPDATE shares SET expires=? WHERE id=?', Date.now() - 1, e.id);
    await call('POST', `/shares/${r.id}/revoke`, {});
    expect((await json('GET', `/share/${tokenOf(p)}`)).status).toBe(200);
    await asGuest(async () => {
      expect((await json('GET', `/share/${tokenOf(e)}`)).body.error).toMatch(/expired/);
      expect((await json('GET', `/share/${tokenOf(r)}`)).status).toBe(410);
      expect((await call('GET', url)).status).toBe(410);
      expect((await json('GET', `/share/${tokenOf(p)}`)).body.code).toBe('signin');
      expect((await json('POST', `/share/${tokenOf(p)}/download`, {})).status).toBe(401);
    });
  });
});

describe('jobs', () => {
  it('runs a batch with one bad file, retries it, and keeps the good ones', async () => {
    fs.writeFileSync(at('ok.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>');
    fs.writeFileSync(at('bad.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40"><rect');
    const fs2 = [await upload(at('ok.svg')), await upload(at('bad.svg')), await upload(at('ok.svg'), 'ok2.svg')];
    const js = await tool('image.convert', fs2, { format: 'png' });
    expect(js.map((j) => j.status)).toEqual(['completed', 'failed', 'completed']);
    expect((await json('POST', `/jobs/${js[1].id}/retry`)).status).toBe(200);
    expect((await wait(js[0].batchId))[1].status).toBe('failed');
  });
  it('cancels running work and recovers from a killed worker', async () => {
    const { execFileSync } = await import('node:child_process');
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=20', '-c:v', 'libx264', '-preset', 'ultrafast', at('long.mp4')]);
    const f = await upload(at('long.mp4'));
    const begin = async () => {
      const b = (await json('POST', '/jobs', { tool: 'video.convert', fileIds: [f.id], options: { format: 'webm', preset: '480' } })).body;
      for (let i = 0; i < 200; i++) {
        const j = (await json('GET', `/jobs/${b.id}`)).body.jobs[0];
        if (j.status === 'converting') break;
        await new Promise((r) => setTimeout(r, 50));
      }
      return b;
    };
    const a = await begin();
    await call('POST', `/jobs/${a.id}/cancel`);
    expect((await wait(a.id, 8000))[0].status).toBe('cancelled');
    const b = await begin();
    w.kill();
    run('UPDATE jobs SET lease=? WHERE batch_id=?', Date.now() - 1, b.id);
    w.restart();
    expect((await wait(b.id))[0].status).toBe('completed');
    expect(get('SELECT attempts FROM jobs WHERE batch_id=?', b.id)!.attempts).toBe(2);
    expect(fs.readdirSync(path.join(dataDir, 'tmp')).filter((d) => d.startsWith('job-'))).toEqual([]);
  });
  it('privacy mode deletes originals after processing and results within the hour', async () => {
    const f = await upload(at('ok.svg'), 'private.svg');
    const b = (await json('POST', '/jobs', { tool: 'image.convert', fileIds: [f.id], options: { format: 'png' }, privacy: true })).body;
    const [j] = await wait(b.id);
    for (let i = 0; i < 40 && get('SELECT 1 FROM files WHERE id=?', f.id); i++) await new Promise((r) => setTimeout(r, 50));
    expect(get('SELECT 1 FROM files WHERE id=?', f.id)).toBeUndefined();
    await cleanup(Date.now() + 2 * 3600_000);
    expect(get('SELECT 1 FROM files WHERE id=?', j.outputs[0].id)).toBeUndefined();
  });
  it('saves presets without passwords', async () => {
    await call('POST', '/presets', { tool: 'archive.create', name: 'P', options: { format: '7z', password: 'hush' } });
    expect((await json('GET', '/presets/archive.create')).body[0].options).toEqual({ format: '7z' });
  });
});

describe('signing requests', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  it('runs an ordered request to a sealed, verifiable PDF', async () => {
    const pdf = await upload((await make('doc.convert', [txt], { format: 'pdf' })).paths[0], 'contract.pdf');
    const cert = (await json('POST', '/certificates/generate', {})).body;
    const fld = (type: string, recipient: number, y: number) => ({ type, recipient, page: 0, x: 60, y, w: 160, h: 40, label: '' });
    const body = { fileId: pdf.id, title: 'Contract', ordered: true, certId: cert.id, recipients: [{ name: 'Ann' }, { name: 'Bob' }], fields: [fld('signature', 0, 200), fld('date', 0, 260), fld('signature', 1, 320), fld('checkbox', 1, 380)] };
    expect((await json('POST', '/envelopes', { ...body, fields: body.fields.slice(0, 2) })).body.error).toMatch(/Bob has no fields/);
    const e = (await json('POST', '/envelopes', body)).body;
    const [ann, bob] = e.recipients.map((r: any) => r.url.split('/sign/')[1]);
    const c = jar.get();
    jar.set('');
    expect((await json('GET', `/signing/${bob}`)).body.code).toBe('wait');
    const a = (await json('GET', `/signing/${ann}`)).body;
    expect(a.fields.filter((f: any) => f.mine)).toHaveLength(2);
    expect((await call('GET', `/signing/${ann}/document`)).status).toBe(200);
    const vals = (l: any[]) => Object.fromEntries(l.map((f) => [f.id, f.type === 'signature' ? PNG : f.type === 'checkbox' ? 'true' : '2 January 2026']));
    expect((await json('POST', `/signing/${ann}`, { consent: false, values: {} })).status).toBe(400);
    expect((await json('POST', `/signing/${ann}`, { consent: true, values: {} })).body.error).toMatch(/Please complete/);
    expect((await json('POST', `/signing/${ann}`, { consent: true, values: vals(a.fields) })).body.left).toBe(1);
    expect((await json('POST', `/signing/${ann}`, { consent: true, values: vals(a.fields) })).status).toBe(409);
    const b = (await json('GET', `/signing/${bob}`)).body;
    expect(b.fields.filter((f: any) => !f.mine && f.value)).toHaveLength(2);
    await json('POST', `/signing/${bob}`, { consent: true, values: vals(b.fields.filter((f: any) => f.mine)) });
    let done: any;
    for (let i = 0; i < 300 && done?.status !== 'completed'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      done = (await json('GET', `/signing/${bob}`)).body;
    }
    expect(done.final.url).toBeTruthy();
    const bytes = Buffer.from(await (await call('GET', done.final.url.replace('/api', ''))).arrayBuffer());
    fs.writeFileSync(at('final.pdf'), bytes);
    jar.set(c);
    const { execFileSync } = await import('node:child_process');
    const t = execFileSync('pdftotext', ['-layout', at('final.pdf'), '-'], { encoding: 'utf8' });
    expect(t).toMatch(/2 January 2026[\s\S]*Signing record[\s\S]*Bob[\s\S]*Agreed to sign/);
    const v = (await make('pdf.validate', [await upload(at('final.pdf'))])).job.result.signatures;
    expect(v[0]).toMatchObject({ intact: true, wholeFile: true });
    const full = (await json('GET', `/envelopes/${e.id}`)).body;
    expect([full.status, full.chainIntact]).toEqual(['completed', true]);
    run(`UPDATE envelope_events SET actor='Mallory' WHERE envelope_id=? AND event LIKE 'Opened%'`, e.id);
    expect((await json('GET', `/envelopes/${e.id}`)).body.chainIntact).toBe(false);
  });
  it('can be declined or cancelled', async () => {
    const pdf = await upload(at('final.pdf'), 'c2.pdf');
    const mk = async () => (await json('POST', '/envelopes', { fileId: pdf.id, title: 'T', recipients: [{ name: 'Z' }], fields: [{ type: 'signature', recipient: 0, page: 0, x: 1, y: 1, w: 50, h: 20 }] })).body;
    const x = await mk(), y = await mk();
    expect((await json('POST', '/files/delete', { ids: [pdf.id] })).status).toBe(409);
    await json('POST', `/signing/${x.recipients[0].url.split('/sign/')[1]}/decline`, { reason: 'No thanks' });
    await json('POST', `/envelopes/${y.id}/cancel`);
    expect((await json('GET', `/envelopes/${x.id}`)).body.recipients[0]).toMatchObject({ status: 'declined', reason: 'No thanks' });
    expect((await json('GET', `/signing/${y.recipients[0].url.split('/sign/')[1]}`)).body.error).toMatch(/cancelled/);
  });
});

it('keeps a file that is made a favourite, even if it was due to be deleted', async () => {
  fs.writeFileSync(at('fav.txt'), 'keep me');
  const f = await upload(at('fav.txt'), 'fav.txt', { temporary: true });
  expect((await json('GET', `/files/${f.id}`)).body.expiresAt).toBeGreaterThan(0);
  await json('PATCH', `/files/${f.id}`, { favourite: true });
  await cleanup(Date.now() + 3 * 86400_000);
  expect((await json('GET', `/files/${f.id}`)).body).toMatchObject({ favourite: true, expiresAt: null });
});

it('applies automatic deletion to new uploads', async () => {
  await json('PATCH', '/system/settings', { autoDeleteDays: 7 });
  const f = await upload(at('hello.txt'), 'week.txt');
  await json('PATCH', '/system/settings', { autoDeleteDays: 0 });
  expect(((await json('GET', `/files/${f.id}`)).body.expiresAt - Date.now()) / 86400_000).toBeCloseTo(7, 1);
});
