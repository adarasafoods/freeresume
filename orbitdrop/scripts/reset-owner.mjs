// Clears the sign-in details so the owner can set up again. Files, links and certificates stay.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
try { process.loadEnvFile('.env'); } catch { /* optional */ }
const file = path.resolve(process.env.ORBIT_DATA_DIR || 'data', 'orbit.db');
if (!fs.existsSync(file)) { console.error(`No database at ${file}.`); process.exit(1); }
const db = new Database(file);
db.transaction(() => { for (const t of ['sessions', 'passkeys', 'owner']) db.prepare(`DELETE FROM ${t}`).run(); })();
console.log('Done. Open OrbitDrop and create the account again with your setup code. Settings return to their defaults.');
