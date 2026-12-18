// Café Mania service worker (no-op).
// Intencionalmente sem cache e sem take-control: o jogo roda embutido no GestãoSucena
// (mesma origem /play) e um SW ativo poderia conflitar com o PWA do sistema.
self.addEventListener('install', (event) => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.registration.unregister().catch(() => {}));
});
