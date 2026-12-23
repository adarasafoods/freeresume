import path from 'node:path';
import fs from 'node:fs';

try {
  process.loadEnvFile?.(path.resolve('.env'));
} catch {
  /* .env is optional */
}

const int = (name: string, fallback: number) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const root = process.env.ORBIT_ROOT || process.cwd();
const dataDir = path.resolve(root, process.env.ORBIT_DATA_DIR || 'data');

export const config = {
  root,
  dataDir,
  tmpDir: path.join(dataDir, 'tmp'),
  blobDir: path.join(dataDir, 'blobs'),
  modelDir: path.resolve(root, process.env.ORBIT_MODEL_DIR || 'models'),
  appUrl: (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, ''),
  masterKey: process.env.ORBIT_MASTER_KEY || '',
  setupCode: process.env.ORBIT_SETUP_CODE || '',
  trustProxy: process.env.TRUST_PROXY === '1',
  maxFileBytes: int('MAX_FILE_MB', 5120) * 1024 * 1024,
  storageQuotaBytes: int('STORAGE_QUOTA_GB', 50) * 1024 ** 3,
  chunkBytes: int('UPLOAD_CHUNK_MB', 8) * 1024 * 1024,
  concurrency: int('WORKER_CONCURRENCY', 2),
  jobTimeoutMs: int('JOB_TIMEOUT_MIN', 60) * 60_000,
  python: process.env.ORBIT_PYTHON || (fs.existsSync(path.join(root, '.venv/bin/python')) ? path.join(root, '.venv/bin/python') : 'python3'),
  chromium: process.env.CHROMIUM_PATH || '',
  clamdHost: process.env.CLAMD_HOST || '',
  clamdPort: int('CLAMD_PORT', 3310),
  tsaUrl: process.env.ORBIT_TSA_URL || '',
  s3: process.env.S3_BUCKET
    ? {
        bucket: process.env.S3_BUCKET,
        region: process.env.S3_REGION || 'us-east-1',
        endpoint: process.env.S3_ENDPOINT || undefined,
        accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
      }
    : null,
  smtp: process.env.SMTP_URL ? { url: process.env.SMTP_URL, from: process.env.SMTP_FROM || 'OrbitDrop <orbitdrop@localhost>' } : null,
};

for (const d of [config.dataDir, config.tmpDir, config.blobDir]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
