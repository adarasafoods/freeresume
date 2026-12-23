import { all, get } from '../../server/db';
import { open } from '../../server/crypto';
import type { EngineFn } from '../context';
import { Fail } from '../exec';
import { certSign } from './pdf';

const STATEMENT = 'This record describes ordinary electronic signatures: marks placed by people who opened a private link. It is not a qualified or certificate-backed signature, and it does not prove who held the link.';
const when = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

/** The last step of a signing request: fields, signing record, then an optional certificate seal over everything. */
export const finalise: EngineFn = async (c) => {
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
