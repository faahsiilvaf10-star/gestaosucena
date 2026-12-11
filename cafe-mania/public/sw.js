// Café Mania service worker. It makes the game installable and answers a page that cannot load
// without a connection. It caches nothing: every release is served straight from the network,
// so the "Nova versão disponível" check keeps working.
const OFFLINE = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Café Mania</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#23879a;color:#fff;font:600 18px/1.4 system-ui,sans-serif;text-align:center">
<div style="padding:24px"><img src="/assets/ui/app-icon/icon-192.png?v=cm-v3" alt="" width="96" height="96"><p>Sem conexão com a internet.</p>
<p style="font-weight:400">O Café Mania precisa de internet para abrir seu café.</p>
<button onclick="location.reload()" style="font:inherit;padding:10px 22px;border:0;border-radius:10px;background:#f39a1e;color:#fff">Tentar de novo</button></div>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() =>
    new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
