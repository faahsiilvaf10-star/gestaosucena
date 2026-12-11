/*
 * Ponte de sessão do Café Mania.
 *
 * O jogo roda num iframe de outra origem (aba /cafe-mania do GestãoSucena).
 * Quando o navegador bloqueia cookie de terceiros, o cookie `coffe_session`
 * do SSO não persiste e o cliente cairia na tela de login do jogo. Para não
 * depender de cookie, o servidor manda a sessão no fragmento do link
 * (`/play#sess=<token>`) e este script:
 *   1. guarda o token no localStorage da origem do jogo;
 *   2. limpa o fragmento da URL (o token não fica no histórico);
 *   3. acrescenta `Authorization: Bearer <token>` em toda chamada
 *      `/api/coffe/*` da mesma origem.
 * Com cookie liberado nada muda: o cookie continua valendo e o header é
 * apenas uma segunda via.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'coffe_sess_token';
  // Token de sessão assinado (base64url.hmac) ou o antigo, 64 hex.
  var TOKEN_RE = /^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{16,}\.[a-f0-9]{40})$/;

  function store(token) {
    try { window.localStorage.setItem(STORAGE_KEY, token); } catch (e) {}
    try { window.sessionStorage.setItem(STORAGE_KEY, token); } catch (e) {}
  }

  function drop() {
    try { window.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    try { window.sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
  }

  function fromLocation() {
    var raw = window.location.hash.replace(/^#/, '');
    var query = window.location.search.replace(/^\?/, '');
    var parts = (raw + '&' + query).split('&');
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq <= 0) continue;
      var key = parts[i].slice(0, eq);
      if (key !== 'sess' && key !== 'session') continue;
      var value = decodeURIComponent(parts[i].slice(eq + 1));
      if (TOKEN_RE.test(value)) return value;
    }
    return '';
  }

  var token = '';
  var fromLink = fromLocation();
  if (fromLink) {
    token = fromLink;
    store(token);
    // Remove o token da barra de endereço sem recarregar a página.
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (e) {
      try { window.location.hash = ''; } catch (e2) {}
    }
  } else {
    try { token = window.localStorage.getItem(STORAGE_KEY) || ''; } catch (e) {}
    if (!token) {
      try { token = window.sessionStorage.getItem(STORAGE_KEY) || ''; } catch (e) {}
    }
    if (!TOKEN_RE.test(token)) token = '';
  }

  function isCoffeApi(url) {
    try {
      var u = new URL(url, window.location.href);
      return u.origin === window.location.origin && /^\/api\/coffe(\/|$)/.test(u.pathname);
    } catch (e) {
      return false;
    }
  }

  function isLogout(url) {
    try {
      return /\/api\/coffe\/logout(-all)?$/.test(new URL(url, window.location.href).pathname);
    } catch (e) {
      return false;
    }
  }

  if (window.fetch) {
    var originalFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var isRequest = typeof Request !== 'undefined' && input instanceof Request;
      var url = isRequest ? input.url : String(input && input.url ? input.url : input);
      var nextInput = input;
      var nextInit = init;

      if (token && isCoffeApi(url)) {
        if (isRequest) {
          var headers = new Headers(input.headers);
          if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + token);
          nextInput = new Request(input, { headers: headers });
        } else {
          nextInit = Object.assign({}, init || {});
          var h = new Headers(nextInit.headers || {});
          if (!h.has('Authorization')) h.set('Authorization', 'Bearer ' + token);
          nextInit.headers = h;
        }
      }

      var result = originalFetch(nextInput, nextInit);
      if (token && isLogout(url)) {
        result.then(function (res) {
          if (res && res.ok) { token = ''; drop(); }
        }, function () {});
      }
      return result;
    };
  }

  // Sinaliza para o restante da página que já existe sessão de jogo.
  try {
    window.__coffeSessionBridge = { hasToken: !!token };
  } catch (e) {}
})();
