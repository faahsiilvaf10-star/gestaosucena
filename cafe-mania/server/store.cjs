'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.CAFE_DATA_DIR ? path.resolve(process.env.CAFE_DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const MAILBOX_FILE = path.join(DATA_DIR, 'mailbox.json');

function uid(prefix = '') {
  return prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
}
function now() { return Date.now(); }

/** Identificador estável de um item de coleção (usado no merge entre instâncias). */
function itemId(item) {
  if (!item || typeof item !== 'object') return null;
  return item.id || item.token || item.code || item.unitId || null;
}

/**
 * Merge de coleções entre instâncias: o item que mudou nesta instância vence;
 * o que não mudou aqui vem do remoto (outra instância pode ter atualizado);
 * itens novos do remoto entram no fim.
 */
function mergeArray(localArr, remoteArr, baseArr, skipIds) {
  const base = new Map();
  const baseIds = new Set();
  for (const it of baseArr) { const id = itemId(it); if (id) { base.set(id, JSON.stringify(it)); baseIds.add(id); } }
  const remoteById = new Map();
  for (const it of remoteArr) { const id = itemId(it); if (id) remoteById.set(id, it); }
  const seen = new Set();
  const localIds = new Set();
  for (const it of localArr) { const id = itemId(it); if (id) localIds.add(id); }
  // Removido aqui de propósito (na base ou por exclusão explícita): não volta.
  const deleted = new Set([...baseIds].filter(id => !localIds.has(id)));
  if (skipIds) for (const id of skipIds) deleted.add(id);
  const out = [];
  for (const it of localArr) {
    const id = itemId(it);
    if (!id) { out.push(it); continue; }
    seen.add(id);
    const localChanged = JSON.stringify(it) !== base.get(id);
    if (localChanged) out.push(it);
    else if (remoteById.has(id)) out.push(remoteById.get(id));
    else out.push(it);
  }
  for (const it of remoteArr) {
    const id = itemId(it);
    if (!id || deleted.has(id)) continue;
    if (!seen.has(id)) out.push(it);
  }
  return out;
}

/** Merge de objetos de configuração: campo alterado aqui vence; senão vale o remoto. */
function mergeObject(localObj, remoteObj, baseObj) {
  const out = {};
  const keys = new Set([...Object.keys(remoteObj || {}), ...Object.keys(localObj || {})]);
  for (const k of keys) {
    const lv = localObj ? localObj[k] : undefined;
    const rv = remoteObj ? remoteObj[k] : undefined;
    const bv = baseObj ? baseObj[k] : undefined;
    if (lv && rv && typeof lv === 'object' && !Array.isArray(lv) && typeof rv === 'object' && !Array.isArray(rv)) {
      out[k] = mergeObject(lv, rv, bv);
    } else {
      out[k] = JSON.stringify(lv) !== JSON.stringify(bv) ? lv : (rv !== undefined ? rv : lv);
    }
  }
  return out;
}

function emptyDb() {
  return {
    users: [],            // {id,email,name,handle,passHash,salt,role,createdAt,active,suspendedReason,legalVersion,termsAcceptedAt,ageConfirmed,cafeName,cafeNameChosen,tutorialDone,founder,referralCode,invitedBy,state}
    sessions: [],         // {token,userId,createdAt}
    waitlist: [],         // {id,name,email,how,status,token,createdAt,confirmedAt,wave}
    invites: [],          // {id,code,email,status,wave,expiresAt,createdAt,usedBy}
    passwordResets: [],   // {token,email,expiresAt}
    signupPending: [],    // {token,email,name,handle,inviteCode,ageConfirmed,expiresAt}
    chatMessages: [],     // {id,from,to(null=global),text,createdAt,reaction?}
    notices: [],          // {id,userId,kind,text,read,createdAt}
    telemetry: [],
    feedback: [],
    tickets: {},          // ws ticket -> {userId,roomId,expiresAt}
    removedUsers: [],     // ids de contas excluídas (o merge não ressuscita)
    supportOrders: [],
    mailbox: [],
    config: { limits: null, xpCurve: null, support: null, celebration: null, events: null, missionsCatalog: null, mysteryBoxes: null, specialMissions: null, helpRewards: null },
  };
}

class Store {
  constructor() {
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) { console.warn('[store] diretório de dados indisponível:', e.message); }
    this.db = emptyDb();
    try {
      if (fs.existsSync(DB_FILE)) this.db = { ...emptyDb(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
    } catch (e) { console.error('[store] db ilegível, começando vazio:', e.message); }
    this.normalize();
    // Contas removidas nesta instância: o merge não deixa o remoto ressuscitar.
    // As remoções também ficam gravadas no snapshot (db.removedUsers) para
    // valer entre instâncias e reinícios.
    this._removedUsers = new Set(Array.isArray(this.db.removedUsers) ? this.db.removedUsers : []);
    this._applyRemovedUsers();
    this._baseline = JSON.parse(JSON.stringify(this.db));
    this.dirty = false;
    this.timer = null;
    this._remote = null;
    this._remoteSaving = false;
    this._remotePending = false;
    this._remoteReady = this._initRemote();
  }
  /** Aplica os túmulos de conta (db.removedUsers) ao snapshot carregado. */
  _applyRemovedUsers() {
    const list = Array.isArray(this.db.removedUsers) ? this.db.removedUsers : [];
    if (!list.length) return false;
    const gone = new Set(list);
    const before = this.db.users.length;
    this.db.users = this.db.users.filter(u => !gone.has(u.id));
    if (this.db.users.length === before) return false;
    this.db.sessions = this.db.sessions.filter(s => !gone.has(s.userId));
    this.db.notices = this.db.notices.filter(n => !gone.has(n.userId));
    for (const u of this.db.users) {
      const st = u.state || {};
      if (Array.isArray(st.neighbors)) st.neighbors = st.neighbors.filter(id => !gone.has(id));
    }
    return true;
  }
  // Persistência no Supabase (tabela cafe_game_state, snapshot JSONB):
  // com SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY no ambiente, o snapshot
  // remoto é a fonte da verdade e cada save local também sobe pra lá.
  // Sem as variáveis (ex.: testes com CAFE_DATA_DIR), segue só o db.json.
  _remoteConfig() {
    if (process.env.CAFE_DATA_DIR) return null; // modo isolado de testes
    const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    return url && key ? { url, key } : null;
  }
  whenReady() { return this._remoteReady || Promise.resolve(false); }
  async _initRemote() {
    const cfg = this._remoteConfig();
    this._remote = cfg;
    if (!cfg) return false;
    try {
      const res = await fetch(`${cfg.url}/rest/v1/cafe_game_state?id=eq.main&select=data`, {
        headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      const remote = rows && rows[0] && rows[0].data;
      if (remote && typeof remote === 'object' && Array.isArray(remote.users)) {
        // Troca o conteúdo mantendo a identidade do objeto (index.cjs guarda a referência).
        for (const k of Object.keys(this.db)) delete this.db[k];
        Object.assign(this.db, emptyDb(), remote);
        this.normalize();
        this._removedUsers = new Set(Array.isArray(this.db.removedUsers) ? this.db.removedUsers : []);
        this._applyRemovedUsers();
        this._baseline = JSON.parse(JSON.stringify(this.db));
        console.log('[store] db do jogo carregado do Supabase (cafe_game_state)');
      } else {
        console.log('[store] Supabase ativo: enviando snapshot inicial do db local…');
        await this._saveRemote(true);
      }
      return true;
    } catch (e) {
      console.error('[store] Supabase indisponível, seguindo com db.json local:', e.message);
      this._remote = null;
      return false;
    }
  }
  async _saveRemoteNow(payload) {
    const cfg = this._remote;
    if (!cfg) return;
    const headers = { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` };
    // Servidor serverless pode ter várias instâncias com o mesmo snapshot:
    // lê o remoto atual e mescla antes de gravar, senão uma instância apaga
    // o progresso salvo pela outra.
    let merged = payload;
    try {
      const cur = await fetch(`${cfg.url}/rest/v1/cafe_game_state?id=eq.main&select=data`, { headers });
      if (cur.ok) {
        const rows = await cur.json();
        const remote = rows && rows[0] && rows[0].data;
        if (remote && typeof remote === 'object' && !Array.isArray(remote)) merged = this._mergeWithRemote(remote, payload);
      }
    } catch (e) {
      console.warn('[store] leitura remota para merge falhou, gravando local:', e.message);
    }
    // Exclusões gravadas no snapshot valem também para esta instância: sem
    // isso, a conta voltaria no próximo save (local tinha o usuário e o
    // remoto não, então o merge a tratava como novidade local).
    if (merged && merged !== payload) {
      if (Array.isArray(merged.removedUsers)) {
        this.db.removedUsers = [...merged.removedUsers];
        for (const id of merged.removedUsers) this._removedUsers.add(id);
        this._applyRemovedUsers();
      }
    }
    const res = await fetch(`${cfg.url}/rest/v1/cafe_game_state?on_conflict=id`, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({ id: 'main', data: merged, updated_at: new Date().toISOString() }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // O que acabou de ir para o banco vira a nova referência de comparação.
    this._baseline = JSON.parse(JSON.stringify(merged));
  }
  /** Mescla o snapshot remoto com o local (o que mudou aqui tem prioridade). */
  _mergeWithRemote(remote, local) {
    const base = this._baseline || {};
    const out = {};
    // Túmulos de conta: da instância atual e do snapshot remoto. Conta
    // excluída não volta, mesmo que outra instância ainda a tenha na memória.
    const removedIds = new Set(this._removedUsers || []);
    for (const src of [local, remote]) {
      if (src && Array.isArray(src.removedUsers)) for (const id of src.removedUsers) removedIds.add(id);
    }
    const keys = new Set([...Object.keys(local || {}), ...Object.keys(remote || {})]);
    for (const key of keys) {
      const lv = local ? local[key] : undefined;
      const rv = remote ? remote[key] : undefined;
      const bv = base ? base[key] : undefined;
      // tickets agora são assinados (sem estado); não precisam ir para o banco.
      if (key === 'tickets') { out[key] = lv || {}; continue; }
      if (key === 'removedUsers') { out[key] = [...removedIds]; continue; }
      if (lv === undefined) { out[key] = rv; continue; }
      if (Array.isArray(lv) && Array.isArray(rv)) out[key] = mergeArray(lv, rv, Array.isArray(bv) ? bv : [], key === 'users' ? removedIds : null);
      else if (lv && rv && typeof lv === 'object' && typeof rv === 'object' && !Array.isArray(lv) && !Array.isArray(rv)) out[key] = mergeObject(lv, rv, bv);
      else out[key] = JSON.stringify(lv) !== JSON.stringify(bv) ? lv : (rv !== undefined ? rv : lv);
    }
    if (Array.isArray(out.users) && removedIds.size) out.users = out.users.filter(u => !removedIds.has(u.id));
    return out;
  }
  _saveRemote(fromInit = false) {
    if (!this._remote) return Promise.resolve();
    if (this._remoteSaving) { this._remotePending = true; return Promise.resolve(); }
    this._remoteSaving = true;
    const payload = JSON.parse(JSON.stringify(this.db));
    return this._saveRemoteNow(payload)
      .catch(e => console.error('[store] falha ao salvar no Supabase:', e.message))
      .finally(() => {
        this._remoteSaving = false;
        if (this._remotePending) { this._remotePending = false; this._saveRemote(); }
      });
  }
  /** Preenche `kind`/`tiles` dos itens salvos apenas com o id numérico do catálogo. */
  normalize() {
    let items = null;
    try { items = require('./data/items.json'); } catch { return; }
    const byId = new Map(items.map(i => [i.id, i]));
    for (const u of this.db.users || []) {
      if (!u || !u.state || !u.state.room) continue;
      for (const it of u.state.room.items || []) {
        const id = Number.isInteger(it.itemId) ? it.itemId : null;
        const def = id != null ? byId.get(id) : null;
        if (def) {
          it.itemId = id;
          if (!it.kind) it.kind = def.kind;
          if (!it.sizeX) it.sizeX = def.sizeX;
          if (!it.sizeY) it.sizeY = def.sizeY;
        }
      }
      if (!u.state.stoves) u.state.stoves = {};
      if (!u.state.counters) u.state.counters = {};
      for (const it of u.state.room.items || []) {
        if (it.kind === 'stove' && !u.state.stoves[it.unitId]) u.state.stoves[it.unitId] = { unitId: it.unitId, cooking: null, dirty: false };
        if (it.kind === 'counter') {
          const c = u.state.counters[it.unitId] || (u.state.counters[it.unitId] = {});
          c.unitId = it.unitId;
          if (typeof c.portionsLeft !== 'number') c.portionsLeft = 0;
          if (c.foodId === undefined) c.foodId = null;
          if (c.recipeId === undefined) c.recipeId = null;
          if (typeof c.profitGold !== 'number') c.profitGold = 0;
          if (typeof c.xpBuff !== 'number') c.xpBuff = 1;
          delete c.dirty;
        }
      }
    }
  }
  save() {
    this.dirty = false;
    this.dirtyAt = 0;
    // Serverless (Supabase configurado): o snapshot remoto é a fonte da
    // verdade e o disco da função pode ser somente leitura.
    if (this._remote) { this._saveRemote(); return; }
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.db));
    fs.renameSync(tmp, DB_FILE);
    try { fs.writeFileSync(MAILBOX_FILE, JSON.stringify(this.db.mailbox, null, 1)); } catch {}
    this._saveRemote();
  }
  touch() {
    this.dirty = true;
    const t = now();
    if (!this.dirtyAt) this.dirtyAt = t;
    clearTimeout(this.timer);
    // debounce de 250ms com teto de ~700ms: pedidos contínuos não podem adiar o save para sempre
    const wait = (t - this.dirtyAt > 700) ? 0 : 250;
    this.timer = setTimeout(() => { this.dirtyAt = 0; try { this.save(); } catch (e) { console.error(e); } }, wait);
    if (this.timer.unref) this.timer.unref();
  }
  flush() { try { this.save(); } catch (e) { console.error('[store] flush falhou:', e.message); } }
  /** Remove a conta e marca a exclusão para o merge não ressuscitar a conta. */
  removeUser(id) {
    const user = this.db.users.find(u => u.id === id);
    this._removedUsers.add(id);
    if (!Array.isArray(this.db.removedUsers)) this.db.removedUsers = [];
    if (!this.db.removedUsers.includes(id)) this.db.removedUsers.push(id);
    this.db.users = this.db.users.filter(u => u.id !== id);
    this.db.sessions = this.db.sessions.filter(s => s.userId !== id);
    this.db.notices = this.db.notices.filter(n => n.userId !== id);
    for (const other of this.db.users) {
      const st = other.state || {};
      if (Array.isArray(st.neighbors)) st.neighbors = st.neighbors.filter(nid => nid !== id);
    }
    this.touch();
    return !!user;
  }
  userByEmail(email) { return this.db.users.find(u => u.email === String(email || '').toLowerCase().trim()); }
  userById(id) { return this.db.users.find(u => u.id === id); }
  userByHandle(handle) { return this.db.users.find(u => u.handle === String(handle || '').toLowerCase().replace(/^@/, '')); }
  userBySession(token) {
    const s = this.db.sessions.find(x => x.token === token);
    return s ? this.userById(s.userId) : null;
  }
  mail(to, subject, text) {
    this.db.mailbox.push({ id: uid('mail_'), to, subject, text, createdAt: now() });
    this.touch();
  }
  notice(userId, kind, text, extra = {}) {
    const entry = { id: uid('ntc_'), userId, kind, text, read: false, createdAt: now() };
    Object.assign(entry, extra);
    this.db.notices.push(entry);
    const user = this.userById(userId);
    if (user) {
      user.state.notices = user.state.notices || [];
      const player = entry.player || (entry.playerId ? (() => {
        const p = this.userById(entry.playerId);
        return p ? { playerId: p.id, displayName: p.displayName || p.name, level: 1, photo: null } : null;
      })() : null);
      user.state.notices.push({
        id: entry.id, kind, text, player, read: false,
        pending: entry.pending !== undefined ? !!entry.pending : (kind === 'friend_invite' || kind === 'light_request' || kind === 'energy_request'),
        answered: !!entry.answered,
        requestId: entry.requestId || null,
        label: entry.label || null,
        amount: entry.amount || null,
        stored: entry.stored !== false,
        at: entry.createdAt, createdAt: entry.createdAt,
      });
    }
    this.touch();
  }
}

function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, user) {
  if (!user || !user.passHash) return false;
  const { hash } = hashPassword(password, user.salt);
  const a = Buffer.from(hash), b = Buffer.from(user.passHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { Store, uid, now, hashPassword, verifyPassword, DATA_DIR };
