import { spawn } from 'node:child_process';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { config } from '../config';
import { all, audit, get, notify, run, tx } from '../db';
import { id, open, seal, sha256, token } from '../crypto';
import { chainIntact, currentSigners, invite, logEvent, signLink } from '../envelopes';
import { enqueue } from '../jobs';
import { mailReady } from '../mail';
import { getFile, publicFile } from '../storage';
import { serve } from './serve';
import { Http, ipOf, isId, limit, signUrl } from './util';

const Png = z.string().max(3_000_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'The signature image could not be read.');

export const signatures = new Hono()
  .get('/', (c) => c.json(all('SELECT * FROM signatures ORDER BY created DESC').map((s) => ({ id: s.id, kind: s.kind, name: s.name, png: open(s.png).toString() }))))
  .post('/', async (c) => {
    const b = z.object({ kind: z.enum(['signature', 'initials']), name: z.string().trim().max(80).default(''), png: Png }).parse(await c.req.json());
    if (get<{ n: number }>('SELECT COUNT(*) n FROM signatures')!.n >= 50) throw new Http(409, 'You have 50 saved signatures. Delete one first.');
    const s = id();
    run('INSERT INTO signatures(id,kind,name,png,created) VALUES(?,?,?,?,?)', s, b.kind, b.name, seal(b.png), Date.now());
    return c.json({ id: s });
  })
  .delete('/:id', (c) => {
    run('DELETE FROM signatures WHERE id=?', c.req.param('id'));
    return c.json({ ok: true });
  });

/** Certificates are the owner's own trusted input, so they are read here rather than in the queue. */
function signTool(cmd: string, args: object): Promise<any> {
  return new Promise((resolve, reject) => {
    const p = spawn(config.python, ['-W', 'ignore', path.join(config.root, 'engine/sign.py'), cmd], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 60_000 });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => reject(new Http(503, 'The certificate engine is awaiting configuration. Install the Python packages listed in requirements.txt.')));
    p.on('close', () => {
      const l = out.split('\n').find((x) => /^[RE] /.test(x));
      if (l?.startsWith('R ')) resolve(JSON.parse(l.slice(2)));
      else reject(new Http(400, l ? JSON.parse(l.slice(2)) : 'The certificate could not be processed.'));
    });
    p.stdin.on('error', () => {});
    p.stdin.end(JSON.stringify(args));
  });
}
const certView = (r: any) => ({ id: r.id, name: r.name, subject: r.subject, issuer: r.issuer, notAfter: r.not_after, selfSigned: !!r.self_signed, created: r.created });
const saveCert = (name: string, info: any, p12: string, pass: string) => {
  const x = id();
  run('INSERT INTO certificates(id,name,subject,issuer,not_after,self_signed,p12,pass,created) VALUES(?,?,?,?,?,?,?,?,?)', x, name, info.subject, info.issuer, info.notAfter, info.selfSigned ? 1 : 0, seal(Buffer.from(p12, 'base64')), seal(pass), Date.now());
  audit('Certificate added', info.subject);
  return certView(get('SELECT * FROM certificates WHERE id=?', x));
};
export const certificates = new Hono()
  .get('/', (c) => c.json(all('SELECT * FROM certificates ORDER BY created DESC').map(certView)))
  .post('/generate', async (c) => {
    const o = get('SELECT * FROM owner')!;
    const b = z.object({ name: z.string().trim().min(1).max(64).default(o.name), company: z.string().trim().max(64).default(o.company) }).parse(await c.req.json());
    const pass = token(24);
    const r = await signTool('make', { ...b, email: o.email, pass });
    return c.json(saveCert(`${b.name} (self-signed)`, r, r.p12, pass));
  })
  .post('/import', async (c) => {
    const b = z.object({ p12: z.string().max(400_000), pass: z.string().max(200), name: z.string().trim().max(80).default('') }).parse(await c.req.json());
    const r = await signTool('read', b);
    return c.json(saveCert(b.name || r.subject.match(/CN=([^,]+)/)?.[1] || 'Certificate', r, b.p12, b.pass));
  })
  .delete('/:id', (c) => {
    if (get(`SELECT 1 FROM envelopes WHERE cert_id=? AND status IN ('sent','finishing')`, c.req.param('id'))) throw new Http(409, 'An open signing request will be sealed with this certificate. Cancel that request first.');
    run('DELETE FROM certificates WHERE id=?', c.req.param('id'));
    audit('Certificate removed');
    return c.json({ ok: true });
  });

const envView = (e: any, detail = false) => {
  const people = all('SELECT * FROM recipients WHERE envelope_id=? ORDER BY ord', e.id);
  const now = new Set(e.status === 'sent' ? currentSigners(e).map((r) => r.id) : []);
  return {
    id: e.id, title: e.title, message: e.message, status: e.status === 'sent' && e.expires && e.expires < Date.now() ? 'expired' : e.status, ordered: !!e.ordered, created: e.created, completed: e.completed, expires: e.expires, fileId: e.file_id, finalFileId: e.final_file_id, sealed: !!e.cert_id,
    recipients: people.map((r) => ({ id: r.id, name: r.name, email: r.email, ord: r.ord, status: r.signed ? 'signed' : r.status === 'declined' ? 'declined' : r.viewed ? 'viewed' : now.has(r.id) ? 'waiting' : 'queued', signed: r.signed, viewed: r.viewed, reason: r.reason, emailed: !!r.emailed, canSign: now.has(r.id), url: signLink(r) })),
    ...(detail ? { sha256: e.sha256, chainIntact: chainIntact(e.id), events: all('SELECT at,actor,event,detail,ip FROM envelope_events WHERE envelope_id=? ORDER BY id', e.id) } : {}),
  };
};
const Field = z.object({ type: z.enum(['signature', 'initials', 'date', 'name', 'company', 'text', 'checkbox']), page: z.number().int().min(0).max(20000), x: z.number().min(-1000).max(20000), y: z.number().min(-1000).max(20000), w: z.number().min(4).max(5000), h: z.number().min(4).max(5000), label: z.string().max(80).default(''), required: z.boolean().default(true), recipient: z.number().int().min(0) });

export const envelopes = new Hono()
  .get('/', (c) => c.json({ mail: mailReady(), items: all('SELECT * FROM envelopes ORDER BY created DESC LIMIT 200').map((e) => envView(e)) }))
  .get('/:id', (c) => {
    const e = get('SELECT * FROM envelopes WHERE id=?', c.req.param('id'));
    if (!e) throw new Http(404, 'That signing request no longer exists.');
    return c.json(envView(e, true));
  })
  .post('/', async (c) => {
    const b = z.object({
      fileId: z.string().refine(isId), title: z.string().trim().min(1, 'Give the request a title.').max(120), message: z.string().trim().max(2000).default(''), ordered: z.boolean().default(false), certId: z.string().nullish(), expiresDays: z.number().int().min(0).max(365).default(30),
      recipients: z.array(z.object({ name: z.string().trim().min(1, 'Every signer needs a name.').max(100), email: z.union([z.literal(''), z.email('One of the email addresses is not valid.')]).default(''), company: z.string().max(100).default('') })).min(1, 'Add at least one signer.').max(30),
      fields: z.array(Field).min(1, 'Place at least one field on the document.').max(1000),
    }).parse(await c.req.json());
    const f = getFile(b.fileId);
    if (!f || f.ext !== 'pdf' || f.deleted_at) throw new Http(404, 'Choose a PDF to sign.');
    if (b.fields.some((x) => x.recipient >= b.recipients.length)) throw new Http(400, 'A field belongs to a signer who is not in the list.');
    const idle = b.recipients.find((_, i) => !b.fields.some((x) => x.recipient === i));
    if (idle) throw new Http(400, `${idle.name} has no fields to fill in.`);
    if (b.certId && !get('SELECT 1 FROM certificates WHERE id=?', b.certId)) throw new Http(404, 'That certificate no longer exists.');
    const e = id();
    tx(() => {
      run(`INSERT INTO envelopes(id,title,message,file_id,sha256,ordered,status,cert_id,created,expires) VALUES(?,?,?,?,?,?,'sent',?,?,?)`, e, b.title, b.message, f.id, f.sha256, b.ordered ? 1 : 0, b.certId ?? null, Date.now(), b.expiresDays ? Date.now() + b.expiresDays * 86400_000 : null);
      run('UPDATE files SET expires_at=NULL WHERE id=?', f.id);
      const rid = b.recipients.map((r, i) => {
        const x = id(), t = token(24);
        run(`INSERT INTO recipients(id,envelope_id,name,email,company,ord,token_hash,token,status) VALUES(?,?,?,?,?,?,?,?,'waiting')`, x, e, r.name, r.email, r.company, i, sha256(t), seal(t));
        return x;
      });
      for (const x of b.fields) run('INSERT INTO fields(id,envelope_id,recipient_id,type,page,x,y,w,h,label,required) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id(), e, rid[x.recipient], x.type, x.page, x.x, x.y, x.w, x.h, x.label, x.required ? 1 : 0);
      logEvent(e, get('SELECT name FROM owner')!.name, 'Request created', `document SHA-256 ${f.sha256}`, ipOf(c));
      invite(get('SELECT * FROM envelopes WHERE id=?', e)!);
    });
    return c.json(envView(get('SELECT * FROM envelopes WHERE id=?', e), true));
  })
  .post('/:id/remind', (c) => {
    limit(`remind:${c.req.param('id')}`, 3, 3600_000);
    const e = get(`SELECT * FROM envelopes WHERE id=? AND status='sent'`, c.req.param('id'));
    if (!e) throw new Http(409, 'This request is no longer open.');
    if (!mailReady()) throw new Http(503, 'Email is awaiting configuration. Copy the link and send it yourself, or set SMTP_URL.');
    for (const r of currentSigners(e)) run('UPDATE recipients SET emailed=NULL WHERE id=?', r.id);
    invite(e);
    return c.json({ ok: true });
  })
  .post('/:id/cancel', (c) => {
    if (!run(`UPDATE envelopes SET status='cancelled' WHERE id=? AND status='sent'`, c.req.param('id')).changes) throw new Http(409, 'This request is no longer open.');
    logEvent(c.req.param('id'), get('SELECT name FROM owner')!.name, 'Request cancelled', '', ipOf(c));
    return c.json({ ok: true });
  })
  .delete('/:id', (c) => {
    if (get(`SELECT 1 FROM envelopes WHERE id=? AND status='finishing'`, c.req.param('id'))) throw new Http(409, 'This request is being finished. Try again in a moment.');
    run('DELETE FROM envelopes WHERE id=?', c.req.param('id'));
    return c.json({ ok: true });
  });

function signer(c: Context) {
  const r = get('SELECT * FROM recipients WHERE token_hash=?', sha256(c.req.param('token') ?? ''));
  if (!r) {
    limit(`sign404:${ipOf(c)}`, 60, 10 * 60_000);
    throw new Http(404, 'This signing link does not exist, or the request was deleted.');
  }
  return { r, e: get('SELECT * FROM envelopes WHERE id=?', r.envelope_id)! };
}
function mustBeOpen(e: any, r: any) {
  if (e.status === 'cancelled') throw new Http(410, 'The sender has cancelled this request.');
  if (e.status === 'declined') throw new Http(410, 'This request was declined.');
  if (e.status === 'sent' && e.expires && e.expires < Date.now()) throw new Http(410, 'This request has expired. Ask the sender for a new one.');
  if (r.signed) return;
  if (!currentSigners(e).some((x) => x.id === r.id)) throw new Http(403, 'It is not your turn yet. Someone else needs to sign first.', 'wait');
}

/** What a person holding a signing link can do. Nothing here needs, or gives, an account. */
export const publicSign = new Hono()
  .get('/:token', (c) => {
    const { r, e } = signer(c);
    mustBeOpen(e, r);
    if (!r.viewed) {
      run('UPDATE recipients SET viewed=? WHERE id=?', Date.now(), r.id);
      logEvent(e.id, r.name, 'Opened the document', '', ipOf(c));
    }
    const done = e.status === 'completed' && e.final_file_id && getFile(e.final_file_id);
    return c.json({
      title: e.title, message: e.message, from: get('SELECT name FROM owner')!.name, sealed: !!e.cert_id, name: r.name, company: r.company, signed: r.signed, status: e.status,
      final: done ? { name: done.name, url: signUrl(done.id, { ttl: 3600_000 }) } : null,
      fields: all('SELECT id,recipient_id,type,page,x,y,w,h,label,required,value FROM fields WHERE envelope_id=?', e.id).filter((f) => f.recipient_id === r.id || f.value).map((f) => ({ ...f, recipient_id: undefined, mine: f.recipient_id === r.id, required: !!f.required, value: f.value ? open(f.value).toString() : null })),
    });
  })
  .get('/:token/document', (c) => {
    const { r, e } = signer(c);
    mustBeOpen(e, r);
    const f = getFile(e.file_id);
    if (!f) throw new Http(404, 'The document is no longer available.');
    return serve(c.req.raw, f, { inline: true });
  })
  .post('/:token/decline', async (c) => {
    const { r, e } = signer(c);
    mustBeOpen(e, r);
    if (r.signed || e.status !== 'sent') throw new Http(409, 'This has already been signed.');
    const { reason } = z.object({ reason: z.string().trim().max(500).default('') }).parse(await c.req.json());
    run(`UPDATE recipients SET status='declined', reason=? WHERE id=?`, reason, r.id);
    run(`UPDATE envelopes SET status='declined' WHERE id=?`, e.id);
    logEvent(e.id, r.name, 'Declined to sign', reason, ipOf(c));
    notify('error', `${r.name} declined: ${e.title}`, reason, `/sign?request=${e.id}`);
    return c.json({ ok: true });
  })
  .post('/:token', async (c) => {
    limit(`sign:${sha256(c.req.param('token')).slice(0, 16)}`, 30, 10 * 60_000);
    const b = z.object({ consent: z.literal(true, 'Tick the box to agree to sign electronically.'), values: z.record(z.string(), z.string().max(3_000_000)) }).parse(await c.req.json());
    const { r, e } = signer(c);
    mustBeOpen(e, r);
    if (r.signed || e.status !== 'sent') throw new Http(409, 'You have already signed this.');
    const mine = all('SELECT * FROM fields WHERE envelope_id=? AND recipient_id=?', e.id, r.id);
    for (const f of mine) {
      const v = b.values[f.id] ?? '';
      if (f.required && (!v || (f.type === 'checkbox' && v !== 'true'))) throw new Http(400, `Please complete ${f.label || `the ${f.type} field`} on page ${f.page + 1}.`);
      if (v && (f.type === 'signature' || f.type === 'initials') && !Png.safeParse(v).success) throw new Http(400, 'The signature image could not be read.');
      if (f.type !== 'signature' && f.type !== 'initials' && v.length > 500) throw new Http(400, 'One of the answers is too long.');
    }
    const left = tx(() => {
      if (!run(`UPDATE recipients SET signed=?, status='signed' WHERE id=? AND signed IS NULL`, Date.now(), r.id).changes) throw new Http(409, 'You have already signed this.');
      for (const f of mine) run('UPDATE fields SET value=? WHERE id=?', b.values[f.id] ? seal(b.values[f.id]) : null, f.id);
      logEvent(e.id, r.name, 'Agreed to sign electronically and signed', '', ipOf(c));
      const n = get<{ n: number }>('SELECT COUNT(*) n FROM recipients WHERE envelope_id=? AND signed IS NULL', e.id)!.n;
      if (!n) run(`UPDATE envelopes SET status='finishing' WHERE id=?`, e.id);
      return n;
    });
    if (left) {
      invite(e);
      notify('done', `${r.name} signed: ${e.title}`, `${left} still to sign`, `/sign?request=${e.id}`);
    } else enqueue('sign.finalise', [e.file_id], { envelope: e.id }, { priority: 8 });
    return c.json({ ok: true, left });
  });

export const envFile = (e: any) => publicFile(getFile(e.file_id)!);
