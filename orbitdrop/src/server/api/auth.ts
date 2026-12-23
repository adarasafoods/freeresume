import { Hono, type Context } from 'hono';
import { deleteCookie, setCookie } from 'hono/cookie';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { z } from 'zod';
import { config } from '../config';
import { all, audit, get, run } from '../db';
import { hashPassword, id, safeEqual, sha256, token, verifyPassword } from '../crypto';
import { COOKIE, Http, ipOf, limit, secure, session, unlimit } from './util';

const DAY = 86400_000;
const rpID = new URL(config.appUrl).hostname;
const origin = new URL(config.appUrl).origin;
const Password = z.string().min(10, 'Use at least 10 characters.').max(200);
let dummy: Promise<string> | undefined;

function start(c: Context) {
  const t = token(32);
  const now = Date.now();
  run('INSERT INTO sessions(hash,created,last_seen,expires,ua,ip) VALUES(?,?,?,?,?,?)', sha256(t), now, now, now + 30 * DAY, (c.req.header('user-agent') ?? '').slice(0, 300), ipOf(c));
  setCookie(c, COOKIE, t, { httpOnly: true, sameSite: 'Lax', path: '/', secure, maxAge: 30 * 86400 });
}
const challenge = (value: string) => {
  const cid = id();
  run('INSERT INTO challenges(id,challenge,expires) VALUES(?,?,?)', cid, value, Date.now() + 5 * 60_000);
  return cid;
};
const takeChallenge = (cid: string) => {
  const r = get<{ challenge: string; expires: number }>('DELETE FROM challenges WHERE id=? RETURNING *', cid);
  if (!r || r.expires < Date.now()) throw new Http(400, 'That took too long. Try again.');
  return r.challenge;
};

export const publicAuth = new Hono()
  .get('/state', (c) => c.json({ setup: !get('SELECT 1 FROM owner'), needsCode: !!config.setupCode || process.env.NODE_ENV === 'production', signedIn: !!session(c), passkeys: get<{ n: number }>('SELECT COUNT(*) n FROM passkeys')!.n > 0 }))
  .post('/setup', async (c) => {
    limit(`setup:${ipOf(c)}`, 10, 15 * 60_000);
    if (get('SELECT 1 FROM owner')) throw new Http(409, 'OrbitDrop is already set up. Sign in instead.');
    const b = z.object({ email: z.email('Enter a valid email address.'), name: z.string().trim().min(1, 'Enter your name.').max(100), password: Password, code: z.string().max(200).default('') }).parse(await c.req.json());
    // Stops a stranger claiming a freshly deployed server before its owner does.
    const code = config.setupCode;
    if (!code && process.env.NODE_ENV === 'production') throw new Http(403, 'Set ORBIT_SETUP_CODE in the server settings (.env) and restart, then enter it here.');
    if (code && !safeEqual(sha256(b.code), sha256(code))) throw new Http(403, 'The setup code is not correct.');
    const r = run('INSERT OR IGNORE INTO owner(id,email,name,password_hash,created) VALUES(1,?,?,?,?)', b.email.toLowerCase(), b.name, await hashPassword(b.password), Date.now());
    if (!r.changes) throw new Http(409, 'OrbitDrop is already set up. Sign in instead.');
    audit('Account created', '', ipOf(c));
    start(c);
    return c.json({ ok: true });
  })
  .post('/login', async (c) => {
    const b = z.object({ email: z.string().max(200), password: z.string().max(200) }).parse(await c.req.json());
    const key = `login:${ipOf(c)}`;
    limit(key, 10, 15 * 60_000);
    const o = get('SELECT * FROM owner WHERE id=1');
    const match = o?.email === b.email.trim().toLowerCase();
    // Same work either way, so timing does not reveal whether the address is right.
    const ok = await verifyPassword(b.password, match ? o.password_hash : await (dummy ??= hashPassword(token())));
    if (!match || !ok) {
      audit('Failed sign-in', '', ipOf(c));
      throw new Http(401, 'The email or password is not correct.');
    }
    unlimit(key);
    audit('Signed in', 'password', ipOf(c));
    start(c);
    return c.json({ ok: true });
  })
  .post('/passkey/options', async (c) => {
    limit(`pk:${ipOf(c)}`, 60, 15 * 60_000);
    const o = await generateAuthenticationOptions({ rpID, userVerification: 'preferred', allowCredentials: all('SELECT id,transports FROM passkeys').map((p) => ({ id: p.id, transports: JSON.parse(p.transports) })) });
    return c.json({ id: challenge(o.challenge), options: o });
  })
  .post('/passkey/login', async (c) => {
    limit(`pk:${ipOf(c)}`, 60, 15 * 60_000);
    const b = (await c.req.json()) as { id: string; response: any };
    const expected = takeChallenge(String(b.id));
    const p = get('SELECT * FROM passkeys WHERE id=?', String(b.response?.id));
    if (!p) throw new Http(401, 'That passkey is not registered here.');
    const v = await verifyAuthenticationResponse({ response: b.response, expectedChallenge: expected, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false, credential: { id: p.id, publicKey: new Uint8Array(p.public_key), counter: p.counter, transports: JSON.parse(p.transports) } }).catch(() => ({ verified: false as const, authenticationInfo: null }));
    if (!v.verified || !v.authenticationInfo) throw new Http(401, 'The passkey could not be verified.');
    run('UPDATE passkeys SET counter=?, last_used=? WHERE id=?', v.authenticationInfo.newCounter, Date.now(), p.id);
    audit('Signed in', `passkey ${p.name}`, ipOf(c));
    start(c);
    return c.json({ ok: true });
  });

export const account = new Hono()
  .post('/logout', (c) => {
    run('DELETE FROM sessions WHERE hash=?', session(c)!.hash);
    deleteCookie(c, COOKIE, { path: '/', secure });
    return c.json({ ok: true });
  })
  .get('/', (c) => {
    const o = get('SELECT email,name,company,created FROM owner WHERE id=1')!;
    const cur = session(c)!.hash;
    return c.json({ ...o, passkeys: all('SELECT id,name,created,last_used lastUsed FROM passkeys ORDER BY created'), sessions: all('SELECT hash,created,last_seen lastSeen,ua,ip FROM sessions WHERE expires>? ORDER BY last_seen DESC', Date.now()).map((s) => ({ ...s, hash: undefined, id: s.hash.slice(0, 16), current: s.hash === cur })) });
  })
  .patch('/', async (c) => {
    const b = z.object({ name: z.string().trim().min(1).max(100), company: z.string().trim().max(100), email: z.email('Enter a valid email address.') }).partial().parse(await c.req.json());
    const o = get('SELECT * FROM owner WHERE id=1')!;
    run('UPDATE owner SET name=?, company=?, email=? WHERE id=1', b.name ?? o.name, b.company ?? o.company, b.email?.toLowerCase() ?? o.email);
    return c.json({ ok: true });
  })
  .post('/password', async (c) => {
    limit('pwchange', 10, 15 * 60_000);
    const b = z.object({ current: z.string().max(200), next: Password }).parse(await c.req.json());
    if (!(await verifyPassword(b.current, get('SELECT password_hash h FROM owner')!.h))) throw new Http(403, 'Your current password is not correct.');
    run('UPDATE owner SET password_hash=? WHERE id=1', await hashPassword(b.next));
    run('DELETE FROM sessions WHERE hash<>?', session(c)!.hash);
    audit('Password changed', 'other devices signed out', ipOf(c));
    return c.json({ ok: true });
  })
  .delete('/sessions/:id', (c) => {
    run('DELETE FROM sessions WHERE substr(hash,1,16)=?', c.req.param('id'));
    return c.json({ ok: true });
  })
  .post('/passkeys/options', async (c) => {
    const o = get('SELECT email,name FROM owner')!;
    const r = await generateRegistrationOptions({ rpName: 'OrbitDrop', rpID, userName: o.email, userDisplayName: o.name, userID: new TextEncoder().encode('owner'), attestationType: 'none', authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' }, excludeCredentials: all('SELECT id FROM passkeys').map((p) => ({ id: p.id })) });
    return c.json({ id: challenge(r.challenge), options: r });
  })
  .post('/passkeys', async (c) => {
    const b = (await c.req.json()) as { id: string; response: any; name?: string };
    const v = await verifyRegistrationResponse({ response: b.response, expectedChallenge: takeChallenge(String(b.id)), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false }).catch(() => null);
    if (!v?.verified || !v.registrationInfo) throw new Http(400, 'The passkey could not be verified. Check that you opened OrbitDrop at its configured address.');
    const k = v.registrationInfo.credential;
    run('INSERT INTO passkeys(id,public_key,counter,transports,name,created) VALUES(?,?,?,?,?,?)', k.id, Buffer.from(k.publicKey), k.counter, JSON.stringify(k.transports ?? []), String(b.name || 'Passkey').slice(0, 60), Date.now());
    audit('Passkey added', '', ipOf(c));
    return c.json({ ok: true });
  })
  .delete('/passkeys/:id', (c) => {
    run('DELETE FROM passkeys WHERE id=?', c.req.param('id'));
    audit('Passkey removed', '', ipOf(c));
    return c.json({ ok: true });
  });
