/* Vigia de abertura (script clássico, sem módulos: roda mesmo quando o pacote do jogo não carrega).
 * Um Safari/iOS antigo que não entende o pacote, um arquivo que não baixou ou um erro cedo deixavam só o círculo
 * de carregamento, sem saída. Aqui a tela branca de abertura ganha uma mensagem e um botão de recarregar. */
(function () {
  var SLOW_MS = 25000, shown = false;
  var ua = navigator.userAgent;
  var isIPhone = /\biPhone\b/i.test(ua) && !/\b(iPad|iPod)\b/i.test(ua);
  function pending() { return document.body && document.body.classList.contains('boot-checking'); }
  function show(reason) {
    if (shown || !pending()) return;
    if (reason === 'error' && !isIPhone) return;
    var view = document.getElementById('boot-check');
    if (!view) return;
    shown = true;
    var box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:absolute;left:0;right:0;bottom:12%;padding:0 24px;text-align:center;font:600 16px/1.4 system-ui,-apple-system,sans-serif;color:#4a3320';
    var text = document.createElement('p');
    text.style.margin = '0 0 14px';
    text.textContent = reason === 'error'
      ? 'Não foi possível abrir o Café Mania neste navegador. Atualize o iOS/Safari ou tente o Chrome.'
      : 'O Café Mania está demorando para abrir. Verifique a conexão e tente de novo.';
    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Recarregar';
    button.style.cssText = 'font:700 16px system-ui,-apple-system,sans-serif;padding:12px 28px;border:0;border-radius:10px;background:#b9873a;color:#fff';
    button.onclick = function () { window.location.reload(); };
    box.appendChild(text); box.appendChild(button); view.appendChild(box);
  }
  window.addEventListener('error', function (event) {
    var target = event.target;
    var failedFile = target && target.tagName === 'SCRIPT';
    var syntax = event.error && event.error.name === 'SyntaxError';
    if (failedFile || syntax) show('error');
  }, true);
  window.setTimeout(function () { show('slow'); }, SLOW_MS);
})();
