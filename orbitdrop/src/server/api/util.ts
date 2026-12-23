import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { config } from '../config';
import { get, run } from '../db';
import { hmac, safeEqual, sha256, token } from '../crypto';
import { all as rows } from '../db';

export class Http extends Error {
  constructor(readonly status: 400 | 401 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 503 | 507, message: string, readonly code?: string) {
    super(message);
  }
}
export const secure = config.appUrl.startsWith('https://');
export const COOKIE = secure ? '__Host-orbit' : 'orbit_session';

/** Without a trusted proxy the header is whatever the client typed, so it is not used. */
export const ipOf = (c: Context) => (config.trustProxy ? (c.req.header('x-forwarded-for')?.split(',').pop()?.trim() ?? '') : '');

export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const r = get<{ n: number; reset: number }>(
    `INSERT INTO rate(key,n,reset) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN reset<? THEN 1 ELSE n+1 END, reset=CASE WHEN reset<? THEN excluded.reset ELSE reset END RETURNING n,reset`,
    key, now + windowMs, now, now,
  )!;
  if (r.n > max) throw new Http(429, `Too many attempts. Try again in ${Math.max(1, Math.ceil((r.reset - now) / 60_000))} min.`);
}
export const unlimit = (key: string) => run('DELETE FROM rate WHERE key=?', key);

export function session(c: Context) {
  const t = getCookie(c, COOKIE);
  if (!t) return null;
  const s = get('SELECT * FROM sessions WHERE hash=? AND expires>?', sha256(t), Date.now());
  if (s && Date.now() - s.last_seen > 60_000) run('UPDATE sessions SET last_seen=? WHERE hash=?', Date.now(), s.hash);
  return s ?? null;
}

/** Short-lived, unguessable download address. "s" ties it to a share link so revoking the link kills it. */
export function signUrl(fileId: string, o: { ttl?: number; inline?: boolean; share?: string; kind?: string; pass?: string } = {}) {
  const exp = Date.now() + (o.ttl ?? 10 * 60_000);
  const q = { e: String(exp), d: o.inline ? 'i' : 'a', n: token(9), ...(o.share ? { s: o.share } : {}), ...(o.kind ? { k: o.kind } : {}), ...(o.pass ? { p: o.pass } : {}) };
  const p = new URLSearchParams(q);
  p.set('sig', hmac(`dl:${fileId}:${p}`));
  return `/api/dl/${fileId}?${p}`;
}
export function checkUrl(fileId: string, url: string) {
  const p = new URL(url).searchParams;
  const sig = p.get('sig') ?? '';
  p.delete('sig');
  if (!safeEqual(sig, hmac(`dl:${fileId}:${p}`))) throw new Http(403, 'This download link is not valid.');
  if (Number(p.get('e')) < Date.now()) throw new Http(410, 'This download link has expired. Go back and download again.');
  return { inline: p.get('d') === 'i', nonce: p.get('n')!, share: p.get('s'), kind: p.get('k'), pass: p.get('p'), expires: Number(p.get('e')) };
}

export const isId = (s: string) => /^[a-f0-9]{24}$/.test(s);
export const folderPath = (fid: string | null) => {
  const out: { id: string; name: string }[] = [];
  for (let f = fid; f; ) {
    const r = rows('SELECT id,name,parent_id FROM folders WHERE id=?', f)[0];
    if (!r || out.length > 50) break;
    out.unshift({ id: r.id, name: r.name });
    f = r.parent_id;
  }
  return out;
};
