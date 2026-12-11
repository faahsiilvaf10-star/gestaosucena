'use strict';
const { uid, now } = require('./store.cjs');
const EXPANSION = require('./room-expansion.cjs');
const recipesData = require('../data/recipes.json');
const RECIPES = recipesData.recipes;
const recipeById = new Map(RECIPES.map(r => [r.id, r]));

const FORTALEZA_OFFSET = -3 * 3600 * 1000;
function fortalezaDate(ts = now()) {
  return new Date(ts + FORTALEZA_OFFSET).toISOString().slice(0, 10);
}

// ---------- Catálogo da loja (itens colocáveis) ----------
// Catálogo real do jogo (espelhado da API de produção em server/data/items.json).
const RAW_ITEMS = require('./data/items.json');
const ITEMS = RAW_ITEMS.map(i => ({
  ...i,
  tiles: [i.sizeX || 1, i.sizeY || 1],
  slots: i.extraStoveSlot ? 2 : 1,
  speedMul: i.cookTimePercent ? Math.max(0.5, 1 - i.cookTimePercent / 100) : 1,
  capacity: i.supplyCapacity || 100,
}));
const itemById = new Map(ITEMS.map(i => [i.id, i]));
const LEGACY_ITEMS = {
  stove: 3070000, stove_duplo: 3070000, support_stove_fundador: 3070000, stove_treno: 3070000,
  counter: 3020069, coffee_machine: 9100002, juice_machine: 9100001,
  table: 3030010, chair: 3040001, plant: 3020003, lamp: 3050000, christmas_tree: 9190201,
};
function resolveItemId(itemId) {
  if (typeof itemId === 'number') return itemId;
  if (LEGACY_ITEMS[itemId]) return LEGACY_ITEMS[itemId];
  const n = Number(itemId);
  return Number.isFinite(n) ? n : 3050000;
}
const SPICES = (() => {
  try {
    return require('./data/spices.json').map(sp => ({
      ...sp,
      priceGold: 0,
      priceCash: sp.granas || 0,
      desc: sp.effect === 'portions' ? `+${sp.bonusPercent}% de porções`
        : sp.effect === 'speed' ? `Adianta o prato em ${Math.round((sp.shortcutSeconds || 0) / 60)} min`
        : sp.effect === 'instant' ? 'Deixa o prato pronto na hora'
        : 'Recupera um prato apodrecido',
      icon: sp.effect === 'portions' ? '🧂' : sp.effect === 'speed' ? '⏱️' : sp.effect === 'instant' ? '⚡' : '🌿',
    }));
  } catch {
    return [
      { id: 'salt', name: 'Sal Turbinado', granas: 1, effect: 'portions', bonusPercent: 6, priceGold: 0, priceCash: 1 },
    ];
  }
})();
const ROOM_SELL_PERCENT = 30;
const COFFEE_CATALOG = (() => { try { return require('./data/coffees.json'); } catch { return { recipes: [] }; } })();
const JUICE_CATALOG = (() => { try { return require('./data/juices.json'); } catch { return { recipes: [] }; } })();

/**
 * Serve uma bebida na máquina (café ou suco): consome energia, paga ouro/XP,
 * registra maestria e deixa o sabor selecionado na máquina.
 */
function serveDrink(user, kind, machineId, recipeId, cfg) {
  const s = user.state; tick(s, cfg);
  const unit = (s.room.items || []).find(u => u.unitId === machineId && u.placed);
  if (!unit) throw err(404, 'Máquina não encontrada.');
  const def = itemById.get(resolveItemId(unit.itemId));
  const unitKind = def ? def.kind : null;
  if (unitKind !== (kind === 'coffee' ? 'coffee_machine' : 'juice_machine')) throw err(409, 'Esta máquina não prepara essa bebida.');
  const catalog = kind === 'coffee' ? COFFEE_CATALOG : JUICE_CATALOG;
  const recipe = (catalog.recipes || []).find(r => r.id === recipeId);
  if (!recipe) throw err(404, 'Bebida desconhecida.');
  const energyCost = Math.max(1, recipe.energyCost || 1);
  if ((s.energy || 0) < energyCost) throw err(409, 'Energia insuficiente');
  s.energy -= energyCost;
  s.gold = (s.gold || 0) + (recipe.gold || 0);
  grantXp(s, recipe.xp || 1, cfg);
  s.popularity = (s.popularity || 0) + (recipe.popularityTenths || 0) / 10;
  s.stats = s.stats || {};
  if (kind === 'coffee') s.stats.coffeesServed = (s.stats.coffeesServed || 0) + 1;
  else s.stats.juicesServed = (s.stats.juicesServed || 0) + 1;
  const selKey = kind === 'coffee' ? 'coffeeSelected' : 'juiceSelected';
  const mastKey = kind === 'coffee' ? 'coffeeMastery' : 'juiceMastery';
  s[selKey] = s[selKey] || {};
  s[selKey][machineId] = recipe.id;
  s[mastKey] = s[mastKey] || {};
  s[mastKey][machineId] = (s[mastKey][machineId] || 0) + 1;
  return { gold: recipe.gold || 0, xp: recipe.xp || 0, energy: energyCost };
}

// ---------- Clientes (NPCs que sentam, pedem e pagam) ----------
const NPC_APPEARANCE = (() => {
  try { return require('./data/npc-appearance.json'); } catch { return null; }
})();
// Aparências reais de NPC (capturadas da API de produção) — combinações válidas de peças.
const NPC_GUESTS = (() => {
  try { return require('./data/npc-guests.json'); } catch { return null; }
})();
const GUEST_NAMES = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gabi', 'Hugo', 'Iara', 'João', 'Kelly', 'Lucas', 'Marina', 'Nina', 'Otávio', 'Paula', 'Rafa', 'Sofia', 'Téo', 'Vera'];

// Peças que só o cozinheiro do café usa (chapéu/uniforme de chef). Cliente que
// entra no salão é gente comum: nada disso pode cair no sorteio.
const STAFF_GARMENTS = new Set([
  1030001, // Chef Hat
  1020056, // Uniforme azul Café Mania
  1020003, // Chef Shirt
  1020043, // Sushi Chef Shirt
  1000017, // Sushi Chef Pants
]);

// Peças válidas por grupo do guarda-roupa real (assets/avatar/wardrobe.json).
const GARMENT_POOLS = (() => {
  try {
    const wardrobe = require('../public/assets/avatar/wardrobe.json');
    const pools = {};
    for (const it of wardrobe.items || []) {
      if (!it || it.invisible || (typeof it.cost === 'number' && it.cost < 0)) continue;
      if (!it.group) continue;
      if (STAFF_GARMENTS.has(it.id)) continue;
      (pools[it.group] = pools[it.group] || []).push(it.id);
    }
    return pools;
  } catch { return {}; }
})();

// Rotação da cadeira -> direção em que o cliente sentado olha.
// Descoberto pelas artes do próprio item (classic_chair): rotation 0 tem o
// encosto atrás à esquerda (senta virado para a direita da tela, dir 1),
// rotation 1 encosto à direita (dir 7), rotation 2 e 3 são as duas em que o
// encosto fica na frente do corpo (por isso só elas têm seatingBackrests):
// dir 5 e dir 3.
const CHAIR_FACING = { 0: 1, 1: 7, 2: 5, 3: 3 };

function chairDirection(unit) {
  if (!unit) return 0;
  const rot = Math.abs(Number(unit.rotation ?? unit.rot ?? 0)) % 4;
  return CHAIR_FACING[rot] ?? 1;
}

function randomAppearance() {
  // O gerador real combina peças do guarda-roupa por grupo. As 8 combinações
  // capturadas da produção repetiam a mesma camisa (1020056), por isso todos
  // os clientes saíam iguais; aqui cada peça vem de um grupo sorteado.
  const looks = (NPC_GUESTS && Array.isArray(NPC_GUESTS.looks)) ? NPC_GUESTS.looks : [];
  // A lista capturada mistura tons fantasia (verde #98e3a0, roxo #a4aee3, cinza,
  // branco...). Cliente de salão tem que ser gente normal: só os 8 tons naturais.
  const rawSkins = (NPC_GUESTS && NPC_GUESTS.skinColours) || (NPC_APPEARANCE && NPC_APPEARANCE.skinColours) || [];
  const skins = rawSkins.filter(c => NATURAL_SKIN_TONES.has(c));
  const skinPool = skins.length ? skins : [...NATURAL_SKIN_TONES];
  const hairs = (NPC_GUESTS && NPC_GUESTS.hairColours) || (NPC_APPEARANCE && NPC_APPEARANCE.hairColours) || [4924943];
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const itemIds = [];
  for (const group of ['Pants', 'Shirt', 'Hat', 'Hair', 'Eyes', 'Mouth', 'Eyebrows', 'Facial Hair', 'Miscellaneous']) {
    const pool = GARMENT_POOLS[group];
    if (pool && pool.length) itemIds.push(pick(pool));
  }
  // Fallback: sem guarda-roupa lido, usa uma das combinações válidas capturadas.
  if (!itemIds.length) {
    const base = looks.length ? pick(looks) : { itemIds: [1050022, 1060025, 1000021, 1020056, 1030000, 1040016, 1090000, 1080000, 1070012] };
    itemIds.push(...base.itemIds);
  }
  return JSON.stringify({
    version: 1,
    itemIds,
    skinColour: pick(skinPool),
    hairColour: pick(hairs),
  });
}

/** Tons de pele naturais (os 8 primeiros da captura). O resto da lista é fantasia:
 * verde, roxo, rosa, ciano, cinza e branco não entram em cliente de salão. */
const NATURAL_SKIN_TONES = new Set([
  16772329, 16767936, 16367765, 14393699, 12224348, 10576187, 8537902, 6699044,
]);

/** Troca um tom fantasia já sorteado/em sala por um natural. Devolve a mesma
 * string quando o tom já é natural (ou a aparência não é JSON válido). */
function naturalSkinAppearance(appearance) {
  try {
    const a = JSON.parse(appearance);
    if (!a || NATURAL_SKIN_TONES.has(a.skinColour)) return appearance;
    const tones = [...NATURAL_SKIN_TONES];
    a.skinColour = tones[Math.floor(Math.random() * tones.length)];
    return JSON.stringify(a);
  } catch { return appearance; }
}

/** Cadeiras livres (colocadas e sem cliente nem jogador sentado). */
function freeChairs(state) {
  const taken = new Set();
  for (const g of state.guests || []) if (g.chair && g.phase !== 'leaving') taken.add(g.chair.unitId);
  const sitter = state.sitting && state.sitting.chairId;
  if (sitter) taken.add(sitter);
  return (state.room.items || []).filter(u => {
    const kind = u.kind || (itemById.get(u.itemId) || {}).kind;
    return kind === 'chair' && u.placed && !taken.has(u.unitId);
  });
}

/** Direção (0..7) do cliente a partir do vetor de caminhada em tiles.
 * O cliente usa o vetor já projetado na tela: Qd(dx - dy, dx + dy).
 * (direção 1 = leste, 3 = norte, 5 = oeste, 7 = sul) */
function dirOf(from, to) {
  const dx = (to.tx - from.tx), dy = (to.ty - from.ty);
  if (!dx && !dy) return 0;
  const sx = dx - dy, sy = dx + dy;
  let a = Math.atan2(-sy, sx) + Math.PI / 2;
  const n = Math.PI * 2;
  if (a < 0) a += n;
  if (a >= n) a -= n;
  return Math.round(a / (Math.PI / 4)) % 8;
}

/** Objeto `move` no formato do cliente: precisa de from/to/startedAt/duration. */
function walkMove(from, to, startedAt, duration) {
  return {
    from: { tx: from.tx, ty: from.ty },
    to: { tx: to.tx, ty: to.ty },
    startedAt, duration,
    direction: dirOf(from, to),
  };
}

/* ---------- Movimento dos NPCs ----------
 * O cliente desenha cada ator remoto interpolando um único `move`
 * ({from,to,startedAt,duration}) no relógio do servidor. Para andar de
 * verdade o servidor avança um tile por trecho (666 ms, como no original)
 * e reenvia o ator. Entrar e sair passam pela porta e pela rua.
 */
const MOVE_STEP_MS = 666;
const BLOCKING_KINDS = new Set([
  'wall', 'window', 'table', 'stove', 'counter', 'bush', 'letterbox',
  'decor', 'juice_machine', 'coffee_machine', 'pantry',
]);

function unitKindOf(u) {
  return u.kind || (itemById.get(resolveItemId(u.itemId)) || {}).kind;
}
function doorTiles(state) {
  const doors = (state.room.items || [])
    .filter(u => u.placed && unitKindOf(u) === 'door')
    .map(u => ({ tx: u.x, ty: u.y }));
  return doors.length ? doors : [{ tx: 3, ty: 1 }];
}
function doorTile(state) {
  return doorTiles(state)[0];
}
/** Porta mais próxima do cliente: por dentro, o menor caminho BFS até a porta;
 * vindo de fora, o menor caminho em L da calçada (+ perna interna até o destino). */
function nearestDoor(state, from, opts = {}) {
  const doors = doorTiles(state);
  if (doors.length === 1) return doors[0];
  let best = null;
  for (const door of doors) {
    let cost;
    if (opts.outsideFrom) {
      cost = outsidePath(opts.outsideFrom, door).length;
      if (opts.insideTo) {
        const p = findPath(state, door, opts.insideTo);
        cost += p ? p.length : 1000;
      }
    } else {
      const p = findPath(state, from, door);
      cost = p ? p.length : 1000 + Math.abs(door.tx - from.tx) + Math.abs(door.ty - from.ty);
    }
    if (!best || cost < best.cost) best = { door, cost };
  }
  return best.door;
}
function blockedTiles(state) {
  const blocked = new Set();
  for (const u of state.room.items || []) {
    if (!u.placed) continue;
    const def = itemById.get(resolveItemId(u.itemId)) || {};
    // Piso (type 0) e papel de parede (type 1) são camadas: nunca bloqueiam.
    // O cliente nem os inclui no modelo da sala (inventory.filter(type>=2)).
    if ((def.type ?? 3) < 2) continue;
    const kind = u.kind || def.kind;
    if (kind === 'door' || !BLOCKING_KINDS.has(kind)) continue;
    const rot = ((u.rot ?? u.rotation) || 0) % 2;
    const sx = (rot ? def.sizeY : def.sizeX) || 1;
    const sy = (rot ? def.sizeX : def.sizeY) || 1;
    for (let dx = 0; dx < sx; dx++) for (let dy = 0; dy < sy; dy++) blocked.add(`${u.x + dx},${u.y + dy}`);
  }
  return blocked;
}
/** Caminho ortogonal dentro do café (BFS); a cadeira de destino é alcançável. */
function findPath(state, from, to) {
  const { tilesX, tilesY } = EXPANSION.currentTiles(state);
  const blocked = blockedTiles(state);
  const inside = (x, y) => x >= 1 && y >= 1 && x <= tilesX - 1 && y <= tilesY - 1;
  const goalKey = `${to.tx},${to.ty}`;
  const startKey = `${from.tx},${from.ty}`;
  if (startKey === goalKey) return [];
  const seen = new Set([startKey]);
  const queue = [{ x: from.tx, y: from.ty, path: [] }];
  while (queue.length) {
    const cur = queue.shift();
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const nx = cur.x + dx, ny = cur.y + dy, key = `${nx},${ny}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (key !== goalKey && (!inside(nx, ny) || blocked.has(key))) continue;
      const path = cur.path.concat({ tx: nx, ty: ny });
      if (key === goalKey) return path;
      queue.push({ x: nx, y: ny, path });
    }
  }
  return null;
}
/** Trecho de caminhada: `tx/ty` passam a apontar para o destino, como no original.
 * Nunca anda mais de um tile por trecho (sem teleporte em salto longo):
 * se o destino estiver longe, guarda ele na rota e dá um passo. */
function startSegment(g, to, t) {
  let dest = to;
  const dx = to.tx - g.tx, dy = to.ty - g.ty;
  if (Math.abs(dx) + Math.abs(dy) > 1) {
    g.route = g.route || [];
    g.route.unshift(to);
    dest = Math.abs(dx) >= Math.abs(dy)
      ? { tx: g.tx + Math.sign(dx), ty: g.ty }
      : { tx: g.tx, ty: g.ty + Math.sign(dy) };
  }
  g.move = {
    from: { tx: g.tx, ty: g.ty },
    to: { tx: dest.tx, ty: dest.ty },
    startedAt: t,
    duration: MOVE_STEP_MS,
    direction: dirOf({ tx: g.tx, ty: g.ty }, dest),
  };
  g.tx = dest.tx;
  g.ty = dest.ty;
  g.direction = g.move.direction;
  g.nextStepAt = t + MOVE_STEP_MS;
  g.outside = g.tx < 1 || g.ty < 1;
  if (g.phase === 'entering' && g.ty >= 1) g.phase = 'to_seat';
}
function actorEvent(g) { return { type: 'actors', actors: [guestActor(g)] }; }

function guestActor(g) {
  const phase = g.phase;
  const state = phase === 'entering' ? 'entering'
    : phase === 'to_seat' ? 'to_seat'
    : phase === 'eating' ? 'eating'
    : phase === 'leaving' ? 'leaving'
    : 'seated';
  // O cliente só troca para a pose sentada quando o estado vem com `action`
  // (é assim no servidor real: kind "seated", 2 s renovado pelo estado).
  const action = phase === 'eating' && g.eatDuration
    ? { kind: 'eating', startedAt: g.eatStartedAt, duration: g.eatDuration }
    : phase === 'seated' && g.seatedAt
      ? { kind: 'seated', startedAt: g.seatedAt, duration: 2000 }
      : undefined;
  return {
    id: g.id, kind: 'npc', name: g.name, displayName: g.name,
    tx: g.tx, ty: g.ty,
    direction: g.move ? g.move.direction : (g.direction || 0),
    outside: !!g.outside,
    state,
    appearance: g.appearance,
    chairId: g.chair ? g.chair.unitId : null,
    tableId: g.tableId || null,
    food: g.foodId ? { id: g.foodId, recipeId: g.recipeId } : undefined,
    action,
    actionRemaining: action ? Math.max(0, (action.startedAt + action.duration) - now()) : undefined,
    emotion: g.emotion || undefined,
    emotionShown: g.emotion ? true : undefined,
    move: g.move || undefined,
    route: g.route && g.route.length ? g.route : undefined,
  };
}

/** Pontos de entrada/saída na borda do terreno, iguais aos do cliente real
 * (`pickSpawnPoint`): cima, baixo e direita, sempre em cima da calçada. */
const OUTSIDE_RING = { top: -20, bottom: 26, right: 24 };
function outsideSpawnPoint() {
  const r = Math.random();
  if (r < 1 / 3) return { tx: Math.random() < 0.5 ? 0 : -1, ty: OUTSIDE_RING.top };
  if (r < 2 / 3) return { tx: Math.random() < 0.5 ? 0 : -1, ty: OUTSIDE_RING.bottom };
  return { tx: OUTSIDE_RING.right, ty: Math.random() < 0.5 ? 0 : -1 };
}

/** Caminho de fora em L, idêntico ao `W3` do bundle real: anda pela borda do
 * terreno (nunca em diagonal pelo chão) e só depois entra na porta. */
function outsidePath(spawn, door) {
  const out = [];
  let s = { tx: spawn.tx, ty: spawn.ty };
  const stepTo = target => {
    while (s.tx !== target.tx || s.ty !== target.ty) {
      s = s.tx !== target.tx
        ? { tx: s.tx + Math.sign(target.tx - s.tx), ty: s.ty }
        : { tx: s.tx, ty: s.ty + Math.sign(target.ty - s.ty) };
      out.push({ tx: s.tx, ty: s.ty });
    }
  };
  const rightSide = spawn.tx > 0;
  const a = rightSide ? spawn.ty : spawn.tx;
  if (door.tx === 0) {
    if (rightSide) stepTo({ tx: a, ty: spawn.ty });
    stepTo({ tx: a, ty: door.ty });
  } else {
    if (!rightSide) stepTo({ tx: spawn.tx, ty: a });
    stepTo({ tx: door.tx, ty: a });
  }
  stepTo(door);
  return out;
}

/** Saída: a mesma perna de fora, do jeito do `dq` real (porta -> calçada). */
function outsideExitPath(spawn, door) {
  return outsidePath(spawn, door).reverse().slice(1);
}

/** Manda o cliente embora: caminho até a porta mais próxima e depois pela calçada até sumir. */
function leaveGuest(state, g, t, events) {
  const door = nearestDoor(state, { tx: g.tx, ty: g.ty });
  const inside = findPath(state, { tx: g.tx, ty: g.ty }, door) || [{ tx: door.tx, ty: door.ty }];
  const route = inside.concat(outsideExitPath(outsideSpawnPoint(), door));
  g.phase = 'leaving';
  g.route = route;
  g.move = null;
  g.nextStepAt = 0;
  if (route.length) startSegment(g, route.shift(), t);
  else g.outside = true;
  events.push(actorEvent(g));
}

/** Cria um cliente no café (se aberto, com cadeira livre e sem lotação). */
function spawnGuest(state) {
  state.guests = state.guests || [];
  if (!state.cafeOpen) return null;
  const chairs = freeChairs(state);
  if (!chairs.length) return null;
  const level = levelFromXp(state.xp).level;
  const { tilesX, tilesY } = EXPANSION.currentTiles(state);
  const expansionBonus = Math.max(0, Math.floor((tilesX + tilesY - 20) / 2));
  const levelCap = 1 + Math.floor(level / 4) + expansionBonus;
  const satisfactionBonus = Math.floor((state.satisfaction || 0) / 35);
  // Teto sobre o total de cadeiras da sala (não as livres: usar as livres
  // encolhia o teto a cada spawn e travava o fluxo na metade).
  const totalChairs = (state.room.items || []).filter(u => u.placed && unitKindOf(u) === 'chair').length;
  const maxGuests = Math.max(1, Math.min(totalChairs || chairs.length, levelCap + satisfactionBonus));
  if (state.guests.filter(g => g.phase !== 'leaving').length >= maxGuests) return null;
  const chair = chairs[Math.floor(Math.random() * chairs.length)];
  const t = now();
  // Entrada pela calçada, na borda do terreno, pela porta mais próxima do
  // trajeto (spawn de fora + cadeira), e só então porta adentro.
  const spawn = outsideSpawnPoint();
  const door = nearestDoor(state, null, { outsideFrom: spawn, insideTo: { tx: chair.x, ty: chair.y } });
  const inside = findPath(state, door, { tx: chair.x, ty: chair.y }) || [{ tx: chair.x, ty: chair.y }];
  const route = outsidePath(spawn, door).concat(inside);
  // mesa mais próxima da cadeira (para o prato na mesa)
  const near = (state.room.items || []).filter(u => {
    const kind = u.kind || (itemById.get(u.itemId) || {}).kind;
    return kind === 'table' && u.placed;
  }).sort((a, b) => (Math.abs(a.x - chair.x) + Math.abs(a.y - chair.y)) - (Math.abs(b.x - chair.x) + Math.abs(b.y - chair.y)))[0];
  const g = {
    id: uid('guest_'),
    name: GUEST_NAMES[Math.floor(Math.random() * GUEST_NAMES.length)],
    appearance: randomAppearance(),
    chair: { unitId: chair.unitId, tx: chair.x, ty: chair.y },
    tableId: near ? near.unitId : null,
    tx: spawn.tx, ty: spawn.ty,
    direction: 4, outside: true, phase: 'entering',
    route, move: null,
    spawnedAt: t, seatedAt: 0, orderAt: 0,
    foodId: null, recipeId: null, price: 0, counterId: null,
    eatStartedAt: 0, eatDuration: 0, eatUntil: 0,
    _announced: false,
  };
  if (route.length > 0) startSegment(g, route.shift(), t);
  else {
    g.phase = 'seated'; g.tx = chair.x; g.ty = chair.y;
    g.outside = false; g.seatedAt = t; g.orderAt = t + 2500;
    g.direction = chairDirection(chair);
  }
  state.guests.push(g);
  return g;
}

/** Avança a simulação dos clientes. Devolve eventos para o WebSocket da sala. */
function tickGuests(state, cfg) {
  state.guests = state.guests || [];
  ensureWaiters(state);
  const t = now();
  const events = [];
  for (const g of [...state.guests]) {
    if (!g._announced) { g._announced = true; events.push(actorEvent(g)); }
    // Cliente que entrou com tom fantasia (verde/roxo) antes da correção: troca
    // o tom e reanuncia o ator para o cliente redesenhar com pele natural.
    const fixedAppearance = naturalSkinAppearance(g.appearance);
    if (fixedAppearance !== g.appearance) { g.appearance = fixedAppearance; events.push(actorEvent(g)); }
    if (g.move) {
      if (t < (g.nextStepAt || 0)) continue;
      if (g.route && g.route.length) {
        startSegment(g, g.route.shift(), t);
        events.push(actorEvent(g));
        continue;
      }
      g.move = null;
      g.nextStepAt = 0;
      if (g.phase === 'leaving') {
        state.guests = state.guests.filter(x => x.id !== g.id);
        events.push({ type: 'actors', removed: [g.id] });
        continue;
      }
      // chegou à cadeira
      g.phase = 'seated';
      g.tx = g.chair.tx; g.ty = g.chair.ty;
      g.outside = false;
      g.direction = chairDirection((state.room.items || []).find(u => u.unitId === g.chair.unitId));
      g.seatedAt = t;
      g.orderAt = t + 2500;
      events.push(actorEvent(g));
      continue;
    }
    if (g.phase === 'seated') {
      if (!g.foodId && t >= (g.orderAt || 0)) {
        // Com garçom contratado, quem leva o prato é ele (tickWaiters).
        if (state.waiters && state.waiters.length) {
          if (t - (g.seatedAt || t) > 90000) leaveGuest(state, g, t, events);
          continue;
        }
        // escolhe um balcão com porções
        const counter = Object.entries(state.counters || {})
          .map(([unitId, c]) => ({ unitId, c, unit: (state.room.items || []).find(u => u.unitId === unitId) }))
          .find(x => x.unit && x.unit.placed && x.c && x.c.foodId && (x.c.portionsLeft || 0) > 0);
        if (counter) {
          const recipe = recipeById.get(counter.c.recipeId) || null;
          g.foodId = counter.c.foodId;
          g.recipeId = counter.c.recipeId || counter.c.foodId;
          g.counterId = counter.unitId;
          g.price = Math.max(1, (counter.c.profitGold || (recipe && recipe.profitGold) || 2));
          takePortion(counter.c);
          g.phase = 'eating';
          g.eatStartedAt = t;
          g.eatDuration = 9000;
          g.eatUntil = t + g.eatDuration;
          events.push(actorEvent(g));
          events.push({ type: 'food', foods: sharedFoods(state) });
          // O aviso "um vizinho comeu aqui" (guest_meal) é do cliente real e
          // reservado a vizinhos de verdade; clientes do salão pagam via
          // "payment", que é o que o cliente usa para o ouro flutuante.
        } else if (t - (g.seatedAt || t) > 45000) {
          leaveGuest(state, g, t, events);
        }
      }
      continue;
    }
    if (g.phase === 'eating') {
      if (t >= g.eatUntil) {
        const amount = g.price || 1;
        state.gold += amount;
        state.customerGold = (state.customerGold || 0) + amount;
        state.stats.customersPaid = (state.stats.customersPaid || 0) + 1;
        state.stats.servedClients = (state.stats.servedClients || 0) + 1;
        state.stats.servedPortions = (state.stats.servedPortions || 0) + 1;
        state.stats.servedByRecipe = state.stats.servedByRecipe || {};
        state.stats.servedByRecipe[g.recipeId] = (state.stats.servedByRecipe[g.recipeId] || 0) + 1;
        state.satisfaction = Math.min(105, (state.satisfaction || 0) + 1);
        // XP por porção comida: 1/10 do XP da receita (mín. 1). O XP cheio da
        // receita é creditado ao colocar o prato no balcão (`serveStove`); por
        // porção ele renderia o valor inteiro de novo (arroz: 170 x 1700).
        const eatenRecipe = recipeById.get(g.recipeId);
        grantXp(state, Math.max(1, Math.round(((eatenRecipe && eatenRecipe.xp) || 10) / 10)), cfg);
        g.eatStartedAt = 0;
        g.eatDuration = 0;
        g.foodId = null;
        g.recipeId = null;
        g.emotion = { id: uid('emo_'), kind: 'satisfied', startedAt: t, duration: 6010 };
        g.emotionShown = true;
        events.push({ type: 'payment', payment: { actorId: g.id, gold: amount } });
        leaveGuest(state, g, t, events);
      }
      continue;
    }
  }
  tickWaiters(state, t, events);
  return events;
}

/** Vizinhança ortogonal do footprint de um móvel. */
function footprintNeighbors(target, sizeX = 1, sizeY = 1) {
  const out = [];
  for (let dx = 0; dx < sizeX; dx++) {
    out.push({ tx: target.tx + dx, ty: target.ty - 1 });
    out.push({ tx: target.tx + dx, ty: target.ty + sizeY });
  }
  for (let dy = 0; dy < sizeY; dy++) {
    out.push({ tx: target.tx - 1, ty: target.ty + dy });
    out.push({ tx: target.tx + sizeX, ty: target.ty + dy });
  }
  return out;
}

/** Quanto chão aberto existe em volta do tile (0 = colado na parede). */
function openScore(state, tile) {
  const { tilesX, tilesY } = EXPANSION.currentTiles(state);
  return Math.min(tile.tx - 1, tile.ty - 1, tilesX - 1 - tile.tx, tilesY - 1 - tile.ty);
}

/** Melhor tile livre e ALCANÇÁVEL ao lado de um móvel. Prefere o lado com mais
 * chão aberto (nunca atrás do balcão encostado na parede) e confirma com BFS,
 * devolvendo também o caminho real. `null` = não dá para chegar. */
function spotBeside(state, from, target, sizeX = 1, sizeY = 1) {
  const blocked = blockedTiles(state);
  const { tilesX, tilesY } = EXPANSION.currentTiles(state);
  const inside = (x, y) => x >= 1 && y >= 1 && x <= tilesX - 1 && y <= tilesY - 1;
  const seen = new Set();
  const cands = [];
  for (const c of footprintNeighbors(target, sizeX, sizeY)) {
    const key = `${c.tx},${c.ty}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!inside(c.tx, c.ty) || blocked.has(key)) continue;
    cands.push({ tx: c.tx, ty: c.ty, open: openScore(state, c) });
  }
  cands.sort((a, b) => b.open - a.open);
  let best = null;
  for (const c of cands) {
    const path = findPath(state, from, c);
    if (!path) continue;
    if (!best || path.length < best.path.length) best = { spot: { tx: c.tx, ty: c.ty }, path };
  }
  return best;
}

/** Footprint do móvel (troca os lados quando a rotação é ímpar). */
function unitFootprint(unit) {
  const def = itemById.get(unit && unit.itemId) || {};
  const rot = ((unit && (unit.rotation ?? unit.rot)) || 0) % 2;
  return { sizeX: (rot ? def.sizeY : def.sizeX) || 1, sizeY: (rot ? def.sizeX : def.sizeY) || 1 };
}

function ensureWaiters(state) {
  const employees = state.employees || [];
  const slots = state.waiterSlots || 1;
  state.waiters = (state.waiters || []).filter(w => employees.some(e => e.id === w.employeeId));
  for (const e of employees.slice(0, slots)) {
    if (state.waiters.some(w => w.employeeId === e.id)) continue;
    const counter = Object.entries(state.counters || {})
      .map(([unitId, c]) => ({ unitId, c, unit: (state.room.items || []).find(u => u.unitId === unitId) }))
      .find(x => x.unit && x.unit.placed) || null;
    const anchor = counter ? { tx: counter.unit.x, ty: counter.unit.y } : doorTile(state);
    const fp = counter ? unitFootprint(counter.unit) : { sizeX: 1, sizeY: 1 };
    const spot = (spotBeside(state, anchor, anchor, fp.sizeX, fp.sizeY) || { spot: anchor }).spot;
    state.waiters.push({
      id: 'waiter:' + e.id, employeeId: e.id, name: e.name, appearance: e.appearance,
      tx: spot.tx, ty: spot.ty, direction: 0, phase: 'idle',
      route: [], move: null, nextStepAt: 0, action: null, actionUntil: 0,
      carrying: null, job: null, home: { tx: spot.tx, ty: spot.ty }, _announced: false,
    });
  }
}

function waiterActor(w) {
  const busy = w.phase === 'to_counter' || w.phase === 'pickup' || w.phase === 'to_guest' || w.phase === 'serve';
  const state = w.carrying ? 'waiter_delivery' : busy ? 'waiter_walking' : 'waiter_idle';
  // O cliente desenha o prato na mão a partir de `food` (estado de entrega),
  // e usa `food.counterId`/`food.portions` para descontar a porção do balcão.
  const food = w.carrying ? {
    id: w.carrying.foodId,
    counterId: w.carrying.counterId || (w.job && w.job.counterId) || null,
    recipeId: w.carrying.recipeId,
    portions: 1,
    profitGold: w.carrying.price || 0,
  } : undefined;
  return {
    id: w.id, kind: 'waiter', name: w.name, displayName: w.name,
    appearance: w.appearance, tx: w.tx, ty: w.ty,
    direction: w.move ? w.move.direction : (w.direction || 0),
    outside: false, state,
    action: w.action || undefined,
    food,
    move: w.move || undefined,
    route: w.route && w.route.length ? w.route : undefined,
  };
}

function walkTo(w, tiles, t) {
  w.route = tiles.slice();
  w.move = null;
  w.nextStepAt = 0;
  if (w.route.length) startSegment(w, w.route.shift(), t);
}

function startWaiterJob(state, w, guest, counter, t, events) {
  const fp = unitFootprint(counter.unit);
  const dest = spotBeside(state, { tx: w.tx, ty: w.ty }, { tx: counter.unit.x, ty: counter.unit.y }, fp.sizeX, fp.sizeY);
  if (!dest) {
    // Não dá para chegar no balcão: não sai andando para dentro da parede.
    guest.waiterId = null;
    w.job = null;
    return;
  }
  w.job = { guestId: guest.id, counterId: counter.unitId };
  guest.waiterId = w.id;
  w.phase = 'to_counter';
  walkTo(w, dest.path, t);
  events.push({ type: 'actors', actors: [waiterActor(w)] });
}

/** Vira o ator para um tile vizinho (usado ao chegar no balcão e na mesa). */
function faceTile(w, tile) {
  if (!tile) return;
  w.direction = dirOf({ tx: w.tx, ty: w.ty }, tile);
}

function onWaiterArrive(state, w, t, events) {
  if (w.phase === 'to_counter') {
    w.phase = 'pickup';
    // De frente para o balcão: nada de ficar de costas/virado para a parede.
    const counterUnit = (state.room.items || []).find(u => u.unitId === (w.job && w.job.counterId));
    faceTile(w, counterUnit ? { tx: counterUnit.x, ty: counterUnit.y } : null);
    w.action = { kind: 'waiter_reach_pickup', startedAt: t, duration: 900 };
    w.actionUntil = t + 900;
    events.push({ type: 'actors', actors: [waiterActor(w)] });
    return;
  }
  if (w.phase === 'to_guest') {
    w.phase = 'serve';
    const guest = (state.guests || []).find(g => g.id === (w.job && w.job.guestId));
    faceTile(w, guest && guest.chair ? { tx: guest.chair.tx, ty: guest.chair.ty } : null);
    w.action = { kind: 'waiter_reach_serve', startedAt: t, duration: 900 };
    w.actionUntil = t + 900;
    events.push({ type: 'actors', actors: [waiterActor(w)] });
    return;
  }
  if (w.phase === 'to_idle') {
    w.phase = 'idle';
    w.action = null;
    // Fica virado para onde estava indo (última perna da volta), como os
    // outros atores — nada de girar para uma pose fixa ao parar.
    events.push({ type: 'actors', actors: [waiterActor(w)] });
  }
}

function tickWaiters(state, t, events) {
  ensureWaiters(state);
  if (!state.waiters || !state.waiters.length) return;
  for (const w of state.waiters) {
    if (!w._announced) { w._announced = true; events.push({ type: 'actors', actors: [waiterActor(w)] }); }
    // Já está no destino (caminho vazio): resolve a etapa na hora.
    if (!w.move && (w.phase === 'to_counter' || w.phase === 'to_guest' || w.phase === 'to_idle') && (!w.route || !w.route.length)) {
      onWaiterArrive(state, w, t, events);
      continue;
    }
    if (w.move) {
      if (t < (w.nextStepAt || 0)) continue;
      if (w.route && w.route.length) {
        startSegment(w, w.route.shift(), t);
        events.push({ type: 'actors', actors: [waiterActor(w)] });
        continue;
      }
      w.move = null;
      w.nextStepAt = 0;
      onWaiterArrive(state, w, t, events);
      continue;
    }
    if (w.phase === 'pickup' && t >= w.actionUntil) {
      const c = state.counters && state.counters[w.job && w.job.counterId];
      const guest = (state.guests || []).find(g => g.id === (w.job && w.job.guestId));
      if (!c || !c.foodId || (c.portionsLeft || 0) <= 0 || !guest || guest.phase !== 'seated' || guest.foodId) {
        // balcão vazio ou cliente saiu: cancela e volta ao posto
        if (guest) guest.waiterId = null;
        w.job = null; w.carrying = null; w.action = null; w.phase = 'to_idle';
        walkTo(w, findPath(state, { tx: w.tx, ty: w.ty }, w.home) || [w.home], t);
        events.push({ type: 'actors', actors: [waiterActor(w)] });
        continue;
      }
      const recipe = recipeById.get(c.recipeId) || null;
      const carryingFood = {
        foodId: c.foodId, recipeId: c.recipeId || c.foodId,
        price: Math.max(1, (c.profitGold || (recipe && recipe.profitGold) || 2)),
        counterId: w.job.counterId,
        portions: 1,
      };
      takePortion(c);
      w.carrying = carryingFood;
      w.phase = 'to_guest';
      w.action = null;
      const chairUnit = (state.room.items || []).find(u => u.unitId === guest.chair.unitId);
      const chairFp = chairUnit ? unitFootprint(chairUnit) : { sizeX: 1, sizeY: 1 };
      const dest = spotBeside(state, { tx: w.tx, ty: w.ty }, { tx: guest.chair.tx, ty: guest.chair.ty }, chairFp.sizeX, chairFp.sizeY);
      walkTo(w, dest ? dest.path : [], t);
      events.push({ type: 'actors', actors: [waiterActor(w)] });
      events.push({ type: 'food', foods: sharedFoods(state) });
      continue;
    }
    if (w.phase === 'serve' && t >= w.actionUntil) {
      const guest = (state.guests || []).find(g => g.id === (w.job && w.job.guestId));
      if (guest && guest.phase === 'seated' && !guest.foodId && w.carrying) {
        guest.foodId = w.carrying.foodId;
        guest.recipeId = w.carrying.recipeId;
        guest.price = w.carrying.price;
        guest.counterId = w.job.counterId;
        guest.phase = 'eating';
        guest.eatStartedAt = t;
        guest.eatDuration = 9000;
        guest.eatUntil = t + guest.eatDuration;
        events.push(actorEvent(guest));
      }
      if (guest) guest.waiterId = null;
      w.carrying = null; w.job = null; w.action = null; w.phase = 'to_idle';
      walkTo(w, findPath(state, { tx: w.tx, ty: w.ty }, w.home) || [w.home], t);
      events.push({ type: 'actors', actors: [waiterActor(w)] });
      continue;
    }
    if (w.phase === 'idle') {
      const guest = (state.guests || []).find(g => g.phase === 'seated' && !g.foodId && !g.waiterId && t >= (g.orderAt || 0));
      if (!guest) continue;
      const counter = Object.entries(state.counters || {})
        .map(([unitId, c]) => ({ unitId, c, unit: (state.room.items || []).find(u => u.unitId === unitId) }))
        .find(x => x.unit && x.unit.placed && x.c && x.c.foodId && (x.c.portionsLeft || 0) > 0);
      if (!counter) continue;
      startWaiterJob(state, w, guest, counter, t, events);
    }
  }
}

/** Pratos disponíveis nos balcões (evento "food" do protocolo).
 * O cliente lê `portions` (é o que ele desconta ao desenhar o rótulo
 * "N porções restantes"); `portionsLeft` fica como alias interno. */
function sharedFoods(state) {
  const out = [];
  for (const [counterId, c] of Object.entries(state.counters || {})) {
    if (!c || !c.foodId) continue;
    const unit = (state.room.items || []).find(u => u.unitId === counterId);
    if (!unit || !unit.placed) continue;
    const portions = Math.max(0, c.portionsLeft || 0);
    out.push({
      id: c.foodId, counterId, recipeId: c.recipeId || c.foodId,
      portions, portionsLeft: portions,
      profitGold: c.profitGold || 0,
    });
  }
  return out;
}

/** Tira a porção do balcão; quando zera, o prato sai do balcão
 * (o cliente desenha o balcão vazio e o cozinheiro pode pôr outro). */
function takePortion(c) {
  if (!c) return 0;
  c.portionsLeft = Math.max(0, (c.portionsLeft || 0) - 1);
  if (c.portionsLeft <= 0) {
    c.portionsLeft = 0;
    c.foodId = null;
    c.recipeId = null;
    c.profitGold = 0;
  }
  return c.portionsLeft;
}

const COFFEE_FLAVORS = [
  { id: 'expresso', name: 'Expresso', goldPerClient: 5, energy: 1 },
  { id: 'cappuccino', name: 'Cappuccino', goldPerClient: 7, energy: 1 },
  { id: 'latte', name: 'Latte', goldPerClient: 9, energy: 2 },
];
const JUICE_FLAVORS = [
  { id: 'laranja', name: 'Laranja', goldPerClient: 18, energy: 1 },
  { id: 'maracuja', name: 'Maracujá', goldPerClient: 22, energy: 1 },
  { id: 'morango', name: 'Morango', goldPerClient: 26, energy: 2 },
];

const MISSIONS = [
  { id: 'nomeie', title: 'Dê um nome ao seu Café', text: 'Escolha o nome do seu Café!', goalType: 'cafeNamed', amount: 1, reward: { gold: 100 } },
  { id: 'primeira-receita', title: 'Primeira receita preparada', text: 'Cozinhe qualquer prato no fogão.', goalType: 'cooked', amount: 1, reward: { gold: 50 } },
  { id: 'primeiro-cliente', title: 'Primeiro cliente servido', text: 'Sirva um cliente no balcão.', goalType: 'servedClients', amount: 1, reward: { gold: 80 } },
  { id: 'cozinhe-5', title: 'Cozinheiro da casa', text: 'Prepare 5 receitas.', goalType: 'cooked', amount: 5, reward: { gold: 300 } },
  { id: 'sirva-25', title: 'Casa cheia', text: 'Atenda 25 clientes.', goalType: 'servedClients', amount: 25, reward: { gold: 800, energy: 10 } },
  { id: 'vizinho', title: 'Bom vizinho', text: 'Limpe o café de um vizinho.', goalType: 'cleanedNeighbor', amount: 1, reward: { gold: 150 } },
  { id: 'nivel-5', title: 'Chegou ao nível 5', text: 'Suba para o nível 5.', goalType: 'level', amount: 5, reward: { cash: 20 } },
];
const ACHIEVEMENTS = [
  { id: 'ach-nomeou', title: 'Nomeou o café', text: 'Aparece ao nomear o café pela primeira vez.', goalType: 'cafeNamed', amount: 1, reward: { gold: 50 } },
  { id: 'ach-cozinhou', title: 'Primeira receita preparada', text: 'Cozinhar pela primeira vez.', goalType: 'cooked', amount: 1, reward: { gold: 50 } },
  { id: 'ach-serviu', title: 'Primeiro cliente servido', text: 'Servir pela primeira vez.', goalType: 'servedClients', amount: 1, reward: { gold: 50 } },
  { id: 'ach-visitas', title: 'Pé na rua', text: 'Visite 5 cafés de vizinhos.', goalType: 'visits', amount: 5, reward: { gold: 200 } },
  { id: 'ach-limpeza', title: 'Brilho no café', text: 'Limpe 10 cafés de vizinhos.', goalType: 'cleanedNeighbor', amount: 10, reward: { gold: 500 } },
];

/* ---------- Série de missões (Papa dos Pudins → Crítico → Luigi) ----------
 * Estágio 0 é a captura real (`_referencia/api/missions.json`); o estágio 1 é a
 * missão "Mais Fogões, Mais Comidas" capturada em tela; a estrutura e os prêmios
 * das demais partes seguem o guia do jogo original (Papa 3 partes, Crítico
 * 3+3+2, Luigi Introdução/Rápidos/Gourmet/Premium/Temperos), com metas dos
 * sistemas que o café já conta (servir/cozinhar por receita, comprar por tipo,
 * temperar, limpar, nível...). */
const _mPrize = (gold, xp, item) => {
  const p = [];
  if (gold) p.push({ kind: 'gold', quantity: gold, saleGold: 0, name: 'caféOuros', provisional: false });
  if (xp) p.push({ kind: 'xp', quantity: xp, saleGold: 0, name: 'Experiência', provisional: false });
  if (item) p.push({ kind: 'item', quantity: 1, saleGold: 0, name: item.name, classname: item.classname, target: item.classname, provisional: false });
  return p;
};
const _mGoal = (key, event, target, text, total, extra = {}) => ({
  key, event, target: target || '', text, total, count: 0,
  completeOnStart: !!extra.completeOnStart, skipCost: extra.skipCost || 0,
});
const MISSION_STAGES = [
  {
    id: 'estreando-panelas', character: 'papa', minimumLevel: 0, title: 'Estreando as Panelas',
    description: 'No começo, serviço rápido é fundamental! Prepare comidas simples e conquiste seus primeiros clientes!',
    hint: 'Clique em um fogão para abrir o Livro de Receitas e escolher Nachos de Queijo ou X-Tudo.',
    source: 'https://cmaniaorkut.wordpress.com/missao-inicial/ (capturas de junho de 2011, artes-referencia/missoes-papa-critico-wordpress/)',
    goals: [
      _mGoal('nachos', 'serve', 'nachos', 'Sirva 3 Nachos de Queijo', 3),
      _mGoal('x_tudo', 'serve', 'x_tudo', 'Sirva 3 X-Tudos', 3),
    ],
    prizes: _mPrize(500, 50),
  },
  {
    id: 'mais-fogoes-mais-comidas', character: 'papa', minimumLevel: 1, title: 'Mais Fogões, Mais Comidas',
    description: 'Para aumentar a variedade do cardápio você precisa de mais fogões para cozinhar pratos diferentes!',
    goals: [
      _mGoal('fogao', 'purchase', 'stove', 'Compre 1 Fogão', 1, { completeOnStart: true }),
      _mGoal('mousse', 'serve', 'passion_fruit_mousse', 'Sirva 1 Mousse de Maracujá', 1),
      _mGoal('x_tudo', 'serve', 'x_tudo', 'Sirva 3 X-Tudos', 3),
    ],
    prizes: _mPrize(500, 50),
  },
  {
    id: 'papa-famoso-no-bairro', character: 'papa', minimumLevel: 3, title: 'Famoso no Bairro',
    description: 'O Papa dos Pudins está de olho: casa cheia e cozinha organizada!',
    goals: [
      _mGoal('clientes', 'serve', '', 'Atenda 10 clientes', 10),
      _mGoal('nachos_cook', 'cook', 'nachos', 'Prepare 2x Nachos de Queijo', 2),
      _mGoal('limpar', 'stove_clean', null, 'Limpe um fogão sujo', 1),
    ],
    prizes: _mPrize(1000, 75),
  },
  {
    id: 'critico-1', character: 'papa', minimumLevel: 5, title: 'O Crítico Chegou',
    description: 'O crítico da culinária apareceu no seu café. Impressione o paladar mais exigente da cidade!',
    goals: [
      _mGoal('clientes', 'serve', '', 'Atenda 15 clientes', 15),
      _mGoal('mousse', 'serve', 'passion_fruit_mousse', 'Sirva 2 Mousses de Maracujá', 2),
    ],
    prizes: _mPrize(500, 50),
  },
  {
    id: 'critico-2', character: 'papa', minimumLevel: 7, title: 'Paladar Apurado',
    description: 'Ele voltou. Desta vez quer o prato principal da casa.',
    goals: [
      _mGoal('churrasco', 'serve', 'churrasco', 'Sirva 1 Churrasco', 1),
      _mGoal('clientes', 'serve', '', 'Atenda 25 clientes', 25),
    ],
    prizes: _mPrize(500, 50),
  },
  {
    id: 'critico-3', character: 'papa', minimumLevel: 10, title: 'Nota Máxima',
    description: 'A crítica final do Papa: nota máxima ou nada!',
    goals: [
      _mGoal('churrasco', 'serve', 'churrasco', 'Sirva 3 Churrascos', 3),
      _mGoal('clientes', 'serve', '', 'Atenda 40 clientes', 40),
    ],
    prizes: _mPrize(1000, 75),
  },
  {
    id: 'critico2-1', character: 'papa', minimumLevel: 12, title: 'O Crítico Volta',
    description: 'Nem a fama o satisfez: o crítico quer provar mais!',
    goals: [
      _mGoal('quindim', 'serve', 'quindim', 'Sirva 2 Quindins', 2),
      _mGoal('clientes', 'serve', '', 'Atenda 30 clientes', 30),
    ],
    prizes: _mPrize(500, 50),
  },
  {
    id: 'critico2-2', character: 'papa', minimumLevel: 14, title: 'Crítico Exigente',
    description: 'Prato de festa, serviço impecável, sem desculpas.',
    goals: [
      _mGoal('empadao', 'serve', 'empadao_frango', 'Sirva 1 Empadão de Frango', 1),
      _mGoal('clientes', 'serve', '', 'Atenda 40 clientes', 40),
    ],
    prizes: _mPrize(500, 50),
  },
  {
    id: 'critico2-3', character: 'papa', minimumLevel: 16, title: 'Inesquecível',
    description: 'O jantar que vai entrar para a história do seu café.',
    goals: [
      _mGoal('feijoada', 'serve', 'feijoada', 'Sirva 2 Feijoadas', 2),
      _mGoal('clientes', 'serve', '', 'Atenda 50 clientes', 50),
    ],
    prizes: _mPrize(1000, 75),
  },
  {
    id: 'critico3-1', character: 'papa', minimumLevel: 18, title: 'Crítica Final I',
    description: 'O crítico retornou para suas últimas avaliações.',
    goals: [
      _mGoal('lasanha', 'serve', 'lasanha', 'Sirva 1 Lasanha', 1),
      _mGoal('clientes', 'serve', '', 'Atenda 60 clientes', 60),
    ],
    prizes: _mPrize(1000, 75),
  },
  {
    id: 'critico3-2', character: 'papa', minimumLevel: 20, title: 'Crítica Final II',
    description: 'A última prova dele — e a mais difícil.',
    goals: [
      _mGoal('pizza', 'serve', 'pizza', 'Sirva 1 Pizza', 1),
      _mGoal('clientes', 'serve', '', 'Atenda 75 clientes', 75),
    ],
    prizes: _mPrize(1500, 100),
  },
  {
    id: 'luigi-introducao', character: 'luigi', minimumLevel: 20, title: 'Luigi Pudino – Introdução',
    description: 'Luigi Pudino, o chef dos temperos, quer conhecer seu café.',
    goals: [
      _mGoal('clientes', 'serve', '', 'Atenda 30 clientes', 30),
      _mGoal('churrasco_cook', 'cook', 'churrasco', 'Prepare 1 Churrasco', 1),
    ],
    prizes: _mPrize(2500, 100),
  },
  {
    id: 'luigi-rapidos-1', character: 'luigi', minimumLevel: 20, title: 'Pratos Rápidos I',
    description: 'Velocidade na cozinha: pratos prontos em minutos.',
    goals: [
      _mGoal('picanha', 'serve', 'picanha_campanha', 'Sirva 2 Picanhas à Campanha', 2),
      _mGoal('nachos', 'serve', 'nachos', 'Sirva 3 Nachos de Queijo', 3),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-rapidos-2', character: 'luigi', minimumLevel: 22, title: 'Pratos Rápidos II',
    description: 'Rápido, saboroso e servido no ponto.',
    goals: [
      _mGoal('milho', 'serve', 'milho_cozido', 'Sirva 2 Milhos Cozidos', 2),
      _mGoal('salada_caesar', 'serve', 'salada_caesar', 'Sirva 2 Saladas Caesar', 2),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-rapidos-3', character: 'luigi', minimumLevel: 24, title: 'Pratos Rápidos III',
    description: 'O cronômetro não espera: mais pratos rápidos!',
    goals: [
      _mGoal('batatas', 'serve', 'batatas_fritas', 'Sirva 2 Batatas Fritas', 2),
      _mGoal('paella', 'serve', 'paella_poderosa', 'Sirva 1 Paella Poderosa', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-rapidos-4', character: 'luigi', minimumLevel: 26, title: 'Pratos Rápidos IV',
    description: 'Formatura do curso de pratos rápidos — com louvor!',
    goals: [
      _mGoal('chili', 'serve', 'chili_texas', 'Sirva 2 Chilis Picantes do Texas', 2),
      _mGoal('clientes', 'serve', '', 'Atenda 40 clientes', 40),
    ],
    prizes: _mPrize(0, 400, { name: 'Mesa Tiki', classname: 'luigi_tiki_table' }),
  },
  {
    id: 'luigi-gourmet-1', character: 'luigi', minimumLevel: 35, title: 'Gourmet I',
    description: 'Bem-vindo ao curso Gourmet: sabor refinado, serviço preciso.',
    goals: [
      _mGoal('tapioca', 'serve', 'tapioca', 'Sirva 2 Tapiocas', 2),
      _mGoal('tapioca_cook', 'cook', 'tapioca', 'Prepare 1 Tapioca', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-gourmet-2', character: 'luigi', minimumLevel: 40, title: 'Gourmet II',
    description: 'A cozinha oriental japonesa entra no cardápio.',
    goals: [
      _mGoal('miso', 'serve', 'sopa_miso', 'Sirva 2 Sopas Miso', 2),
      _mGoal('teriyaki', 'serve', 'frango_teriyaki', 'Sirva 1 Frango Teriyaki', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-gourmet-3', character: 'luigi', minimumLevel: 45, title: 'Gourmet III',
    description: 'Sabores do Mediterrâneo e do mundo inteiro.',
    goals: [
      _mGoal('gazpacho', 'serve', 'gazpacho', 'Sirva 2 Gazpachos', 2),
      _mGoal('fideua', 'serve', 'fideua_mariscos', 'Sirva 1 Fideuá de Mariscos', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-gourmet-4', character: 'luigi', minimumLevel: 50, title: 'Gourmet IV',
    description: 'Formatura Gourmet: o prato do chef, servido com classe.',
    goals: [
      _mGoal('a_la_minuta', 'serve', 'super_a_la_minuta', 'Sirva 1 Super À La Minuta', 1),
      _mGoal('clientes', 'serve', '', 'Atenda 50 clientes', 50),
    ],
    prizes: _mPrize(0, 400, { name: 'Balcão Mármore', classname: 'luigi_marble_counter' }),
  },
  {
    id: 'luigi-premium-1', character: 'luigi', minimumLevel: 50, title: 'Premium I',
    description: 'Curso Premium: ingredientes nobres e técnica de chef.',
    goals: [
      _mGoal('batata_recheada', 'serve', 'batata_recheada', 'Sirva 2 Batatas Recheadas', 2),
      _mGoal('churros', 'serve', 'churros', 'Sirva 1 Churros', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-premium-2', character: 'luigi', minimumLevel: 55, title: 'Premium II',
    description: 'Deluxe na mesa: o clássico francês em destaque.',
    goals: [
      _mGoal('muffins', 'serve', 'muffins_coloridos', 'Sirva 2 Muffins Coloridos', 2),
      _mGoal('pato', 'serve', 'pato_laranja', 'Sirva 1 Pato ao Molho de Laranja', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-premium-3', character: 'luigi', minimumLevel: 60, title: 'Premium III',
    description: 'Especialidades da casa do Luigi, direto do forno.',
    goals: [
      _mGoal('frango_papa', 'serve', 'frango_especial_papa', 'Sirva 1 Frango Especial do Papa', 1),
      _mGoal('brownie', 'serve', 'brownie_nozes', 'Sirva 1 Brownie com Nozes', 1),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-premium-4', character: 'luigi', minimumLevel: 65, title: 'Premium IV',
    description: 'Formatura Premium: haute cuisine no seu café.',
    goals: [
      _mGoal('foie', 'serve', 'foie_gras', 'Sirva 1 Foie Gras', 1),
      _mGoal('clientes', 'serve', '', 'Atenda 60 clientes', 60),
    ],
    prizes: _mPrize(0, 400, { name: 'Grande Fogão Francês', classname: 'luigi_french_stove' }),
  },
  {
    id: 'luigi-temperos-1', character: 'luigi', minimumLevel: 30, title: 'Chef dos Temperos I',
    description: 'O segredo do sabor: temperar com sal na medida.',
    goals: [
      _mGoal('sal', 'spice_use', 'salt', 'Tempere 1 prato com Sal', 1),
      _mGoal('temperos', 'spice_use', null, 'Tempere 2 pratos', 2),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-temperos-2', character: 'luigi', minimumLevel: 35, title: 'Chef dos Temperos II',
    description: 'Pimenta na medida certa muda tudo.',
    goals: [
      _mGoal('pimenta', 'spice_use', 'pepper', 'Tempere 2 pratos com Pimenta', 2),
      _mGoal('temperos', 'spice_use', null, 'Tempere 4 pratos', 4),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-temperos-3', character: 'luigi', minimumLevel: 40, title: 'Chef dos Temperos III',
    description: 'Tomilho: o toque do chef italiano.',
    goals: [
      _mGoal('tomilho', 'spice_use', 'thyme', 'Tempere 2 pratos com Tomilho', 2),
      _mGoal('temperos', 'spice_use', null, 'Tempere 6 pratos', 6),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-temperos-4', character: 'luigi', minimumLevel: 45, title: 'Chef dos Temperos IV',
    description: 'Condimento instantâneo: o truque final.',
    goals: [
      _mGoal('instant', 'spice_use', 'instant', 'Tempere 1 prato com Condimento Instantâneo', 1),
      _mGoal('temperos', 'spice_use', null, 'Tempere 8 pratos', 8),
    ],
    prizes: _mPrize(1000, 100),
  },
  {
    id: 'luigi-temperos-5', character: 'luigi', minimumLevel: 50, title: 'Chef dos Temperos V',
    description: 'Sálvia para salvar qualquer prato — formatura com a Super Prateleira!',
    goals: [
      _mGoal('salvia', 'spice_use', 'sage', 'Tempere 1 prato com Sálvia', 1),
      _mGoal('temperos', 'spice_use', null, 'Tempere 10 pratos', 10),
    ],
    prizes: _mPrize(0, 400, { name: 'Super Prateleira', classname: 'luigi_spice_shelf' }),
  },
];

function ownedKindCount(s, kind) {
  return (s.room.items || []).filter(u => unitKindOf(u) === kind).length;
}

/** Contagem atual de uma meta da série (estado + contadores + skip pago). */
function missionGoalCount(user, goal, stageIdx, cfg) {
  const s = user.state;
  const st = s.stats || {};
  let v = 0;
  switch (goal.event) {
    case 'serve': v = goal.target ? ((st.servedByRecipe || {})[goal.target] || 0) : (st.servedClients || 0); break;
    case 'serve_batch': v = goal.target ? ((st.batchesByRecipe || {})[goal.target] || 0) : (st.cooked || 0); break;
    case 'serveClients': v = st.servedClients || 0; break;
    case 'portions': v = st.servedPortions || 0; break;
    case 'cook': v = goal.target ? ((st.cookedByRecipe || {})[goal.target] || 0) : (st.cooked || 0); break;
    case 'purchase':
    case 'buy':
      v = (st.boughtByKind || {})[goal.target] || 0;
      if (goal.completeOnStart && ownedKindCount(s, goal.target) >= goal.total) v = Math.max(v, goal.total);
      break;
    case 'own': v = ownedKindCount(s, goal.target); break;
    case 'level': v = levelFromXp(s.xp, cfg).level; break;
    case 'cleanNeighbor': v = st.cleanedNeighbor || 0; break;
    case 'stove_clean': v = st.cleanedOwn || 0; break;
    case 'spice_use':
    case 'spice': v = goal.target ? ((st.spicesById || {})[goal.target] || 0) : (st.spicesUsed || 0); break;
    case 'visits': v = st.visits || 0; break;
    default: v = st[goal.event] || 0;
  }
  const stored = s.missions || {};
  v = Math.max(v, stored[`${stageIdx}:${goal.key}`] || 0, stored[goal.key] || 0);
  return Math.min(v, goal.total);
}

// ---------- Curva de XP / limites (configuráveis pelo admin, como no original) ----------
function xpNeeded(level, cfg) {
  const mult = cfg && cfg.xpCurve && cfg.xpCurve.afterLevel && level > cfg.xpCurve.afterLevel ? cfg.xpCurve.multiplier : 1;
  // Nível 1 -> 2 pede 7 XP (captura real `experience.maximum: 7`) e cresce
  // ~nível^1.25. A curva anterior (^1.8) pedia ~5.400 XP no nível 40: com os
  // ganhos por prato/porção do jogo o nível nunca subia na prática.
  return Math.max(7, Math.round(7 * Math.pow(Math.max(1, level), 1.25) * mult));
}
function levelFromXp(xp, cfg) {
  let level = 1, remaining = xp || 0;
  while (remaining >= xpNeeded(level, cfg)) { remaining -= xpNeeded(level, cfg); level++; if (level > 200) break; }
  return { level, intoLevel: remaining, nextLevel: xpNeeded(level, cfg) };
}
const LIMIT_TABLES = {
  stoves: [[1, 1], [2, 2], [4, 3], [7, 4], [10, 4], [13, 5], [17, 6], [21, 6], [25, 7], [30, 8], [35, 9], [40, 10], [50, 10]],
  counters: [[1, 1], [3, 2], [6, 3], [10, 4], [15, 5], [20, 6], [28, 7], [35, 8], [45, 9]],
  coffeeMachines: [[3, 0], [4, 1], [25, 2]],
  juiceMachines: [[3, 0], [4, 1], [25, 2]],
  // Vagas de garçom: níveis de desbloqueio capturados (`unlockLevels` do waiters.json).
  waiters: [[1, 1], [7, 2], [15, 3], [23, 4], [37, 5], [46, 6], [50, 7], [59, 8]],
};
function limitAt(table, level) {
  let v = table[0][1];
  for (const [lvl, lim] of table) if (level >= lvl) v = lim;
  return v;
}
function limitsForLevel(level, cfg) {
  const saved = (cfg && cfg.limits) || null;
  const pick = k => {
    if (saved && Array.isArray(saved[k]) && saved[k].length) {
      let v = saved[k][0].limit ?? saved[k][0][1] ?? 0;
      for (const row of saved[k]) { const l = row.level ?? row[0]; const lim = row.limit ?? row[1]; if (level >= l) v = lim; }
      return v;
    }
    return limitAt(LIMIT_TABLES[k], level);
  };
  return {
    stoves: pick('stoves'), counters: pick('counters'),
    coffeeMachines: pick('coffeeMachines'), juiceMachines: pick('juiceMachines'),
    waiterSlots: pick('waiters'),
    energyMax: 30 + level * 2,
    platformSlots: 4,
  };
}

// ---------- Estado inicial ----------
/** Garante o café pronto para receber clientes: porta instalada na parede de
 * cima (mesma fileira das paredes) e café aberto. Idempotente. */
function ensureCafeReady(state) {
  if (!state || typeof state !== 'object') return false;
  let changed = false;
  if (state.cafeOpen !== true) { state.cafeOpen = true; changed = true; }
  const room = state.room || (state.room = { revision: 1, expansions: 0, patio: false, items: [] });
  const items = Array.isArray(room.items) ? room.items : (room.items = []);
  const hasDoor = items.some(u => u && u.placed && (
    u.kind === 'door' || (u.itemId && (itemById.get(resolveItemId(u.itemId)) || {}).kind === 'door')
  ));
  if (!hasDoor) {
    const door = addUnit(state, 3010000, 3, 0, true);
    door.rot = 1;
    door.rotation = 1;
    changed = true;
  }
  if (ensureStarterSeats(state)) changed = true;
  return changed;
}

/** Mesa + duas cadeiras para o café receber clientes desde o primeiro minuto.
 * Só age quando não existe nenhuma cadeira na sala (não mexe em café montado). */
function ensureStarterSeats(state) {
  const items = state.room && Array.isArray(state.room.items) ? state.room.items : null;
  if (!items) return false;
  const kindOfUnit = u => (u.kind || (itemById.get(resolveItemId(u.itemId)) || {}).kind);
  if (items.some(u => u && u.placed && kindOfUnit(u) === 'chair')) return false;
  const { tilesX, tilesY } = EXPANSION.currentTiles(state);
  const used = new Set();
  for (const u of items) {
    if (!u || !u.placed) continue;
    const def = itemById.get(resolveItemId(u.itemId)) || {};
    // Piso e papel de parede ocupam o tile, mas não bloqueiam móveis.
    if (def.type === 0 || def.type === 1 || kindOfUnit(u) === 'wall') continue;
    const fp = unitFootprint(u);
    for (let dx = 0; dx < fp.sizeX; dx++) {
      for (let dy = 0; dy < fp.sizeY; dy++) used.add(`${u.x + dx},${u.y + dy}`);
    }
  }
  const free = (x, y) => x >= 1 && y >= 1 && x < tilesX && y < tilesY && !used.has(`${x},${y}`);
  let changed = false;
  const put = (itemId, x, y) => {
    if (!free(x, y)) return false;
    addUnit(state, itemId, x, y, true);
    used.add(`${x},${y}`);
    changed = true;
    return true;
  };
  const tableSpot = [[3, 4], [4, 4], [3, 5], [2, 4], [5, 4], [4, 5]].find(([x, y]) => free(x, y));
  let tx, ty;
  const existingTable = items.find(u => u && u.placed && kindOfUnit(u) === 'table');
  if (existingTable) {
    tx = existingTable.x; ty = existingTable.y;
  } else {
    if (!tableSpot) return false;
    tx = tableSpot[0]; ty = tableSpot[1];
    put(3030010, tx, ty);
  }
  const chairSpots = [[tx - 1, ty], [tx + 1, ty], [tx, ty - 1], [tx, ty + 1], [tx - 1, ty + 1], [tx + 1, ty + 1]];
  let chairs = 0;
  for (const [x, y] of chairSpots) {
    if (chairs >= 2) break;
    if (put(3040001, x, y)) chairs++;
  }
  return changed;
}

function newPlayerState(name) {
  const s = {
    gold: 500, cash: 100, xp: 0, energy: 30, supplies: 10, popularity: 0,
    cafeOpen: true, energyUpdatedAt: now(),
    room: { revision: 1, expansions: 0, patio: false, items: [] },
    stoves: {}, counters: {}, machines: {},
    spices: { rapido: 0, lucro: 0, xp: 0 },
    neighbors: [], pendingIn: [], pendingOut: [],
    employees: [], waiterSlots: 1,
    stats: { cooked: 0, servedPortions: 0, servedClients: 0, coffeesServed: 0, juicesServed: 0, cleanedOwn: 0, cleanedNeighbor: 0, visits: 0, spicesGiven: 0, cleaningsReceived: 0 },
    daily: { date: fortalezaDate(), cleanedNeighbors: {}, claimedReward: false },
    missions: {}, achievementsClaimed: [], levelUpsPending: [],
    gifts: [], trains: {},
    appearance: { skin: 16772329, hair: 'default', outfit: 'default', hat: null, glasses: null, effects: [] },
    dirt: [], lastSeenAt: now(), guests: [],
    _requests: {}, _jobIds: [],
  };
  // Café inicial: 1 fogão + 1 balcão já colocados
  addUnit(s, 3070000, 3, 2, true);
  addUnit(s, 3020069, 5, 2, true);
  // Porta já instalada: o cliente mostra a placa de aberto/fechado nela e os
  // clientes entram por aqui (mesmo tile do fallback do servidor).
  ensureCafeReady(s);
  return s;
}
function addUnit(state, itemId, x, y, placed) {
  const id = resolveItemId(itemId);
  const def = itemById.get(id);
  const unit = { unitId: uid('u_'), itemId: id, kind: def ? def.kind : 'decor', placed: !!placed, x: x ?? null, y: y ?? null, rot: 0, boughtAt: now() };
  state.room.items.push(unit);
  if (unit.kind === 'stove') state.stoves[unit.unitId] = { unitId: unit.unitId, cooking: null, dirty: false };
  if (unit.kind === 'counter') state.counters[unit.unitId] = { unitId: unit.unitId, foodId: null, portionsLeft: 0, profitGold: 0, xpBuff: 1, recipeId: null };
  if (unit.kind === 'coffee_machine' || unit.kind === 'juice_machine') {
    state.machines[unit.unitId] = { unitId: unit.unitId, kind: unit.kind, selectedFlavor: null, accumulated: 0, served: 0, lastTickAt: now(), stars: 1 };
  }
  return unit;
}
function removeUnit(state, unitId) {
  state.room.items = state.room.items.filter(u => u.unitId !== unitId);
  delete state.stoves[unitId]; delete state.counters[unitId]; delete state.machines[unitId];
}

// ---------- Tick (energia, máquinas, sujeira) ----------
/** Depois de uma expansão o piso e as paredes têm que crescer junto com a sala.
 * O servidor real mantém 1 unidade de piso por tile interno e, na borda, uma
 * "Estrutura da Parede" (rot 1 em cima, rot 0 na lateral) + o papel de parede.
 * Aqui só completamos o que falta — pintura do jogador fica como está. */
const WALL_STRUCT = 3090000;
const WALL_CORNER = 3090001;
const WALLPAPER = 3060016;
const FLOOR_DEFAULT = 3050000;

function ensureRoomLayout(state) {
  const room = state.room;
  if (!room || !Array.isArray(room.items)) return false;
  const { tilesX, tilesY } = EXPANSION.currentTiles(state);
  const stamp = `${tilesX}x${tilesY}`;

  // A porta ocupa o vão da parede. Se houver parede no mesmo tile, ela cobre a
  // porta (o cliente desenha as duas no mesmo lugar e o resultado depende da
  // ordem dos itens). Tira a parede do vão — a porta faz o papel dela.
  const doorKeys = new Set();
  for (const u of room.items) {
    if (!u || !u.placed) continue;
    const def = itemById.get(resolveItemId(u.itemId)) || {};
    if (u.kind === 'door' || def.kind === 'door') doorKeys.add(`${u.x},${u.y}`);
  }
  let changed = false;
  if (doorKeys.size) {
    const before = room.items.length;
    room.items = room.items.filter(u => {
      if (!u || !u.placed) return true;
      const def = itemById.get(resolveItemId(u.itemId)) || {};
      const isWall = def.classname === 'room_wall' || def.classname === 'room_wall_corner';
      return !(isWall && doorKeys.has(`${u.x},${u.y}`));
    });
    if (room.items.length !== before) changed = true;
  }

  if (room._layoutStamp === stamp) {
    if (changed) room.revision = (room.revision || 0) + 1;
    return changed;
  }

  const wallTiles = new Set();
  const paperTiles = new Set();
  const floorTiles = new Set();
  for (const u of room.items) {
    if (!u || !u.placed) continue;
    const def = itemById.get(u.itemId);
    if (!def) continue;
    if (def.classname === 'room_wall' || def.classname === 'room_wall_corner') wallTiles.add(`${u.x},${u.y}`);
    else if (def.type === 1) paperTiles.add(`${u.x},${u.y}`);
    else if (def.type === 0) floorTiles.add(`${u.x},${u.y}`);
  }

  const add = (itemId, x, y, rot, kind) => {
    room.items.push({
      unitId: uid('u_'), itemId, placed: true, x, y, rot,
      rotation: rot, boughtAt: now(), kind, sizeX: 1, sizeY: 1,
    });
    changed = true;
  };

  // canto + parede de cima (rot 1) + lateral (rot 0)
  if (!wallTiles.has('0,0')) { add(WALL_CORNER, 0, 0, 0, 'wall'); wallTiles.add('0,0'); }
  for (let x = 1; x < tilesX; x++) {
    const key = `${x},0`;
    if (!wallTiles.has(key) && !doorKeys.has(key)) { add(WALL_STRUCT, x, 0, 1, 'wall'); wallTiles.add(key); }
    if (!paperTiles.has(key)) { add(WALLPAPER, x, 0, 1, 'wall'); paperTiles.add(key); }
  }
  for (let y = 1; y < tilesY; y++) {
    const key = `0,${y}`;
    if (!wallTiles.has(key) && !doorKeys.has(key)) { add(WALL_STRUCT, 0, y, 0, 'wall'); wallTiles.add(key); }
    if (!paperTiles.has(key)) { add(WALLPAPER, 0, y, 0, 'wall'); paperTiles.add(key); }
  }

  // piso em todo tile interno (o real tem 1 por tile)
  const floorId = (room.items.find(u => {
    const d = itemById.get(u.itemId);
    return d && d.type === 0;
  }) || {}).itemId || FLOOR_DEFAULT;
  for (let x = 1; x < tilesX; x++) {
    for (let y = 1; y < tilesY; y++) {
      const key = `${x},${y}`;
      if (floorTiles.has(key)) continue;
      add(floorId, x, y, 0, 'decor');
      floorTiles.add(key);
    }
  }

  if (changed) room.revision = (room.revision || 0) + 1;
  room._layoutStamp = stamp;
  return changed;
}

function tick(state, cfg) {
  ensureRoomLayout(state);
  const t = now();
  const lvl = levelFromXp(state.xp, cfg).level;
  const lim = limitsForLevel(lvl, cfg);
  // Vagas de garçom seguem o nível (contas antigas ganham as vagas dos níveis
  // já alcançados sem precisar de um level-up novo para destravá-las).
  if (lim.waiterSlots && lim.waiterSlots > (state.waiterSlots || 0)) state.waiterSlots = lim.waiterSlots;
  const mins = (t - (state.energyUpdatedAt || t)) / 60000;
  if (mins >= 1) {
    state.energy = Math.min(lim.energyMax, (state.energy || 0) + Math.floor(mins));
    state.energyUpdatedAt = t - ((mins % 1) * 60000);
  }
  for (const m of Object.values(state.machines)) {
    const unit = state.room.items.find(u => u.unitId === m.unitId);
    const def = unit && itemById.get(unit.itemId);
    if (!unit || !unit.placed || !state.cafeOpen || !m.selectedFlavor) { m.lastTickAt = t; continue; }
    const cap = def && def.capacity ? def.capacity : 100;
    const rateSec = m.kind === 'coffee_machine' ? 45 : 30;
    const gained = Math.floor((t - m.lastTickAt) / 1000 / rateSec);
    if (gained > 0) {
      m.accumulated = Math.min(cap, m.accumulated + gained);
      m.lastTickAt = t;
    }
  }
  // Pratos estragados: limpa fogões vencidos (sujam o fogão)
  for (const st of Object.values(state.stoves)) {
    if (st.cooking && t > st.cooking.spoilAt) { st.cooking = null; st.dirty = true; }
  }
  if (state.daily.date !== fortalezaDate(t)) {
    state.daily = { date: fortalezaDate(t), cleanedNeighbors: {}, claimedReward: false };
  }
  return state;
}

/** Recompensas exibidas no modal de "Novo nível" (formato do cliente). */
function levelUpReward(state, level, cfg) {
  const limits = limitsForLevel(level, cfg);
  const prev = limitsForLevel(Math.max(1, level - 1), cfg);
  const recipes = RECIPES.filter(r => (r.level || 1) === level).map(r => ({ name: r.name, id: r.id }));
  const slotGain = Math.max(0, (limits.waiterSlots || 0) - (prev.waiterSlots || 0));
  return {
    level,
    title: '',
    gold: 100 * level,
    waiters: slotGain,
    waiterSlots: limits.waiterSlots || state.waiterSlots || 1,
    recipes,
  };
}

function grantXp(state, amount, cfg) {
  const before = levelFromXp(state.xp, cfg).level;
  state.xp += Math.round(amount);
  const after = levelFromXp(state.xp, cfg).level;
  state.levelUpsPending = state.levelUpsPending || [];
  for (let l = before + 1; l <= after; l++) {
    const reward = levelUpReward(state, l, cfg);
    state.gold = (state.gold || 0) + reward.gold;
    // A vaga nova é do jogador a partir do nível: grava o total de slots.
    state.waiterSlots = Math.max(state.waiterSlots || 1, reward.waiterSlots || 1);
    state.levelUpsPending.push(reward);
  }
  return after > before;
}
function spendEnergy(state, n) {
  if ((state.energy || 0) < n) return false;
  state.energy -= n; return true;
}
function spend(state, { gold = 0, cash = 0, supplies = 0, energy = 0 }) {
  if (state.gold < gold || state.cash < cash || (state.supplies || 0) < supplies || state.energy < energy) return false;
  if (process.env.DEV_PROBE && gold) {
    const where = (new Error().stack || '').split('\n')[2] || '';
    console.log('[gold]', -gold, where.trim().slice(0, 140));
  }
  state.gold -= gold; state.cash -= cash; state.supplies -= supplies; state.energy -= energy;
  return true;
}
function priceText(def, currency) { return currency === 'cash' ? def.priceCash : def.priceGold; }
function countKind(state, kind) { return state.room.items.filter(u => u.kind === kind).length; }

// ---------- Ações de cozinha ----------
/** Janela "preparando" (o `oV` do cliente): 2 s colocando o prato no fogão. */
const PREP_MS = 2000;

function err(status, message) { const e = new Error(message); e.status = status; e.exposed = true; return e; }

function startCooking(user, stoveUnitId, recipeId, cfg, tuning = {}) {
  const s = user.state; tick(s, cfg);
  const base = recipeById.get(recipeId);
  if (!base) throw err(404, 'Receita não encontrada.');
  const recipe = { ...base, ...(tuning[recipeId] || {}) };
  const st = s.stoves[stoveUnitId];
  if (!st) throw err(404, 'Fogão não encontrado.');
  if (st.cooking) throw err(409, 'Fogão ocupado.');
  if (st.dirty) throw err(409, 'Fogão sujo. Limpe o fogão antes.');
  const lvl = levelFromXp(s.xp, cfg).level;
  if (recipe.level > lvl) throw err(409, `Disponível no nível ${recipe.level}`);
  if (recipe.seal === 'vip' && !user.founder && user.role === 'player') { /* selo vip: liberado por apoio/season no original */ }
  const cost = recipe.category === 'academy'
    ? { supplies: recipe.supplies || 0, energy: recipe.energy || 0 }
    : { gold: recipe.costGold || 0 };
  if (!spend(s, cost)) {
    if (recipe.category === 'academy') throw err(409, cost.supplies && s.supplies < cost.supplies ? 'Suprimentos insuficientes' : 'Energia insuficiente');
    throw err(409, 'caféOuros insuficientes');
  }
  const unit = s.room.items.find(u => u.unitId === stoveUnitId);
  const def = unit && itemById.get(unit.itemId);
  const speedMul = (def && def.speedMul) || 1;
  const durationMs = Math.round((recipe.durationSeconds || 180) * 1000 * speedMul);
  const t = now();
  // Janela de preparo (o `oV` = 2000 ms do cliente): o chef coloca o prato no
  // fogão nesses 2 s (barra "Cozinhar" + clip COOKING) e só então o prato
  // começa a cozinhar de verdade em `startedAt`.
  const prepMs = PREP_MS;
  st.cooking = {
    recipeId, preparingAt: t, startedAt: t + prepMs, readyAt: t + prepMs + durationMs,
    spoilAt: t + prepMs + durationMs + ((recipe.validitySeconds || 7200) * 1000),
    buffs: { profitMul: 1, xpMul: 1 }, spice: null,
  };
  s.stats.cooked++;
  s.stats.cookedByRecipe = s.stats.cookedByRecipe || {};
  s.stats.cookedByRecipe[recipeId] = (s.stats.cookedByRecipe[recipeId] || 0) + 1;
  try { require('./season.cjs').onCook(s, recipeId); } catch (e) { console.error('[season]', e.message); }
  return s;
}
/** Balcão que aceita um prato: primeiro o que já guarda a mesma receita (o prato
 * junta na mesma pilha, as porções somam), senão um balcão livre. */
function findCounterFor(s, recipeId) {
  const placed = (s.room.items || []).filter(u => u.kind === 'counter' && u.placed);
  let unit = placed.find(u => { const c = s.counters[u.unitId]; return c && c.foodId === recipeId; });
  if (!unit) unit = placed.find(u => { const c = s.counters[u.unitId]; return c && !c.foodId; });
  return unit ? { unit, counter: s.counters[unit.unitId] } : null;
}

const NO_COUNTER_MSG = 'Não há balcão livre para este prato! Cada balcão guarda um tipo de prato por vez: espere os clientes comerem ou coloque mais um balcão no seu café.';

/** Validação do `serve_prepare` (WS): o cliente só mostra a barra "Servindo"
 * depois que o servidor confirma fogão pronto + balcão livre. */
function prepareServe(user, stoveUnitId, cfg) {
  const s = user.state; tick(s, cfg);
  const st = s.stoves[stoveUnitId];
  if (!st || !st.cooking) throw err(409, 'Não há prato neste fogão.');
  if (now() < st.cooking.readyAt) throw err(409, 'O prato ainda não está pronto.');
  const recipe = recipeById.get(st.cooking.recipeId);
  if (!recipe) throw err(409, 'Esta receita não existe mais.');
  const found = findCounterFor(s, recipe.id);
  if (!found) throw err(409, NO_COUNTER_MSG);
  const stoveUnit = (s.room.items || []).find(u => u.unitId === stoveUnitId);
  return {
    recipeId: recipe.id,
    stoveTile: stoveUnit ? { tx: stoveUnit.x, ty: stoveUnit.y } : null,
    counterTile: { tx: found.unit.x, ty: found.unit.y },
  };
}

/** Põe o prato pendente no balcão (fim da caminhada do chef com o prato na mão). */
function placePendingServe(user, pending) {
  const s = user && user.state;
  if (!s || !pending) return false;
  let c = s.counters[pending.counterId];
  if (!c || (c.foodId && c.foodId !== pending.recipeId)) {
    const alt = findCounterFor(s, pending.recipeId);
    if (!alt) return false;
    c = alt.counter;
  }
  const stacking = c.foodId === pending.recipeId && (c.portionsLeft || 0) > 0;
  c.foodId = pending.recipeId; c.recipeId = pending.recipeId;
  // Mesma receita já no balcão: a porção nova soma na pilha (não sobrescreve).
  c.portionsLeft = stacking ? c.portionsLeft + pending.portionsLeft : pending.portionsLeft;
  c.profitGold = pending.profitGold || 0;
  c.xpBuff = pending.xpBuff || 1;
  return true;
}

function serveStove(user, stoveUnitId, cfg, opts = {}) {
  const s = user.state; tick(s, cfg);
  const st = s.stoves[stoveUnitId];
  if (!st || !st.cooking) throw err(409, 'Não há prato neste fogão.');
  const t = now();
  if (t < st.cooking.readyAt) throw err(409, 'O prato ainda não está pronto.');
  const recipe = recipeById.get(st.cooking.recipeId);
  if (!recipe) throw err(409, 'Esta receita não existe mais.');
  const found = findCounterFor(s, recipe.id);
  if (!found) throw err(409, NO_COUNTER_MSG);
  const ctr = found.counter;
  const portionMul = (st.cooking.buffs && st.cooking.buffs.portionMul) || 1;
  const portionsLeft = Math.max(1, Math.round(recipe.portions * portionMul));
  const profitGold = Math.round((recipe.profitGold || 0) * (st.cooking.buffs.profitMul || 1));
  const xpBuff = st.cooking.buffs.xpMul || 1;
  st.cooking = null; st.dirty = true;
  s.stats.batchesByRecipe = s.stats.batchesByRecipe || {};
  s.stats.batchesByRecipe[recipe.id] = (s.stats.batchesByRecipe[recipe.id] || 0) + 1;
  const xp = Math.round((recipe.xp || 0) * xpBuff);
  grantXp(s, xp, cfg);
  s.stats.servedPortions += portionsLeft;
  try { require('./season.cjs').onServe(s, recipe.id, portionsLeft); } catch (e) { console.error('[season]', e.message); }
  // Com o chef na sala (WS), o prato NÃO teleporta para o balcão: o fogão
  // esvazia agora e o balcão só recebe quando ele chega lá com o prato na mão
  // (ws.cjs `startChefCarry` -> `placePendingServe`). Sem sala, coloca na hora.
  if (opts.defer) {
    return {
      state: s,
      pending: {
        recipeId: recipe.id, counterId: found.unit.unitId,
        portionsLeft, profitGold, xpBuff,
        stoveId: stoveUnitId, startedAt: t,
      },
    };
  }
  const stacking = ctr.foodId === recipe.id && (ctr.portionsLeft || 0) > 0;
  ctr.foodId = recipe.id; ctr.recipeId = recipe.id;
  ctr.portionsLeft = stacking ? ctr.portionsLeft + portionsLeft : portionsLeft;
  ctr.profitGold = profitGold;
  ctr.xpBuff = xpBuff;
  return s;
}
function cancelCooking(user, stoveUnitId, cfg) {
  const s = user.state; const st = s.stoves[stoveUnitId];
  if (!st || !st.cooking) throw err(409, 'Não há prato neste fogão.');
  st.cooking = null; st.dirty = true; return s;
}
function cleanStove(user, stoveUnitId, cfg) {
  const s = user.state; const st = s.stoves[stoveUnitId];
  if (!st) throw err(404, 'Fogão não encontrado.');
  if (!st.dirty && !st.cooking) throw err(409, 'O fogão já está limpo.');
  st.dirty = false; s.stats.cleanedOwn = (s.stats.cleanedOwn || 0) + 1; return s;
}
/** Validação do `clean` (HTTP): mesma regra do `cleanStove`, sem mutar — quem
 * chama anima primeiro (`cleaning` no WS) e só limpa no fim da animação. */
function prepareClean(user, stoveUnitId, cfg) {
  const s = user.state; tick(s, cfg);
  const st = s.stoves[stoveUnitId];
  if (!st) throw err(404, 'Fogão não encontrado.');
  if (!st.dirty && !st.cooking) throw err(409, 'O fogão já está limpo.');
  const unit = (s.room.items || []).find(u => u.unitId === stoveUnitId);
  return { stoveTile: unit ? { tx: unit.x, ty: unit.y } : null };
}
function applySpice(user, stoveUnitId, spiceId, jobId, cfg) {
  const s = user.state;
  if (jobId) {
    if (s._jobIds.includes(jobId)) return s;
    s._jobIds.push(jobId);
  }
  const st = s.stoves[stoveUnitId];
  if (!st || !st.cooking) throw err(409, 'Não há prato neste fogão.');
  if (!s.spices[spiceId]) throw err(409, 'Você não tem este tempero.');
  if (st.cooking.spice === spiceId) throw err(409, 'Este fogão já recebeu este tempero.');
  const sp = SPICES.find(x => x.id === spiceId) || {};
  s.spices[spiceId]--;
  st.cooking.spice = spiceId;
  s.stats.spicesUsed = (s.stats.spicesUsed || 0) + 1;
  s.stats.spicesById = s.stats.spicesById || {};
  s.stats.spicesById[spiceId] = (s.stats.spicesById[spiceId] || 0) + 1;
  const t = now();
  st.cooking.buffs = st.cooking.buffs || {};
  if (sp.effect === 'portions') {
    st.cooking.buffs.portionMul = (st.cooking.buffs.portionMul || 1) * (1 + (sp.bonusPercent || 0) / 100);
  } else if (sp.effect === 'speed') {
    // Não encurta abaixo do fim da janela de preparo (startedAt).
    st.cooking.readyAt = Math.max(st.cooking.startedAt || t, st.cooking.readyAt - (sp.shortcutSeconds || 0) * 1000);
  } else if (sp.effect === 'instant') {
    st.cooking.preparingAt = t; st.cooking.startedAt = t; st.cooking.readyAt = t;
  } else if (sp.effect === 'recover') {
    st.cooking.spoiled = false;
  }
  return s;
}
function discardCounter(user, counterId, foodId, requestId, cfg) {
  const s = user.state; const c = s.counters[counterId];
  if (!c || !c.foodId) throw err(409, 'Não há prato neste balcão.');
  if (foodId && c.foodId !== foodId) throw err(409, 'O prato deste balcão é outro.');
  c.foodId = null; c.recipeId = null; c.portionsLeft = 0; return s;
}
function serveClient(user, counterId, cfg) {
  const s = user.state; tick(s, cfg);
  const c = s.counters[counterId];
  if (!c || !c.foodId || c.portionsLeft <= 0) throw err(409, 'Não há comida no balcão deste Café agora.');
  const recipe = recipeById.get(c.foodId);
  const energyCost = (recipe && recipe.category === 'academy') ? (recipe.energy || 1) : 0;
  if (energyCost && !spendEnergy(s, energyCost)) throw err(409, 'Energia insuficiente');
  const gold = c.profitGold || (recipe ? recipe.profitGold : 0);
  s.gold += gold;
  s.popularity += 1;
  s.stats.servedClients++;
  takePortion(c);
  return { gold, popularity: s.popularity };
}
function clickMachine(user, unitId, cfg) {
  const s = user.state; tick(s, cfg);
  const m = s.machines[unitId];
  if (!m) throw err(404, 'Máquina não encontrada.');
  if (!m.selectedFlavor) throw err(409, 'Escolha um sabor para a máquina voltar a servir.');
  const flavors = m.kind === 'coffee_machine' ? COFFEE_FLAVORS : JUICE_FLAVORS;
  const flavor = flavors.find(f => f.id === m.selectedFlavor);
  const n = m.accumulated;
  if (n <= 0) throw err(409, 'Nenhum cliente novo por aqui.');
  const energyCost = Math.ceil(n * ((flavor && flavor.energy) || 1));
  if (!spendEnergy(s, Math.min(energyCost, s.energy))) { /* parcial: atende quem a energia alcança */ }
  const served = Math.min(n, Math.max(0, s.energy + energyCost) >= energyCost ? n : Math.floor(s.energy / ((flavor && flavor.energy) || 1)) + n * 0);
  const count = n; // energia já descontada acima de forma simples no clone
  const goldPer = (flavor && flavor.goldPerClient) || itemById.get(m.kind === 'coffee_machine' ? 'coffee_machine' : 'juice_machine').goldPerClient;
  const gold = count * goldPer;
  s.gold += gold;
  const xpGain = Math.round(count * Math.max(1, goldPer / 2));
  grantXp(s, xpGain, cfg);
  if (m.kind === 'coffee_machine') s.stats.coffeesServed += count; else s.stats.juicesServed += count;
  m.served += count; m.accumulated = 0;
  return { served: count, gold, xp: xpGain };
}

// ---------- Sala / loja ----------
function buyItem(user, itemId, currency, requestId, cfg) {
  const s = user.state; tick(s, cfg);
  if (requestId && s._requests[requestId]) return s._requests[requestId];
  const def = itemById.get(itemId);
  if (!def) throw err(404, 'Item não encontrado na loja.');
  const lvl = levelFromXp(s.xp, cfg).level;
  const lim = limitsForLevel(lvl, cfg);
  const kindCount = countKind(s, def.kind);
  const kindLim = def.kind === 'stove' ? lim.stoves : def.kind === 'counter' ? lim.counters : def.kind === 'coffee_machine' ? lim.coffeeMachines : def.kind === 'juice_machine' ? lim.juiceMachines : Infinity;
  if (kindCount >= kindLim) throw err(409, `Limite de ${def.name} para o nível ${lvl} atingido.`);
  const isCash = currency === 'cash' || currency === 'granas';
  const price = isCash ? def.priceCash : def.priceGold;
  if (price > 0 && !spend(s, isCash ? { cash: price } : { gold: price })) throw err(409, isCash ? 'caféGranas insuficientes' : 'caféOuros insuficientes');
  const unit = addUnit(s, itemId, null, null, false);
  s.stats.boughtByKind = s.stats.boughtByKind || {};
  s.stats.boughtByKind[def.kind] = (s.stats.boughtByKind[def.kind] || 0) + 1;
  const res = { unit };
  if (requestId) s._requests[requestId] = res;
  return res;
}
function kindOfUnit(u) { return u.kind || (itemById.get(resolveItemId(u.itemId)) || {}).kind || 'decor'; }
function roomMutate(user, action, body, cfg) {
  const s = user.state; tick(s, cfg);
  const room = s.room;
  if (body.requestId && room._req && room._req[body.requestId]) return room._req[body.requestId];
  if (body.revision != null && body.revision !== room.revision) throw err(409, 'O quarto mudou. Recarregue e tente de novo.');
  // O editor manda o destino de duas formas: `tile:{tx,ty}` (versões novas)
  // ou `tx`/`ty` no corpo (é o que o cliente real envia no `send`).
  const tileTx = body.tile && body.tile.tx != null ? body.tile.tx
    : body.tx != null ? body.tx
    : body.toX != null ? body.toX : body.x;
  const tileTy = body.tile && body.tile.ty != null ? body.tile.ty
    : body.ty != null ? body.ty
    : body.toY != null ? body.toY : body.y;
  const rot = body.rotation != null ? body.rotation : body.rot;
  // O editor envia o item completo do catálogo (`item`), não só o id.
  const rawItemId = body.item && body.item.id != null ? body.item.id : body.itemId;
  const itemId = rawItemId != null ? resolveItemId(rawItemId) : null;
  let unit = body.unitId ? room.items.find(u => u.unitId === body.unitId) : null;
  if (!unit && body.fromStock && itemId != null) {
    unit = room.items.find(u => !u.placed && resolveItemId(u.itemId) === itemId);
  }
  if (!unit && (action === 'move' || action === 'store') && itemId != null) {
    unit = room.items.find(u => u.placed && resolveItemId(u.itemId) === itemId && (tileTx == null || (u.x === tileTx && u.y === tileTy)));
  }
  const def = itemId != null ? itemById.get(itemId) : (unit ? itemById.get(resolveItemId(unit.itemId)) : null);
  const priceOf = (d) => {
    const cur = body.currency || body.payment;
    return { currency: cur === 'cash' || cur === 'granas' ? 'cash' : 'gold', amount: cur === 'cash' || cur === 'granas' ? (d.priceCash || 0) : (d.priceGold || 0) };
  };
  const chargeOne = (d) => {
    const p = priceOf(d);
    if (p.amount > 0 && !spend(s, p.currency === 'cash' ? { cash: p.amount } : { gold: p.amount })) {
      throw err(409, p.currency === 'cash' ? 'caféGranas insuficientes' : 'caféOuros insuficientes');
    }
  };
  switch (action) {
    case 'purchase': {
      if (!def) throw err(404, 'Item não encontrado na loja.');
      const lvl = levelFromXp(s.xp, cfg).level;
      if (def.minLevel && lvl < def.minLevel) throw err(409, `Disponível no nível ${def.minLevel}.`);
      chargeOne(def);
      // Compra pelo catálogo (sem tile) vai para o baú; com tile, já entra colocado.
      const hasTile = tileTx != null && tileTy != null;
      const created = addUnit(s, def.id, hasTile ? tileTx : null, hasTile ? tileTy : null, hasTile);
      if (rot != null) created.rot = rot;
      break;
    }
    case 'place': {
      if (!unit) throw err(404, 'Unidade não encontrada.');
      if (tileTx == null || tileTy == null) throw err(400, 'Posição inválida.');
      unit.placed = true; unit.x = tileTx; unit.y = tileTy;
      if (rot != null) unit.rot = rot;
      break;
    }
    case 'move': {
      if (!unit) throw err(404, 'Unidade não encontrada.');
      if (tileTx != null) unit.x = tileTx;
      if (tileTy != null) unit.y = tileTy;
      unit.placed = unit.x != null && unit.y != null;
      if (rot != null) unit.rot = rot;
      break;
    }
    case 'rotate': {
      if (!unit) throw err(404, 'Unidade não encontrada.');
      unit.rot = rot != null ? rot : ((unit.rot || 0) + 1) % 4;
      break;
    }
    case 'paint': {
      // aplica piso/parede em uma área; sem estoque, compra cada tile
      if (!def) throw err(404, 'Item não encontrado na loja.');
      const from = body.tile || { tx: body.tx ?? 0, ty: body.ty ?? 0 };
      const to = body.to || { tx: body.toX ?? from.tx, ty: body.toY ?? from.ty };
      const x0 = Math.min(from.tx, to.tx), x1 = Math.max(from.tx, to.tx);
      const y0 = Math.min(from.ty, to.ty), y1 = Math.max(from.ty, to.ty);
      const tiles = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles.push({ x, y });
      if (tiles.length > 400) throw err(400, 'Área grande demais.');
      const stock = room.items.filter(u => !u.placed && resolveItemId(u.itemId) === def.id);
      let used = 0;
      const under = (tile) => room.items.find(u => {
        if (!u.placed || u.x !== tile.x || u.y !== tile.y) return false;
        const d = itemById.get(resolveItemId(u.itemId));
        return d && (d.type ?? 9) <= 1 && resolveItemId(u.itemId) !== def.id;
      });
      for (const tile of tiles) {
        const existing = room.items.find(u => u.placed && u.x === tile.x && u.y === tile.y && resolveItemId(u.itemId) === def.id);
        if (existing) continue;
        const old = (def.type ?? 9) <= 1 ? under(tile) : null;
        if (old) removeUnit(s, old.unitId);
        const stockUnit = stock[used];
        if (stockUnit) { stockUnit.placed = true; stockUnit.x = tile.x; stockUnit.y = tile.y; used++; continue; }
        if (!body.fromStock) chargeOne(def);
        const created = addUnit(s, def.id, tile.x, tile.y, true);
        if (rot != null) created.rot = rot;
      }
      break;
    }
    case 'store': {
      if (!unit) throw err(404, 'Unidade não encontrada.');
      if (kindOfUnit(unit) === 'stove' && s.stoves[unit.unitId] && s.stoves[unit.unitId].cooking) throw err(409, 'Fogão cozinhando não pode ser guardado.');
      if (kindOfUnit(unit) === 'counter' && s.counters[unit.unitId] && s.counters[unit.unitId].foodId) throw err(409, 'Balcão com prato não pode ser guardado.');
      unit.placed = false; unit.x = null; unit.y = null; break;
    }
    case 'remove':
    case 'sell': {
      if (!unit) throw err(404, 'Unidade não encontrada.');
      if (kindOfUnit(unit) === 'stove' && s.stoves[unit.unitId] && s.stoves[unit.unitId].cooking) throw err(409, 'Fogão cozinhando fica protegido.');
      if (kindOfUnit(unit) === 'counter' && s.counters[unit.unitId] && s.counters[unit.unitId].foodId) throw err(409, 'Balcão com pratos fica protegido.');
      const d = def || itemById.get(resolveItemId(unit.itemId));
      const percent = ROOM_SELL_PERCENT;
      const refund = d ? Math.floor((d.priceGold || 0) * percent / 100) : 0;
      s.gold += refund;
      removeUnit(s, unit.unitId);
      break;
    }
    case 'sell_all': {
      if (!def) throw err(404, 'Item não encontrado.');
      const stored = room.items.filter(u => !u.placed && resolveItemId(u.itemId) === def.id);
      const refund = Math.floor((def.priceGold || 0) * ROOM_SELL_PERCENT / 100) * stored.length;
      s.gold += refund;
      for (const u of stored) removeUnit(s, u.unitId);
      break;
    }
    case 'expand': {
      const result = EXPANSION.purchase(s, body.payment, levelFromXp(s.xp, cfg).level);
      if (!result.ok) throw err(result.status, result.message);
      ensureRoomLayout(s);
      break;
    }
    case 'patio': {
      const price = 5000;
      if (!spend(s, { gold: price })) throw err(409, 'caféOuros insuficientes');
      room.patio = true; break;
    }
    case 'upgrade_machine': {
      if (!unit) throw err(404, 'Unidade não encontrada.');
      const m = s.machines[unit.unitId];
      if (!m) throw err(409, 'Só máquinas podem evoluir.');
      if (!spend(s, { gold: 800 })) throw err(409, 'caféOuros insuficientes');
      m.stars = Math.min(5, (m.stars || 1) + 1); break;
    }
    case 'unlock': {
      if (!def) throw err(404, 'Item não encontrado.');
      chargeOne(def);
      break;
    }
    default: throw err(404, 'Ação de sala desconhecida.');
  }
  room.revision++;
  room._req = room._req || {};
  if (body.requestId) room._req[body.requestId] = { revision: room.revision };
  return { revision: room.revision, room };
}

// ---------- Missões / conquistas / diário ----------
function goalValue(user, goalType, cfg) {
  const s = user.state;
  if (goalType === 'level') return levelFromXp(s.xp, cfg).level;
  if (goalType === 'cafeNamed') return user.cafeNameChosen ? 1 : 0;
  return s.stats[goalType] || 0;
}
function missionView(user, cfg) {
  const catalog = (cfg.missionsCatalog && cfg.missionsCatalog.missions) || MISSIONS;
  return catalog.map(m => {
    const cur = goalValue(user, m.goalType, cfg);
    const claimed = !!(user.state.missions[m.id] && user.state.missions[m.id].claimed);
    return { ...m, progress: Math.min(cur, m.amount), done: cur >= m.amount, claimed };
  });
}
function claimReward(user, list, id, bucket, cfg) {
  const s = user.state;
  const item = list.find(m => m.id === id);
  if (!item) throw err(404, 'Recompensa não encontrada.');
  if (goalValue(user, item.goalType, cfg) < item.amount) throw err(409, 'Ainda não concluída.');
  if (bucket === 'missions') {
    if (s.missions[id] && s.missions[id].claimed) throw err(409, 'Recompensa já resgatada.');
    s.missions[id] = { claimed: true, at: now() };
  } else {
    if (s.achievementsClaimed.includes(id)) throw err(409, 'Recompensa já resgatada.');
    s.achievementsClaimed.push(id);
  }
  const r = item.reward || {};
  s.gold += r.gold || 0; s.cash += r.cash || 0; s.energy += r.energy || 0; s.supplies += r.supplies || 0;
  return { reward: r };
}
function dailyReward(user, cfg) {
  const s = user.state; tick(s, cfg);
  const today = fortalezaDate();
  const canClaim = s.daily.date === today && !s.daily.claimedReward;
  return { canClaim, date: today, reward: { gold: 200, energy: 15, cash: 5 } };
}
function claimDaily(user, cfg) {
  const s = user.state;
  const d = dailyReward(user, cfg);
  if (!d.canClaim) throw err(409, 'Recompensa de hoje já resgatada.');
  s.daily.claimedReward = true;
  s.gold += d.reward.gold; s.energy += d.reward.energy; s.cash += d.reward.cash;
  return d;
}

// ---------- Limpeza de vizinho / tempero em visita ----------
function cleanNeighbor(user, targetId, cfg) {
  const s = user.state;
  if (!s.neighbors.includes(targetId)) throw err(409, 'Vocês não são vizinhos.');
  if (s.daily.cleanedNeighbors[targetId]) throw err(409, 'Café já limpo hoje');
  s.daily.cleanedNeighbors[targetId] = true;
  const lvl = levelFromXp(s.xp, cfg).level;
  const gold = 50 * lvl, xp = 10 * lvl;
  s.gold += gold; grantXp(s, xp, cfg);
  s.stats.cleanedNeighbor++;
  if (Math.random() < 0.5) s.energy += 1;
  return { gold, xp };
}

module.exports = {
  RECIPES, recipeById, ITEMS, itemById, SPICES, COFFEE_FLAVORS, JUICE_FLAVORS,
  MISSIONS, ACHIEVEMENTS, newPlayerState, addUnit, removeUnit, tick,
  ensureCafeReady,
  levelFromXp, xpNeeded, limitsForLevel, fortalezaDate, err,
  startCooking, serveStove, cancelCooking, cleanStove, applySpice, discardCounter,
  serveClient, clickMachine, buyItem, roomMutate, missionView, claimReward,
  dailyReward, claimDaily, cleanNeighbor, goalValue,
  spawnGuest, tickGuests, guestActor, sharedFoods, freeChairs, randomAppearance,
  ensureWaiters, waiterActor, tickWaiters, ensureRoomLayout, outsidePath, outsideSpawnPoint,
  findPath, spotBeside, dirOf, unitFootprint, prepareServe, placePendingServe, prepareClean, PREP_MS,
  doorTiles, nearestDoor, MISSION_STAGES, missionGoalCount,
  spend, spendEnergy, grantXp, LIMIT_TABLES, levelUpReward, serveDrink,
  COFFEE_CATALOG, JUICE_CATALOG,
};
