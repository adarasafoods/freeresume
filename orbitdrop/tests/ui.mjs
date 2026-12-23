// Drives the built app in a real browser: npm run build, then npm run test:ui
// DEVICE=1 drives the on-device build instead: npm run build:device, then npm run test:ui:device
// LIVE=https://address ORBIT_ACCESS_CODE=... with DEVICE=1 drives a deployed on-device site and starts nothing here.
// Needs Playwright with Chromium. SHOTS=<folder> saves screenshots.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const sharp = require('sharp');
const PORT = process.env.PORT ?? '3900', LIVE = process.env.LIVE, URL_ = LIVE ?? `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-ui-')), F = (n) => path.join(tmp, n), shots = process.env.SHOTS;
const only = process.argv.slice(2);
const DEVICE = process.env.DEVICE === '1', CODE = LIVE ? process.env.ORBIT_ACCESS_CODE : 'orbit-test-code-1234', full = DEVICE ? () => {} : (...a) => test(...a), device = DEVICE ? (...a) => test(...a) : () => {};
const env = { ...process.env, PORT, APP_URL: URL_, ORBIT_DATA_DIR: F('data'), ORBIT_SETUP_CODE: 'let-me-in', NODE_ENV: 'production', UPLOAD_CHUNK_MB: '4' };
const py = fs.existsSync('.venv/bin/python') ? '.venv/bin/python' : 'python3';
const kids = LIVE ? [] : DEVICE ? [spawn('node', ['scripts/device.mjs'], { env: { ...env, ORBIT_ACCESS_CODE: CODE, MAX_JOB_MB: '200' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })] : [spawn('npx', ['next', 'start', '-p', PORT], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true }), spawn('node', ['--import', 'tsx', 'src/worker/index.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })];
let log = '';
for (const k of kids) for (const s of [k.stdout, k.stderr]) s.on('data', (d) => (log += d));
const stop = () => kids.forEach((k) => { try { process.kill(-k.pid); } catch { /* gone */ } });
process.on('exit', stop);
process.on('SIGINT', () => process.exit(1));

// ---- fixtures ----
await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#3a78b5' } }).composite([{ input: Buffer.from('<svg width="1600" height="1200"><circle cx="800" cy="620" r="330" fill="#f2b544"/><rect y="900" width="1600" height="300" fill="#2f7a55"/></svg>') }]).jpeg().toFile(F('beach.jpg'));
execFileSync('heif-enc', ['-q', '80', F('beach.jpg'), '-o', F('IMG_0001.heic')], { stdio: 'ignore' });
fs.copyFileSync(F('IMG_0001.heic'), F('IMG_0002.heic'));
fs.appendFileSync(F('IMG_0002.heic'), Buffer.alloc(8)); // different bytes, same picture
execFileSync(py, ['-c', `
import pymupdf as m, sys
d=m.open()
for i in range(3):
    p=d.new_page(width=595,height=842)
    p.insert_text((72,100),f"Service agreement page {i+1}",fontsize=22,fontname="hebo")
    p.insert_text((72,150),"Payment is due within 30 days of the invoice date.",fontsize=12)
    p.insert_text((72,170),"The supplier will deliver the goods in good order.",fontsize=12)
d.save(sys.argv[1])`, F('agreement.pdf')]);
fs.writeFileSync(F('notes.md'), '# Notes\n\nHello **world**.\n');
fs.writeFileSync(F('broken.pdf'), '%PDF-1.4 nothing here');
await sharp(Buffer.from('<svg width="1200" height="400"><rect width="1200" height="400" fill="#fff"/><text x="60" y="140" font-size="58" font-family="Liberation Sans">Invoice number 4471</text><text x="60" y="260" font-size="58" font-family="Liberation Sans">Total due 120 dollars</text></svg>')).png().toFile(F('scan.png'));
const pdfText = (f) => execFileSync(py, ['-c', 'import pymupdf,sys;d=pymupdf.open(sys.argv[1]);print(len(d));print("|".join(p.get_text() for p in d));print(sum(len(p.get_images()) for p in d))', f]).toString();

// ---- runner ----
let pass = 0; const bad = [];
const browser = await chromium.launch(LIVE && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY } } : {});
const ok = (c, m) => { if (!c) throw new Error(m); };
let page;
async function test(name, fn) {
  if (only.length && name !== 'set up' && !only.some((o) => name.includes(o))) return;
  const t = Date.now();
  try { await fn(); pass++; console.log(`  ok    ${name} (${Date.now() - t} ms)`); }
  catch (e) { bad.push(name); console.log(`  FAIL  ${name}\n        ${String(e.message).split('\n').slice(0, 6).join('\n        ')}`); if (shots) await page?.screenshot({ path: path.join(shots, `${DEVICE ? 'dev-' : ''}FAIL-${bad.length}.png`) }).catch(() => {}); if (name === 'set up') process.exit(1); }
}
const shot = async (n, o = {}) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: path.join(shots, `${DEVICE ? 'dev-' : ''}${n}.png`), ...o }); } };
const errors = [];
const watch = (p, who) => { p.on('pageerror', (e) => errors.push(`${who} ${p.url()}: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/status of (4\d\d)|INTERNET_DISCONNECTED/.test(m.text())) errors.push(`${who} ${p.url()}: ${m.text()}`); }); };
const saved = async (click) => { const [d] = await Promise.all([page.waitForEvent('download'), click()]); const f = F(`dl-${crypto.randomUUID().slice(0, 6)}-${d.suggestedFilename()}`); await d.saveAs(f); return f; };
const B = (n, o = {}) => page.getByRole('button', { name: n, ...o });
const upload = async (group, ...f) => { await page.getByTestId(`pick-${group}`).setInputFiles(f.map(F)); };
const wide = async (sel) => { const o = (await page.evaluate(() => document.documentElement.scrollWidth)) - page.viewportSize().width; ok(o <= 1, `page is ${o}px too wide ${sel ?? ''}`); };
const drag = async (x0, y0, x1, y1, n = 8) => { await page.mouse.move(x0, y0); await page.mouse.down(); for (let i = 1; i <= n; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); await page.mouse.up(); };
const onPage = async (n, x, y) => { const b = await page.locator(`[data-page="${n}"] svg`).first().boundingBox(); return [b.x + (b.width * x) / 595, b.y + (b.height * y) / 842]; };
const whole = async () => { await page.locator('[data-page="0"] canvas').waitFor(); await B('Zoom level').click(); await page.getByRole('menuitem', { name: 'Fit page' }).click(); await page.waitForTimeout(500); };
const scribble = async (pad) => { const b = await pad.boundingBox(); await page.mouse.move(b.x + 40, b.y + 90); await page.mouse.down(); for (let i = 0; i < 40; i++) await page.mouse.move(b.x + 40 + i * 5, b.y + 90 + Math.sin(i / 2.5) * 35); await page.mouse.up(); };

for (let i = 0; i < 80; i++) { if (DEVICE ? await fetch(`${URL_}/convert`, { headers: { 'x-orbit-code': CODE } }).then((r) => r.ok).catch(() => false) : await fetch(`${URL_}/api/health`).then((r) => r.json()).then((j) => j.worker).catch(() => false)) break; await new Promise((r) => setTimeout(r, 250)); }
const desk = await browser.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
page = await desk.newPage(); watch(page, 'desktop');
page.setDefaultTimeout(LIVE ? 40_000 : 10_000);

const enter = async () => { await page.goto(URL_); await page.getByLabel('Access code').fill(CODE); await B('Open OrbitDrop').click(); await page.getByRole('heading', { name: /Drop files here|Add files/ }).waitFor(); };
const jobsLeft = () => LIVE ? [] : fs.readdirSync(path.join(F('data'), 'tmp'));
await device('set up', async () => {
  await page.goto(URL_); await page.getByLabel('Access code').fill('wrong wrong wrong'); await B('Open OrbitDrop').click(); await page.getByText('access code is not right').waitFor(); await shot('unlock');
  await enter(); await wide();
  await page.goto(`${URL_}/settings`); await page.getByLabel('Name', { exact: true }).fill('Alex Morgan'); await B('Save profile').click(); await page.getByText('Profile saved').waitFor();
});
await full('set up', async () => {
  await page.goto(URL_); await page.waitForURL('**/login');
  await page.getByLabel('Your name').fill('Alex Morgan'); await page.getByLabel('Email').fill('alex@example.com');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery'); await page.getByLabel('Repeat password').fill('correct horse battery'); await page.getByLabel('Setup code').fill('wrong');
  await B('Create account').click(); await page.getByText('setup code is not correct').waitFor();
  await page.getByLabel('Setup code').fill('let-me-in'); await B('Create account').click();
  await page.getByText('Drop files here').waitFor(); await wide();
});
await test('every section opens', async () => {
  for (const [h, t] of [['transfer', DEVICE ? 'Share' : 'Transfer'], ['pdf', 'PDF Studio'], ['image', 'Image Converter'], ['video', 'Video Converter'], ['audio', 'Audio Converter'], ['document', 'Document Converter'], ['compress', 'Compress'], ['sign', 'Sign Documents'], ['archive', 'Archive Tools'], ['tools', 'OCR and more'], ['files', 'My Files'], ['activity', 'Recent Activity'], ['favourites', 'Favourites'], ['settings', 'Settings']]) {
    await page.goto(`${URL_}/${h}`); await page.getByRole('heading', { level: 1, name: t }).waitFor(); await page.waitForTimeout(150); await wide(h);
  }
  await shot('settings-light', { fullPage: true });
});
await test('batch HEIC to JPG, ZIP download', async () => {
  await page.goto(`${URL_}/image?tool=image.convert&format=jpg`);
  await upload('image', 'IMG_0001.heic', 'IMG_0002.heic', 'beach.jpg');
  await B('Start 3 files').or(B('Convert 3 files')).click();
  await page.getByRole('heading', { name: 'Finished' }).waitFor(); await shot('image-batch', { fullPage: true });
  const z = await saved(() => B('Download all as ZIP').click());
  const names = execFileSync('unzip', ['-Z1', z]).toString().trim().split('\n'); ok(names.length === 3 && names.every((n) => n.endsWith('.jpg')), names.join());
  execFileSync('unzip', ['-q', '-o', z, '-d', F('unz')]); const m = await sharp(path.join(F('unz'), 'IMG_0001.jpg')).metadata(); ok(m.format === 'jpeg' && m.width === 1600, JSON.stringify(m.format));
});
await test('crop and live preview', async () => {
  await page.goto(`${URL_}/image?tool=image.convert`); await upload('image', 'beach.jpg');
  await B('Remove beach.jpg from the list').waitFor();
  for (const d of await page.locator('aside details > summary').all()) await d.click();
  await B('Choose area').click(); await B('1:1').click(); await shot('crop'); await B('Use this area').click();
  await B('Preview', { exact: true }).click(); await page.getByAltText('After').waitFor();
  await page.waitForFunction(() => { const i = document.querySelector('img[alt=After]'); return i.naturalWidth && Math.abs(i.naturalWidth / i.naturalHeight - 1) < 0.02; });
});
await test('failure is explained and retry is offered', async () => {
  await page.goto(`${URL_}/pdf?tool=pdf.compress`); await upload('pdf', 'broken.pdf', 'agreement.pdf');
  await B(/^Compress 2 files/).click(); await page.getByText('1 done, 1 failed').waitFor(); ok(await B('Retry', { exact: true }).count(), 'no retry'); await shot('failure');
});
await test('notifications and jump to the result', async () => {
  await B(/^Notifications/).click(); const d = page.getByRole('dialog', { name: 'Notifications' }); await d.getByRole('link').first().waitFor(); await shot('notifications'); await d.getByRole('link').first().click(); await page.waitForURL('**/activity'); await page.getByRole('button', { name: /agreement|broken/ }).first().click(); await page.getByText('1 done, 1 failed').first().waitFor(); await shot('activity');
});
await test('dashboard drop, folder drop and paste', async () => {
  await page.goto(URL_); await page.locator('section[aria-labelledby]').waitFor();
  await page.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['a,b\n1,2'], 'table.csv', { type: 'text/csv' })); document.querySelector('section[aria-labelledby]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); });
  await page.getByText('table.csv').first().waitFor();
  await page.evaluate(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'image.png', { type: 'image/png' })); dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); });
  await page.getByText('image.png').first().waitFor(); await page.getByText('What would you like to do?').waitFor();
});
await test('files sent from the share sheet arrive', async () => {
  await page.goto(URL_); await page.waitForFunction(() => navigator.serviceWorker?.controller);
  await page.evaluate(async () => { const f = new FormData(); f.append('files', new File(['hello'], 'from phone.txt', { type: 'text/plain' })); await fetch('/share-target', { method: 'POST', body: f }); });
  await page.goto(`${URL_}/?shared=1`); await page.getByText('from phone.txt').first().waitFor();
});
await full('large upload: pause, reload, resume; bytes identical', async () => {
  const size = Number(process.env.BIG_MB ?? 300) * 1048576, h = crypto.createHash('sha256'), fd = fs.openSync(F('big.bin'), 'w');
  for (let n = 0; n < size; n += 8388608) { const b = crypto.randomBytes(8388608); h.update(b); fs.writeSync(fd, b); } fs.closeSync(fd);
  await page.goto(`${URL_}/files`);
  await page.route('**/api/uploads/*/*', async (r) => { await new Promise((x) => setTimeout(x, 60)); await r.continue(); });
  await upload('library', 'big.bin'); await B('Pause big.bin').waitFor(); await page.waitForTimeout(700); await B('Pause big.bin').click(); await page.getByText(/Paused/).waitFor(); await shot('upload-paused');
  page.once('dialog', (d) => d.accept()); await page.reload(); await page.unroute('**/api/uploads/*/*');
  let sent = 0; page.on('request', (r) => { if (r.method() === 'PUT') sent++; });
  await upload('library', 'big.bin'); await B('More for big.bin').waitFor({ timeout: 90_000 });
  ok(sent > 0 && sent < size / 4194304, `sent ${sent} parts, expected a partial resume`);
  await B('More for big.bin').click(); const f = await saved(() => page.getByRole('menuitem', { name: 'Download' }).click());
  const g = crypto.createHash('sha256'); for await (const c of fs.createReadStream(f)) g.update(c); ok(g.digest('hex') === h.digest('hex'), 'content differs'); fs.rmSync(f); fs.rmSync(F('big.bin'));
});
await test('PDF editor: every kind of edit, saved and reopened', async () => {
  await page.goto(`${URL_}/pdf`); await upload('pdf-open', 'agreement.pdf'); await page.waitForURL('**/pdf/edit**'); await whole();
  // change existing text
  await B('Edit existing text').click(); await page.locator('[data-page="0"] [data-span^="Payment"]').click();
  await page.getByRole('complementary', { name: 'Properties' }).getByRole('textbox', { name: 'Text' }).fill('Payment is due within 45 days of the invoice date.');
  await shot('editor-textedit'); await B('Close properties').click();
  // add text, shape, highlight, note, stamp, ink, redaction
  await B('Add text').click(); await page.mouse.click(...(await onPage(0, 80, 300))); await page.getByRole('complementary', { name: 'Properties' }).getByRole('textbox', { name: 'Text' }).fill('Checked by Alex'); await B('Close properties').click();
  await B('Shapes').click(); await page.getByRole('menuitem', { name: 'Arrow' }).click(); await drag(...(await onPage(0, 100, 400)), ...(await onPage(0, 260, 460))); await B('Close properties').click();
  await B('Highlight').click(); await drag(...(await onPage(0, 74, 166)), ...(await onPage(0, 330, 167))); await B('Select and move').click();
  await B('Sticky note').click(); await page.mouse.click(...(await onPage(0, 480, 120))); await page.getByRole('textbox', { name: 'Note' }).fill('Ask about delivery'); await B('Close properties').click();
  await B('Draw').click(); await drag(...(await onPage(0, 320, 300)), ...(await onPage(0, 480, 340))); await B('Select and move').click();
  await B('Stamp', { exact: true }).click(); await B('APPROVED').click(); await page.mouse.click(...(await onPage(0, 430, 560))); await B('Close properties').click();
  await shot('editor');
  // undo and redo
  const n = await page.locator('[data-page="0"] [data-item]').count(); await B('Undo').click(); ok((await page.locator('[data-page="0"] [data-item]').count()) === n - 1, 'undo'); await B('Redo').click();
  // redact on page 2
  await B('Next page').click(); await page.waitForTimeout(300); await B('Redact').click(); await drag(...(await onPage(1, 66, 156)), ...(await onPage(1, 420, 176))); await B('Select and move').click();
  // pages: delete the third, add a blank, rotate
  await B('Pages', { exact: true }).click(); await page.getByLabel('Select page 3').check(); await B('Delete pages').click(); await B('Go to page 1').click();
  await B('More page actions').click(); await page.getByRole('menuitem', { name: 'Insert blank page' }).click(); await page.getByLabel('Select page 2').check(); await B('Rotate right').click(); await shot('editor-pages');
  await B('Save').click(); await page.getByRole('dialog', { name: 'Saved' }).waitFor(); await shot('editor-saved');
  const t = pdfText(await saved(() => B(/^Download agreement/).click()));
  ok(t.startsWith('3\n'), `pages: ${t.slice(0, 2)}`); for (const w of ['45 days', 'Checked by Alex', 'APPROVED']) ok(t.includes(w), `missing ${w}`); ok(!t.split('|')[0].includes('30 days'), 'old text remains'); ok(!t.split('|')[2].includes('supplier'), 'redacted text remains');
});
await test('find text, zoom, crop a page', async () => {
  await page.goto(`${URL_}/pdf`); await upload('pdf-open', 'agreement.pdf'); await page.waitForURL('**/pdf/edit**'); await page.locator('[data-page="0"] canvas').waitFor();
  const z = await B('Zoom level').innerText(); await B('Zoom in').click(); ok((await B('Zoom level').innerText()) !== z, 'zoom');
  await B('More', { exact: true }).click(); await page.getByRole('menuitem', { name: 'Find text' }).click(); await page.getByLabel('Find', { exact: true }).fill('supplier'); await page.getByText('3 matches').waitFor(); await B(/^Page 3/).click();
  await page.waitForFunction(() => document.querySelector('input[aria-label=Page]').value === '3');
});
await test('sign a PDF with a drawn signature, then seal and validate', async () => {
  await page.goto(`${URL_}/sign`); await upload('sign-self', 'agreement.pdf'); await page.waitForURL('**mode=sign**'); await whole();
  await B('Signature').click(); await scribble(page.getByTestId('sig-pad')); await shot('signature-pad'); await B('Use signature').click(); await page.getByText('Tap where it should go').waitFor(); await page.mouse.click(...(await onPage(0, 200, 500))); await page.locator('[data-item=image]').waitFor();
  const h = await page.locator('[data-handle=se]').boundingBox(); await drag(h.x + h.width / 2, h.y + h.height / 2, h.x + 60, h.y + 40); await shot('sign-placed'); await B('Close properties').click();
  await B('Name', { exact: true }).click(); await page.mouse.click(...(await onPage(0, 100, 600))); await B('Close properties').click();
  await B('Save').click(); await page.getByRole('dialog', { name: 'Saved' }).waitFor(); await B('Add certificate').click();
  await page.getByRole('heading', { name: 'Seal a PDF' }).waitFor(); await B('Create self-signed').click(); await B(/^Seal agreement/).click(); await page.getByText('is sealed.').waitFor(); await shot('certificates');
  const f = await saved(() => B(/^Download agreement/).click()); const t = pdfText(f); ok(t.includes('Alex Morgan') && Number(t.trim().split('\n').at(-1)) >= 1, 'no signature picture');
  await page.getByTestId('pick-check').setInputFiles(f); await page.getByText('Unchanged since it was signed').waitFor(); await page.getByText('certificate is self-signed').waitFor();
  const raw = fs.readFileSync(f); const i = raw.indexOf('/MediaBox'); raw[i + 11] = raw[i + 11] === 48 ? 49 : 48; fs.writeFileSync(F('tampered.pdf'), raw);
  await page.getByTestId('pick-check').setInputFiles(F('tampered.pdf')); await page.getByText('Changed after signing, or damaged').waitFor();
});
let signUrl;
await full('request signatures from two people, in order', async () => {
  await page.goto(`${URL_}/sign?tab=request`); await upload('sign-ask', 'agreement.pdf'); await page.getByRole('heading', { name: /Request signatures:/ }).waitFor(); await page.locator('[data-place="0"]').waitFor();
  await page.getByLabel('Signer 1 name').fill('Sam Lee'); await B('Add signer').click(); await page.getByLabel('Signer 2 name').fill('Kim Park'); await page.getByLabel('Sign in this order').click();
  for (const [w, y] of [[0, 250], [1, 420]]) { await page.getByLabel('Fields for').selectOption(String(w)); await B('Signature', { exact: true }).click(); await page.locator('[data-place="0"]').click({ position: { x: 200, y } }); }
  await page.getByLabel('Fields for').selectOption('0'); await B('Date', { exact: true }).click(); await page.locator('[data-place="0"]').click({ position: { x: 420, y: 250 } }); await shot('request-builder');
  await B('Send', { exact: true }).click(); await page.getByRole('heading', { name: 'Audit history' }).waitFor(); await page.getByText('Complete: every entry').waitFor(); await shot('request-detail');
  signUrl = await page.locator('[data-url]').evaluateAll((l) => l.map((x) => x.dataset.url)); ok(signUrl.length === 2, 'links');
});
await full('share link with password and limit', async () => {
  await page.goto(`${URL_}/transfer`); await upload('transfer', 'beach.jpg', 'notes.md'); await page.getByText('notes.md').first().waitFor(); await B('Remove beach.jpg').waitFor();
  await page.getByLabel('Title').fill('Holiday photos'); await page.getByLabel('Password').fill('sunny'); await page.getByLabel('Download limit').fill('1'); await shot('transfer'); await B('Create link').click();
  const u = await page.getByTestId('share-url').innerText(); await shot('share-link');
  const c = await browser.newContext({ acceptDownloads: true }), main = page; page = await c.newPage(); watch(page, 'visitor');
  await page.goto(u); await page.getByLabel('Password').fill('nope'); await B('Open').click(); await page.getByText('not correct').waitFor(); await page.getByLabel('Password').fill('sunny'); await B('Open').click(); await page.getByRole('heading', { name: 'Holiday photos' }).waitFor(); await shot('share-page');
  const z = await saved(() => B('Download all as ZIP').click()); ok(execFileSync('unzip', ['-Z1', z]).toString().trim().split('\n').length === 2, 'zip'); await page.getByText('reached its download limit').waitFor(); await c.close(); page = main;
});
await test('OCR, correct the text, export', async () => {
  await page.goto(`${URL_}/tools?tool=ocr.run`); await upload('ocr', 'scan.png'); await B('Recognise', { exact: true }).or(B('Start', { exact: true })).click(); await page.getByRole('link', { name: 'Check and correct the text' }).click();
  await page.getByLabel('Line 1').fill('Invoice number 9999'); await page.getByLabel('Line 2').click(); await page.waitForTimeout(500); await shot('ocr'); await B('Text', { exact: true }).click();
  const f = await saved(() => B(/^Download scan/).click()); ok(/Invoice number 9999/.test(fs.readFileSync(f, 'utf8')), 'correction missing');
});
await test('My Files: folder, rename, favourite, move, trash, restore', async () => {
  await page.goto(`${URL_}/files`); fs.copyFileSync(F('notes.md'), F('first.md')); await upload('library', 'first.md'); await B('More for first.md').waitFor();
  await B('New folder').click(); await page.getByRole('textbox', { name: 'Name' }).fill('Work'); await B('Save', { exact: true }).click(); await B('Work', { exact: false }).first().waitFor();
  const m = async (f, i) => { await B(`More for ${f}`).click(); await page.getByRole('menuitem', { name: i, exact: true }).click(); };
  await m('first.md', 'Rename'); await page.getByRole('textbox', { name: 'Name' }).fill('Plan.md'); await B('Save', { exact: true }).click(); await B('More for Plan.md').waitFor(); await m('Plan.md', 'Add to favourites'); await page.getByLabel('Favourite', { exact: true }).waitFor(); await shot('files');
  await m('Plan.md', 'Move'); await page.getByRole('dialog').getByRole('button', { name: 'Work' }).click(); await B('More for Plan.md').waitFor({ state: 'detached' }); await B(/^Work/).first().click(); await B('More for Plan.md').waitFor();
  await m('Plan.md', 'Move to trash'); await B('More for Plan.md').waitFor({ state: 'detached' }); await page.goto(`${URL_}/files?view=trash`); await m('Plan.md', 'Restore'); await page.goto(`${URL_}/favourites`); await B('More for Plan.md').waitFor();
});
await full('passkey: add, sign out, sign in', async () => {
  const cdp = await desk.newCDPSession(page); await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(`${URL_}/settings`); await B('Add a passkey').click(); await page.getByText('Passkey added').waitFor(); await B('Sign out', { exact: true }).first().click(); await page.waitForURL('**/login'); await B('Use a passkey').click(); await page.getByText('Drop files here').waitFor();
});
await test('dark theme', async () => {
  await page.goto(URL_); await B('Use dark theme').click(); await page.waitForTimeout(400); await page.reload(); ok(await page.evaluate(() => document.documentElement.classList.contains('dark')), 'not kept'); await page.waitForTimeout(1500); await shot('dashboard-dark', { fullPage: true });
});

// ---- what only the on-device version does ----
await device('files stay after a reload, and nothing stays in the converter', async () => {
  const size = Number(process.env.BIG_MB ?? 150) * 1048576, h = crypto.createHash('sha256'), fd = fs.openSync(F('big.bin'), 'w');
  for (let n = 0; n < size; n += 8388608) { const b = crypto.randomBytes(8388608); h.update(b); fs.writeSync(fd, b); } fs.closeSync(fd); const want = h.digest('hex');
  await page.goto(`${URL_}/files`); await upload('library', 'big.bin'); await B('More for big.bin').waitFor({ timeout: 60_000 }); await page.reload(); await B('More for big.bin').click();
  const f = await saved(() => page.getByRole('menuitem', { name: 'Download' }).click()); const g = crypto.createHash('sha256'); for await (const c of fs.createReadStream(f)) g.update(c); ok(g.digest('hex') === want, 'content differs'); fs.rmSync(f);
  await page.goto(`${URL_}/tools?tool=util.hash`); await upload('ocr', 'big.bin').catch(() => page.locator('input[type=file]').first().setInputFiles(F('big.bin')));
  await B('Check', { exact: true }).click(); await page.getByText(want).waitFor({ timeout: 60_000 }); fs.rmSync(F('big.bin'));
  await page.waitForTimeout(2000); ok(!jobsLeft().length, `left in the converter: ${jobsLeft()}`);
});
await device('cancel stops the converter and cleans up', async () => {
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:d=40', '-f', 'lavfi', '-i', 'sine=d=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-shortest', F('clip.mp4')]);
  await page.goto(`${URL_}/video?tool=video.convert&format=webm`); await upload('video', 'clip.mp4'); await B(/^(Convert|Start)$/).click(); await page.getByText(/^Converting/).waitFor({ timeout: 20_000 }); await page.waitForTimeout(800); await shot('converting');
  await B('Cancel', { exact: true }).click(); await page.getByRole('heading', { name: 'Cancelled' }).waitFor(); await page.waitForTimeout(2200); ok(!jobsLeft().length, 'files left behind');
  ok(!execFileSync('sh', ['-c', `ps ax -o args | grep "^ffmpeg.*${path.basename(tmp)}" || true`]).toString().trim(), 'ffmpeg still runs');
});
await device('a job cut off by closing the page carries on when it reopens', async () => {
  await page.goto(`${URL_}/video?tool=video.convert&format=mp4`); await upload('video', 'clip.mp4'); await B(/^(Convert|Start)$/).click(); await page.getByText(/^(Converting|Processing)/).waitFor({ timeout: 20_000 });
  page.once('dialog', (d) => d.accept()); await page.goto(`${URL_}/activity`); const row = page.getByRole('button', { name: /clip\.mp4/ }).first(); await row.waitFor(); await page.waitForFunction(() => /completed/.test(document.querySelector('main li')?.textContent ?? ''), null, { timeout: 120_000 });
});
await device('private job: original goes, password is not kept', async () => {
  await page.goto(`${URL_}/pdf?tool=pdf.protect`); fs.copyFileSync(F('agreement.pdf'), F('secret.pdf')); await upload('pdf', 'secret.pdf'); await B('Remove secret.pdf from the list').waitFor(); await page.getByLabel(/password/i).first().fill('hunter2hunter2'); await page.getByLabel('Private: delete afterwards').click(); await B('Protect', { exact: true }).click(); await page.getByRole('heading', { name: 'Finished' }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  const all = await page.evaluate(() => new Promise((res) => { const o = indexedDB.open('orbitdrop'); o.onsuccess = () => { const t = o.result.transaction(['files', 'jobs', 'batches']); const a = t.objectStore('files').getAll(), b = t.objectStore('jobs').getAll(), c = t.objectStore('batches').getAll(); t.oncomplete = () => res([JSON.stringify(a.result.map((f) => f.name)), JSON.stringify([b.result, c.result])]); }; }));
  ok(!all[0].includes('"secret.pdf"'), 'the original is still here'); ok(!all[1].includes('hunter2'), 'the password was kept');
});
await device('backup moves everything to another device', async () => {
  await page.goto(`${URL_}/settings`); await page.getByText('No backup made yet.').waitFor(); const z = await saved(() => B('Download backup').click()); await page.getByText(/^Last backup/).waitFor(); execFileSync('unzip', ['-tq', z]); await shot('settings', { fullPage: true });
  const c = await browser.newContext({ acceptDownloads: true }), main = page; page = await c.newPage(); watch(page, 'second'); page.setDefaultTimeout(LIVE ? 40_000 : 10_000); await enter();
  await page.goto(`${URL_}/settings`); await page.getByTestId('restore').setInputFiles(z); await page.getByText(/files restored/).waitFor(); ok((await page.getByLabel('Name', { exact: true }).inputValue()) === 'Alex Morgan', 'profile'); await page.goto(`${URL_}/files`); await B(/^More for /).first().waitFor(); ok((await B(/^More for /).count()) > 5, 'files'); await page.goto(`${URL_}/sign?tab=certificates`); await page.getByRole('listitem').getByText('Alex Morgan (self-signed)').waitFor();
  await page.goto(`${URL_}/settings`); await page.getByTestId('restore').setInputFiles(F('notes.md')); await page.getByText('not an OrbitDrop backup').waitFor(); await c.close(); page = main;
});
await device('opens and shows files without a connection', async () => {
  await page.goto(`${URL_}/files`); fs.copyFileSync(F('agreement.pdf'), F('offline.pdf')); await upload('library', 'offline.pdf'); await B('More for offline.pdf').waitFor(); await page.goto(URL_); await page.waitForFunction(async () => { const k = (await caches.keys()).find((x) => x.startsWith('orbit-app-')); return k && navigator.serviceWorker.controller && (await (await caches.open(k)).keys()).length > 40; }, null, { timeout: 30_000 });
  await desk.setOffline(true);
  await page.goto(`${URL_}/files`); await B(/^More for /).first().waitFor(); await page.getByRole('button', { name: /^offline\.pdf/ }).first().click(); await page.getByRole('dialog').locator('img, canvas').first().waitFor(); await shot('offline');
  await page.goto(`${URL_}/image?tool=image.convert`); await upload('image', 'beach.jpg'); await B('Convert', { exact: true }).or(B('Start', { exact: true })).click(); await page.getByText(/waiting for a connection/).waitFor(); await desk.setOffline(false); await page.getByRole('heading', { name: 'Finished' }).waitFor({ timeout: 30_000 });
});
await device('too large for one conversion is explained', async () => {
  fs.writeFileSync(F('huge.bin'), Buffer.alloc(210 * 1048576, 7)); await page.goto(`${URL_}/tools?tool=util.hash`); await page.locator('input[type=file]').first().setInputFiles(F('huge.bin')); await B('Check', { exact: true }).click(); await page.getByText('One conversion can take up to 200 MB').waitFor({ timeout: 40_000 });
});

// ---- phone ----
const phone = await browser.newContext({ ...devices['iPhone 15'], acceptDownloads: true, storageState: await desk.storageState() });
page = await phone.newPage(); watch(page, 'phone'); page.setDefaultTimeout(LIVE ? 40_000 : 10_000);
if (DEVICE) await enter();
const touch = await phone.newCDPSession(page);
const swipe = async (pts) => { await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0][0], y: pts[0][1] }] }); for (const [x, y] of pts.slice(1)) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }); await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
const finger = async () => { const b = await page.getByTestId('sig-pad').boundingBox(); await swipe(Array.from({ length: 30 }, (_, i) => [b.x + 40 + i * 8, b.y + 90 + Math.sin(i / 2) * 35])); };
await test('phone: no page is wider than the screen', async () => {
  for (const h of ['', 'transfer', 'pdf', 'pdf?tool=pdf.merge', 'image', 'video', 'audio', 'document', 'compress', 'sign', 'sign?tab=certificates', 'archive', 'tools', 'files', 'activity', 'favourites', 'settings']) { await page.goto(`${URL_}/${h}`); await page.getByRole('navigation', { name: 'Main' }).last().waitFor(); await page.waitForTimeout(250); await wide(h); }
  await page.goto(URL_); await page.waitForTimeout(1200); await shot('phone-home'); ok(await B('Camera').count(), 'no camera button'); await B('More', { exact: true }).tap(); await shot('phone-more');
});
await test('phone: every tool form fits and opens', async () => {
  let n = 0;
  for (const h of ['pdf?tool=pdf.merge', 'image', 'video', 'audio', 'document', 'archive', 'tools']) {
    await page.goto(`${URL_}/${h}`); await page.getByRole('tab').first().waitFor();
    for (const t of await page.getByRole('tab').all()) { await t.click(); await page.waitForFunction((e) => e.getAttribute('aria-selected') === 'true', await t.elementHandle()); const shut = page.locator('aside details:not([open]) > summary'); while (await shut.count()) await shut.first().click(); await wide(`${h} ${await t.innerText()}`); n++; }
  }
  ok(n >= 34, `only ${n} tools`);
});
await test('phone: convert a HEIC photo', async () => {
  await page.goto(`${URL_}/image?tool=image.convert&format=jpg`); await upload('image', 'IMG_0001.heic'); await B('Convert', { exact: true }).or(B('Start', { exact: true })).tap(); await page.getByRole('heading', { name: 'Finished' }).waitFor(); await page.waitForTimeout(700); await shot('phone-convert'); const f = await saved(() => B(/^Download IMG/).tap()); ok((await sharp(f).metadata()).format === 'jpeg', 'not a JPG');
});
await test('phone: edit and sign a PDF by touch', async () => {
  await page.goto(`${URL_}/sign`); await upload('sign-self', 'agreement.pdf'); await page.waitForURL('**mode=sign**'); await page.locator('[data-page="0"] canvas').waitFor(); await page.waitForTimeout(500);
  await B('Signature').tap(); await page.getByTestId('sig-pad').waitFor(); await page.waitForTimeout(300); await page.getByTestId('sig-pad').scrollIntoViewIfNeeded(); await finger(); await B('Use signature').tap(); await page.getByText('Tap where it should go').waitFor(); await page.touchscreen.tap(...(await onPage(0, 220, 330))); await page.locator('[data-item=image]').waitFor(); await page.waitForTimeout(300); await shot('phone-sign');
  const a = await page.locator('[data-item=image]').boundingBox(); await swipe(Array.from({ length: 8 }, (_, i) => [a.x + a.width / 2, a.y + a.height / 2 + i * 5])); const b = await page.locator('[data-item=image]').boundingBox(); ok(b.y > a.y + 15, `did not move: ${a.y} to ${b.y}`);
  await B('Close properties').tap(); await B('Save').tap(); await page.getByRole('dialog', { name: 'Saved' }).waitFor(); await wide(); await shot('phone-saved');
});
await full('phone: signers complete the request by finger', async () => {
  const c = await browser.newContext({ ...devices['Pixel 7'], acceptDownloads: true }); const main = page; page = await c.newPage(); watch(page, 'signer'); page.setDefaultTimeout(10_000);
  const t2 = await c.newCDPSession(page); const send = touch.send.bind(touch); touch.send = t2.send.bind(t2);
  await page.goto(signUrl[1]); await page.getByText('It is not your turn yet').waitFor();
  for (const [i, u] of signUrl.entries()) {
    await page.goto(u); await B(/^Next field/).waitFor(); await page.locator('canvas').first().waitFor(); await page.waitForTimeout(600); await B(/^Next field/).tap(); await page.getByTestId('sig-pad').waitFor(); await page.waitForTimeout(300); await finger(); await B('Use signature').tap();
    await page.getByRole('checkbox', { name: /I agree/ }).check(); if (!i) await shot('phone-signer'); await B('Finish signing').tap(); await page.getByRole('heading', { name: 'You have signed' }).waitFor();
  }
  await page.getByRole('link', { name: 'Download signed PDF' }).waitFor({ timeout: 30_000 }); const t = pdfText(await saved(() => page.getByRole('link', { name: 'Download signed PDF' }).tap())); ok(t.startsWith('4\n') && t.includes('Sam Lee') && t.includes('Kim Park'), t.slice(0, 300)); touch.send = send; await c.close(); page = main;
});
await device('phone: share page', async () => {
  await page.goto(`${URL_}/transfer`); await upload('transfer', 'beach.jpg', 'notes.md'); await B('Remove notes.md').waitFor(); const z = await saved(() => B('Download as ZIP').tap()); ok(execFileSync('unzip', ['-Z1', z]).toString().trim().split('\n').length === 2, 'zip'); await wide(); await page.waitForTimeout(600); await shot('phone-share');
});
await test('no browser errors', async () => { ok(!errors.length, [...new Set(errors)].join('\n')); });
await test('no server errors', async () => { const l = log.split('\n').filter((x) => /\[api\]|Error/.test(x)); ok(!l.length, l.slice(0, 5).join('\n')); });

console.log(`\n${pass} passed, ${bad.length} failed${bad.length ? `: ${bad.join('; ')}` : ''}`);
await browser.close(); stop(); fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad.length ? 1 : 0);
