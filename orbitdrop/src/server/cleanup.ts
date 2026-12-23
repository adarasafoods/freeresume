import { all, run } from './db';
import { destroyFile, driver } from './storage';
import { settings } from './settings';

export async function dropUpload(id: string) {
  const blobs = all<{ blob_key: string }>('SELECT blob_key FROM upload_chunks WHERE upload_id=?', id);
  run('DELETE FROM uploads WHERE id=?', id);
  for (const b of blobs) await driver.del(b.blob_key).catch(() => {});
}

/** Everything that expires, in one place. Runs every minute in the worker. */
export async function cleanup(now = Date.now()) {
  const active = `NOT EXISTS (SELECT 1 FROM jobs, json_each(jobs.inputs) e WHERE e.value=files.id AND jobs.status NOT IN ('completed','failed','cancelled'))
    AND NOT EXISTS (SELECT 1 FROM envelopes v WHERE v.file_id=files.id AND v.status='sent')`;
  for (const f of all<{ id: string }>(`SELECT id FROM files WHERE expires_at<? AND ${active}`, now)) await destroyFile(f.id);
  for (const f of all<{ id: string }>(`SELECT id FROM files WHERE deleted_at<? AND ${active}`, now - settings().trashDays * 86400_000)) await destroyFile(f.id);
  for (const u of all<{ id: string }>('SELECT id FROM uploads WHERE expires<?', now)) await dropUpload(u.id);
  run('DELETE FROM sessions WHERE expires<?', now);
  run('DELETE FROM challenges WHERE expires<?', now);
  run('DELETE FROM rate WHERE reset<?', now);
  run('DELETE FROM grants WHERE expires<?', now);
  // Internal jobs (previews, inspections) hold results only the open page needed.
  run(`DELETE FROM batches WHERE internal=1 AND created<? AND NOT EXISTS (SELECT 1 FROM jobs WHERE batch_id=batches.id AND status NOT IN ('completed','failed','cancelled'))`, now - 6 * 3600_000);
  run(`UPDATE jobs SET options=x'' WHERE finished<? AND length(options)>0`, now - 24 * 3600_000);
  run('DELETE FROM audit WHERE at<?', now - 365 * 86400_000);
  run('DELETE FROM notifications WHERE at<?', now - 60 * 86400_000);
}
