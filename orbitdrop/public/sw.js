// Receives files from the phone's share sheet. In the version that keeps files on the device (?keep=<build>) it also
// keeps the app itself, so OrbitDrop opens without a connection. Your documents are never in this cache.
const BUILD = new URL(location).searchParams.get('keep'), NAME = `orbit-app-${BUILD}`;
const PAGES = ['/', '/transfer', '/pdf', '/pdf/edit', '/image', '/video', '/audio', '/document', '/compress', '/sign', '/archive', '/tools', '/ocr', '/files', '/activity', '/favourites', '/settings'];
const FIXED = /^\/(_next\/static|pdfjs)\/|\.(png|svg|webmanifest)$/;

async function keepAll() {
  const c = await caches.open(NAME), parts = new Set(['/pdfjs/pdf.worker.min.mjs']);
  const find = (t) => { for (const m of t.matchAll(/static\/(?:chunks|media)\/[^"'\\)\s?]+\.(?:js|css|woff2)/g)) parts.add(`/_next/${m[0]}`); };
  for (const p of PAGES) {
    const r = await fetch(p, { cache: 'no-cache' }).catch(() => null);
    if (!r?.ok) continue;
    find(await r.clone().text());
    await c.put(p, r);
  }
  // Parts that load later, such as the PDF viewer, are named inside the first ones.
  for (const u of parts) {
    const r = (await c.match(u)) ?? (await fetch(u).catch(() => null));
    if (!r?.ok) continue;
    if (u.endsWith('.js')) find(await r.clone().text());
    await c.put(u, r);
  }
}
self.addEventListener('install', (e) => { self.skipWaiting(); if (BUILD) e.waitUntil(keepAll().catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('orbit-app-') && k !== NAME) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (u.origin !== location.origin) return;
  if (q.method === 'POST' && u.pathname === '/share-target')
    return e.respondWith((async () => {
      const files = (await q.formData()).getAll('files'), c = await caches.open('orbit-shared');
      await Promise.all(files.map((f, i) => c.put(`/shared/${Date.now()}-${i}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name) } }))));
      return Response.redirect('/?shared=1', 303);
    })());
  if (!BUILD || q.method !== 'GET') return;
  if (FIXED.test(u.pathname))
    return e.respondWith((async () => {
      const c = await caches.open(NAME), have = await c.match(u.pathname);
      if (have) return have;
      const r = await fetch(q);
      if (r.status === 200) void c.put(u.pathname, r.clone());
      return r;
    })());
  if (q.mode === 'navigate')
    e.respondWith((async () => {
      const kept = async () => (await caches.open(NAME)).match(u.pathname);
      try {
        // A slow connection should not hold up an app that is already here.
        return await Promise.race([fetch(q), new Promise((_, no) => setTimeout(async () => (await kept()) && no(new Error('slow')), 3500))]);
      } catch {
        return (await kept()) ?? (await (await caches.open(NAME)).match('/')) ?? Response.error();
      }
    })());
});
