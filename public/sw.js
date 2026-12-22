// Sucena - Service Worker neutro (sem cache persistente)
// Mantido apenas para limpar registros antigos em clientes que ainda o tenham.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch (_) {}
    try {
      await self.registration.unregister();
    } catch (_) {}
    try {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach((client) => {
        try { client.navigate(client.url); } catch (_) {}
      });
    } catch (_) {}
  })());
});

// Sem interceptação de fetch: sempre rede direta.
