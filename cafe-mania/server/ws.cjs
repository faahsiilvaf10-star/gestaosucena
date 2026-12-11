'use strict';
const crypto = require('crypto');
const { now } = require('./store.cjs');
const G = require('./game.cjs');

/** WebSocket mínimo (RFC 6455) + protocolo da sala do Café Mania original.
 *
 * cliente -> {type:"join", ticket, version}
 *          {type:"walk"|"sit"|"guest_sit"|"guest_order"|"serve_prepare"|"edit_table", requestId, ...}
 * servidor -> {type, seq, serverNow, epoch, actors?, removed?, requestId?, ...}
 *
 * O cliente exige sequência contínua (seq === anterior + 1) e um epoch fixo por sala;
 * apenas "ack", "error" e "guest_meal" ficam fora da contagem. */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function acceptKey(key) {
  return crypto.createHash('sha1').update(key + GUID).digest('base64');
}
function encodeFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) { header = Buffer.from([0x81, len]); }
  else if (len < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([header, payload]);
}

const hooks = {
  worldFor: () => ({ units: [] }), // preenchido por index.cjs
};
function setHooks(h) { Object.assign(hooks, h); }

// roomId -> { epoch, seq, actors: Map<playerId, actor>, conns: Set<conn> }
const rooms = new Map();
function roomState(roomId) {
  let r = rooms.get(roomId);
  if (!r) {
    r = { epoch: 'rm-' + roomId + '-' + Date.now().toString(36), seq: 0, actors: new Map(), conns: new Set() };
    rooms.set(roomId, r);
  }
  return r;
}
function sendTo(conn, obj) {
  try { if (conn.socket.writable) conn.socket.write(encodeFrame(JSON.stringify(obj))); } catch {}
}
function broadcast(room, msg) {
  const frame = encodeFrame(JSON.stringify(msg));
  for (const c of room.conns) { try { if (c.socket.writable) c.socket.write(frame); } catch {} }
}
function event(room, extra) {
  room.seq += 1;
  return { epoch: room.epoch, seq: room.seq, serverNow: Date.now(), ...extra };
}

/** Envia um evento numerado para todos os conectados de uma sala (se houver). */
function roomEvent(roomId, extra) {
  const room = rooms.get(roomId);
  if (!room || !room.conns.size) return false;
  broadcast(room, event(room, extra));
  return true;
}

/** Evento isento de avanço na sequência (ack/error/guest_meal).
 *
 * O cliente valida `seq` como inteiro seguro ANTES de isentar o tipo, então o
 * evento precisa carregar o seq atual da sala; repetir o valor não avança o
 * contador do cliente e mantém o próximo evento numerado na sequência correta. */
function roomEventRaw(roomId, extra) {
  const room = rooms.get(roomId);
  if (!room || !room.conns.size) return false;
  broadcast(room, { epoch: room.epoch, seq: room.seq, serverNow: Date.now(), ...extra });
  return true;
}

function actorFor(user, roomId) {
  const s = user.state || {};
  const actor = {
    id: user.id, kind: 'human', tx: 4, ty: 6, direction: 0, outside: false, state: 'idle',
    displayName: user.displayName || user.name,
    handle: user.handle, level: s.level || 1, appearance: (s.appearance && s.appearance.json) || '',
    cafeName: user.cafeName || null,
  };
  const own = (s.room && s.room.items || []).find(u => u.ownerId === undefined); // reservado
  if (own) { actor.tx = own.x ?? 3; actor.ty = own.y ?? 4; }
  if (roomId !== user.id) { actor.guest = false; }
  return actor;
}

/* ---------- Chef levando o prato do fogão ao balcão ----------
 * Fluxo do cliente real: ele anda até o fogão, manda `serve_prepare` e lê
 * `actor.action.duration` — 2000 ms (`tf` do bundle) viram a barra
 * "Servindo" com o clip COOKING. Depois chama o HTTP `serve`, que tira o
 * prato do fogão. Se o servidor só responde ao HTTP com o prato já no balcão,
 * o prato teleporta. Em vez disso a sala assume a caminhada: ator em estado
 * `carrying` com `food` (é isso que desenha o prato na mão) até o tile em
 * frente ao balcão, estado `placing` por 900 ms, e só então o prato entra
 * no balcão (hook `chefPlaced` de index.cjs). */
const SERVE_MS = 2000;
const PLACING_MS = 900;
const CLEAN_MS = 2000;
const STEP_MS = 666;
const chefCarries = new Map(); // userId -> carry em andamento
const chefActionTimers = new Map(); // userId -> timer de limpeza/cooked da pose atual

/** Limpa a pose de ação (serving/cooking/cleaning/carrying/placing) do ator.
 * ATENÇÃO: o merge do cliente mantém campos ausentes — omitir `state` do JSON
 * fazia o chef ficar preso no último clip (ex.: `placing` repetindo sem parar).
 * Por isso todo broadcast manda `state` explícito, com `"idle"` quando parado. */
function clearChefPose(actor) {
  const timer = chefActionTimers.get(actor.id);
  if (timer) { clearTimeout(timer); chefActionTimers.delete(actor.id); }
  actor.state = undefined; actor.action = undefined; actor.food = undefined;
}

function chefPayload(actor) {
  return {
    id: actor.id, kind: 'human', tx: actor.tx, ty: actor.ty,
    direction: actor.direction, outside: !!actor.outside,
    state: actor.state || 'idle',
    action: actor.action || undefined,
    food: actor.food || undefined,
    move: actor.move || undefined,
    route: actor.route && actor.route.length ? actor.route : undefined,
  };
}

/** Pose de ação parada no fogão (`cooking` ao preparar, `cleaning` ao limpar):
 * ator virado para o fogão por `duration` ms e então de volta a `idle`. */
function startChefStoveAction(user, stateKind, action, stoveTile, duration) {
  const room = rooms.get(user.id);
  const actor = room && room.actors.get(user.id);
  if (!room || !room.conns.size || !actor) return false;
  cancelChefCarry(actor);
  const old = chefActionTimers.get(user.id);
  if (old) clearTimeout(old);
  actor.state = stateKind;
  actor.action = action;
  actor.food = undefined; actor.move = undefined; actor.route = [];
  if (stoveTile) actor.direction = oddDirFacing({ tx: actor.tx, ty: actor.ty }, stoveTile);
  broadcast(room, event(room, { type: 'actors', actors: [chefPayload(actor)] }));
  const timer = setTimeout(() => {
    chefActionTimers.delete(user.id);
    if (actor.state === stateKind && actor.action === action) {
      actor.state = undefined; actor.action = undefined;
      broadcast(room, event(room, { type: 'actors', actors: [chefPayload(actor)] }));
    }
  }, duration);
  if (timer.unref) timer.unref();
  chefActionTimers.set(user.id, timer);
  return true;
}

/** Direção ímpar virada para um tile (o clip COOKING só é assado nas direções ímpares). */
function oddDirFacing(from, to) {
  if (!to) return 0;
  let d = G.dirOf(from, to);
  if (d % 2 === 0) {
    const dx = to.tx - from.tx, dy = to.ty - from.ty;
    d = (d + ((dx + dy) < 0 ? 1 : 7)) % 8;
  }
  return d;
}

function placeCarry(carry) {
  if (carry.done) return;
  carry.done = true;
  chefCarries.delete(carry.userId);
  if (hooks.chefPlaced) hooks.chefPlaced(carry.userId, carry.pending);
}

function finishCarry(room, actor, carry) {
  if (carry.done) return;
  actor.state = undefined; actor.food = undefined; actor.action = undefined;
  actor.move = undefined; actor.route = [];
  if (room && rooms.get(actor.id) === room) {
    broadcast(room, event(room, { type: 'actors', actors: [chefPayload(actor)] }));
  }
  placeCarry(carry);
}

/** Cancela a caminhada com o prato (ex.: jogador clicou para andar): o prato
 * vai para o balcão na hora em vez de se perder. */
function cancelChefCarry(actor) {
  const carry = actor && chefCarries.get(actor.id);
  if (!carry) return false;
  carry.timers.forEach(t => clearTimeout(t));
  carry.timers = [];
  clearChefPose(actor);
  actor.move = undefined; actor.route = [];
  placeCarry(carry);
  return true;
}

function startChefCarry(user, pending) {
  const room = rooms.get(user.id);
  const actor = room && room.actors.get(user.id);
  if (!room || !room.conns.size || !actor || !pending) {
    if (hooks.chefPlaced && pending) hooks.chefPlaced(user.id, pending);
    return false;
  }
  if (chefCarries.has(user.id)) cancelChefCarry(actor);
  const s = user.state;
  const counterUnit = (s.room.items || []).find(u => u.unitId === pending.counterId);
  if (!counterUnit) { if (hooks.chefPlaced) hooks.chefPlaced(user.id, pending); return false; }
  const fp = G.unitFootprint(counterUnit);
  const dest = G.spotBeside(s, { tx: actor.tx, ty: actor.ty }, { tx: counterUnit.x, ty: counterUnit.y }, fp.sizeX, fp.sizeY);
  const path = (dest && dest.path) || [];
  const carry = {
    userId: user.id, pending, path, idx: 0, timers: [], done: false,
    counterTile: { tx: counterUnit.x, ty: counterUnit.y },
  };
  chefCarries.set(user.id, carry);
  actor.state = 'carrying';
  actor.action = undefined;
  actor.food = {
    id: pending.recipeId, recipeId: pending.recipeId,
    counterId: pending.counterId, portions: 1, profitGold: pending.profitGold || 0,
  };
  const step = () => {
    if (carry.done || chefCarries.get(user.id) !== carry) return;
    if (carry.idx < carry.path.length) {
      const from = { tx: actor.tx, ty: actor.ty };
      const to = carry.path[carry.idx++];
      if (to.tx === from.tx && to.ty === from.ty) { step(); return; }
      const dir = G.dirOf(from, to);
      actor.move = { from, to, startedAt: Date.now(), duration: STEP_MS, direction: dir };
      actor.route = carry.path.slice(carry.idx);
      actor.tx = to.tx; actor.ty = to.ty; actor.direction = dir; actor.outside = false;
      broadcast(room, event(room, { type: 'actors', actors: [chefPayload(actor)] }));
      const timer = setTimeout(step, STEP_MS);
      if (timer.unref) timer.unref();
      carry.timers.push(timer);
      return;
    }
    actor.move = undefined; actor.route = [];
    actor.state = 'placing';
    actor.direction = oddDirFacing({ tx: actor.tx, ty: actor.ty }, carry.counterTile);
    actor.action = { kind: 'placing', startedAt: Date.now(), duration: PLACING_MS };
    broadcast(room, event(room, { type: 'actors', actors: [chefPayload(actor)] }));
    const timer = setTimeout(() => finishCarry(room, actor, carry), PLACING_MS);
    if (timer.unref) timer.unref();
    carry.timers.push(timer);
  };
  step();
  return true;
}

/** Preparando: pose `cooking` na janela preparingAt->startedAt do job. */
function startCookingAction(user, stoveUnitId) {
  const s = user.state;
  const job = s.stoves && s.stoves[stoveUnitId] && s.stoves[stoveUnitId].cooking;
  const unit = (s.room.items || []).find(u => u.unitId === stoveUnitId);
  const stoveTile = unit ? { tx: unit.x, ty: unit.y } : null;
  const startedAt = (job && job.preparingAt) || Date.now();
  const duration = job ? Math.max(1, (job.startedAt || startedAt) - startedAt) : G.PREP_MS;
  return startChefStoveAction(user, 'cooking',
    { kind: 'cooking', stoveId: stoveUnitId, startedAt, duration }, stoveTile, duration);
}

/** Limpando: pose `cleaning` com a ação que desenha a barra "Limpar" e o
 * efeito de esfregar o fogão nos outros clientes (e no próprio). */
function startCleaning(user, stoveUnitId, stoveTile) {
  return startChefStoveAction(user, 'cleaning',
    { kind: 'cleaning', stoveId: stoveUnitId, startedAt: Date.now(), duration: CLEAN_MS },
    stoveTile, CLEAN_MS);
}

function hasSelfActor(userId) {
  const room = rooms.get(userId);
  return !!(room && room.conns.size && room.actors.has(userId));
}

function handleUpgrade(req, socket, store, cfg) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/game/ws') return false;
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return true; }
  if (process.env.DEV_PROBE) console.log('[ws] upgrade', req.socket.remoteAddress);
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`
  );
  const conn = { socket, userId: null, roomId: null, joined: false, room: null };
  let buffer = Buffer.alloc(0);
  let frags = [];

  const send = obj => sendTo(conn, obj);
  const statusTimer = setInterval(() => {
    send({ type: 'status', serverNow: Date.now(), mode: 'open', message: '', startsAt: 0, endsAt: 0, active: false });
    if (conn.joined) send({ type: 'latency', rttMs: 30 });
  }, 20000);

  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const b0 = buffer[0], b1 = buffer[1];
      const fin = !!(b0 & 0x80), opcode = b0 & 0x0f;
      const masked = !!(b1 & 0x80);
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (buffer.length < 4) return; len = buffer.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buffer.length < 10) return; len = Number(buffer.readBigUInt64BE(2)); off = 10; }
      if (masked) { if (buffer.length < off + 4) return; }
      if (buffer.length < off + (masked ? 4 : 0) + len) return;
      let maskKey = null;
      if (masked) { maskKey = buffer.slice(off, off + 4); off += 4; }
      let payload = buffer.slice(off, off + len);
      if (maskKey) payload = Buffer.from(payload.map((byte, i) => byte ^ maskKey[i % 4]));
      buffer = buffer.slice(off + len);

      if (opcode === 0x8) {
        // Fecha o handshake devolvendo o frame de close (código + motivo).
        try {
          const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
          const reason = payload.length > 2 ? payload.slice(2, 2 + Math.min(120, payload.length - 2)) : Buffer.alloc(0);
          const body = Buffer.alloc(2 + reason.length);
          body.writeUInt16BE(code || 1000, 0);
          reason.copy(body, 2);
          socket.write(Buffer.concat([Buffer.from([0x88, body.length]), body]));
        } catch {}
        if (process.env.DEV_PROBE) console.log('[ws] close frame from client');
        cleanup(); socket.end(); return;
      }
      if (opcode === 0x9) { socket.write(Buffer.from([0x8a, 0])); continue; }
      if (opcode === 0x1 || opcode === 0x0) {
        frags.push(payload);
        if (!fin) continue;
        const text = Buffer.concat(frags).toString('utf8'); frags = [];
        let msg;
        try { msg = JSON.parse(text); } catch { continue; }
        onMessage(msg);
      }
    }
  });

  function cleanup() {
    clearInterval(statusTimer);
    if (conn.room && conn.joined) {
      conn.room.conns.delete(conn);
      const stillHere = [...conn.room.conns].some(c => c.userId === conn.userId);
      if (!stillHere) {
        conn.room.actors.delete(conn.userId);
        broadcast(conn.room, event(conn.room, { type: 'actors', removed: [conn.userId] }));
      }
      if (!conn.room.conns.size) rooms.delete(conn.roomId);
    }
    conn.joined = false;
  }
  socket.on('close', hadError => { if (process.env.DEV_PROBE) console.log('[ws] socket close hadError=', hadError, 'joined=', conn.joined); cleanup(); });
  socket.on('end', () => { if (process.env.DEV_PROBE) console.log('[ws] socket end (FIN)'); });
  socket.on('error', e => { if (process.env.DEV_PROBE) console.log('[ws] socket error', e && e.message); cleanup(); });

  function rejectJoin(message, code) {
    send({ type: 'error', message, seq: 0, serverNow: Date.now(), epoch: 'x', requestId: null });
    setTimeout(() => { try { socket.end(); } catch {} }, 50);
  }

  function onMessage(msg) {
    if (process.env.DEV_PROBE) console.log('[ws] recv', msg && msg.type, msg && msg.requestId ? 'req' : '');
    if (msg.type === 'join') {
      let ticket = store.db.tickets[msg.ticket];
      if (ticket) { delete store.db.tickets[msg.ticket]; if (ticket.expiresAt < now()) ticket = null; }
      // Ticket assinado (serverless): não depende do estado desta instância.
      if (!ticket && hooks.readTicket) ticket = hooks.readTicket(msg.ticket);
      if (!ticket) return rejectJoin('Ticket inválido.');
      const user = store.userById(ticket.userId);
      if (!user) return rejectJoin('Sessão expirada.');
      conn.userId = user.id;
      conn.roomId = ticket.roomId || user.id;
      conn.room = roomState(conn.roomId);
      conn.joined = true;
      if (process.env.DEV_PROBE) console.log('[ws] join', user.id, '->', conn.roomId);

      const self = actorFor(user, conn.roomId);
      conn.room.actors.set(user.id, self);
      conn.room.conns.add(conn);
      // clientes (NPCs) do café do dono da sala
      const host = store.userById(conn.roomId) || user;
      for (const g of host.state.guests || []) {
        if (!g || !g.chair) continue;
        conn.room.actors.set(g.id, hooks.guestActor ? hooks.guestActor(g) : { id: g.id, kind: 'npc', tx: g.tx, ty: g.ty });
      }

      // garçons contratados do café visitado
      if (hooks.ensureWaiters) hooks.ensureWaiters(host.state);
      for (const w of host.state.waiters || []) {
        conn.room.actors.set(w.id, hooks.waiterActor ? hooks.waiterActor(w) : { id: w.id, kind: 'waiter', tx: w.tx, ty: w.ty });
      }

      const world = hooks.worldFor(user, conn.roomId);
      const actorList = [...conn.room.actors.values()].map(a => ({ ...a }));
      if (process.env.DEV_PROBE) console.log('[ws] welcome actors', actorList.map(a => `${a.id.slice(0, 12)}:${a.state || a.kind}`).join(','), 'units', (world.units || []).length, 'foods', (world.foods || []).length);
      send({
        type: 'welcome',
        epoch: conn.room.epoch,
        seq: conn.room.seq,
        serverNow: Date.now(),
        selfId: user.id,
        world,
        actors: actorList,
      });
      broadcast(conn.room, event(conn.room, { type: 'actors', actors: [{ ...self }] }));
      send({ type: 'status', serverNow: Date.now(), mode: 'open', message: '', startsAt: 0, endsAt: 0, active: false });
      return;
    }
    if (!conn.joined) return send({ type: 'error', message: 'Entre no quarto primeiro.' });

    const ack = () => send({ type: 'ack', requestId: msg.requestId || null, epoch: conn.room.epoch, seq: conn.room.seq, serverNow: Date.now() });
    const actor = conn.room.actors.get(conn.userId);

    if (msg.type === 'walk') {
      // Andar no meio da entrega cancela a caminhada com o prato (vai ao balcão
      // na hora) e limpa a pose de ação no fogão (servindo/preparando/limpando)
      // — senão o chef ficava em COOKING parado. O broadcast vai com
      // `state: "idle"` explícito (ver chefPayload).
      if (actor) {
        cancelChefCarry(actor);
        if (['serving', 'cooking', 'cleaning'].includes(actor.state)) clearChefPose(actor);
      }
      if (process.env.DEV_PROBE) console.log('[ws] walk to', msg.tx, msg.ty, 'path', Array.isArray(msg.path) ? msg.path.length : 0);
      if (actor && Number.isFinite(msg.tx) && Number.isFinite(msg.ty)) {
        const from = { tx: actor.tx, ty: actor.ty };
        const path = (Array.isArray(msg.path) && msg.path.length ? msg.path : [{ tx: msg.tx, ty: msg.ty }])
          .filter(p => p && Number.isFinite(p.tx) && Number.isFinite(p.ty));
        // Clique no próprio tile (ou rota vazia): não é caminhada — limpa o
        // "move" para o cliente voltar à pose parada em vez de andar no lugar.
        if (!path.length || (path.length === 1 && path[0].tx === from.tx && path[0].ty === from.ty)) {
          actor.move = undefined;
          actor.route = [];
          broadcast(conn.room, event(conn.room, {
            type: 'actors',
            actors: [chefPayload(actor)],
          }));
          return ack();
        }
        // Mesma cadência do cliente real: 666 ms por tile ortogonal,
        // 942 ms por diagonal (E7 do bundle). O cliente encadeia a `route`.
        const stepMs = (a, b) => (a.tx !== b.tx && a.ty !== b.ty) ? 942 : 666;
        // Direção de tela (0..7) para um trecho, igual ao `Qd` do cliente.
        const screenDir = (a, b) => {
          const ddx = b.tx - a.tx, ddy = b.ty - a.ty;
          if (!ddx && !ddy) return null;
          let ang = Math.atan2(-(ddx + ddy), ddx - ddy) + Math.PI / 2;
          const turn = Math.PI * 2;
          if (ang < 0) ang += turn;
          if (ang >= turn) ang -= turn;
          return Math.round(ang / (Math.PI / 4)) % 8;
        };
        const first = path[0];
        let total = 0;
        for (let i = 0; i < path.length; i++) total += stepMs(i === 0 ? from : path[i - 1], path[i]);
        // Direção do 1º trecho (pose enquanto anda) e do ÚLTIMO trecho (pose em
        // que ele para): quem para tem que ficar virado para onde estava indo,
        // não para a direção em que o passeio começou.
        const dir = screenDir(from, first) ?? (actor.direction || 0);
        const lastFrom = path.length > 1 ? path[path.length - 2] : from;
        const lastDir = screenDir(lastFrom, path[path.length - 1]) ?? dir;
        actor.tx = msg.tx; actor.ty = msg.ty;
        actor.direction = lastDir;
        actor.outside = false;
        actor.route = path.slice(1);
        actor.move = { from, to: first, startedAt: Date.now(), duration: stepMs(from, first), direction: dir };
        const myMove = actor.move;
        broadcast(conn.room, event(conn.room, {
          type: 'actors',
          actors: [{ ...chefPayload(actor), direction: dir }],
        }));
        // Terminou de andar: limpa move/route (senão o cliente seguia
        // animando o boneco parado) e avisa a sala do estado parado, com a
        // direção do último trecho.
        const clear = setTimeout(() => {
          if (process.env.DEV_PROBE) console.log('[ws] walk clear check', actor.move === myMove ? 'FIRE' : 'SKIP move=' + JSON.stringify(actor.move && actor.move.to));
          if (actor.move !== myMove) return;
          actor.move = undefined;
          actor.route = [];
          actor.direction = lastDir;
          broadcast(conn.room, event(conn.room, {
            type: 'actors',
            actors: [chefPayload(actor)],
          }));
        }, total + 120);
        if (clear.unref) clear.unref();
        if (process.env.DEV_PROBE) console.log('[ws] walk ack total', total, 'req', msg.requestId || '-');
      }
      return ack();
    }
    if (msg.type === 'serve_prepare') {
      if (!actor) return ack();
      cancelChefCarry(actor);
      const user = store.userById(conn.userId);
      let prep;
      try {
        prep = G.prepareServe(user, msg.stoveId, cfg);
      } catch (e) {
        // O cliente lê a mensagem: /balc/i mostra a recusa do balcão cheio.
        send({ type: 'error', requestId: msg.requestId || null, epoch: conn.room.epoch, seq: conn.room.seq, serverNow: Date.now(), message: e.message || 'Não foi possível servir.' });
        return;
      }
      const t = Date.now();
      actor.state = 'serving';
      actor.direction = oddDirFacing({ tx: actor.tx, ty: actor.ty }, prep.stoveTile);
      actor.action = { kind: 'serve_prepare', startedAt: t, duration: SERVE_MS };
      actor.food = undefined; actor.move = undefined; actor.route = [];
      broadcast(conn.room, event(conn.room, { type: 'actors', actors: [chefPayload(actor)] }));
      // Segurança: se o HTTP `serve` nunca vier, não deixar o chef preso em COOKING.
      const servingAction = actor.action;
      const timer = setTimeout(() => {
        if (actor.state === 'serving' && actor.action === servingAction) {
          actor.state = undefined; actor.action = undefined;
          broadcast(conn.room, event(conn.room, { type: 'actors', actors: [chefPayload(actor)] }));
        }
      }, SERVE_MS + 5000);
      if (timer.unref) timer.unref();
      return ack();
    }
    const simple = ['sit', 'guest_sit', 'guest_order', 'edit_table'];
    if (simple.includes(msg.type)) {
      if (actor) {
        if (msg.type === 'sit') { actor.chairId = msg.chairId ?? null; actor.tableId = msg.tableId ?? null; }
        actor.action = { kind: msg.type, startedAt: Date.now(), duration: 0 };
        broadcast(conn.room, event(conn.room, { type: 'actors', actors: [{ ...chefPayload(actor), chairId: actor.chairId ?? null, tableId: actor.tableId ?? null }] }));
      }
      return ack();
    }
    send({ type: 'error', requestId: msg.requestId || null, epoch: conn.room.epoch, seq: conn.room.seq, serverNow: Date.now(), message: 'Ação não foi confirmada.' });
  }
  return true;
}

module.exports = { handleUpgrade, setHooks, rooms, roomEvent, roomEventRaw, startChefCarry, hasSelfActor, cancelChefCarry, startCleaning, startCookingAction };
