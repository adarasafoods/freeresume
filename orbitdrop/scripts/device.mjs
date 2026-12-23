// Runs the on-device version locally, the way Vercel serves it: pages and /convert on one address.
// ORBIT_ACCESS_CODE=<12 or more characters> node scripts/device.mjs   (after: npm run build:device)
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

const port = Number(process.env.PORT ?? 3000), web = port + 1000, conv = port + 2000;
if ((process.env.ORBIT_ACCESS_CODE ?? '').length < 12) { console.error('Set ORBIT_ACCESS_CODE to 12 or more characters.'); process.exit(1); }
const env = { ...process.env, ORBIT_DEVICE: '1', NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' };
const kids = [spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', String(web)], { env, stdio: 'inherit' }), spawn('node', ['--import', 'tsx', 'src/convert/server.ts'], { env: { ...env, PORT: String(conv) }, stdio: 'inherit' })];
const to = (u) => (u.split('?')[0] === '/convert' ? conv : web);
const server = http.createServer((q, r) => {
  const p = http.request({ port: to(q.url), path: q.url, method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); });
  p.on('error', () => { r.writeHead(502); r.end(); });
  q.pipe(p);
});
server.on('upgrade', (q, s, head) => {
  const p = net.connect(to(q.url), '127.0.0.1', () => { p.write(`${q.method} ${q.url} HTTP/1.1\r\n${q.rawHeaders.reduce((a, h, i) => a + h + (i % 2 ? '\r\n' : ': '), '')}\r\n`); p.write(head); p.pipe(s); s.pipe(p); });
  for (const [a, b] of [[p, s], [s, p]]) { a.on('error', () => b.destroy()); a.on('close', () => b.destroy()); }
});
server.listen(port, () => console.log(`OrbitDrop on http://localhost:${port}`));
const stop = () => { kids.forEach((k) => k.kill()); process.exit(0); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, stop);
