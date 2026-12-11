(function () {
  // Botão ✕ para fechar o jogo (canto superior direito, dentro do próprio jogo).
  // Embutido no GestãoSucena (mesma origem): volta ao dashboard do pai.
  // Standalone: sai da sala para a página inicial.
  function closeGame() {
    try {
      if (window.self !== window.top) {
        window.top.location.href = window.location.origin + '/dashboard';
        return;
      }
    } catch (e) {
      try { window.top.postMessage({ type: 'cafe-close' }, '*'); } catch (e2) {}
      return;
    }
    window.location.href = '/';
  }

  function ensureBtn() {
    if (document.getElementById('cafe-close-btn')) return;
    if (!document.body) return;
    var b = document.createElement('button');
    b.id = 'cafe-close-btn';
    b.type = 'button';
    b.textContent = '✕';
    b.setAttribute('aria-label', 'Fechar o jogo');
    b.title = 'Fechar o jogo';
    b.style.cssText =
      'position:fixed;top:76px;right:12px;z-index:99999;width:40px;height:40px;' +
      'border-radius:50%;border:2px solid rgba(255,255,255,.9);' +
      'background:rgba(200,30,45,.92);color:#fff;font-size:20px;font-weight:700;' +
      'line-height:1;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.35);' +
      'display:flex;align-items:center;justify-content:center;padding:0;';
    b.addEventListener('click', closeGame);
    document.body.appendChild(b);
  }

  function sync() {
    ensureBtn();
    var b = document.getElementById('cafe-close-btn');
    if (b) b.style.display = window.location.pathname.indexOf('/play') === 0 ? 'flex' : 'none';
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync);
  else sync();
  setInterval(sync, 700);
})();
