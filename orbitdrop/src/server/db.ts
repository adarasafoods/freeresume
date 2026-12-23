import Database from 'better-sqlite3';
import path from 'node:path';
import { config } from './config';

const g = globalThis as unknown as { __orbitDb?: Database.Database };

const SCHEMA = [
  /* 1: initial schema */ `
CREATE TABLE owner(id INTEGER PRIMARY KEY CHECK(id=1), email TEXT NOT NULL, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
CREATE TABLE sessions(hash TEXT PRIMARY KEY, created INTEGER, last_seen INTEGER, expires INTEGER, ua TEXT, ip TEXT);
CREATE TABLE passkeys(id TEXT PRIMARY KEY, public_key BLOB, counter INTEGER, transports TEXT, name TEXT, created INTEGER, last_used INTEGER);
CREATE TABLE challenges(id TEXT PRIMARY KEY, challenge TEXT, expires INTEGER);
CREATE TABLE rate(key TEXT PRIMARY KEY, n INTEGER, reset INTEGER);
CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT, updated INTEGER);
CREATE TABLE folders(id TEXT PRIMARY KEY, parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE, name TEXT NOT NULL, created INTEGER);
CREATE TABLE files(id TEXT PRIMARY KEY, folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL, name TEXT NOT NULL, ext TEXT NOT NULL,
  mime TEXT NOT NULL, kind TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, blob_key TEXT NOT NULL, wrapped_key BLOB NOT NULL,
  origin TEXT NOT NULL DEFAULT 'upload', job_id TEXT, favourite INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0,
  scan TEXT NOT NULL DEFAULT 'not_scanned', created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted_at INTEGER, expires_at INTEGER);
CREATE INDEX files_list ON files(deleted_at, created);
CREATE INDEX files_expiry ON files(expires_at) WHERE expires_at IS NOT NULL;
CREATE TABLE derivatives(file_id TEXT REFERENCES files(id) ON DELETE CASCADE, kind TEXT, mime TEXT, size INTEGER, blob_key TEXT, wrapped_key BLOB, PRIMARY KEY(file_id,kind));
CREATE TABLE uploads(id TEXT PRIMARY KEY, name TEXT, size INTEGER, folder_id TEXT, rel_path TEXT, chunk_size INTEGER, chunks INTEGER, temporary INTEGER, created INTEGER, expires INTEGER);
CREATE TABLE upload_chunks(upload_id TEXT REFERENCES uploads(id) ON DELETE CASCADE, n INTEGER, size INTEGER, blob_key TEXT, wrapped_key BLOB, PRIMARY KEY(upload_id,n));
CREATE TABLE batches(id TEXT PRIMARY KEY, tool TEXT, label TEXT, options TEXT, internal INTEGER NOT NULL DEFAULT 0, privacy INTEGER NOT NULL DEFAULT 0, created INTEGER);
CREATE TABLE jobs(id TEXT PRIMARY KEY, batch_id TEXT REFERENCES batches(id) ON DELETE CASCADE, tool TEXT, inputs TEXT, input_name TEXT, input_size INTEGER,
  options BLOB, status TEXT NOT NULL, progress REAL NOT NULL DEFAULT 0, message TEXT, error TEXT, outputs TEXT NOT NULL DEFAULT '[]', result BLOB,
  priority INTEGER NOT NULL DEFAULT 0, cancel INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, lease INTEGER,
  created INTEGER, started INTEGER, finished INTEGER);
CREATE INDEX jobs_queue ON jobs(status, priority, created);
CREATE INDEX jobs_batch ON jobs(batch_id);
CREATE TABLE presets(id TEXT PRIMARY KEY, tool TEXT, name TEXT, options TEXT, created INTEGER);
CREATE TABLE shares(id TEXT PRIMARY KEY, title TEXT, message TEXT, token_hash TEXT UNIQUE, token BLOB, visibility TEXT, password_hash TEXT, expires INTEGER, max_downloads INTEGER,
  downloads INTEGER NOT NULL DEFAULT 0, views INTEGER NOT NULL DEFAULT 0, revoked INTEGER, created INTEGER);
CREATE TABLE share_files(share_id TEXT REFERENCES shares(id) ON DELETE CASCADE, file_id TEXT REFERENCES files(id) ON DELETE CASCADE, PRIMARY KEY(share_id,file_id));
CREATE TABLE grants(nonce TEXT PRIMARY KEY, share_id TEXT REFERENCES shares(id) ON DELETE CASCADE, expires INTEGER);
CREATE TABLE signatures(id TEXT PRIMARY KEY, kind TEXT, name TEXT, png BLOB, created INTEGER);
CREATE TABLE certificates(id TEXT PRIMARY KEY, name TEXT, subject TEXT, issuer TEXT, not_after INTEGER, self_signed INTEGER, p12 BLOB, pass BLOB, created INTEGER);
CREATE TABLE envelopes(id TEXT PRIMARY KEY, title TEXT, message TEXT, file_id TEXT, sha256 TEXT, ordered INTEGER, status TEXT, cert_id TEXT, final_file_id TEXT, created INTEGER, completed INTEGER, expires INTEGER);
CREATE TABLE recipients(id TEXT PRIMARY KEY, envelope_id TEXT REFERENCES envelopes(id) ON DELETE CASCADE, name TEXT, email TEXT, company TEXT, ord INTEGER, token_hash TEXT UNIQUE, token BLOB,
  status TEXT, emailed INTEGER, viewed INTEGER, signed INTEGER, reason TEXT);
CREATE TABLE fields(id TEXT PRIMARY KEY, envelope_id TEXT REFERENCES envelopes(id) ON DELETE CASCADE, recipient_id TEXT, type TEXT, page INTEGER, x REAL, y REAL, w REAL, h REAL,
  label TEXT, required INTEGER, value BLOB);
CREATE TABLE envelope_events(id INTEGER PRIMARY KEY AUTOINCREMENT, envelope_id TEXT REFERENCES envelopes(id) ON DELETE CASCADE, at INTEGER, actor TEXT, event TEXT, detail TEXT, ip TEXT, prev TEXT, hash TEXT);
CREATE TABLE outbox(id TEXT PRIMARY KEY, recipient TEXT, subject TEXT, body BLOB, attempts INTEGER NOT NULL DEFAULT 0, next INTEGER, sent INTEGER, error TEXT, created INTEGER);
CREATE TABLE notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, title TEXT, body TEXT, link TEXT, read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, event TEXT, detail TEXT, ip TEXT);
`,
];

function connect() {
  const d = new Database(path.join(config.dataDir, 'orbit.db'), { timeout: 10_000 });
  d.pragma('journal_mode = WAL');
  d.pragma('synchronous = NORMAL');
  d.pragma('foreign_keys = ON');
  d.pragma('secure_delete = ON');
  d.transaction(() => {
    const v = d.pragma('user_version', { simple: true }) as number;
    for (let i = v; i < SCHEMA.length; i++) d.exec(SCHEMA[i]);
    if (v < SCHEMA.length) d.pragma(`user_version = ${SCHEMA.length}`);
  }).immediate();
  return d;
}
export const db = (g.__orbitDb ??= connect());

type P = unknown[];
export const all = <T = any>(sql: string, ...p: P) => db.prepare(sql).all(...p) as T[];
export const get = <T = any>(sql: string, ...p: P) => db.prepare(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: P) => db.prepare(sql).run(...p);
export const tx = <T>(fn: () => T): T => db.transaction(fn).immediate();

export const kvGet = <T>(key: string): T | undefined => {
  const r = get<{ value: string }>('SELECT value FROM kv WHERE key=?', key);
  return r && JSON.parse(r.value);
};
export const kvSet = (key: string, value: unknown) =>
  run('INSERT INTO kv(key,value,updated) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated', key, JSON.stringify(value), Date.now());
export const audit = (event: string, detail = '', ip = '') => run('INSERT INTO audit(at,event,detail,ip) VALUES(?,?,?,?)', Date.now(), event, detail, ip);
export const notify = (kind: string, title: string, body = '', link = '') =>
  run('INSERT INTO notifications(at,kind,title,body,link) VALUES(?,?,?,?,?)', Date.now(), kind, title, body, link);

export type FileRow = {
  id: string; folder_id: string | null; name: string; ext: string; mime: string; kind: string; size: number; sha256: string;
  blob_key: string; wrapped_key: Buffer; origin: string; job_id: string | null; favourite: number; hidden: number; scan: string;
  created: number; updated: number; deleted_at: number | null; expires_at: number | null;
};
