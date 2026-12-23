import fs from 'node:fs';
import path from 'node:path';
import { config } from '../server/config';
import { get, kvSet } from '../server/db';
import { claim, recoverLost } from '../server/jobs';
import { cleanup } from '../server/cleanup';
import { LEASE, runJob } from './run';
import { probe } from './exec';

const caps = probe();
const beat = () => kvSet('worker', { ...caps, pid: process.pid, at: Date.now(), concurrency: config.concurrency });
beat();
const missing = Object.entries(caps.engines).filter(([, v]) => !v).map(([k]) => k);
console.log(`Worker ready. ${missing.length ? `Not configured: ${missing.join(', ')}.` : 'All engines found.'}${caps.isolated ? ' Engines run without network access.' : ' Engines are NOT network-isolated here: see docs/SECURITY.md.'}`);

const running = new Set<Promise<void>>();
let stopping = false;
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => (stopping = true));
setInterval(beat, 5000);
setInterval(recoverLost, 5000);
setInterval(() => void cleanup().catch((e) => console.error('[cleanup]', e.message)), 60_000);
// Scratch folders left by a crash hold decrypted files, so they go first.
for (const d of fs.readdirSync(config.tmpDir)) if (d.startsWith('job-') && !get('SELECT 1 FROM jobs WHERE id=? AND lease>?', d.split('-')[1], Date.now())) fs.rmSync(path.join(config.tmpDir, d), { recursive: true, force: true });
recoverLost();
void cleanup();

while (!stopping) {
  const j = running.size < config.concurrency ? claim(LEASE) : undefined;
  if (j) {
    const p = runJob(j).catch((e) => console.error('[worker]', e)).finally(() => running.delete(p));
    running.add(p);
  } else await new Promise((r) => setTimeout(r, 200));
}
await Promise.race([Promise.all(running), new Promise((r) => setTimeout(r, 20_000))]);
process.exit(0);
