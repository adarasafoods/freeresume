import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Each test file gets its own empty data folder, so files can run side by side.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-test-'));
Object.assign(process.env, { ORBIT_DATA_DIR: dir, ORBIT_MASTER_KEY: crypto.randomBytes(32).toString('base64'), APP_URL: 'http://localhost:3000', UPLOAD_CHUNK_MB: '1', WORKER_CONCURRENCY: '2', S3_BUCKET: '', SMTP_URL: process.env.SMTP_URL ?? '', ...(process.env.CLAMD_HOST ? {} : { CLAMD_HOST: '' }) });
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
