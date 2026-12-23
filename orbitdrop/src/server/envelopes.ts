import { config } from './config';
import { all, get, notify, run } from './db';
import { open, sha256 } from './crypto';
import { queueMail } from './mail';

/** Each event includes the hash of the one before it, so a removed or edited line breaks the chain. */
export function logEvent(env: string, actor: string, event: string, detail = '', ip = '') {
  const prev = get<{ hash: string }>('SELECT hash FROM envelope_events WHERE envelope_id=? ORDER BY id DESC LIMIT 1', env)?.hash ?? '';
  const at = Date.now();
  run('INSERT INTO envelope_events(envelope_id,at,actor,event,detail,ip,prev,hash) VALUES(?,?,?,?,?,?,?,?)', env, at, actor, event, detail, ip, prev, sha256(JSON.stringify([prev, env, at, actor, event, detail, ip])));
}
export function chainIntact(env: string) {
  let prev = '';
  return all('SELECT * FROM envelope_events WHERE envelope_id=? ORDER BY id', env).every((e) => {
    const ok = e.prev === prev && e.hash === sha256(JSON.stringify([prev, env, e.at, e.actor, e.event, e.detail, e.ip]));
    prev = e.hash;
    return ok;
  });
}
export const signLink = (r: { token: Buffer }) => `${config.appUrl}/sign/${open(r.token).toString()}`;

/** People who may sign now: everyone still waiting, or only the lowest position when the order matters. */
export function currentSigners(env: { id: string; ordered: number }) {
  const waiting = all('SELECT * FROM recipients WHERE envelope_id=? AND signed IS NULL ORDER BY ord', env.id);
  return env.ordered && waiting.length ? waiting.filter((r) => r.ord === waiting[0].ord) : waiting;
}
export function invite(env: { id: string; title: string; message: string; ordered: number }) {
  const from = get<{ name: string }>('SELECT name FROM owner WHERE id=1')!.name;
  for (const r of currentSigners(env)) {
    if (r.emailed) continue;
    if (queueMail(r.email, `Please sign: ${env.title}`, `Hello ${r.name},\n\n${from} has asked you to sign "${env.title}".\n${env.message ? `\n${env.message}\n` : ''}\nOpen the document here:\n${signLink(r)}\n\nThis link is personal to you. Please do not forward it.\n`)) {
      run('UPDATE recipients SET emailed=? WHERE id=?', Date.now(), r.id);
      logEvent(env.id, 'OrbitDrop', 'Invitation queued', r.email);
    }
  }
}
export function completeEnvelope(envId: string, fileId: string) {
  const env = get('SELECT * FROM envelopes WHERE id=?', envId);
  if (!env) return;
  run(`UPDATE envelopes SET status='completed', final_file_id=?, completed=? WHERE id=?`, fileId, Date.now(), envId);
  run('UPDATE files SET expires_at=NULL WHERE id=?', fileId);
  const hash = get<{ sha256: string }>('SELECT sha256 FROM files WHERE id=?', fileId)!.sha256;
  logEvent(envId, 'OrbitDrop', 'Completed', `final document SHA-256 ${hash}`);
  notify('done', `Signed by everyone: ${env.title}`, '', `/sign?request=${envId}`);
  for (const r of all('SELECT * FROM recipients WHERE envelope_id=?', envId)) queueMail(r.email, `Completed: ${env.title}`, `Hello ${r.name},\n\nEveryone has signed "${env.title}". You can view and download the finished document here:\n${signLink(r)}\n`);
}
