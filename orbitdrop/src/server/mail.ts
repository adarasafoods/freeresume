import nodemailer from 'nodemailer';
import { config } from './config';
import { all, run } from './db';
import { id, open, seal } from './crypto';

export const mailReady = () => !!config.smtp;
/** Mail is queued, then sent by the web process, so a mail server outage never blocks signing. */
export function queueMail(to: string, subject: string, body: string) {
  if (!config.smtp || !to) return false;
  run('INSERT INTO outbox(id,recipient,subject,body,next,created) VALUES(?,?,?,?,?,?)', id(), to, subject, seal(body), Date.now(), Date.now());
  return true;
}
let busy = false;
export async function sendMail() {
  if (!config.smtp || busy) return;
  busy = true;
  try {
    const due = all('SELECT * FROM outbox WHERE sent IS NULL AND attempts<8 AND next<=? LIMIT 20', Date.now());
    if (!due.length) return;
    const t = nodemailer.createTransport(config.smtp.url);
    for (const m of due) {
      try {
        await t.sendMail({ from: config.smtp.from, to: m.recipient, subject: m.subject, text: open(m.body).toString() });
        run(`UPDATE outbox SET sent=?, body=x'', error=NULL WHERE id=?`, Date.now(), m.id);
      } catch (e) {
        run('UPDATE outbox SET attempts=attempts+1, next=?, error=? WHERE id=?', Date.now() + 60_000 * 2 ** m.attempts, (e as Error).message.slice(0, 300), m.id);
      }
    }
    t.close();
  } finally {
    busy = false;
  }
}
