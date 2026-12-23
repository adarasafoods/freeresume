import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { config } from '../config';
import { all, audit, get, notify, run, tx, type FileRow } from '../db';
import { hashPassword, hmac, id, open, safeEqual, seal, sha256, token, verifyPassword } from '../crypto';
import { getFile, publicFile } from '../storage';
import { zipTicket } from './files';
import { serve } from './serve';
import { checkUrl, Http, ipOf, isId, limit, session, signUrl } from './util';

const filesOf = (s: string) => all<FileRow>('SELECT f.* FROM files f JOIN share_files x ON x.file_id=f.id WHERE x.share_id=? AND f.deleted_at IS NULL ORDER BY f.name COLLATE NOCASE', s);
const stateOf = (s: any) => (s.revoked ? 'revoked' : s.expires && s.expires < Date.now() ? 'expired' : s.max_downloads && s.downloads >= s.max_downloads ? 'used up' : 'active');
const view = (s: any) => ({ id: s.id, title: s.title, message: s.message, visibility: s.visibility, hasPassword: !!s.password_hash, expires: s.expires, maxDownloads: s.max_downloads, downloads: s.downloads, views: s.views, created: s.created, state: stateOf(s), url: `${config.appUrl}/s/${open(s.token)}`, files: filesOf(s.id).map(publicFile) });

export const shares = new Hono()
  .get('/', (c) => c.json(all('SELECT * FROM shares ORDER BY created DESC LIMIT 200').map(view)))
  .post('/', async (c) => {
    const b = z.object({ fileIds: z.array(z.string().refine(isId)).min(1, 'Add a file to share.').max(2000), title: z.string().trim().max(120).default(''), message: z.string().trim().max(2000).default(''), visibility: z.enum(['public', 'private']).default('public'), password: z.string().max(200).default(''), expiresHours: z.number().min(0).max(24 * 365).default(168), maxDownloads: z.number().int().min(0).max(100000).default(0) }).parse(await c.req.json());
    const fs = b.fileIds.map(getFile).filter((f): f is FileRow => !!f && !f.deleted_at);
    if (fs.length !== b.fileIds.length) throw new Http(404, 'One of those files no longer exists.');
    const t = token(18), s = id();
    const pw = b.password ? await hashPassword(b.password) : null;
    const expires = b.expiresHours ? Date.now() + b.expiresHours * 3600_000 : null;
    tx(() => {
      run('INSERT INTO shares(id,title,message,token_hash,token,visibility,password_hash,expires,max_downloads,created) VALUES(?,?,?,?,?,?,?,?,?,?)', s, b.title || (fs.length === 1 ? fs[0].name : `${fs.length} files`), b.message, sha256(t), seal(t), b.visibility, pw, expires, b.maxDownloads || null, Date.now());
      for (const f of fs) {
        run('INSERT INTO share_files(share_id,file_id) VALUES(?,?)', s, f.id);
        // A temporary file must outlive the link that hands it out.
        if (f.expires_at && (!expires || f.expires_at < expires)) run('UPDATE files SET expires_at=? WHERE id=?', expires, f.id);
      }
    });
    audit('Share link created', `${fs.length} files`, ipOf(c));
    return c.json(view(get('SELECT * FROM shares WHERE id=?', s)));
  })
  .patch('/:id', async (c) => {
    const b = z.object({ expiresHours: z.number().min(0).max(24 * 365), maxDownloads: z.number().int().min(0).max(100000), password: z.string().max(200), visibility: z.enum(['public', 'private']) }).partial().parse(await c.req.json());
    const s = c.req.param('id');
    if (b.expiresHours !== undefined) run('UPDATE shares SET expires=? WHERE id=?', b.expiresHours ? Date.now() + b.expiresHours * 3600_000 : null, s);
    if (b.maxDownloads !== undefined) run('UPDATE shares SET max_downloads=? WHERE id=?', b.maxDownloads || null, s);
    if (b.password !== undefined) run('UPDATE shares SET password_hash=? WHERE id=?', b.password ? await hashPassword(b.password) : null, s);
    if (b.visibility) run('UPDATE shares SET visibility=? WHERE id=?', b.visibility, s);
    return c.json({ ok: true });
  })
  .post('/:id/revoke', (c) => {
    run('UPDATE shares SET revoked=? WHERE id=?', Date.now(), c.req.param('id'));
    audit('Share link turned off', '', ipOf(c));
    return c.json({ ok: true });
  })
  .delete('/:id', (c) => {
    run('DELETE FROM shares WHERE id=?', c.req.param('id'));
    return c.json({ ok: true });
  });

/** Proves the password was entered. Bound to the current hash, so changing the password locks everyone out again. */
const passFor = (s: any, exp: number) => `${exp}.${hmac(`share:${s.id}:${s.password_hash}:${exp}`)}`;
const passOk = (s: any, p: string | undefined | null) => {
  if (!s.password_hash) return true;
  const exp = Number(p?.split('.')[0]);
  return !!p && exp > Date.now() && safeEqual(p, passFor(s, exp));
};
function openShare(c: Context, needPass = true) {
  const s = get('SELECT * FROM shares WHERE token_hash=?', sha256(c.req.param('token') ?? ''));
  if (!s) {
    limit(`share404:${ipOf(c)}`, 60, 10 * 60_000);
    throw new Http(404, 'This link does not exist.');
  }
  const st = stateOf(s);
  if (st !== 'active') throw new Http(410, st === 'used up' ? 'This link has reached its download limit.' : st === 'expired' ? 'This link has expired.' : 'This link has been turned off.');
  if (s.visibility === 'private' && !session(c)) throw new Http(401, 'This is a private link. Sign in to open it.', 'signin');
  if (needPass && !passOk(s, c.req.header('x-share-pass'))) throw new Http(401, 'This link needs a password.', 'password');
  return s;
}
const count = (s: any, nonce: string, exp: number) =>
  tx(() => {
    // One download is one address. Resuming a broken transfer reuses its address and is not counted again.
    if (get('SELECT 1 FROM grants WHERE nonce=?', nonce)) return;
    if (!run('UPDATE shares SET downloads=downloads+1 WHERE id=? AND (max_downloads IS NULL OR downloads<max_downloads)', s.id).changes) throw new Http(410, 'This link has reached its download limit.');
    run('INSERT INTO grants(nonce,share_id,expires) VALUES(?,?,?)', nonce, s.id, exp);
    notify('share', `Downloaded: ${s.title}`, '', '/transfer');
  });

export const publicShare = new Hono()
  .get('/:token', (c) => {
    const s = openShare(c);
    run('UPDATE shares SET views=views+1 WHERE id=?', s.id);
    return c.json({ title: s.title, message: s.message, expires: s.expires, left: s.max_downloads ? s.max_downloads - s.downloads : null, files: filesOf(s.id).map((f) => ({ id: f.id, name: f.name, ext: f.ext, size: f.size, kind: f.kind, mime: f.mime, thumb: get(`SELECT 1 FROM derivatives WHERE file_id=? AND kind='thumb'`, f.id) ? signUrl(f.id, { inline: true, share: s.id, kind: 'thumb', ttl: 3600_000 }) : null })) });
  })
  .post('/:token/unlock', async (c) => {
    limit(`unlock:${sha256(c.req.param('token')).slice(0, 16)}`, 15, 10 * 60_000);
    const s = openShare(c, false);
    const b = z.object({ password: z.string().max(200) }).parse(await c.req.json());
    if (s.password_hash && !(await verifyPassword(b.password, s.password_hash))) throw new Http(403, 'That password is not correct.');
    return c.json({ pass: passFor(s, Date.now() + 2 * 3600_000) });
  })
  .post('/:token/download', async (c) => {
    const s = openShare(c);
    const { fileId } = z.object({ fileId: z.string().nullish() }).parse(await c.req.json());
    const fs = filesOf(s.id);
    if (fileId) {
      if (!fs.some((f) => f.id === fileId)) throw new Http(404, 'That file is not in this link.');
      return c.json({ url: signUrl(fileId, { share: s.id, ttl: 3600_000 }) });
    }
    count(s, token(9), Date.now() + 60_000);
    return c.json({ url: zipTicket(fs.map((f) => f.id), `${s.title.replace(/[/\\]/g, '_')}.zip`, true) });
  });

/** Signed download addresses, for the owner and for share links alike. */
export const downloads = new Hono().get('/:id', async (c) => {
  const f = getFile(c.req.param('id'));
  const u = checkUrl(c.req.param('id'), c.req.url);
  if (!f || f.deleted_at) throw new Http(404, 'That file no longer exists.');
  if (u.share) {
    const s = get('SELECT * FROM shares WHERE id=?', u.share);
    if (!s || s.revoked || (s.expires && s.expires < Date.now())) throw new Http(410, 'This link has expired or been turned off.');
    if (u.kind === 'thumb') {
      const d = get(`SELECT * FROM derivatives WHERE file_id=? AND kind='thumb'`, f.id);
      if (!d) throw new Http(404, 'No preview.');
      return serve(c.req.raw, { ...d, name: 'thumb.webp' }, { inline: true });
    }
    if (c.req.method !== 'HEAD') count(s, u.nonce, u.expires);
  }
  return serve(c.req.raw, f, { inline: u.inline });
});
