'use strict';
require('./env.cjs');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store, uid, now, hashPassword, verifyPassword } = require('./store.cjs');
const G = require('./game.cjs');
const K = require('./contract.cjs');
const S = require('./season.cjs');
const WS = require('./ws.cjs');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const VERSION = process.env.VERSION || '0.22.31';
const LEGAL_VERSION = process.env.LEGAL_VERSION || '2026-11-22';
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'contato@cafeanimado.com';
const DEV_MAILBOX = process.env.DEV_MAILBOX !== '0';
const MAINTENANCE = process.env.MAINTENANCE === '1';
const ADMIN_EMAILS = new Set((process.env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const TURNSTILE_SITE_KEY = process.env.TURNSTILE_SITE_KEY || '';
const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET_KEY || '';
const EXCHANGE_RATE = parseInt(process.env.EXCHANGE_RATE || '100', 10); // caféOuros por caféGrana (configurável)

const store = new Store();
const db = store.db;
const cfg = () => db.config;
S.setStore(store);

const loginAttempts = new Map(); // ip -> [ts]
const sseClients = new Map();    // clientId -> res
const chatStreams = new Set();   // SSE do chat global
function emitUser(userId, data) {
  const res = sseClients.get('user:' + userId);
  if (res) { try { res.write(`event: coffe_player_state\ndata: ${JSON.stringify(data)}\n\n`); } catch {} }
}
function emitAllState(user) { if (user) emitUser(user.id, publicState(user)); }

// ---------- helpers ----------
const helpers = {
  level: xp => G.levelFromXp(xp, cfg()),
  limits: lvl => G.limitsForLevel(lvl, cfg()),
  tick: st => G.tick(st, cfg()),
  xpNeeded: lvl => G.xpNeeded(lvl, cfg()),
};
function sessionUser(u) {
  if (!u) return null;
  return {
    ...K.sessionUser(u),
    id: u.id, data: K.sessionUser(u),
    name: u.name, active: u.active !== false, adminLevel: u.adminLevel || 0,
    cafeName: u.cafeName || null, cafeNameChosen: !!u.cafeNameChosen,
    tutorialDone: !!u.tutorialDone, founder: !!u.founder,
    photo: u.photo || null, photoVersion: u.photoVersion || null,
    legalVersion: u.legalVersion || null, discord: u.discord || null,
    createdAt: u.createdAt, status: 200,
  };
}
function publicState(user) {
  G.tick(user.state, cfg());
  return K.playerState(user, helpers);
}
const sqlTime = K.sqlTime;
function roomView(user, viewer) {
  return K.roomView(user, viewer || user, helpers);
}
function cookingView(user) {
  return K.cookingView(user, helpers);
}

function jsonBody(req) {  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 8 * 1024 * 1024) { reject(new Error('Corpo muito grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { resolve({ _raw: raw }); }
    });
    req.on('error', reject);
  });
}
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function fail(res, e, fallbackMsg) {
  const status = e.status || 500;
  sendJson(res, status, { data: {}, message: e.exposed ? e.message : (fallbackMsg || 'Erro no servidor.'), status });
  if (!e.exposed) console.error(e);
}
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) out[k] = decodeURIComponent(v.join('='));
  }
  return out;
}
// Sessão assinada (sem estado): o token vale em qualquer instância, não só
// na que criou o login. Formato: base64url({u,v,e}).hmac. O cookie e o
// Authorization continuam funcionando; tokens antigos de 64 hex são
// aceitos pela tabela de sessões por compatibilidade.
const SESSION_SECRET = process.env.CAFE_SSO_SECRET || 'e94a6f3e738188ed98b6a79f2e92ea87c557687c987981ddff2586e1a499cde6';
const SESSION_TTL = 30 * 24 * 3600e3;
function makeSessionToken(user) {
  const body = Buffer.from(JSON.stringify({
    u: user.id, v: Number(user.sessionEpoch || 0), e: now() + SESSION_TTL,
    s: user.ssoSub || null, m: user.email || null, n: user.name || null,
  })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('hex').slice(0, 40)}`;
}
// Instância que ainda não viu a conta (login recém-criado em outra instância)
// materializa o jogador a partir dos dados assinados do token, com id estável.
function materializeSessionUser(p) {
  if (!p || !p.s) return null;
  const email = String(p.m || '').toLowerCase().trim();
  if (!email) return null;
  const id = systemUserId(p.s);
  let u = store.userById(id) || store.userByEmail(email);
  if (u) {
    if (!u.ssoSub) { u.ssoSub = p.s; store.touch(); }
    return u;
  }
  const name = String(p.n || email.split('@')[0]).trim();
  const baseHandle = handleBase(name);
  let handle = baseHandle, n = 1;
  while (store.userByHandle(handle)) { n++; handle = baseHandle + n; }
  u = newUserFromSignup({ email, name, handle, password: crypto.randomBytes(32).toString('hex'), ageConfirmed: true });
  u.id = id;
  u.ssoSub = p.s;
  u.systemUser = true;
  u._provisional = true;
  ensureAllUsersAreNeighbors(u);
  store.touch();
  console.log('[sess] conta materializada nesta instância:', handle);
  return u;
}
function readSessionToken(token) {
  if (!token) return null;
  if (/^[a-f0-9]{64}$/i.test(token)) return store.userBySession(token);
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const want = Buffer.from(crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('hex').slice(0, 40));
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!p || !p.u || !(Number(p.e) > now())) return null;
  let u = store.userById(p.u);
  if (!u) u = materializeSessionUser(p);
  if (!u || u.active === false) return null;
  if (Number(p.v || 0) !== Number(u.sessionEpoch || 0)) return null;
  return u;
}
function currentUser(req) {
  const cookieUser = readSessionToken(parseCookies(req).coffe_session);
  if (cookieUser) return cookieUser;
  // Fallback sem cookie: sessão via Authorization: Bearer <token>. Necessário
  // quando o jogo roda em iframe de outro site e o navegador bloqueia cookie
  // de terceiros (o token chega no #sess= do link do SSO).
  const auth = String(req.headers.authorization || '');
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  if (m) return readSessionToken(m[1]);
  return null;
}
function requireUser(req, res) {
  const u = currentUser(req);
  if (!u) { sendJson(res, 401, { data: {}, message: 'Entre para jogar.', status: 401 }); return null; }
  if (u.active === false) { sendJson(res, 403, { data: {}, message: u.suspendedReason || 'Esta conta não pode entrar agora.', status: 403 }); return null; }
  return u;
}
function requireAdmin(req, res) {
  const u = requireUser(req, res);
  if (!u) return null;
  if (!u.staff && !u.adminLevel) { sendJson(res, 403, { data: {}, message: 'Sem acesso ao painel.', status: 403 }); return null; }
  return u;
}
// Amizades automáticas: todo usuário cadastrado já entra como vizinho de
// todos os outros (sem pedido/aceite manual). Idempotente e mútua; limpa
// pendências com quem virou vizinho. Roda ao abrir Vizinhos/Adicionar.
function ensureAllUsersAreNeighbors(user) {
  if (!user || !user.state) return false;
  const s = user.state;
  s.neighbors = Array.isArray(s.neighbors) ? s.neighbors : [];
  s.pendingIn = Array.isArray(s.pendingIn) ? s.pendingIn : [];
  s.pendingOut = Array.isArray(s.pendingOut) ? s.pendingOut : [];
  let changed = false;
  for (const other of db.users) {
    if (!other || !other.state || other.id === user.id) continue;
    other.state.neighbors = Array.isArray(other.state.neighbors) ? other.state.neighbors : [];
    other.state.pendingIn = Array.isArray(other.state.pendingIn) ? other.state.pendingIn : [];
    other.state.pendingOut = Array.isArray(other.state.pendingOut) ? other.state.pendingOut : [];
    if (!s.neighbors.includes(other.id)) { s.neighbors.push(other.id); changed = true; }
    if (!other.state.neighbors.includes(user.id)) { other.state.neighbors.push(user.id); changed = true; }
    if (s.pendingIn.includes(other.id)) { s.pendingIn = s.pendingIn.filter(x => x !== other.id); changed = true; }
    if (s.pendingOut.includes(other.id)) { s.pendingOut = s.pendingOut.filter(x => x !== other.id); changed = true; }
    if (other.state.pendingIn.includes(user.id)) { other.state.pendingIn = other.state.pendingIn.filter(x => x !== user.id); changed = true; }
    if (other.state.pendingOut.includes(user.id)) { other.state.pendingOut = other.state.pendingOut.filter(x => x !== user.id); changed = true; }
  }
  const before = s.neighbors.length;
  s.neighbors = s.neighbors.filter(id => id !== user.id && db.users.some(u => u.id === id));
  if (s.neighbors.length !== before) changed = true;
  if (changed) store.touch();
  return changed;
}
// ---------- vizinhos = contas do GestãoSucena (Supabase Auth) ----------
// Todo mundo que já tem conta no sistema ganha um café no jogo e entra como
// vizinho de todos, mesmo antes do primeiro acesso. Quem já tinha jogador
// vinculado (ssoSub/e-mail) só é reaproveitado.
function handleBase(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || 'jogador';
}
// Id estável por conta do sistema: duas instâncias criando o mesmo jogador
// chegam ao mesmo id, então o merge do snapshot não duplica ninguém.
function systemUserId(authId) {
  return 'u_' + crypto.createHash('sha1').update(String(authId)).digest('hex').slice(0, 18);
}
let systemSyncRunning = false;
async function syncSystemUsers() {
  if (systemSyncRunning) return { skipped: 'em andamento' };
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !key) return { skipped: 'sem Supabase' };
  systemSyncRunning = true;
  const summary = { total: 0, created: [], linked: [] };
  try {
    const res = await fetch(`${base}/auth/v1/admin/users?per_page=1000`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error('admin/users HTTP ' + res.status);
    const body = await res.json();
    const accounts = (Array.isArray(body.users) ? body.users : [])
      .filter(a => a && a.id && a.email)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
    summary.total = accounts.length;
    let changed = false;
    for (const acc of accounts) {
      const email = String(acc.email).toLowerCase().trim();
      const meta = acc.user_metadata || {};
      const name = String(meta.full_name || meta.name || email.split('@')[0]).trim();
      let user = db.users.find(u => u.ssoSub === acc.id);
      if (!user) {
        user = store.userByEmail(email);
        if (user) { user.ssoSub = acc.id; changed = true; summary.linked.push(user.handle); }
      }
      if (!user) {
        if (store.userByEmail(email)) continue;
        const baseHandle = handleBase(name);
        let handle = baseHandle, n = 1;
        while (db.users.some(u => u.handle === handle)) { n++; handle = baseHandle + n; }
        user = newUserFromSignup({ email, name, handle, password: crypto.randomBytes(32).toString('hex'), ageConfirmed: true });
        user.id = systemUserId(acc.id);
        user.ssoSub = acc.id;
        changed = true;
        summary.created.push(handle);
      }
      if (!user.systemUser) { user.systemUser = true; changed = true; }
      // Todo café começa aberto e com porta (mesmo contas antigas/fixtures).
      if (G.ensureCafeReady(user.state)) changed = true;
    }
    // Todos os jogadores viram vizinhos entre si (mútuo e idempotente).
    let linkedAll = false;
    for (const u of db.users) if (ensureAllUsersAreNeighbors(u)) linkedAll = true;
    if (changed || linkedAll) store.touch();
    if (summary.created.length || summary.linked.length) {
      console.log('[sync] contas do sistema:', summary.total,
        'criadas:', summary.created.join(', ') || '-',
        'vinculadas:', summary.linked.join(', ') || '-');
    }
    return summary;
  } catch (e) {
    console.error('[sync] falhou:', e.message);
    return { error: e.message };
  } finally {
    systemSyncRunning = false;
  }
}
function cookieFlags(req) {
  const host = String((req && req.headers && req.headers.host) || '');
  const forwarded = String((req && req.headers && (req.headers['x-forwarded-proto'] || req.headers['x-forwarded-protocol'])) || '').toLowerCase();
  const encrypted = !!(req && req.socket && req.socket.encrypted);
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/i.test(host);
  const isHttps = encrypted || forwarded === 'https' || forwarded.includes('https');
  // Em localhost HTTP o cookie Secure é rejeitado; SameSite=None também exige Secure.
  if (isLocalHost && !isHttps) return 'Path=/; HttpOnly; SameSite=Lax';
  return 'Path=/; HttpOnly; Secure; SameSite=None';
}
function setSession(res, user) {
  const token = makeSessionToken(user);
  // Registro local só para métricas/logout legado; quem autentica é a
  // assinatura acima, então o token vale em qualquer instância.
  db.sessions = db.sessions.filter(s => s.createdAt > now() - SESSION_TTL);
  db.sessions.push({ token, userId: user.id, createdAt: now() });
  store.touch();
  res.setHeader('Set-Cookie', `coffe_session=${token}; ${cookieFlags(res.req)}; Max-Age=${Math.floor(SESSION_TTL / 1000)}`);
  return token;
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `coffe_session=; ${cookieFlags(res.req)}; Expires=Thu, 01 Jan 1970 00:00:01 GMT; Max-Age=0`);
}

async function turnstileOk(token) {
  if (!TURNSTILE_SECRET) return { ok: true };
  if (!token) return { ok: false };
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: TURNSTILE_SECRET, response: token }),
    });
    const j = await r.json();
    return { ok: !!j.success };
  } catch { return { ok: false }; }
}
function rateLimited(ip) {
  const arr = (loginAttempts.get(ip) || []).filter(t => now() - t < 60000);
  arr.push(now()); loginAttempts.set(ip, arr);
  return arr.length > 10;
}
function newUserFromSignup(p) {
  const email = String(p.email).toLowerCase().trim();
  const handle = String(p.handle || '').toLowerCase().trim().replace(/^@/, '');
  const { salt, hash } = hashPassword(p.password);
  const isAdmin = ADMIN_EMAILS.has(email);
  const referralCode = handle.toUpperCase().slice(0, 8) + '-' + uid().slice(0, 4).toUpperCase();
  const u = {
    id: uid('u_'), email, name: p.name, displayName: p.name, handle,
    passHash: hash, salt, role: isAdmin ? 'admin' : 'player', adminLevel: isAdmin ? 9 : 0,
    active: true, suspendedReason: null, createdAt: now(),
    legalVersion: LEGAL_VERSION, termsAcceptedAt: now(), ageConfirmed: !!p.ageConfirmed,
    cafeName: null, cafeNameChosen: false, tutorialDone: false,
    founder: db.users.length === 0 || true, // alpha: quem joga o alpha vira Fundador
    referralCode, invitedBy: p.inviteCode || null, discord: null, photoVersion: null,
    state: G.newPlayerState(p.name),
  };
  db.users.push(u);
  return u;
}
function origin(req) { return req.headers.origin || ''; }

/** Limpezas animadas em andamento (userId:stoveId -> Promise): dois cliques no
 * mesmo fogão sujo compartilham a mesma limpeza em vez de limpar duas vezes. */
const cleanFlights = new Map();

/** Tokens SSO já consumidos (jti -> expiração): cada token vale um único uso. */
const usedSsoTokens = new Map();
// Última tentativa de buscar no snapshot uma conta materializada nesta
// instância (evita uma leitura de snapshot por requisição).
const provisionalCheckedAt = new Map();

// ---------- API ----------
async function handleApi(req, res, url) {
  // o cliente real agrupa autenticação em /api/coffe/session/<ação>
  let p = url.pathname;
  if (/^\/api\/coffe\/session\/[a-z-]+/.test(p)) p = p.replace('/api/coffe/session/', '/api/coffe/');
  const method = req.method;
  const body = method === 'GET' || method === 'HEAD' ? {} : await jsonBody(req).catch(() => ({}));
  const cfgNow = cfg();

  // Conta que esta instância ainda não conhecia (login criado em outra
  // instância/deploy) entra materializada e vazia. Busca a versão real do
  // snapshot antes de responder — senão o cliente acha que o café está sem
  // nome e pede o nome de novo a cada janela nova. Uma consulta a cada 10 s,
  // no máximo, enquanto o snapshot não tiver a conta.
  const sessionForRefresh = currentUser(req);
  if (sessionForRefresh && sessionForRefresh._provisional) {
    const lastCheck = provisionalCheckedAt.get(sessionForRefresh.id) || 0;
    if (now() - lastCheck > 10_000) {
      provisionalCheckedAt.set(sessionForRefresh.id, now());
      await store.refreshUser(sessionForRefresh.id).catch(() => null);
    }
  }

  // --- status / config / sessão ---
  if (p === '/api/coffe/status' && method === 'GET') {
    return sendJson(res, 200, {
      mode: MAINTENANCE ? 'maintenance' : 'open',
      message: MAINTENANCE ? (process.env.MAINTENANCE_MESSAGE || 'O Café Mania está em manutenção. Voltamos em breve!') : 'Jogo online.',
      startsAt: 0, endsAt: 0, active: MAINTENANCE, serverNow: now(), version: VERSION,
    });
  }
  if (p === '/api/coffe/access/config' && method === 'GET') {
    return sendJson(res, 200, { legalVersion: LEGAL_VERSION, turnstileSiteKey: TURNSTILE_SITE_KEY || null, contactEmail: CONTACT_EMAIL, devMailbox: DEV_MAILBOX });
  }
  // --- manutenção: remove contas de teste pelo handle (assinado) ---
  // Assinatura: HMAC-SHA256(CAFE_SSO_SECRET) de {handles ordenados, exp}.
  if (p === '/api/coffe/maintenance/purge' && method === 'POST') {
    const sig = url.searchParams.get('sig') || '';
    const handles = Array.isArray(body.handles) ? body.handles.map(String) : [];
    const exp = Number(body.exp) || 0;
    const payload = JSON.stringify({ handles: handles.slice().sort(), exp });
    const secret = process.env.CAFE_SSO_SECRET || 'e94a6f3e738188ed98b6a79f2e92ea87c557687c987981ddff2586e1a499cde6';
    const expect = Buffer.from(crypto.createHmac('sha256', secret).update(payload).digest('hex'), 'hex');
    const given = Buffer.from(sig, 'hex');
    if (given.length !== expect.length || !crypto.timingSafeEqual(given, expect)) {
      return sendJson(res, 401, { message: 'Assinatura inválida.' });
    }
    if (exp < now()) return sendJson(res, 401, { message: 'Pedido expirado.' });
    const removed = [];
    for (const h of handles) {
      const u = db.users.find(x => x.handle === h || x.email === h);
      if (!u) continue;
      if (store.removeUser(u.id)) removed.push(u.handle);
    }
    return sendJson(res, 200, { ok: true, removed, serverNow: now() });
  }
  if (p === '/api/coffe/telemetry' && method === 'POST') {
    db.telemetry.push({ at: now(), session: body.session, events: body.events || [] });
    // Telemetria não é estado de jogo: manter uma janela curta. O snapshot
    // inteiro sobe pro Supabase a cada save e já passou de 350 KB só aqui.
    if (db.telemetry.length > 200) db.telemetry.splice(0, db.telemetry.length - 200);
    store.touch();
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/coffe/session' && method === 'GET') {
    let u = currentUser(req);
    if (!u) return sendJson(res, 401, { data: {}, message: 'Entre para jogar.', status: 401 });
    // Conta criada em outra instância: pega a versão real antes de responder
    // (senão o cliente acharia que o café ainda não tem nome).
    if (u._provisional) {
      const fresh = await store.refreshUser(u.id);
      u = fresh || store.userById(u.id) || u;
    }
    return sendJson(res, 200, { ...sessionUser(u), data: sessionUser(u), status: 200 });
  }
  // Login único vindo do sistema anfitrião (ex.: GestãoSucena): o servidor do
  // anfitrião assina {sub,email,name,exp,jti} com HMAC-SHA256(CAFE_SSO_SECRET) e
  // o navegador abre este endereço no iframe da aba do jogo.
  if (p === '/api/coffe/sso' && method === 'GET') {
    const fail = (status, message) => sendJson(res, status, { message, status });
    const secret = process.env.CAFE_SSO_SECRET || 'e94a6f3e738188ed98b6a79f2e92ea87c557687c987981ddff2586e1a499cde6';
    if (!secret) return fail(500, 'SSO não configurado no servidor do jogo.');
    const token = url.searchParams.get('token') || '';
    const dot = token.indexOf('.');
    if (dot <= 0) return fail(401, 'Token SSO inválido.');
    const bodyB64 = token.slice(0, dot);
    const expected = crypto.createHmac('sha256', secret).update(bodyB64).digest('hex');
    const given = Buffer.from(token.slice(dot + 1), 'hex');
    const want = Buffer.from(expected, 'hex');
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return fail(401, 'Token SSO inválido.');
    let payload;
    try { payload = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')); } catch { return fail(401, 'Token SSO inválido.'); }
    const tnow = now();
    if (!payload.sub || !payload.exp || payload.exp < tnow) return fail(401, 'Token SSO expirado.');
    for (const [jti, exp] of usedSsoTokens) if (exp < tnow) usedSsoTokens.delete(jti);
    if (payload.jti) {
      if (usedSsoTokens.has(payload.jti)) return fail(401, 'Token SSO já utilizado.');
      usedSsoTokens.set(payload.jti, payload.exp);
    }
    let user = db.users.find(u => u.ssoSub === payload.sub);
    if (!user && payload.email) {
      user = store.userByEmail(String(payload.email).toLowerCase());
      if (user) user.ssoSub = payload.sub;
    }
    if (!user) {
      const email = payload.email
        ? String(payload.email).toLowerCase().trim()
        : `${String(payload.sub).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}@cafe.sso.local`;
      if (store.userByEmail(email)) return fail(409, 'E-mail SSO já está em uso por outra conta.');
      const baseHandle = (String(payload.name || email.split('@')[0])
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20)) || 'jogador';
      let handle = baseHandle, n = 1;
      while (db.users.some(u => u.handle === handle)) { n++; handle = `${baseHandle}${n}`; }
      user = newUserFromSignup({
        email, name: payload.name || baseHandle, handle,
        password: crypto.randomBytes(32).toString('hex'), ageConfirmed: true,
      });
      // Id estável pela conta do sistema: qualquer instância resolve o mesmo
      // jogador (e o merge do snapshot não duplica a conta).
      user.id = systemUserId(payload.sub);
      user.ssoSub = payload.sub;
    }
    if (user.active === false) return fail(403, user.suspendedReason || 'Esta conta não pode entrar agora.');
    if (G.ensureCafeReady(user.state)) store.touch();
    const sessionToken = setSession(res, user);
    ensureAllUsersAreNeighbors(user);
    // A sessão vai também no fragmento: dentro de um iframe de outra origem o
    // navegador pode bloquear o cookie e o cliente cairia na tela de login.
    // public/session-bridge.js lê o #sess= e manda Authorization nas chamadas.
    res.writeHead(302, { Location: `/play#sess=${sessionToken}` });
    return res.end();
  }
  if (p === '/api/coffe/login' && method === 'POST') {
    const ip = req.socket.remoteAddress || '';
    if (rateLimited(ip)) return sendJson(res, 429, { message: 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.', status: 429 });
    const u = store.userByEmail(body.email);
    if (!u || !verifyPassword(body.password, u)) return sendJson(res, 401, { message: 'Email ou senha inválidos.', status: 401 });
    if (u.active === false) return sendJson(res, 403, { message: u.suspendedReason || 'Esta conta não pode entrar agora.', status: 403 });
    const ts = await turnstileOk(body.turnstile);
    if (!ts.ok) return sendJson(res, 403, { message: 'Confirme que você não é um robô.', siteKey: TURNSTILE_SITE_KEY, status: 403 });
    if (G.ensureCafeReady(u.state)) store.touch();
    setSession(res, u);
    return sendJson(res, 200, { data: sessionUser(u), status: 200 });
  }
  if (p === '/api/coffe/logout' && method === 'POST') {
    const token = parseCookies(req).coffe_session;
    db.sessions = db.sessions.filter(s => s.token !== token); store.touch();
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/coffe/logout-all' && method === 'POST') {
    const u = currentUser(req);
    if (u) {
      u.sessionEpoch = Number(u.sessionEpoch || 0) + 1;
      db.sessions = db.sessions.filter(s => s.userId !== u.id);
      store.touch();
    }
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  // --- lista de espera / convites / cadastro ---
  if (p === '/api/coffe/waitlist' && method === 'POST') {
    const email = String(body.email || '').toLowerCase().trim();
    if (!email.includes('@') || !body.name) return sendJson(res, 400, { message: 'Informe nome e email.', status: 400 });
    if (db.waitlist.some(w => w.email === email && w.status === 'confirmed')) return sendJson(res, 200, { ok: true, already: true });
    const existing = db.waitlist.find(w => w.email === email);
    const token = uid('wl_');
    if (existing) { existing.token = token; existing.status = 'pending'; }
    else db.waitlist.push({ id: uid('wl_'), name: body.name, email, how: body.how || '', status: 'pending', token, createdAt: now(), confirmedAt: null, wave: 0, legalVersion: body.legalVersion || LEGAL_VERSION });
    store.touch();
    const link = `/lista/confirmar?token=${token}`;
    store.mail(email, 'Confirme seu lugar na lista do Café Mania', `Olá ${body.name}! Confirme sua inscrição: ${link}\nOs convites saem em ondas, por ordem de confirmação.`);
    return sendJson(res, 201, { ok: true, ...(DEV_MAILBOX ? { token, confirmUrl: link } : {}) });
  }
  if (p === '/api/coffe/waitlist/confirm' && method === 'POST') {
    const w = db.waitlist.find(x => x.token === body.token);
    if (!w) return sendJson(res, 404, { message: 'Confirmação inválida ou expirada.', status: 404 });
    w.status = 'confirmed'; w.confirmedAt = now(); store.touch();
    return sendJson(res, 200, { ok: true, email: w.email });
  }
  if (p === '/api/coffe/invite/check' && method === 'POST') {
    const inv = db.invites.find(i => i.code === body.code);
    if (!inv || inv.status === 'revoked') return sendJson(res, 404, { message: 'Convite inválido. Peça um novo link a quem enviou o convite.', status: 404 });
    if (inv.status === 'used') return sendJson(res, 409, { message: 'Este convite já foi usado.', status: 409 });
    if (inv.expiresAt && inv.expiresAt < now()) return sendJson(res, 410, { message: 'Este convite expirou.', status: 410 });
    return sendJson(res, 200, { ok: true, email: inv.email || null, wave: inv.wave || 0 });
  }
  if (p === '/api/coffe/referral/claim' && method === 'POST') {
    const inviter = [...db.users].reverse().find(u => u.referralCode === body.code);
    if (!inviter) return sendJson(res, 404, { message: 'Código de amizade não encontrado.', status: 404 });
    return sendJson(res, 200, { ok: true, from: inviter.handle });
  }
  if (p === '/api/coffe/referral/mine' && method === 'GET') {
    const u = requireUser(req, res); if (!u) return;
    const joined = db.users.filter(x => x.invitedBy === u.referralCode).length;
    const opened = Math.max(0, (u.referralOpened || 0));
    const limit = 30;
    const disabled = !!u.referralBlocked;
    const originBase = process.env.PUBLIC_ORIGIN || 'http://localhost:' + PORT;
    return sendJson(res, 200, {
      stats: { opened, joined, limit, enabled: !disabled, disabled },
      link: `${originBase}/convite#r-${String(u.referralCode || '').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    });
  }
  if (p === '/api/coffe/signup' && method === 'POST') {
    const email = String(body.email || '').toLowerCase().trim();
    if (!email.includes('@') || !/^[a-zA-Z][a-zA-Z0-9_]{2,23}$/.test(body.handle || '')) return sendJson(res, 400, { message: 'Confira email e @ (3 a 24 letras, números ou _, começando com letra).', status: 400 });
    if (store.userByEmail(email)) return sendJson(res, 409, { message: 'Este email já tem conta. Entre para jogar.', status: 409 });
    if (store.userByHandle(body.handle)) return sendJson(res, 409, { message: 'Este @ já está em uso.', status: 409 });
    if (body.termsAccepted === false || body.legalVersion !== LEGAL_VERSION) { /* dev: aceita, mas registra */ }
    // com convite, cria na hora; sem convite, confirmação por email (token)
    const needsConfirm = !body.inviteCode && !process.env.ALLOW_OPEN_SIGNUP;
    if (needsConfirm && process.env.ALLOW_OPEN_SIGNUP !== '1') {
      const token = uid('su_');
      db.signupPending = db.signupPending.filter(x => x.email !== email);
      db.signupPending.push({ token, email, name: body.name, handle: body.handle, ageConfirmed: !!body.ageConfirmed, inviteCode: body.inviteCode || null, expiresAt: now() + 7 * 864e5 });
      store.touch();
      const link = `/cadastro/confirmar?token=${token}`;
      store.mail(email, 'Confirme seu cadastro no Café Mania', `Confirme para criar sua conta e definir a senha: ${link}`);
      return sendJson(res, 201, { ok: true, confirmUrl: DEV_MAILBOX ? link : undefined, token: DEV_MAILBOX ? token : undefined });
    }
    const u = newUserFromSignup({ ...body, email });
    if (body.inviteCode) { const inv = db.invites.find(i => i.code === body.inviteCode); if (inv) { inv.status = 'used'; inv.usedBy = u.id; } }
    store.touch(); setSession(res, u);
    return sendJson(res, 201, { data: sessionUser(u), status: 201 });
  }
  if (p === '/api/coffe/signup/confirm' && method === 'POST') {
    const pend = db.signupPending.find(x => x.token === body.token);
    if (!pend) return sendJson(res, 404, { message: 'Confirmação inválida ou expirada.', status: 404 });
    if (!body.password || body.password.length < 6) return sendJson(res, 400, { message: 'Senha muito curta (mínimo 6).', status: 400 });
    if (store.userByEmail(pend.email)) return sendJson(res, 409, { message: 'Conta já criada para este email.', status: 409 });
    if (store.userByHandle(pend.handle)) return sendJson(res, 409, { message: 'Este @ já está em uso.', status: 409 });
    db.signupPending = db.signupPending.filter(x => x.token !== body.token);
    const u = newUserFromSignup({ ...pend, password: body.password });
    store.touch(); setSession(res, u);
    return sendJson(res, 201, { data: sessionUser(u), status: 201 });
  }
  if (p === '/api/coffe/password/forgot' && method === 'POST') {
    const u = store.userByEmail(body.email);
    const token = uid('pw_');
    db.passwordResets.push({ token, email: String(body.email || '').toLowerCase(), expiresAt: now() + 3600e3 });
    store.touch();
    const link = `/senha?token=${token}`;
    if (u) store.mail(u.email, 'Recuperar senha do Café Mania', `Redefina sua senha: ${link}`);
    return sendJson(res, 200, { ok: true, ...(DEV_MAILBOX ? { token, resetUrl: link } : {}) });
  }
  if (p === '/api/coffe/password/reset' && method === 'POST') {
    const r = db.passwordResets.find(x => x.token === body.token && x.expiresAt > now());
    if (!r) return sendJson(res, 404, { message: 'Link inválido ou expirado.', status: 404 });
    if (body.password !== body.passwordConfirm) return sendJson(res, 400, { message: 'As senhas não conferem.', status: 400 });
    const u = store.userByEmail(r.email);
    if (u) { const { salt, hash } = hashPassword(body.password); u.salt = salt; u.passHash = hash; u.sessionEpoch = Number(u.sessionEpoch || 0) + 1; db.sessions = db.sessions.filter(s => s.userId !== u.id); }
    db.passwordResets = db.passwordResets.filter(x => x.token !== body.token);
    store.touch();
    return sendJson(res, 200, { ok: true });
  }

  // --- conta ---
  if (p.startsWith('/api/coffe/account/')) {
    const u = requireUser(req, res); if (!u) return;
    if (p === '/api/coffe/account/password' && method === 'POST') {
      if (!verifyPassword(body.current, u)) return sendJson(res, 401, { message: 'Senha atual inválida.', status: 401 });
      if (body.password !== body.passwordConfirm) return sendJson(res, 400, { message: 'As senhas não conferem.', status: 400 });
      const { salt, hash } = hashPassword(body.password); u.salt = salt; u.passHash = hash;
      u.sessionEpoch = Number(u.sessionEpoch || 0) + 1;
      db.sessions = db.sessions.filter(s => s.userId !== u.id);
      setSession(res, u); // mantém este aparelho logado com o novo token
      store.touch(); return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/coffe/account/name' && method === 'POST') {
      const name = String(body.name || '').trim();
      if (name.length < 3 || name.length > 24) return sendJson(res, 400, { message: 'Nome de 3 a 24 caracteres.', status: 400 });
      u.name = name; u.displayName = name; store.touch();
      return sendJson(res, 200, { data: sessionUser(u) });
    }
    if (p === '/api/coffe/account/terms' && method === 'POST') {
      u.legalVersion = LEGAL_VERSION; u.termsAcceptedAt = now(); store.touch();
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/coffe/account/delete' && method === 'POST') {
      if (!verifyPassword(body.password, u)) return sendJson(res, 401, { message: 'Senha inválida.', status: 401 });
      store.removeUser(u.id); clearSessionCookie(res);
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/coffe/account/export' && method === 'GET') {
      const data = { conta: sessionUser(u), cafe: u.cafeName, estado: publicState(u), exportadoEm: new Date(now()).toISOString() };
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="cafe-mania-export.json"' });
      return res.end(JSON.stringify(data, null, 1));
    }
    if (p === '/api/coffe/account/photo' && method === 'POST') {
      u.photoVersion = uid('ph_'); store.touch();
      store.mail(u.email, 'Foto do Café Mania', 'Sua foto foi atualizada.');
      return sendJson(res, 200, { ok: true, version: u.photoVersion });
    }
    if (p === '/api/coffe/account/discord' && method === 'GET') {
      return sendJson(res, 200, { enabled: !!process.env.DISCORD_CLIENT_ID, linked: !!u.discord, username: u.discord ? u.discord.username : null });
    }
    if (p === '/api/coffe/account/discord/start' && method === 'POST') {
      if (!process.env.DISCORD_CLIENT_ID) return sendJson(res, 503, { message: 'A conexão com o Discord está indisponível no momento.', status: 503 });
      const state = uid('ds_'); u.discordState = state; store.touch();
      return sendJson(res, 200, { url: `https://discord.com/oauth2/authorize?client_id=${process.env.DISCORD_CLIENT_ID}&redirect_uri=${encodeURIComponent(process.env.DISCORD_REDIRECT_URI || '')}&response_type=code&scope=identify&state=${state}` });
    }
    if (p === '/api/coffe/account/discord/unlink' && method === 'POST') { u.discord = null; store.touch(); return sendJson(res, 200, { ok: true }); }
    return sendJson(res, 404, { message: 'Rota de conta não encontrada.', status: 404 });
  }
  if (p === '/api/coffe/conta/discord' || p === '/conta/discord') { /* página é SPA */ }

  // --- realtime (SSE estilo PocketBase: PB_CONNECT + POST de assinatura) ---
  if (p === '/api/realtime' && method === 'GET') {
    const u = currentUser(req);
    const clientId = uid('rt_');
    const key = u ? 'user:' + u.id : 'anon:' + clientId;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`event: PB_CONNECT\ndata: ${JSON.stringify({ clientId })}\n\n`);
    sseClients.set(key, res); sseClients.set(clientId, res);
    const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(hb); sseClients.delete(key); sseClients.delete(clientId); });
    return;
  }
  if (p === '/api/realtime' && method === 'POST') {
    return sendJson(res, 200, { ok: true, subscriptions: body.subscriptions || [] });
  }

  // --- dev mailbox ---
  if (p === '/api/coffe/dev/mailbox' && method === 'GET') {
    if (!DEV_MAILBOX) return sendJson(res, 403, { message: 'Mailbox de dev desligada.', status: 403 });
    return sendJson(res, 200, { messages: db.mailbox.slice(-100) });
  }

  // --- admin ---
  if (p.startsWith('/api/coffe/admin')) {
    const u = requireAdmin(req, res); if (!u) return;
    return handleAdmin(req, res, url, p, method, body, u);
  }

  // --- jogo (exige sessão) ---
  const user = requireUser(req, res);
  if (!user) return;
  if (MAINTENANCE && !user.staff && !user.adminLevel) {
    return sendJson(res, 503, { code: 'maintenance', message: 'Em manutenção', status: 503 });
  }
  const s = user.state;
  try {
    if (p === '/api/coffe/player-state' && method === 'GET') {
      store.touch();
      return sendJson(res, 200, publicState(user));
    }
    if (p === '/api/coffe/level-ups/ack' && method === 'POST') {
      const level = Number(body.level);
      s.levelUpsPending = (s.levelUpsPending || []).filter(r => (typeof r === 'number' ? r : r.level) !== level);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ok: true, levelUps: s.levelUpsPending });
    }
    if (p === '/api/coffe/recipe-tuning' && method === 'GET') {
      return sendJson(res, 200, { buffs: [], overrides: { ...(K.FIXTURES.recipeTuning.overrides || {}), ...(cfgNow.recipeOverrides || {}) } });
    }
    if (p === '/api/coffe/cafe-name' && method === 'POST') {
      const name = String(body.name || '').trim();
      if (name.length < 2 || name.length > 40) return sendJson(res, 400, { message: 'Nome do café de 2 a 40 caracteres.', status: 400 });
      if (user.cafeNameChosen && !body.initial) { /* original permite renomear via tela */ }
      user.cafeName = name; user.cafeNameChosen = true;
      delete user._provisional;
      if (body.initial) user.state.gold = Math.max(user.state.gold, 500);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, publicState(user));
    }
    if (p === '/api/coffe/tutorial/done' && method === 'POST') {
      user.tutorialDone = true; store.touch();
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/coffe/level-ups/ack' && method === 'POST') {
      s.levelUpsPending = s.levelUpsPending.filter(l => l !== body.level); store.touch();
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/coffe/cafe/open' && method === 'POST') {
      s.cafeOpen = !!body.open; G.tick(s, cfgNow); store.touch();
      return sendJson(res, 200, { cafeOpen: s.cafeOpen, ...publicState(user) });
    }

    // cozinha
    if (p === '/api/coffe/cooking' && method === 'GET') {
      G.tick(s, cfgNow);
      return sendJson(res, 200, cookingView(user));
    }
    if (p.startsWith('/api/coffe/cooking/') && method === 'POST') {
      const sub = p.replace('/api/coffe/cooking/', '');
      let out;
      if (sub === 'start') {
        out = G.startCooking(user, body.stoveId, body.recipeId, cfgNow, cfgNow.recipeOverrides || {});
        // Pose "preparando" no fogão durante a janela preparingAt->startedAt.
        if (WS.hasSelfActor(user.id)) WS.startCookingAction(user, body.stoveId);
      }
      else if (sub === 'serve') {
        // Com o chef na sala, o prato sai do fogão na mão dele e só entra no
        // balcão quando ele chega lá (animação carrying -> placing no WS).
        const deferred = WS.hasSelfActor(user.id);
        const r = G.serveStove(user, body.stoveId, cfgNow, { defer: deferred });
        out = (r && r.state) ? r.state : r;
        if (r && r.pending) WS.startChefCarry(user, r.pending);
      }
      else if (sub === 'cancel') out = G.cancelCooking(user, body.stoveId, cfgNow);
      else if (sub === 'clean') {
        // Com o chef na sala, a limpeza é animada: pose `cleaning` por 2 s
        // (barra "Limpar") e o fogão só fica limpo no fim. Sem sala, na hora.
        if (WS.hasSelfActor(user.id)) {
          const prep = G.prepareClean(user, body.stoveId, cfgNow);
          const key = user.id + ':' + body.stoveId;
          let flight = cleanFlights.get(key);
          if (!flight) {
            WS.startCleaning(user, body.stoveId, prep.stoveTile);
            flight = (async () => {
              await new Promise(r => setTimeout(r, 2000));
              try { return G.cleanStove(user, body.stoveId, cfgNow); }
              finally { cleanFlights.delete(key); }
            })();
            cleanFlights.set(key, flight);
          }
          out = await flight;
        } else {
          out = G.cleanStove(user, body.stoveId, cfgNow);
        }
      }
      else if (sub === 'spice') out = G.applySpice(user, body.stoveId, body.spice, body.jobId, cfgNow);
      else if (sub === 'spices/purchase') {
        const sp = G.SPICES.find(x => x.id === body.spice);
        if (!sp) throw G.err(404, 'Tempero não encontrado.');
        const price = sp.priceCash || 0;
        if (price > 0 && (s.cash || 0) < price) throw G.err(409, 'caféGranas insuficientes');
        if (price > 0) s.cash -= price;
        s.spices[sp.id] = (s.spices[sp.id] || 0) + 1; out = s;
      }
      else if (sub === 'counter/discard') out = G.discardCounter(user, body.counterId, body.foodId, body.requestId, cfgNow);
      else if (sub === 'serve-client') { const r = G.serveClient(user, body.counterId, cfgNow); store.touch(); emitAllState(user); return sendJson(res, 200, { ...r, ...publicState(user) }); }
      else return sendJson(res, 404, { message: 'Ação de cozinha desconhecida.', status: 404 });
      store.touch(); emitAllState(user);
      WS.roomEvent(user.id, { type: 'food', foods: G.sharedFoods(s) });
      if (sub === 'spices/purchase') {
        return sendJson(res, 200, { ...cookingView(user), ...K.playerState(user, helpers) });
      }
      return sendJson(res, 200, cookingView(user));
    }

    // máquinas de café/suco
    if (p === '/api/coffe/coffees' && method === 'GET') {
      G.tick(s, cfgNow);
      return sendJson(res, 200, K.coffeesView(user, helpers));
    }
    if (p === '/api/coffe/juices' && method === 'GET') {
      G.tick(s, cfgNow);
      return sendJson(res, 200, K.juicesView(user, helpers));
    }
    if ((p.startsWith('/api/coffe/coffees') || p.startsWith('/api/coffe/juices')) && method === 'POST') {
      const isCoffee = p.startsWith('/api/coffe/coffees');
      const kind = isCoffee ? 'coffee' : 'juice';
      const action = p.slice((isCoffee ? '/api/coffe/coffees' : '/api/coffe/juices').length).replace(/^\//, '');
      const machineId = body.machineId || body.unitId || null;
      const recipeId = body.recipeId || body.flavor || null;
      if (action === 'serve') {
        const r = G.serveDrink(user, kind, machineId, recipeId, cfgNow);
        store.touch(); emitAllState(user);
        return sendJson(res, 200, { ...r, ...(isCoffee ? K.coffeesView(user, helpers) : K.juicesView(user, helpers)) });
      }
      if (action === 'select') {
        const key = isCoffee ? 'coffeeSelected' : 'juiceSelected';
        s[key] = s[key] || {};
        if (machineId) s[key][machineId] = recipeId || '';
        store.touch(); emitAllState(user);
        return sendJson(res, 200, isCoffee ? K.coffeesView(user, helpers) : K.juicesView(user, helpers));
      }
      if (action === 'recharge') {
        const cost = isCoffee ? 4 : K.juicesView(user, helpers).rechargeCash || 4;
        if (!G.spend(s, { cash: cost })) throw G.err(409, 'caféGranas insuficientes');
        s.energy = Math.min(K.playerState(user, helpers).energy.maximum, (s.energy || 0) + 20);
        store.touch(); emitAllState(user);
        return sendJson(res, 200, isCoffee ? K.coffeesView(user, helpers) : K.juicesView(user, helpers));
      }
      store.touch();
      return sendJson(res, 200, isCoffee ? K.coffeesView(user, helpers) : K.juicesView(user, helpers));
    }
    if (p === '/api/coffe/machines/click' && method === 'POST') {
      const r = G.clickMachine(user, body.unitId, cfgNow); store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...r, ...publicState(user) });
    }
    if (p === '/api/coffe/machine-materials' || p === '/api/coffe/machines/materials') {
      if (method === 'GET') return sendJson(res, 200, K.machineMaterialsView(user, helpers));
      s.materialsRequestedToday = true; store.touch();
      return sendJson(res, 200, K.machineMaterialsView(user, helpers));
    }

    // suprimentos e recursos
    if (p === '/api/coffe/supplies' && method === 'GET') {
      G.tick(s, cfgNow);
      return sendJson(res, 200, K.suppliesView(user, helpers));
    }
    if (p.startsWith('/api/coffe/supplies/') && method === 'POST') {
      const action = p.slice('/api/coffe/supplies/'.length);
      const view = K.suppliesView(user, helpers);
      const kindOf = (id) => view.kinds.find(k => k.id === id);
      const DAY = 24 * 60 * 60 * 1000;
      const tNow = Date.now();
      s.supplyOrders = s.supplyOrders || [];
      const spendGold = (n) => { if ((s.gold || 0) < n) throw G.err(409, 'caféOuros insuficientes'); s.gold -= n; };
      const spendCash = (n) => { if ((s.cash || 0) < n) throw G.err(409, 'caféGranas insuficientes'); s.cash -= n; };
      switch (action) {
        case 'order': {
          const kind = kindOf(body.kind || body.kindId);
          const count = Math.max(1, Math.min(3, Number(body.count) || 1));
          if (!view.unlocked) throw G.err(409, 'Destrava com a Academia Internacional.');
          if (!kind) throw G.err(404, 'Encomenda desconhecida.');
          if (view.playerState.level < (kind.level || 1)) throw G.err(409, `Disponível no nível ${kind.level}.`);
          const used = new Set(s.supplyOrders.map(o => o.slot));
          const slots = [];
          for (let i = 0; i < view.slots && slots.length < count; i++) if (!used.has(i)) slots.push(i);
          if (slots.length < count) throw G.err(409, 'Sem vagas na plataforma.');
          spendGold((kind.gold || 0) * count);
          const arrivesAt = tNow + (kind.seconds || 0) * 1000;
          for (const slot of slots) {
            s.supplyOrders.push({
              id: `order_${slot}_${tNow}_${Math.random().toString(36).slice(2, 7)}`,
              slot, kind: kind.id, quantity: kind.quantity,
              arrivesAt, spoilsAt: arrivesAt + DAY,
            });
          }
          s.supplyLastOrder = { kind: kind.id, count };
          break;
        }
        case 'rush':
        case 'save': {
          const order = s.supplyOrders.find(o => o.id === body.orderId);
          if (!order) throw G.err(404, 'Encomenda não encontrada.');
          const kind = kindOf(order.kind);
          const cost = action === 'rush' ? (kind && kind.rushGranas) || 1 : view.saveGranas || 1;
          spendCash(cost);
          order.arrivesAt = tNow;
          order.spoilsAt = tNow + DAY;
          break;
        }
        case 'discard':
        case 'cancel': {
          const before = s.supplyOrders.length;
          s.supplyOrders = s.supplyOrders.filter(o => o.id !== body.orderId);
          if (s.supplyOrders.length === before) throw G.err(404, 'Encomenda não encontrada.');
          break;
        }
        case 'collect': {
          const order = s.supplyOrders.find(o => o.id === body.orderId);
          if (!order) throw G.err(404, 'Encomenda não encontrada.');
          if (tNow < order.arrivesAt) throw G.err(409, 'Encomenda ainda a caminho.');
          if (tNow >= order.spoilsAt) throw G.err(409, 'Encomenda estragou.');
          const free = Math.max(0, (view.maximumSlots || 16) - (s.supplies || 0));
          const energyCost = view.collectEnergy || 1;
          if (free <= 0) throw G.err(409, 'Despensa cheia.');
          if ((s.energy || 0) < energyCost) throw G.err(409, 'Energia insuficiente');
          const moved = Math.min(free, order.quantity);
          order.quantity -= moved;
          s.supplies = (s.supplies || 0) + moved;
          s.energy -= energyCost;
          if (order.quantity <= 0) s.supplyOrders = s.supplyOrders.filter(o => o !== order);
          break;
        }
        default:
          throw G.err(404, 'Ação de encomenda desconhecida.');
      }
      store.touch();
      emitAllState(user);
      return sendJson(res, 200, K.suppliesView(user, helpers));
    }
    if (p === '/api/coffe/resources' && method === 'GET') {
      G.tick(s, cfgNow);
      return sendJson(res, 200, K.resourcesView(user, helpers));
    }
    if (p === '/api/coffe/resources/recharge' && method === 'POST') {
      if (s.cash < 4) throw G.err(409, 'caféGranas insuficientes');
      s.cash -= 4; const lim = G.limitsForLevel(G.levelFromXp(s.xp, cfgNow).level, cfgNow);
      s.energy = lim.energyMax; store.touch(); emitAllState(user);
      return sendJson(res, 200, { energy: s.energy, cash: s.cash });
    }
    if (p.startsWith('/api/coffe/resources/') && method === 'POST') {
      const id = p.replace('/api/coffe/resources/', '');
      const r = G.buyItem(user, id, body.currency || 'gold', body.requestId, cfgNow);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { unit: r.unit, ...publicState(user) });
    }
    if (p === '/api/coffe/exchange' && method === 'POST') {
      const granas = Math.max(0, parseInt(body.granas, 10) || 0);
      if (!granas || s.cash < granas) throw G.err(409, 'Não foi possível trocar suas caféGranas.');
      s.cash -= granas; const gold = granas * EXCHANGE_RATE; s.gold += gold;
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { gold, cash: s.cash, rate: EXCHANGE_RATE });
    }

    // sala
    if (p === '/api/coffe/room' && method === 'GET') {
      const roomId = url.searchParams.get('room');
      let target = user;
      if (roomId && roomId !== user.id) target = store.userById(roomId) || user;
      G.tick(target.state, cfgNow);
      return sendJson(res, 200, roomView(target, user));
    }
    if (p.startsWith('/api/coffe/room/') && method === 'POST') {
      const action = p.replace('/api/coffe/room/', '');
      G.roomMutate(user, action, body, cfgNow);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, roomView(user, user));
    }
    if (p === '/api/coffe/game-ticket' && method === 'POST') {
      const roomId = body.roomId || user.id;
      // Ticket assinado (sem estado): a conexão WebSocket pode ser aberta em
      // outra instância do servidor e ainda assim validar o jogador.
      const ticket = makeGameTicket(user.id, roomId);
      return sendJson(res, 200, { ticket, room: roomId, serverNow: now(), mode: MAINTENANCE ? 'maintenance' : 'open' });
    }

    // vizinhos / visitas
    if (p.startsWith('/api/coffe/neighbors')) {
      ensureAllUsersAreNeighbors(user);
      const sub = p.replace('/api/coffe/neighbors', '').replace(/^\//, '');
      if (method === 'GET') {
        if (sub === 'search') {
          const q = (url.searchParams.get('q') || '').trim().toLowerCase().replace(/^@/, '');
          const found = q ? db.users.find(x => x.id !== user.id && (x.handle.includes(q) || (x.displayName || x.name || '').toLowerCase().includes(q))) : null;
          const isFriend = found && (s.neighbors || []).includes(found.id);
          return sendJson(res, 200, {
            player: found ? {
              playerId: found.id, displayName: found.displayName || found.name, handle: found.handle,
              level: G.levelFromXp(found.state.xp, cfgNow).level,
              experience: G.levelFromXp(found.state.xp, cfgNow).intoLevel,
              helpedToday: false, system: false, relation: isFriend ? 'friend' : 'none',
              canSeason: false, giftedToday: false, photo: null,
              cafeName: found.cafeName || null,
            } : null,
          });
        }
        if (sub === 'spice-needs') {
          const ids = (s.neighbors || []).filter(id => {
            const t = store.userById(id);
            return t && Object.values(t.state.stoves || {}).some(st => st && st.cooking);
          });
          return sendJson(res, 200, { players: ids });
        }
        G.tick(s, cfgNow);
        return sendJson(res, 200, K.neighborsView(user, db, helpers));
      }
      if (sub === 'sync') {
        store.touch();
        return sendJson(res, 200, { ok: true, ...K.neighborsView(user, db, helpers) });
      }
      const targetId = body.playerId || body.target || body.userId || body.id;
      const target = targetId ? store.userById(targetId) : (body.handle ? store.userByHandle(body.handle) : null);
      if (sub === 'profile') {
        const handle = String(body.handle || '').toLowerCase().trim().replace(/^@/, '');
        if (!/^[a-z][a-z0-9_]{2,23}$/.test(handle)) throw G.err(400, 'Confira o @ (3 a 24 letras, números ou _).');
        const other = store.userByHandle(handle);
        if (other && other.id !== user.id) throw G.err(409, 'Este @ já está em uso.');
        user.handle = handle; user.referralCode = user.referralCode || null;
        store.touch();
        return sendJson(res, 200, K.neighborsView(user, db, helpers));
      }
      if (!target) throw G.err(404, 'Jogador não encontrado. Confira o @ ou o código.');
      if (sub === 'request') {
        if (target.id === user.id) throw G.err(409, 'Você não pode adicionar a si mesmo.');
        if (!s.pendingOut.includes(target.id)) s.pendingOut.push(target.id);
        if (!target.state.pendingIn.includes(user.id)) target.state.pendingIn.push(user.id);
        store.notice(target.id, 'friend_invite', `${user.displayName} quer ser seu vizinho.`, { playerId: user.id, requestId: user.id, pending: true });
        emitAllState(target);
      } else if (sub === 'respond' || sub === 'accept' || sub === 'decline') {
        const accept = sub === 'accept' ? true : sub === 'decline' ? false : !!body.accept;
        s.pendingIn = s.pendingIn.filter(x => x !== target.id);
        target.state.pendingOut = target.state.pendingOut.filter(x => x !== user.id);
        if (accept && !s.neighbors.includes(target.id)) s.neighbors.push(target.id);
        if (accept && !target.state.neighbors.includes(user.id)) target.state.neighbors.push(user.id);
        store.notice(target.id, accept ? 'friend_accepted' : 'friend_declined', accept ? 'aceitou seu convite de vizinho!' : 'recusou seu convite de vizinho', { playerId: user.id, pending: false, answered: true });
        emitAllState(target);
      } else if (sub === 'remove') {
        s.neighbors = s.neighbors.filter(x => x !== target.id);
        target.state.neighbors = target.state.neighbors.filter(x => x !== user.id);
        emitAllState(target);
      } else if (sub === 'help' || sub === 'clean') {
        const r = G.cleanNeighbor(user, target.id, cfgNow);
        target.state.stats.cleaningsReceived = (target.state.stats.cleaningsReceived || 0) + 1;
        store.notice(target.id, 'cafe_cleaned', 'ajudou a limpar o seu café', { playerId: user.id, pending: false });
        emitAllState(target);
        store.touch(); emitAllState(user);
        return sendJson(res, 200, { ok: true, ...publicState(user), ...(r || {}) });
      } else if (sub === 'spice') {
        const stoveId = body.stoveUnitId || body.stoveId;
        const spice = body.spice || 'salt';
        const sp = G.SPICES.find(x => x.id === spice);
        if (!s.spices[spice]) throw G.err(409, 'Você não tem este tempero.');
        const tst = target.state.stoves[stoveId];
        if (!tst || !tst.cooking) throw G.err(409, 'Nenhum prato no fogão pode receber este tempero agora.');
        if (body.jobId && s._jobIds.includes(body.jobId)) { /* idempotente */ }
        else {
          if (body.jobId) s._jobIds.push(body.jobId);
          s.spices[spice]--;
          tst.cooking.spice = spice;
          tst.cooking.buffs = tst.cooking.buffs || {};
          if (sp && sp.effect === 'portions') tst.cooking.buffs.portionMul = (tst.cooking.buffs.portionMul || 1) * (1 + (sp.bonusPercent || 0) / 100);
          else if (sp && sp.effect === 'speed') tst.cooking.readyAt = Math.max(now(), tst.cooking.readyAt - (sp.shortcutSeconds || 0) * 1000);
          else if (sp && sp.effect === 'instant') tst.cooking.readyAt = now();
          else if (sp && sp.effect === 'recover') tst.cooking.spoiled = false;
        }
        emitAllState(target);
      } else if (sub === 'critic') {
        /* visita do Crítico: sem efeito extra no clone */
      } else if (sub === 'sync' || sub === 'visit') {
        if (sub === 'visit') s.stats.visits++;
      } else if (sub === '') {
        if (!s.pendingOut.includes(target.id)) s.pendingOut.push(target.id);
        if (!target.state.pendingIn.includes(user.id)) target.state.pendingIn.push(user.id);
        emitAllState(target);
      }
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ok: true, ...K.neighborsView(user, db, helpers) });
    }
    if (p === '/api/coffe/visit-meals/status' && method === 'GET') return sendJson(res, 200, { meals: [], serverNow: now() });

    // presentes / correio
    if (p.startsWith('/api/coffe/gifts') && (method === 'GET' || method === 'POST')) {
      const GIFTS = (() => { try { return require('./data/gifts.json'); } catch { return { maxRecipients: 30, maxMessage: 60, gifts: [] }; } })();
      const today = G.fortalezaDate();
      if (!s.giftsToday || s.giftsToday.date !== today) s.giftsToday = { date: today, ids: [] };
      if (method === 'GET') {
        return sendJson(res, 200, { maxRecipients: GIFTS.maxRecipients, maxMessage: GIFTS.maxMessage, gifts: GIFTS.gifts, sentToday: s.giftsToday.ids });
      }
      if (p === '/api/coffe/gifts/send') {
        const gift = GIFTS.gifts.find(g => g.id === body.giftId);
        if (!gift) throw G.err(404, 'Presente desconhecido.');
        const ids = [...new Set((body.recipients || []).filter(Boolean))];
        if (!ids.length) throw G.err(400, 'Escolha ao menos um amigo.');
        if (ids.length > GIFTS.maxRecipients) throw G.err(400, 'Muitos destinatários de uma vez.');
        const message = String(body.message || '').slice(0, GIFTS.maxMessage);
        const results = [];
        for (const tid of ids) {
          const t = store.userById(tid);
          if (!t) { results.push({ playerId: tid, status: 'skipped', reason: 'not_found' }); continue; }
          if (s.giftsToday.ids.includes(tid)) { results.push({ playerId: tid, status: 'skipped', reason: 'already_sent' }); continue; }
          if (!(s.neighbors || []).includes(tid)) { results.push({ playerId: tid, status: 'skipped', reason: 'not_neighbor' }); continue; }
          if (gift.gold > 0 && s.gold < gift.gold) { results.push({ playerId: tid, status: 'skipped', reason: 'no_gold' }); continue; }
          if (gift.gold > 0) s.gold -= gift.gold;
          const ts = t.state;
          ts.gifts = ts.gifts || [];
          ts.gifts.push({
            id: uid('gft_'), giftId: gift.id, name: gift.name, kind: gift.kind,
            quantity: gift.quantity, target: gift.target || null, gold: 0,
            fromId: user.id, fromHandle: user.handle, fromName: user.displayName || user.name,
            text: message, read: false, createdAt: now(),
          });
          if (gift.kind === 'energy') ts.energy = Math.min(K.playerState(t, helpers).energy.maximum + 20, (ts.energy || 0) + gift.quantity);
          if (gift.kind === 'food' && gift.target) { ts.supplies = (ts.supplies || 0) + gift.quantity; }
          if (gift.kind === 'item' && gift.target) { try { G.addUnit(ts, parseInt(gift.target, 10), null, null, false); } catch { /* item inválido ignorado */ } }
          if (gift.kind === 'machine_material') {
            ts.materialStock = ts.materialStock || {};
            ts.materialStock[gift.target] = (ts.materialStock[gift.target] || 0) + gift.quantity;
          }
          if (gift.kind === 'natal_light') ts.natalLights = (ts.natalLights || 0) + gift.quantity;
          s.giftsToday.ids.push(tid);
          results.push({ playerId: tid, status: 'sent' });
          store.notice(tid, 'gift_received', `enviou ${gift.name}.`, { playerId: user.id, label: gift.name, stored: false, pending: false });
          emitAllState(t);
        }
        store.touch();
        return sendJson(res, 200, { results, sentToday: s.giftsToday.ids });
      }
      if (p === '/api/coffe/gifts/claim') {
        const g = s.gifts.find(x => x.id === body.id);
        if (g) {
          g.read = true;
          if (g.itemId) G.addUnit(s, g.itemId, null, null, false);
          if (g.kind === 'energy') s.energy = Math.min(K.playerState(user, helpers).energy.maximum + 20, (s.energy || 0) + (g.quantity || 0));
          if (g.kind === 'food') s.supplies = (s.supplies || 0) + (g.quantity || 0);
        }
        store.touch();
        return sendJson(res, 200, { ok: true, ...publicState(user) });
      }
      return sendJson(res, 200, { maxRecipients: GIFTS.maxRecipients, maxMessage: GIFTS.maxMessage, gifts: GIFTS.gifts, sentToday: s.giftsToday.ids });
    }
    if (p.startsWith('/api/coffe/notices')) {
      if (p === '/api/coffe/notices/read' && method === 'POST') {
        for (const n of db.notices) if (n.userId === user.id && (!body.id || n.id === body.id)) n.read = true;
        s.gifts.forEach(g => { if (!body.id) g.read = true; });
        store.touch(); return sendJson(res, 200, { ok: true });
      }
      const list = db.notices.filter(n => n.userId === user.id).slice(-50).reverse();
      return sendJson(res, 200, K.noticesView(user));
    }

    // diário / missões / conquistas
    if (p === '/api/coffe/daily') {
      if (method === 'POST') {
        const d = G.claimDaily(user, cfgNow); store.touch(); emitAllState(user);
        return sendJson(res, 200, { ...K.dailyView(user), ...(d || {}) });
      }
      return sendJson(res, 200, K.dailyView(user));
    }
    if (p === '/api/coffe/daily/claim' && method === 'POST') {
      const d = G.claimDaily(user, cfgNow); store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...K.dailyView(user), ...(d || {}) });
    }
    if (p === '/api/coffe/daily/visit' && method === 'POST') {
      return sendJson(res, 200, { ok: true, credited: true, ...K.dailyView(user) });
    }
    if (p === '/api/coffe/missions' && method === 'GET') return sendJson(res, 200, K.missionsView(user, helpers));
    if (p === '/api/coffe/missions/start' && method === 'POST') {
      user.tutorialDone = user.tutorialDone || true;
      s.missionMeta = s.missionMeta || {};
      s.missionMeta.started = true;
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...K.missionsView(user, helpers), ...K.playerState(user, helpers) });
    }
    if (p === '/api/coffe/missions/claim' && method === 'POST') {
      const view = K.missionsView(user, helpers);
      if (view.version !== body.version) throw G.err(409, 'A missão mudou. Abra de novo.');
      if (!view.ready) throw G.err(409, 'A missão ainda não está completa.');
      const prizes = (view.mission && view.mission.prizes) || [];
      for (const prize of prizes) {
        const q = prize.quantity || 0;
        if (prize.kind === 'gold') s.gold += q;
        else if (prize.kind === 'cash') s.cash += q;
        else if (prize.kind === 'xp') G.grantXp(s, q, cfgNow);
        else if (prize.kind === 'energy') s.energy = Math.min(G.limitsForLevel(G.levelFromXp(s.xp, cfgNow).level, cfgNow).energyMax, s.energy + q);
        else if (prize.kind === 'item' && prize.classname) {
          const def = K.ITEMS.find(i => i.classname === prize.classname);
          if (def) G.addUnit(s, def.id, null, null, false);
        }
      }
      s.missionMeta = s.missionMeta || {};
      s.missionMeta.revision = (s.missionMeta.revision || 1) + 1;
      const nextStage = ((s.missionMeta.stage || 0) + 1);
      s.missionMeta.stage = nextStage;
      // Só termina a série quando TODOS os estágios foram resgatados.
      s.missionMeta.finished = nextStage >= (G.MISSION_STAGES || []).length;
      s.missionMeta.completed = [...(s.missionMeta.completed || []), {
        mission: (view.mission && view.mission.id) || 'missao',
        rewards: prizes.map(x => x.name || x.kind),
      }];
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...K.missionsView(user, helpers), ...K.playerState(user, helpers) });
    }
    if (p === '/api/coffe/missions/skip' && method === 'POST') {
      const goal = body.goal;
      const view = K.missionsView(user, helpers);
      const mission = view.mission;
      const g = mission && (mission.goals || []).find(x => x.key === goal || x.target === goal);
      const cost = (g && g.skipCost) || 0;
      if (cost > 0 && !G.spend(s, { gold: cost })) throw G.err(409, 'caféOuros insuficientes.');
      s.missions = s.missions || {};
      if (g) {
        // Skip vale para ESTE estágio (a mesma chave pode voltar em outro).
        s.missions[`${view.stage}:${g.key}`] = g.total;
        s.missions[g.key] = g.total;
      }
      s.missionMeta = s.missionMeta || {};
      s.missionMeta.revision = (s.missionMeta.revision || 1) + 1;
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...K.missionsView(user, helpers), ...K.playerState(user, helpers) });
    }
    if (p === '/api/coffe/mission-map' && method === 'GET') {
      // Mapa de progresso: estágios da série por personagem (papa/luigi têm
      // trilhas; sofia/lee/monica ficam sem passos nesta versão do catálogo).
      const stages = G.MISSION_STAGES || [];
      const meta = s.missionMeta || {};
      const cur = Math.min(meta.stage || 0, stages.length);
      const lvl = G.levelFromXp(s.xp, cfgNow).level;
      const stepsFor = (character) => stages
        .map((m, idx) => ({ m, idx }))
        .filter(x => (x.m.character || 'papa') === character)
        .map(({ m, idx }) => ({
          id: String(m.id),
          title: m.title,
          state: idx < cur ? 'done' : (idx === cur && lvl >= (m.minimumLevel || 0) ? 'active' : 'pending'),
          rewards: (m.prizes || []).map(p => p.name || p.kind),
        }));
      const tracks = ['papa', 'luigi', 'sofia', 'lee', 'monica'].map(character => {
        const steps = stepsFor(character);
        return { character, done: steps.filter(x => x.state === 'done').length, steps };
      });
      return sendJson(res, 200, { done: Math.min(cur, stages.length), total: stages.length, tracks });
    }
    if (p === '/api/coffe/achievements' && method === 'GET') return sendJson(res, 200, K.achievementsView(user));
    if (p === '/api/coffe/achievements/claim' && method === 'POST') {
      const r = G.claimReward(user, G.ACHIEVEMENTS, body.achievementId, 'achievements', cfgNow);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...K.achievementsView(user), ...(r || {}) });
    }
    if (p === '/api/coffe/special-missions' && method === 'GET') {
      return sendJson(res, 200, K.staticWithNow(K.FIXTURES.specialMissions, { serverNow: now() }));
    }
    if (p === '/api/coffe/season' && method === 'GET') return sendJson(res, 200, K.staticWithNow(K.FIXTURES.season, { now: now() }));
    if (p.startsWith('/api/coffe/natal')) {
      if (p === '/api/coffe/natal' && method === 'GET') return sendJson(res, 200, S.natalView(user, helpers));
      const action = p.replace('/api/coffe/natal', '').replace(/^\//, '');
      const out = S.natalAction(user, action, body, helpers);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, out);
    }
    if (p.startsWith('/api/coffe/celebration')) {
      if (p === '/api/coffe/celebration' && method === 'GET') return sendJson(res, 200, S.celebrationView());
      if (p === '/api/coffe/celebration/claim' && method === 'POST') {
        const out = S.celebrationClaim(user, helpers);
        store.touch(); emitAllState(user);
        return sendJson(res, 200, out);
      }
      return sendJson(res, 409, { data: {}, message: 'A celebração não está ativa.', status: 409 });
    }
    if (p.startsWith('/api/coffe/academy')) {
      if (p === '/api/coffe/academy' && method === 'GET') return sendJson(res, 200, S.academyView(user, helpers));
      const action = p.replace('/api/coffe/academy', '').replace(/^\//, '');
      const out = S.academyAction(user, action, body, helpers);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, out);
    }

    // aparência
    if (p === '/api/coffe/appearance/effects' && method === 'GET') return sendJson(res, 200, [{ id: 'ufx_xmax_snow', name: 'Neve' }]);
    if (p === '/api/coffe/appearance/wardrobe-unlocks' && method === 'GET') return sendJson(res, 200, []);
    if (p === '/api/coffe/appearance' && method === 'POST') {
      if (body.appearance) s.appearance = typeof body.appearance === 'string' ? body.appearance : JSON.stringify(body.appearance);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ok: true, appearance: K.appearanceJson(s), ...K.playerState(user, helpers) });
    }
    if (p === '/api/coffe/npc-appearance' && method === 'GET') {
      return sendJson(res, 200, K.FIXTURES.npcAppearance);
    }

    // troca / códigos / caixas / garçons
    if (p === '/api/coffe/redeem-codes' && method === 'POST') {
      const code = (db.codes || []).find(c => c.code === String(body.code || '').toUpperCase() && (!c.usedBy || !c.usedBy.includes(user.id)));
      if (!code) throw G.err(404, 'Código inválido.');
      code.usedBy = code.usedBy || []; code.usedBy.push(user.id);
      const r = code.reward || {}; s.gold += r.gold || 0; s.cash += r.cash || 0; s.energy += r.energy || 0;
      if (r.itemId) G.addUnit(s, r.itemId, null, null, false);
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ok: true, reward: r, ...publicState(user) });
    }
    if (p === '/api/coffe/rewards' && method === 'GET') {
      const page = Math.max(0, parseInt(url.searchParams.get('page') || '0', 10) || 0);
      return sendJson(res, 200, K.rewardsView(user, helpers, page));
    }
    if (p === '/api/coffe/rewards/consume' && method === 'POST') {
      const list = s.rewards || [];
      const entry = list.find(r => String(r.id) === String(body.rewardId));
      if (!entry) throw G.err(404, 'Presente não encontrado.');
      if (body.action === 'sell') {
        s.gold += entry.saleGold || 0;
        s.rewards = list.filter(r => r !== entry);
      } else {
        const q = entry.quantity || 1;
        if (entry.kind === 'gold') s.gold += q;
        else if (entry.kind === 'cash') s.cash += q;
        else if (entry.kind === 'energy') s.energy = Math.min(G.limitsForLevel(G.levelFromXp(s.xp, cfgNow).level, cfgNow).energyMax, s.energy + q);
        else if (entry.kind === 'xp') G.grantXp(s, q, cfgNow);
        else if (entry.kind === 'spice') s.spices[entry.target || 'salt'] = (s.spices[entry.target || 'salt'] || 0) + q;
        else if (entry.itemId) G.addUnit(s, entry.itemId, null, null, false);
        s.rewards = list.filter(r => r !== entry);
      }
      store.touch(); emitAllState(user);
      return sendJson(res, 200, K.rewardsView(user, helpers, Math.max(0, parseInt(body.page, 10) || 0)));
    }
    if (p === '/api/coffe/mystery-boxes') {
      const snapshot = () => {
        const view = K.mysteryBoxesView(user, helpers);
        view.boxes = view.boxes.map(b => ({ ...b, boughtToday: (s.boxBuys && s.boxBuys[b.id] && s.boxBuys[b.id].date === K.fortalezaDate()) ? s.boxBuys[b.id].count : 0 }));
        return view;
      };
      if (method === 'GET') return sendJson(res, 200, snapshot());
      const box = (K.FIXTURES.boxes.boxes || []).find(b => b.id === body.boxId);
      if (!box) throw G.err(404, 'Caixa não encontrada.');
      const lvl = G.levelFromXp(s.xp, cfgNow).level;
      if (lvl < (box.minLevel || 0)) throw G.err(409, `Caixa disponível no nível ${box.minLevel}.`);
      const today = K.fortalezaDate();
      s.boxBuys = s.boxBuys || {};
      const bought = s.boxBuys[box.id] && s.boxBuys[box.id].date === today ? s.boxBuys[box.id].count : 0;
      if (box.dailyLimit && bought >= box.dailyLimit) throw G.err(409, 'Limite diário desta caixa atingido.');
      const wallet = box.currency === 'cash' ? s.cash : s.gold;
      if (wallet < box.price) throw G.err(409, box.currency === 'cash' ? 'caféGranas insuficientes.' : 'caféOuros insuficientes.');
      if (box.currency === 'cash') s.cash -= box.price; else s.gold -= box.price;
      s.boxBuys[box.id] = { date: today, count: bought + 1 };

      // sorteio: raridade pelas chances, depois um prêmio daquela raridade
      const roll = Math.random() * 100;
      let acc = 0, rarity = 0;
      for (let i = 0; i < box.chances.length; i++) { acc += box.chances[i]; if (roll <= acc) { rarity = i; break; } }
      const pool = (box.odds || []).filter(o => o.rarity === rarity);
      const odd = (pool.length ? pool : box.odds)[Math.floor(Math.random() * (pool.length ? pool.length : box.odds.length))];
      const opened = { key: odd.key, kind: odd.kind, name: odd.name, rarity: odd.rarity, value: 0 };
      const goldBonus = 1 + (K.FIXTURES.boxes.goldRaisePercent || 0) / 100;
      if (odd.kind === 'gold') { opened.value = Math.round(1000 * goldBonus); s.gold += opened.value; }
      else if (odd.kind === 'cash') { opened.value = 5; s.cash += opened.value; }
      else if (odd.kind === 'energy') { opened.value = 25; s.energy = Math.min(G.limitsForLevel(lvl, cfgNow).energyMax, s.energy + opened.value); }
      else if (odd.kind === 'spice') { opened.value = 1; const sp = ['salt', 'pepper', 'thyme'][Math.floor(Math.random() * 3)]; s.spices[sp] = (s.spices[sp] || 0) + 1; }
      else if (odd.kind === 'materials' || odd.kind === 'machine_material') { opened.value = 5; }
      else {
        const candidates = K.ITEMS.filter(i => i.purchasable && (i.kind === 'decor' || i.kind === 'table' || i.kind === 'chair') && (i.minLevel || 0) <= lvl);
        const item = candidates[Math.floor(Math.random() * candidates.length)] || K.ITEMS[0];
        opened.value = 1; opened.classname = item.classname;
        G.addUnit(s, item.id, null, null, false);
      }
      store.touch(); emitAllState(user);
      return sendJson(res, 200, { ...snapshot(), opened: [opened] });
    }
    if (p.startsWith('/api/coffe/waiters')) {
      const sub = p.replace('/api/coffe/waiters', '').replace(/^\//, '');
      if (method === 'GET') return sendJson(res, 200, K.waitersView(user, helpers));
      const candidates = K.FIXTURES.waiters.candidates || [];
      const cand = candidates.find(c => c.id === body.candidateId) || candidates.find(c => c.name === body.candidateId);
      if (!cand) throw G.err(404, 'Candidato não encontrado.');
      if (sub === 'dismiss') {
        s.employees = (s.employees || []).filter(e => e.id !== cand.id);
      } else {
        if ((s.employees || []).find(e => e.id === cand.id)) throw G.err(409, 'Este garçom já trabalha no seu café.');
        if ((s.employees || []).length >= (s.waiterSlots || 1)) throw G.err(409, 'Sem vagas na equipe.');
        s.employees = [...(s.employees || []), cand];
      }
      store.touch(); emitAllState(user);
      return sendJson(res, 200, K.waitersView(user, helpers));
    }

    // apoio / Pix
    if (p === '/api/coffe/support' && method === 'GET') {
      return sendJson(res, 200, K.FIXTURES.support);
    }
    if (p === '/api/coffe/support-shop' && method === 'GET') {
      const view = K.staticWithNow(K.FIXTURES.supportShop);
      view.supportedCents = (s.supportedCents || 0);
      view.orders = (s.supportOrders || []);
      return sendJson(res, 200, view);
    }
    if (p === '/api/coffe/support-shop/webhook' && method === 'POST') {
      const token = url.searchParams.get('token');
      if (!process.env.PAGARME_WEBHOOK_TOKEN || token !== process.env.PAGARME_WEBHOOK_TOKEN) return sendJson(res, 401, { message: 'Token inválido.', status: 401 });
      return sendJson(res, 200, { ok: true });
    }
    if (p.startsWith('/api/coffe/support-shop') && method === 'POST') {
      if (!process.env.PAGARME_SECRET_KEY) return sendJson(res, 503, { message: 'O apoio com recompensas não está disponível agora.', status: 503 });
      return sendJson(res, 201, { ok: true, orderId: uid('ord_'), pixCode: body.packId ? `pix:${body.packId}` : null });
    }

    // chat (API real: /chat/state, /chat/channels/:id/messages, /chat/events)
    if (p === '/api/coffe/chat/state' && method === 'GET') return sendJson(res, 200, K.chatState(user));
    if (p === '/api/coffe/chat/events' && method === 'GET') {
      const after = parseInt(url.searchParams.get('after') || '0', 10) || 0;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
      chatStreams.add(res);
      req.on('close', () => { clearInterval(hb); chatStreams.delete(res); });
      return;
    }
    if (p.startsWith('/api/coffe/chat/channels/') && p.endsWith('/messages')) {
      const channel = decodeURIComponent(p.slice('/api/coffe/chat/channels/'.length, -'/messages'.length));
      if (method === 'GET') {
        const after = parseInt(url.searchParams.get('after') || '0', 10) || 0;
        const list = db.chatMessages.filter(m => m.channel === channel && m.id > after).slice(-100);
        return sendJson(res, 200, { messages: list, cursor: db.chatCursor || 0 });
      }
      const text = String(body.body || body.text || '').trim().slice(0, 1000);
      if (!text) throw G.err(400, 'Mensagem vazia.');
      const msg = {
        id: (db.chatCursor = (db.chatCursor || 0) + 1), channel, kind: 'message',
        playerId: user.id, name: user.displayName || user.name, handle: user.handle,
        body: text, at: new Date(now()).toISOString(), reactions: {},
      };
      db.chatMessages.push(msg); store.touch();
      for (const stream of chatStreams) { try { stream.write(`data: ${JSON.stringify(msg)}\n\n`); } catch {} }
      return sendJson(res, 201, { message: msg });
    }
    if (p.startsWith('/api/coffe/chat/moderation/image/')) return sendJson(res, 404, { message: 'Imagem não encontrada.', status: 404 });
    if (p === '/api/coffe/feedback' && method === 'POST') {
      db.feedback.push({ id: uid('fb_'), userId: user.id, text: body.text || '', rating: body.rating || null, context: body.context || null, createdAt: now() });
      store.touch(); return sendJson(res, 201, { ok: true });
    }
    if (p.startsWith('/api/coffe/photos/')) {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#fff4db"/><text x="64" y="72" font-size="48" text-anchor="middle">☕</text></svg>');
    }
    if (p.startsWith('/api/coffe/natal') || p.startsWith('/api/coffe/academy') || p.startsWith('/api/coffe/celebration')) {
      // eventos sazonais: estrutura igual à do original, conteúdo vazio fora de época
      if (method === 'GET') return sendJson(res, 200, { status: 'off', active: false, now: now(), serverNow: now() });
      return sendJson(res, 200, { ok: true, status: 'off' });
    }

    return sendJson(res, 404, { data: {}, message: 'Rota não encontrada: ' + p, status: 404 });
  } catch (e) {
    if (e.exposed) return sendJson(res, e.status || 409, { data: {}, message: e.message, status: e.status || 409 });
    return fail(res, e);
  }
}

async function handleAdmin(req, res, url, p, method, body, admin) {
  const sub = p.replace('/api/coffe/admin', '');
  try {
    if (sub === '/metrics' && method === 'GET') {
      const golds = db.users.map(u => u.state.gold).sort((a, b) => a - b);
      const median = arr => arr.length ? arr[Math.floor(arr.length / 2)] : 0;
      return sendJson(res, 200, {
        users: db.users.length, waitlist: db.waitlist.filter(w => w.status === 'confirmed').length,
        pendingWaitlist: db.waitlist.filter(w => w.status === 'pending').length,
        medianGold: median(golds), medianCash: median(db.users.map(u => u.state.cash).sort((a, b) => a - b)),
        messages: db.chatMessages.length, feedback: db.feedback.length, serverNow: now(), version: VERSION,
      });
    }
    if (sub === '/insights' && method === 'GET') return sendJson(res, 200, { ok: true, days: url.searchParams.get('days'), serverNow: now() });
    if (sub === '/limits') {
      if (method === 'GET') return sendJson(res, 200, { limits: cfg().limits || G.LIMIT_TABLES });
      if (method === 'PUT') { db.config.limits = body.limits || body; store.touch(); return sendJson(res, 200, { limits: db.config.limits }); }
    }
    if (sub === '/xp-progression') {
      if (method === 'GET') return sendJson(res, 200, { curve: cfg().xpCurve || null, base: Array.from({ length: 20 }, (_, i) => ({ level: i + 1, xp: G.xpNeeded(i + 1, cfg()) })) });
      if (method === 'PUT') { db.config.xpCurve = { afterLevel: body.afterLevel ?? 5, multiplier: body.multiplier ?? 1 }; store.touch(); return sendJson(res, 200, { ok: true }); }
    }
    if (sub === '/support') {
      if (method === 'GET') return sendJson(res, 200, cfg().support || { enabled: false });
      if (method === 'PUT') { db.config.support = { ...(cfg().support || {}), ...body }; store.touch(); return sendJson(res, 200, { ok: true }); }
    }
    if (sub === '/support-shop/ledger.csv' && method === 'GET') {
      const csv = 'id,userId,pack,status,createdAt\n' + db.supportOrders.map(o => [o.id, o.userId, o.packId, o.status, o.createdAt].join(',')).join('\n');
      res.writeHead(200, { 'Content-Type': 'text/csv' }); return res.end(csv);
    }
    if (sub === '/celebration' || sub === '/events' || sub === '/help-rewards' || sub === '/special-missions' || sub === '/mystery-boxes') {
      const key = sub.slice(1);
      if (method === 'GET') return sendJson(res, 200, cfg()[key] || {});
      if (method === 'PUT') { db.config[key] = body; store.touch(); return sendJson(res, 200, { ok: true }); }
    }
    if (sub === '/missions') {
      if (method === 'GET') return sendJson(res, 200, { catalog: cfg().missionsCatalog || { missions: G.MISSIONS }, stats: {} });
      if (method === 'POST') {
        if (body.reset) db.config.missionsCatalog = null;
        else db.config.missionsCatalog = body.catalog || body;
        store.touch(); return sendJson(res, 200, { ok: true });
      }
    }
    if (sub === '/missions/stats' && method === 'GET') return sendJson(res, 200, { stats: {} });
    // ações genéricas POST /admin/<ação> (players/*, invites/*, waitlist/*, mass/*, referrals/*)
    if (method === 'POST' || method === 'GET') {
      const action = sub.replace(/^\//, '');
      return handleAdminAction(req, res, action, body, admin);
    }
    return sendJson(res, 404, { message: 'Admin: rota não encontrada.', status: 404 });
  } catch (e) { return fail(res, e); }
}

async function handleAdminAction(req, res, action, body, admin) {
  const done = obj => sendJson(res, 200, obj);
  if (action === 'players' || action === '') {
    const players = db.users.map(u => ({ id: u.id, name: u.name, handle: u.handle, email: u.email, role: u.role, active: u.active !== false, level: G.levelFromXp(u.state.xp, cfg()).level, gold: u.state.gold, cash: u.state.cash, cafeName: u.cafeName, createdAt: u.createdAt, adminLevel: u.adminLevel || 0 }));
    return done({ players });
  }
  if (action === 'players/resource') {
    const u = store.userById(body.userId); if (!u) throw G.err(404, 'Jogador não encontrado.');
    const v = Number(body.value) || 0;
    if (body.resource === 'gold') u.state.gold = Math.max(0, u.state.gold + v);
    else if (body.resource === 'cash') u.state.cash = Math.max(0, u.state.cash + v);
    else if (body.resource === 'xp') G.grantXp(u.state, v, cfg());
    else if (body.resource === 'energy') u.state.energy = Math.max(0, u.state.energy + v);
    else if (body.resource === 'level') { u.state.xp = 0; let need = 0; for (let l = 1; l < Math.max(1, body.value); l++) need += G.xpNeeded(l, cfg()); u.state.xp = need; }
    store.touch(); emitAllState(u);
    return done({ ok: true });
  }
  if (action === 'players/kick') {
    const target = store.userById(body.userId);
    if (target) target.sessionEpoch = Number(target.sessionEpoch || 0) + 1;
    db.sessions = db.sessions.filter(s => s.userId !== body.userId); store.touch();
    return done({ ok: true });
  }
  if (action === 'players/item') {
    const u = store.userById(body.userId); if (!u) throw G.err(404, 'Jogador não encontrado.');
    for (let i = 0; i < (body.quantity || 1); i++) G.addUnit(u.state, body.itemId, null, null, false);
    store.touch(); emitAllState(u); return done({ ok: true });
  }
  if (action === 'players/item/remove') {
    const u = store.userById(body.userId); if (!u) throw G.err(404, 'Jogador não encontrado.');
    G.removeUnit(u.state, body.unitId); store.touch(); emitAllState(u); return done({ ok: true });
  }
  if (action === 'players/photo/remove') {
    const u = store.userById(body.userId); if (u) { u.photoVersion = null; store.touch(); }
    return done({ ok: true });
  }
  if (action === 'players/admin-level') {
    const u = store.userById(body.userId); if (!u) throw G.err(404, 'Jogador não encontrado.');
    u.adminLevel = body.level || 0; u.role = body.level ? 'admin' : 'player';
    if (body.level) u.staff = true;
    store.touch(); return done({ ok: true });
  }
  if (action === 'players/reset-cafe' || action === 'players/zerar-cafe') {
    const u = store.userById(body.userId); if (!u) throw G.err(404, 'Jogador não encontrado.');
    u.state = G.newPlayerState(u.name); u.cafeName = null; u.cafeNameChosen = false;
    store.touch(); emitAllState(u); return done({ ok: true });
  }
  if (action === 'players/suspend') {
    const u = store.userById(body.userId); if (!u) throw G.err(404, 'Jogador não encontrado.');
    u.active = false; u.suspendedReason = body.reason || 'Conta suspensa pela equipe.';
    store.touch(); return done({ ok: true });
  }
  if (action === 'invites/links') {
    const links = [];
    for (let i = 0; i < Math.min(20, body.count || 1); i++) {
      const code = uid('inv_').toUpperCase();
      db.invites.push({ id: uid('inv_'), code, email: null, status: 'open', wave: body.wave || 0, expiresAt: body.days ? now() + body.days * 864e5 : null, createdAt: now() });
      links.push({ code, url: `/convite?codigo=${code}` });
    }
    store.touch(); return done({ links });
  }
  if (action === 'invites/waitlist') {
    const count = Math.min(500, body.count || 0);
    const targets = db.waitlist.filter(w => w.status === 'confirmed').slice(0, count);
    const codes = [];
    for (const w of targets) {
      const code = uid('inv_').toUpperCase();
      db.invites.push({ id: uid('inv_'), code, email: w.email, status: 'sent', wave: body.wave || 0, expiresAt: body.days ? now() + body.days * 864e5 : null, createdAt: now() });
      w.status = 'invited';
      store.mail(w.email, 'Seu convite para o Café Mania', `Abra seu café: /convite?codigo=${code}`);
      codes.push(code);
    }
    store.touch(); return done({ sent: codes.length, codes });
  }
  if (action === 'waitlist/invite') {
    const targets = db.waitlist.filter(w => (body.ids || []).includes(w.id));
    for (const w of targets) {
      const code = uid('inv_').toUpperCase();
      db.invites.push({ id: uid('inv_'), code, email: w.email, status: 'sent', wave: body.wave || 0, expiresAt: body.days ? now() + body.days * 864e5 : null, createdAt: now() });
      w.status = 'invited';
      store.mail(w.email, 'Seu convite para o Café Mania', `Abra seu café: /convite?codigo=${code}`);
    }
    store.touch(); return done({ sent: targets.length });
  }
  if (action === 'invites/revoke') {
    const inv = db.invites.find(i => i.id === body.id || i.code === body.code);
    if (inv) inv.status = 'revoked';
    store.touch(); return done({ ok: true });
  }
  if (action === 'invites/resend') {
    const inv = db.invites.find(i => i.id === body.id || i.code === body.code);
    if (!inv) throw G.err(404, 'Convite não encontrado.');
    if (inv.email) store.mail(inv.email, 'Convite reenviado', `Seu convite: /convite?codigo=${inv.code}`);
    return done({ sent: !!inv.email, ok: true });
  }
  if (action === 'invites/jobs') return done({ job: null });
  if (action === 'waitlist') return done({ waitlist: db.waitlist });
  if (action === 'waitlist/remove') {
    db.waitlist = db.waitlist.filter(w => w.id !== body.id); store.touch(); return done({ ok: true });
  }
  if (action === 'referrals/block') {
    const u = store.userById(body.user) || store.userByHandle(body.user);
    if (u) { u.referralBlocked = !!body.disabled; store.touch(); }
    return done({ ok: true });
  }
  if (action === 'mass/preview') {
    let targets = db.users.length;
    if (body.audience === 'online') targets = db.sessions.length;
    return done({ targets });
  }
  if (action === 'mass/apply') {
    for (const u of db.users) {
      if (body.audience === 'online' && !db.sessions.some(s => s.userId === u.id)) continue;
      const a = body.action || {};
      if (a.energy) u.state.energy += a.energy;
      if (a.gold) u.state.gold += a.gold;
      if (a.cash) u.state.cash += a.cash;
      if (a.itemId) G.addUnit(u.state, a.itemId, null, null, false);
    }
    store.touch(); return done({ ok: true });
  }
  if (action === 'redeem-codes/catalog') {
    return done({ codes: db.codes || [], catalog: G.ITEMS });
  }
  if (action === 'feedback') return done({ feedback: db.feedback.slice(-100) });
  if (action === 'chat') {
    return done({ messages: db.chatMessages.slice(-100), moderators: db.users.filter(x => x.adminLevel >= 5).map(x => x.id) });
  }
  return sendJson(res, 404, { message: 'Ação admin não encontrada: ' + action, status: 404 });
}

// ---------- estáticos / SPA ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
// Quem pode embutir o jogo num iframe: o próprio jogo e o site anfitrião
// (aba do GestãoSucena). Configurável por CAFE_FRAME_ANCESTORS.
const FRAME_ANCESTORS = (process.env.CAFE_FRAME_ANCESTORS ||
  "'self' https://gestaosucena.vercel.app http://localhost:* http://127.0.0.1:*").trim();
const SECURITY = {
  'Content-Security-Policy': `default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://www.googletagmanager.com; frame-src https://challenges.cloudflare.com; connect-src 'self' data: blob: wss: https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; img-src 'self' data: blob: https://www.google-analytics.com https://*.google-analytics.com https://*.googletagmanager.com; media-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors ${FRAME_ANCESTORS}`,
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-XSS-Protection': '1; mode=block',
};
const PAGE_ROUTES = ['/', '/play', '/conta', '/conta/discord', '/convite', '/cadastro/confirmar', '/lista/confirmar', '/senha', '/termos', '/privacidade', '/conduta', '/admin', '/admin/metricas'];

// Espelho sob demanda: em dev, um asset que faltou no public/ é buscado do site
// original uma vez, gravado em disco e servido a partir daí (MIRROR_ONDEMAND=1).
const MIRROR_ONDEMAND = process.env.MIRROR_ONDEMAND === '1';
const MIRROR_ORIGIN = (process.env.MIRROR_ORIGIN || 'https://cafeanimado.com').replace(/\/$/, '');
const MIRROR_EXT = /\.(js|mjs|css|json|png|jpe?g|webp|avif|svg|gif|mp3|opus|ogg|oga|wav|m4a|woff2?|ttf|otf|ico|atlas|fnt|bin|ktx2|basis|dae|glb|gltf|bin|wasm)$/i;

// Sonda de desenvolvimento (DEV_PROBE=1): instrumenta fetch/player-state para
// registrar quais campos o cliente original lê e onde ele quebra.
const DEV_PROBE = process.env.DEV_PROBE === '1';
// O Proxy de leitura é caro (cria stack em cada acesso); só entra com DEV_PROBE_WRAP=1.
const DEV_PROBE_WRAP = process.env.DEV_PROBE_WRAP === '1';
// Ponte de sessão: o jogo é embutido em outro site, onde cookie de terceiros
// pode ser bloqueado. O script lê o token do link (#sess=) e o reenvia como
// Authorization nas chamadas /api/coffe/*. Injetado em todas as páginas HTML.
const SESSION_BRIDGE = '<script src="/session-bridge.js"></script>';
const PROBE_SCRIPT = `<script>(function(){
  window.__probeWrap=${DEV_PROBE_WRAP ? 'true' : 'false'};
  if(!location.hostname.match(/^(localhost|127\\.0\\.0\\.1)$/))return;
  var P=window.__probe={gets:[],missing:[],errors:[],last:null};
  var ow=console.warn.bind(console);
  console.warn=function(){ try{ var a=[].slice.call(arguments); P.warns=P.warns||[];
    P.warns.push({ args: a.map(function(x){ return (x&&x.stack)?('[err] '+x.message+' || '+x.stack):((typeof x==='string')?x:(function(){try{return JSON.stringify(x)}catch(_){return String(x)}}())); }).join(' ~ ').slice(0,400), site: String(new Error('w').stack).split('\\n').slice(1,5).join(' <- ') });
    if(P.warns.length>40)P.warns.shift(); }catch(_){}
    return ow.apply(null,arguments); };
  window.addEventListener('error',function(e){P.errors.push({msg:String(e.message),stack:e.error&&e.error.stack||''})});
  window.addEventListener('unhandledrejection',function(e){P.errors.push({msg:String(e.reason&&e.reason.message||e.reason),stack:e.reason&&e.reason.stack||''})});
  function wrap(o,path){ if(!o||typeof o!=='object')return o;
    if(Array.isArray(o)){ return o.map(function(v,i){ return (v&&typeof v==='object')?wrap(v,path+'['+i+']'):v; }); }
    return new Proxy(o,{get:function(t,k){ if(typeof k==='symbol')return t[k];
      var p=path+'.'+k; P.gets.push(p); if(P.gets.length>400)P.gets.shift();
      var v=t[k];
      if(v===undefined){ P.missing.push({path:p,stack:String(new Error('missing').stack).split('\\n').slice(1,6).join(' | ')}); if(P.missing.length>80)P.missing.shift(); }
      P.last={path:p,stack:new Error('get').stack};
      if(v&&typeof v==='object'){ return wrap(v,p); }
      return v; },
      set:function(t,k,v){t[k]=v;return true}});
  }
  var oj=Response.prototype.json;
  Response.prototype.json=function(){ var self=this;
    return oj.call(this).then(function(j){
      var u=String(self.url||'');
      if(u.indexOf('/api/coffe/')<0)return j;
      P.raw=Object.assign(P.raw||{},{[u.split('/api/coffe/')[1].split('?')[0]]:j});
      if(!window.__probeWrap) return j;
      return wrap(j,'r.'+u.split('/api/coffe/')[1].split('?')[0]);
    });
  };
})();</script>`;


async function mirrorAsset(p) {
  if (!MIRROR_EXT.test(p)) return null;
  const dest = path.join(PUBLIC_DIR, decodeURIComponent(p));
  if (!dest.startsWith(PUBLIC_DIR)) return null;
  try {
    const r = await fetch(MIRROR_ORIGIN + p, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; cafe-mania-mirror/1.0)' } });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    console.log('[mirror] +', p, buf.length);
    return buf;
  } catch { return null; }
}

async function serveStatic(req, res, url) {
  const p = decodeURIComponent(url.pathname);
  let file = null;
  let buf = null;
  if (p === '/foods/catalog.json') file = path.join(PUBLIC_DIR, 'assets', 'foods', 'catalog.json');
  else if (p === '/' || PAGE_ROUTES.includes(p.replace(/\/$/, '') || '/')) file = path.join(PUBLIC_DIR, 'index.html');
  else {
    const candidate = path.join(PUBLIC_DIR, p);
    if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) file = candidate;
    else if (!p.includes('.')) file = path.join(PUBLIC_DIR, 'index.html'); // SPA fallback (rotas /servico etc)
    else if (MIRROR_ONDEMAND) buf = await mirrorAsset(p);
    if (!file && !buf) return sendJson(res, 404, { message: 'Não encontrado', status: 404 });
  }
  const ext = path.extname(file || p);
  const headers = { ...SECURITY, 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (DEV_PROBE && ext === '.html') headers['Content-Security-Policy'] = SECURITY['Content-Security-Policy'].replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
  if (ext === '.html') headers['Cache-Control'] = 'no-store';
  else if (['.js', '.css'].includes(ext)) headers['Cache-Control'] = 'no-cache';
  if (ext === '.html') {
    // Toda página do jogo carrega a ponte de sessão antes dos módulos do
    // cliente (funciona com ou sem cookie de terceiros).
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    const html = fs.readFileSync(file || path.join(PUBLIC_DIR, 'index.html'), 'utf8');
    return res.end(html.replace('</head>', SESSION_BRIDGE + (DEV_PROBE ? PROBE_SCRIPT : '') + '</head>'));
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  if (buf) return res.end(buf);
  fs.createReadStream(file).pipe(res);
}

// --- ticket de jogo assinado (vale entre instâncias, sem estado em memória) ---
const GAME_TICKET_SECRET = process.env.CAFE_SSO_SECRET || 'e94a6f3e738188ed98b6a79f2e92ea87c557687c987981ddff2586e1a499cde6';
function ticketSig(body) {
  return crypto.createHmac('sha256', GAME_TICKET_SECRET).update(body).digest('hex').slice(0, 40);
}
function makeGameTicket(userId, roomId) {
  const body = Buffer.from(JSON.stringify({ u: userId, r: roomId || '', e: Date.now() + 120000 })).toString('base64url');
  return `${body}.${ticketSig(body)}`;
}
function readGameTicket(ticket) {
  try {
    const [body, sig] = String(ticket || '').split('.');
    if (!body || !sig || ticketSig(body) !== sig) return null;
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data || !data.u || !(Number(data.e) > Date.now())) return null;
    return { userId: data.u, roomId: data.r || data.u };
  } catch { return null; }
}

// O snapshot do Supabase é carregado antes do primeiro atendimento: em
// serverless cada instância fria espera o store ficar pronto.
let storeReady = null;
function waitStoreReady() {
  if (!storeReady) storeReady = store.whenReady().catch(() => false);
  return storeReady;
}
const server = http.createServer((req, res) => {
  // Cada requisição espera o snapshot, mas por no máximo 6 s: container frio
  // precisa responder antes do limite de 8 s do cliente.
  const ready = Promise.race([
    waitStoreReady(),
    new Promise(r => setTimeout(() => r(false), 6000)),
  ]);
  ready.then(() => handleHttp(req, res)).catch(e => { try { fail(res, e); } catch {} });
});
function handleHttp(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (process.env.DEV_PROBE && url.pathname.startsWith('/api/')) {
    res.on('finish', () => console.log('[api]', req.method, url.pathname, res.statusCode));
  }
  // CORS same-origin restrito (o original reflete apenas a própria origem)
  const org = req.headers.origin;
  if (org) {
    const host = req.headers.host;
    if (org.includes(host)) res.setHeader('Access-Control-Allow-Origin', org);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' });
      return res.end();
    }
  }
  // Captura de referência (dev): o cliente real, logado em cafeanimado.com, envia
  // as respostas da API original para caírem em _referencia/api/<nome>.json.
  if (url.pathname === '/__import') {
    res.setHeader('Access-Control-Allow-Origin', 'https://cafeanimado.com');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.end();
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    jsonBody(req).then(body => {
      const safe = String(body.name || 'sem-nome').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
      const dir = path.join(ROOT, '_referencia', 'api');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, safe + '.json'), JSON.stringify(body.data, null, 2));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    }).catch(() => { res.writeHead(400); res.end(); });
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(e => fail(res, e));
    return;
  }
  serveStatic(req, res, url);
}
server.on('upgrade', (req, socket) => {
  if (!WS.handleUpgrade(req, socket, store, cfg())) socket.destroy();
});
WS.setHooks({
  // Ticket assinado: valida mesmo quando o WS cai em outra instância.
  readTicket: readGameTicket,
  guestActor: (g) => G.guestActor(g),
  ensureWaiters: (state) => G.ensureWaiters(state),
  waiterActor: (w) => G.waiterActor(w),
  // Chef chegou ao balcão com o prato: só agora o prato entra no balcão.
  chefPlaced(userId, pending) {
    const u = store.userById(userId);
    if (!u || !pending) return;
    if (!G.placePendingServe(u, pending)) return;
    store.touch();
    emitAllState(u);
    WS.roomEvent(u.id, { type: 'food', foods: G.sharedFoods(u.state) });
  },
  worldFor(user, roomId) {
    const target = roomId && roomId !== user.id ? (store.userById(roomId) || user) : user;
    const view = roomView(target);
    const cook = cookingView(target);
    return {
      units: view.inventory, revision: view.revision, trenoStage: view.trenoStage,
      supplyPlatform: view.supplyPlatform, cooking: { serverNow: cook.serverNow, stoves: cook.stoves },
      foods: G.sharedFoods(target.state) || [], dirt: 0, closed: !(target.state && target.state.cafeOpen),
      coffees: [], juices: [], machines: [],
      employees: (target.state && target.state.employees) || [],
      waiters: ((target.state && target.state.waiters) || []).map(w => ({
        id: w.id, employeeId: w.employeeId, name: w.name, state: w.state || w.phase,
        tx: w.tx, ty: w.ty, carrying: !!w.carrying,
      })),
    };
  },
});

// Simulação dos clientes: passo curto (um tile a cada 666 ms) para a caminhada
// ser contínua; a chegada de novos clientes é controlada por _nextGuestAt.
let guestTimer = null;
function startGuestSim() {
  if (guestTimer) clearInterval(guestTimer);
  const tickMs = 140;
  guestTimer = setInterval(() => {
    const cfgNow = cfg();
    const t = Date.now();
    for (const user of store.db.users || []) {
      const s = user.state;
      if (!s) continue;
      try {
        if (s.cafeOpen && t >= (s._nextGuestAt || 0)) {
          const spawned = G.spawnGuest(s);
          if (spawned) {
            // Fluxo cresce com o nível e com o tamanho do café (expansões).
            const lvl = G.levelFromXp(s.xp, cfgNow).level;
            const tx = (s.room && s.room.tilesX) || 9, ty = (s.room && s.room.tilesY) || 11;
            const expansionBonus = Math.max(0, Math.floor((tx + ty - 20) / 2));
            const speed = 1 + lvl / 25 + expansionBonus * 0.15;
            s._nextGuestAt = t + Math.max(2500, (9000 + Math.random() * 9000) / speed);
          } else {
            s._nextGuestAt = t + 3500;
          }
        }
        const events = G.tickGuests(s, cfgNow);
        if (events.length) {
          store.touch();
          for (const ev of events) {
            // guest_meal é isento de seq no cliente: enviar sem incrementar a sequência.
            if (ev.type === 'guest_meal') WS.roomEventRaw(user.id, ev);
            else WS.roomEvent(user.id, ev);
          }
          // Estado de recursos só muda quando há pagamento ou prato servido.
          if (events.some(ev => ev.type === 'payment' || ev.type === 'food')) emitAllState(user);
        }
      } catch (e) {
        console.error('[guests]', e.message);
      }
    }
  }, tickMs);
  if (guestTimer.unref) guestTimer.unref();
}
startGuestSim();
// Standalone (node server/index.cjs): escuta depois do snapshot do Supabase.
// Como módulo (serverless via api/index.js na Vercel): não escuta — quem chama
// é o handler exportado abaixo, que aguarda o snapshot antes de atender.
if (require.main === module) {
  // Sobe o servidor imediatamente e deixa o snapshot chegar em paralelo: se o
  // Supabase demorar, o container ainda responde (cada requisição espera o
  // snapshot no máximo 6 s). Antes o listen só acontecia depois do fetch e,
  // quando o Supabase engasgava, a Vercel devolvia "could not connect to $PORT".
  server.listen(PORT, HOST, () => {
    console.log(`Café Mania (clone) em http://${HOST}:${PORT}  versão ${VERSION}  devMailbox=${DEV_MAILBOX} manutenção=${MAINTENANCE}`);
    // Vizinhos = contas do GestãoSucena: sincroniza no boot e de tempos em
    // tempos (conta nova no sistema vira café/vizinho sem reinstalar nada).
    store.whenReady().then(() => {
      syncSystemUsers().catch(() => {});
      const syncTimer = setInterval(() => { syncSystemUsers().catch(() => {}); }, 10 * 60 * 1000);
      if (syncTimer.unref) syncTimer.unref();
    }).catch(() => {});
  });
}
const requestHandler = server.listeners('request')[0];
module.exports = {
  server,
  store,
  handler: async (req, res) => {
    await store.whenReady();
    return requestHandler(req, res);
  },
};
// Persiste ao desligar e de tempos em tempos (uma instância por db.json!)
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => { store.flush(); process.exit(0); });
}
setInterval(() => { if (store.dirty) store.flush(); }, 5000).unref();
