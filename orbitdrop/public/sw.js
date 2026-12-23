// Receives files from the phone's share sheet. It does not cache the app or your documents.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname === '/share-target')
    e.respondWith((async () => {
      const files = (await e.request.formData()).getAll('files'), c = await caches.open('orbit-shared');
      await Promise.all(files.map((f, i) => c.put(`/shared/${Date.now()}-${i}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name) } }))));
      return Response.redirect('/?shared=1', 303);
    })());
});
