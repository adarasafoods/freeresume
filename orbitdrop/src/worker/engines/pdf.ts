import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../server/config';
import { get, all } from '../../server/db';
import { open } from '../../server/crypto';
import { parsePages } from '../../shared/tools';
import { IMAGE } from '../../shared/formats';
import type { Ctx, EngineFn, Input } from '../context';
import { Fail } from '../exec';
import { decode, encode, smaller } from './image';
import { toPdf } from './document';

const pagesOr = (s: string | undefined, n: number) => {
  try {
    return parsePages(s, n);
  } catch (e) {
    throw new Fail((e as Error).message);
  }
};
const count = async (c: Ctx, password?: string) => (await c.py<{ pages: number }>('pdf.py', 'count', { inputs: [c.in.path], password })).pages;

/** Turns any mergeable input into a PDF on disk. */
export async function asPdf(c: Ctx, f: Input) {
  if (f.ext === 'pdf') return f.path;
  if (!IMAGE.includes(f.ext)) return toPdf(c, f);
  const p = await encode(c, await decode(c, f, 200), 'jpg', { quality: 'high' });
  const out = c.tmp('pdf');
  await c.py('pdf.py', 'images', { images: [{ path: p }], out, size: 'a4', orientation: 'auto', margin: 0 });
  return out;
}

const merge: EngineFn = async (c) => {
  c.status('processing');
  const inputs: string[] = [];
  for (const [i, f] of c.inputs.entries()) {
    inputs.push(await asPdf(c, f));
    c.progress((50 * (i + 1)) / c.inputs.length, f.name);
  }
  const out = c.tmp('pdf');
  await c.py('pdf.py', 'merge', { inputs, names: c.inputs.map((f) => f.name), out }, { from: 50 });
  return { files: [{ path: out, name: `${c.opts.name || 'Merged'}.pdf` }] };
};

const split: EngineFn = async (c) => {
  const o = c.opts, n = await count(c, o.password);
  c.status('processing');
  let groups: number[][];
  if (o.how === 'each') groups = Array.from({ length: n }, (_, i) => [i]);
  else if (o.how === 'every') groups = Array.from({ length: Math.ceil(n / o.every) }, (_, i) => Array.from({ length: Math.min(o.every, n - i * o.every) }, (_, k) => i * o.every + k));
  else if (o.how === 'ranges') {
    if (!o.ranges) throw new Fail('Enter the page ranges, for example 1-3, 4-6.');
    groups = o.ranges.split(',').map((r: string) => pagesOr(r, n));
  } else {
    if (!o.pages) throw new Fail('Enter the pages to extract, for example 1, 3, 5-8.');
    groups = [pagesOr(o.pages, n)];
  }
  const { files } = await c.py<{ files: string[] }>('pdf.py', 'split', { inputs: [c.in.path], password: o.password, groups, outDir: c.mkdir() });
  const label = (g: number[]) => (g.length > 1 ? `pages-${g[0] + 1}-${g[g.length - 1] + 1}` : `page-${String(g[0] + 1).padStart(String(n).length, '0')}`);
  return { files: files.map((p, i) => ({ path: p, name: o.how === 'extract' ? `${c.in.stem}-extract.pdf` : `${c.in.stem}-${label(groups[i])}.pdf` })) };
};

const compress: EngineFn = async (c) => {
  const o = c.opts;
  const lv = ({ low: [200, 82], medium: [150, 68], high: [96, 45], custom: [o.dpi, o.q], lossless: [0, 0] } as Record<string, number[]>)[o.level];
  const mid = c.tmp('pdf');
  c.status('processing');
  const r = await c.py('pdf.py', 'compress', { inputs: [c.in.path], password: o.password, out: mid, dpi: lv[0], q: lv[1], grey: o.grey }, { to: 85 });
  let out = mid;
  if (o.web) {
    out = c.tmp('pdf');
    await c.exec('qpdf', ['--linearize', '--object-streams=generate', mid, out], { codes: [0, 3] });
  }
  const note = r.brokeSignature ? 'This PDF had a digital signature. Compressing changes the file, so that signature is no longer valid.' : undefined;
  if (!o.keepOriginal || o.grey) return { files: [{ path: out, name: `${c.in.stem}-compressed.pdf` }], result: { type: 'savings', before: c.in.size, after: fs.statSync(out).size }, message: note };
  const s = smaller(c, c.in, out, 'pdf');
  return { ...s, message: s.message ?? note };
};

/** qpdf reads its arguments from a private file, so passwords never show in the process list. */
async function qpdf(c: Ctx, args: string[]) {
  const file = c.tmp('args');
  fs.writeFileSync(file, args.join('\n'), { mode: 0o600 });
  try {
    await c.exec('qpdf', [`@${file}`], { codes: [0, 3] });
  } catch (e) {
    if (/invalid password/i.test((e as { stderr?: string }).stderr ?? '')) throw new Fail(c.opts.password ? 'That password is not correct.' : 'This PDF is locked. Enter its password.');
    throw new Fail('This PDF could not be read. It may be damaged.');
  } finally {
    fs.rmSync(file, { force: true });
  }
}
const protect: EngineFn = async (c) => {
  const o = c.opts, out = c.tmp('pdf');
  if (!o.user && o.print && o.copy && o.edit) throw new Fail('Enter a password, or turn off at least one permission.');
  c.status('processing');
  const owner = o.owner || crypto.randomBytes(18).toString('base64url');
  await qpdf(c, [...(o.password ? [`--password=${o.password}`] : []), '--encrypt', `--user-password=${o.user ?? ''}`, `--owner-password=${owner}`, '--bits=256', `--print=${o.print ? 'full' : 'none'}`, `--extract=${o.copy ? 'y' : 'n'}`, `--modify=${o.edit ? 'all' : 'none'}`, '--', c.in.path, out]);
  return { files: [{ path: out, name: `${c.in.stem}-protected.pdf` }], message: 'Encrypted with AES-256. Permission limits depend on the reader app and do not stop screenshots.' };
};
const unlock: EngineFn = async (c) => {
  const out = c.tmp('pdf');
  c.status('processing');
  // A file that opens freely but carries limits needs its owner password: opening it is not permission to change it.
  const info = await c.py('pdf.py', 'inspect', { inputs: [c.in.path], password: c.opts.password });
  if (!info.encrypted) throw new Fail('This PDF is not locked.');
  if (!info.permissions.edit) throw new Fail('This PDF restricts changes. Enter the owner password to remove its protection.');
  await qpdf(c, [`--password=${c.opts.password ?? ''}`, '--decrypt', c.in.path, out]);
  return { files: [{ path: out, name: `${c.in.stem}-unlocked.pdf` }] };
};

const stamp: EngineFn = async (c) => {
  const o = c.opts, n = await count(c, o.password), out = c.tmp('pdf');
  c.status('processing');
  if (o.wm === 'image' && !c.files.wmImage) throw new Fail('Choose a watermark image.');
  await c.py('pdf.py', 'stamp', { ...o, inputs: [c.in.path], out, indexes: pagesOr(o.pages, n), wmImage: c.files.wmImage && (await decode(c, c.files.wmImage)) });
  return { files: [{ path: out, name: `${c.in.stem}-stamped.pdf` }] };
};
const resize: EngineFn = async (c) => {
  const out = c.tmp('pdf');
  c.status('processing');
  await c.py('pdf.py', 'resize', { ...c.opts, inputs: [c.in.path], out });
  return { files: [{ path: out, name: `${c.in.stem}-${c.opts.size}.pdf` }] };
};

const edit: EngineFn = async (c) => {
  const o = c.opts, out = c.tmp('pdf');
  c.status('processing');
  const inputs = [c.in.path];
  for (const f of c.inputs.slice(1)) inputs.push(await asPdf(c, f));
  const r = await c.py('pdf.py', 'edit', { inputs, spec: o.spec, password: o.password, out });
  c.status('finalising');
  return { files: [{ path: out, name: `${(o.name || `${c.in.stem}-edited`).replace(/\.pdf$/i, '')}.pdf` }], result: r, message: r.brokeSignature ? 'The original had a digital signature. Editing changes the file, so that signature is no longer valid.' : undefined };
};

export async function certSign(c: Ctx, input: string, certId: string, o: { reason?: string; location?: string; visible?: boolean }) {
  const cert = get('SELECT * FROM certificates WHERE id=?', certId);
  if (!cert) throw new Fail('Choose a certificate first. You can add one in Sign Documents.');
  const out = c.tmp('pdf');
  await c.py('sign.py', 'sign', { ...o, dir: c.dir, input, out, p12: open(cert.p12).toString('base64'), pass: open(cert.pass).toString(), tsa: config.tsaUrl }, { net: !!config.tsaUrl });
  return { out, cert };
}
const certsign: EngineFn = async (c) => {
  c.status('processing');
  const { out, cert } = await certSign(c, c.in.path, c.opts.cert, c.opts);
  return { files: [{ path: out, name: `${c.in.stem}-signed.pdf` }], message: cert.self_signed ? 'Tamper-evident signature applied. The certificate is self-signed, so other people\u2019s PDF apps will show your identity as unverified.' : 'Certificate signature applied.' };
};
const validate: EngineFn = async (c) => {
  c.status('processing');
  return { result: { type: 'signatures', ...(await c.py('sign.py', 'validate', { input: c.in.path, roots: path.join(config.dataDir, 'trusted-roots') })) } };
};

const STATEMENT = 'This record describes ordinary electronic signatures: marks placed by people who opened a private link. It is not a qualified or certificate-backed signature, and it does not prove who held the link.';
const when = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

/** The last step of a signing request: fields, signing record, then an optional certificate seal over everything. */
const finalise: EngineFn = async (c) => {
  const env = get('SELECT * FROM envelopes WHERE id=?', c.opts.envelope);
  if (!env) throw new Fail('That signing request no longer exists.');
  c.status('processing');
  const fields = all('SELECT * FROM fields WHERE envelope_id=?', env.id).map((f) => ({ ...f, value: f.value ? open(f.value).toString() : null }));
  const people = all('SELECT * FROM recipients WHERE envelope_id=? ORDER BY ord', env.id);
  const events = all('SELECT * FROM envelope_events WHERE envelope_id=? ORDER BY id', env.id);
  const cert = env.cert_id && get('SELECT * FROM certificates WHERE id=?', env.cert_id);
  const out = c.tmp('pdf');
  await c.py('pdf.py', 'finalise', {
    inputs: [c.in.path], out, fields, title: env.title,
    audit: {
      title: env.title,
      statement: STATEMENT + (cert ? ' The finished file is additionally sealed with a certificate signature, so later changes can be detected.' : ''),
      facts: [['Request ID', env.id], ['Original document SHA-256', env.sha256], ['Record check value', events.at(-1)?.hash ?? ''], ...(cert ? [['Sealed with', `${cert.subject}${cert.self_signed ? ' (self-signed)' : ''}`]] : [])],
      people: people.map((p) => [`${p.name}${p.email ? ` <${p.email}>` : ''}`, `Opened ${p.viewed ? when(p.viewed) : 'never'}. Signed ${p.signed ? when(p.signed) : 'no'}.`]),
      events: events.map((e) => `${when(e.at)}  ${e.actor}: ${e.event}${e.detail ? ` (${e.detail})` : ''}${e.ip ? ` from ${e.ip}` : ''}`),
    },
  });
  const final = cert ? (await certSign(c, out, cert.id, { reason: 'Seal of completed signing request', visible: false })).out : out;
  return { files: [{ path: final, name: `${env.title}-signed.pdf` }] };
};

export const pdfEngines: Record<string, EngineFn> = {
  'pdf.merge': merge, 'pdf.split': split, 'pdf.compress': compress, 'pdf.protect': protect, 'pdf.unlock': unlock, 'pdf.stamp': stamp, 'pdf.resize': resize, 'pdf.edit': edit,
  'pdf.inspect': async (c) => ({ result: await c.py('pdf.py', 'inspect', { inputs: [c.in.path], page: c.opts.page, password: c.opts.password }) }),
  'pdf.certsign': certsign, 'pdf.validate': validate, 'sign.finalise': finalise,
};
