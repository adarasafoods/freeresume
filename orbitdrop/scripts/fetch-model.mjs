// Downloads the background-removal model from the npm registry and assembles it into models/isnet.onnx.
// It is AGPL-3.0 (IMG.LY) with IS-Net weights, so it is fetched here rather than kept in this repository.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PKG = '@imgly/background-removal-node@1.4.5';
const out = path.resolve(process.env.ORBIT_MODEL_DIR || 'models', 'isnet.onnx');
if (fs.existsSync(out)) {
  console.log(`${out} is already there.`);
  process.exit(0);
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-model-'));
try {
  console.log(`Downloading ${PKG} (about 130 MB)...`);
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', PKG, '--json', '--pack-destination', tmp], { encoding: 'utf8' }));
  execFileSync('tar', ['xzf', path.join(tmp, filename), '-C', tmp]);
  const dist = path.join(tmp, 'package', 'dist');
  const { chunks } = JSON.parse(fs.readFileSync(path.join(dist, 'resources.json'), 'utf8'))['/models/medium'];
  const parts = chunks.map((c) => {
    const b = fs.readFileSync(path.join(dist, c.hash));
    if (crypto.createHash('sha256').update(b).digest('hex') !== c.hash) throw new Error(`Checksum mismatch in ${c.hash}`);
    return b;
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out + '.part', Buffer.concat(parts));
  fs.renameSync(out + '.part', out);
  console.log(`Saved ${out}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
