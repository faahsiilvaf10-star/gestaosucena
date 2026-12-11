'use strict';
/** Contrato do cliente original (Café Mania 0.22.x / PocketBase).
 *
 * Todas as formas abaixo foram tiradas das respostas reais da API
 * (ver _referencia/api/*.json) e dos dados estáticos espelhados. */
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, 'data');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8'));

const ITEMS = readJson('items');
const ITEM_BY_ID = new Map(ITEMS.map(i => [i.id, i]));
const ROOM_CFG = readJson('room-config');
const EXPANSION = require('./room-expansion.cjs');
const G = require('./game.cjs');
const SPICES = readJson('spices');
const FIXTURES = {
  missions: readJson('missions'), daily: readJson('daily'), supplies: readJson('supplies'),
  waiters: readJson('waiters'), boxes: readJson('mystery-boxes'), achievements: readJson('achievements'),
  natal: readJson('natal'), academy: readJson('academy'), supportShop: readJson('support-shop'),
  recipeTuning: readJson('recipe-tuning'), npcAppearance: readJson('npc-appearance'),
  season: readJson('season'), celebration: readJson('celebration'),
  specialMissions: readJson('special-missions'), support: readJson('support'),
};

const KIND_ITEM = {
  stove: 3070000, counter: 3020069, coffee_machine: 9100002, juice_machine: 9100001,
  table: 3030010, chair: 3040001, wall: 3060016, window: 3000011, door: 3010000,
  bush: 3020003, decor: 3050000, panel: 3100000, letterbox: 3300000, pantry: 9300001,
};
const DEFAULT_APPEARANCE = JSON.stringify({ version: 1, itemIds: [1050022, 1060025, 1000021, 1020056, 1030000, 1040016, 1090000, 1080000, 1070012], skinColour: 15718301, hairColour: 4924943 });

const sqlTime = (ts) => (ts == null ? null : new Date(ts).toISOString().replace('T', ' '));

function appearanceJson(s) {
  const a = s.appearance;
  if (!a) return DEFAULT_APPEARANCE;
  if (typeof a === 'string') return a;
  if (typeof a.json === 'string') return a.json;
  return DEFAULT_APPEARANCE;
}

/** Estado do jogador no formato exato do cliente (todos os recursos aninhados). */
function playerState(user, helpers) {
  const s = user.state;
  const lvl = helpers.level(s.xp);
  const lim = helpers.limits(lvl.level);
  const xpMax = helpers.xpNeeded(lvl.level);
  return {
    levelUps: (s.levelUpsPending || []).slice(),
    waiterSlots: s.waiterSlots || 1,
    spiceInventory: { ...(s.spices || {}) },
    appearance: appearanceJson(s),
    cafeName: user.cafeName || null,
    cafeNameChosen: !!user.cafeNameChosen,
    tutorialDone: !!user.tutorialDone,
    cash: s.cash || 0,
    customerGold: s.customerGold || 0,
    gold: s.gold || 0,
    level: lvl.level,
    experience: { current: lvl.intoLevel, maximum: xpMax, minimum: 0 },
    energy: { current: s.energy || 0, maximum: Math.max(50, lim.energyMax), minimum: 0 },
    crates: {
      current: Math.min(s.supplies || 0, ROOM_CFG.supplyPlatform.slots || 4),
      maximum: ROOM_CFG.supplyPlatform.slots || 4,
      minimum: 0,
    },
    satisfaction: { current: Math.round((s.popularity || 0) * 10) / 10, maximum: 100 + 5 * lvl.level, minimum: 0 },
  };
}

function sessionUser(u) {
  return {
    playerId: u.id,
    displayName: u.displayName || u.name,
    email: u.email,
    devTools: false,
    role: u.role || 'player',
    staff: u.role === 'admin' || u.role === 'tester',
    handle: u.handle,
    created: new Date(u.createdAt || Date.now()).toISOString().replace('.000Z', 'Z'),
    wave: 1,
    termsPending: false,
  };
}

function unitItemId(u) { return Number.isInteger(u.itemId) ? u.itemId : (KIND_ITEM[u.kind] || 3050000); }

/** Alguns itens antigos guardam só o id numérico; o tipo vem do catálogo real. */
function kindOf(u) {
  if (u.kind) return u.kind;
  const def = ITEM_BY_ID.get(unitItemId(u));
  return def ? def.kind : 'decor';
}

function inventoryView(s) {
  return (s.room.items || []).map(u => {
    const kind = kindOf(u);
    const out = { unitId: u.unitId, itemId: unitItemId(u), placed: !!u.placed, tx: u.x ?? 0, ty: u.y ?? 0, rotation: u.rot || 0 };
    if (kind === 'stove') out.stoveId = u.unitId;
    if (u.secondaryStoveId) out.secondaryStoveId = u.secondaryStoveId;
    if (kind === 'table') out.tableId = u.unitId;
    return out;
  });
}

function roomView(user, viewer, helpers) {
  const s = user.state;
  helpers.tick(s);
  const canEdit = !viewer || viewer.id === user.id;
  const { tilesX, tilesY } = EXPANSION.currentTiles(s);
  return {
    roomId: user.id,
    canEdit,
    revision: s.room.revision || 1,
    tilesX,
    tilesY,
    trenoStage: s.room.trenoStage || 0,
    supplyPlatform: ROOM_CFG.supplyPlatform,
    inventory: canEdit ? inventoryView(s) : inventoryView(s).filter(u => u.placed),
    catalog: ITEMS,
    playerState: playerState(user, helpers),
    sellPercent: ROOM_CFG.sellPercent,
    expansion: EXPANSION.nextExpansion(s),
    expansions: ROOM_CFG.expansions,
    kitchenLimits: ROOM_CFG.kitchenLimits,
    patioX: ROOM_CFG.patioX || 0,
    patioY: ROOM_CFG.patioY || 0,
    patio: ROOM_CFG.patio,
    host: {
      playerId: user.id, displayName: user.displayName || user.name, handle: user.handle,
      cafeName: user.cafeName || null, level: helpers.level(s.xp).level,
      appearance: appearanceJson(s), helpedToday: false,
    },
  };
}

function stoveStatus(job, t) {
  if (!job) return null;
  if (t < (job.startedAt || 0)) return 'preparing';
  if (t < job.readyAt) return 'cooking';
  if (job.spoilAt && t >= job.spoilAt) return 'spoiled';
  return 'ready';
}

function cookingView(user, helpers, roomId) {
  const s = user.state;
  helpers.tick(s);
  const t = Date.now();
  const stoves = [];
  for (const unit of s.room.items || []) {
    if (kindOf(unit) !== 'stove' || !unit.placed) continue;
    const st = (s.stoves || {})[unit.unitId] || {};
    const job = st.cooking;
    stoves.push({
      id: unit.unitId, itemId: unitItemId(unit), tx: unit.x ?? 0, ty: unit.y ?? 0,
      dirty: !!st.dirty,
      cooking: job ? {
        id: job.jobId || unit.unitId,
        recipeId: job.recipeId,
        preparingAt: sqlTime(job.preparingAt ?? job.startedAt),
        startedAt: sqlTime(job.startedAt),
        readyAt: sqlTime(job.readyAt),
        spoilsAt: sqlTime(job.spoilAt),
        status: stoveStatus(job, t),
        neighborSpiced: !!job.neighborSpiced,
        spice: job.spice || null,
      } : null,
    });
  }
  const counters = [];
  for (const unit of s.room.items || []) {
    if (kindOf(unit) !== 'counter' || !unit.placed) continue;
    const c = (s.counters || {})[unit.unitId];
    if (!c || !c.foodId) continue;
    counters.push({
      id: unit.unitId, counterId: unit.unitId, itemId: unitItemId(unit), tx: unit.x ?? 0, ty: unit.y ?? 0,
      foodId: c.foodId, recipeId: c.recipeId || null,
      portions: c.portionsLeft || 0, portionsLeft: c.portionsLeft || 0,
      profitGold: c.profitGold || 0, spoilsAt: sqlTime(c.spoilAt),
    });
  }
  return { serverNow: sqlTime(t), stoves, counters, spices: SPICES };
}

function neighborsView(user, db, helpers) {
  const s = user.state;
  const today = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  if (!s.giftsToday || s.giftsToday.date !== today) s.giftsToday = { date: today, ids: [] };
  const other = (id, relation) => {
    const u = db.users.find(x => x.id === id);
    if (!u) return null;
    const cooking = Object.values(u.state.stoves || {}).some(st => st && st.cooking);
    return {
      playerId: u.id, displayName: u.displayName || u.name, handle: u.handle,
      level: helpers.level(u.state.xp).level, experience: helpers.level(u.state.xp).intoLevel,
      system: false, helpedToday: !!(s.daily && s.daily.cleanedNeighbors && s.daily.cleanedNeighbors[u.id]),
      relation, canSeason: cooking, giftedToday: s.giftsToday.ids.includes(u.id),
      photo: u.photoVersion ? `/api/coffe/account/photo?v=${u.photoVersion}` : null,
      cafeName: u.cafeName || null,
    };
  };
  const outgoingIds = s.pendingOut || [];
  const incomingIds = s.pendingIn || [];
  const players = (s.neighbors || []).map(id => other(id, 'friend')).filter(Boolean);
  return {
    profile: { handle: user.handle, inviteCode: user.referralCode || 'CM-0000-0000-0000', supporter: null, supporterName: null },
    players,
    incoming: incomingIds.map(id => other(id, 'incoming')).filter(Boolean),
    outgoing: outgoingIds.map(id => other(id, 'outgoing')).filter(Boolean),
  };
}

function missionsView(user, helpers) {
  // Série sequencial completa (catálogo em game.cjs): o estágio atual é o
  // primeiro não resgatado; `finished` só quando todos foram resgatados.
  // Antes a view devolvia sempre a missão do fixture e marcava finished no
  // primeiro claim — nenhuma missão seguinte aparecia.
  const s = user.state;
  const meta = s.missionMeta || {};
  const stages = G.MISSION_STAGES || [];
  const level = helpers.level(s.xp).level;
  const stage = meta.stage || 0;
  const finished = stage >= stages.length;
  const started = !!meta.started || !!user.tutorialDone;
  const current = finished ? null : stages[stage];
  const waiting = !!current && level < (current.minimumLevel || 0);
  const goals = current ? current.goals.map(g => ({
    ...g, count: waiting ? 0 : G.missionGoalCount(user, g, stage),
  })) : [];
  const done = goals.filter(g => g.count >= g.total).length;
  const defaultHint = current && current.character === 'luigi'
    ? 'Siga as tarefas do Luigi Pudino para avançar no curso.'
    : 'Siga as tarefas do Papa dos Pudins para avançar.';
  return {
    localObjectives: false,
    revision: meta.revision || 1,
    version: 'papa-2014-lot1-local-v1',
    started,
    finished,
    waiting,
    ready: !finished && !waiting && goals.length > 0 && done === goals.length,
    stage,
    mission: (!started || finished) ? null : { ...current, hint: current.hint || defaultHint, goals },
    completed: Array.isArray(meta.completed) ? meta.completed : [],
    done: finished ? goals.length : done,
    total: goals.length,
  };
}

function fortalezaDate(ts = Date.now()) {
  return new Date(ts - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function dailyView(user) {
  const base = JSON.parse(JSON.stringify(FIXTURES.daily));
  const today = fortalezaDate();
  base.serverNow = Date.now();
  base.date = today;
  const d = user.state.daily || {};
  base.credited = !!d.claimedReward;
  base.eligible = !d.claimedReward;
  base.day = d.day || 1;
  return base;
}

function suppliesView(user, helpers) {
  const base = JSON.parse(JSON.stringify(FIXTURES.supplies));
  const s = user.state;
  const lvl = helpers.level(s.xp).level;
  base.serverNow = Date.now();
  base.unlocked = lvl >= base.unlockLevel;
  base.orders = (s.supplyOrders || []).map(o => ({ ...o }));
  base.playerState = playerState(user, helpers);
  base.lastOrder = s.supplyLastOrder || (base.orders.length ? base.orders[0] : null);
  return base;
}

function noticesView(user) {
  const s = user.state;
  const items = (s.notices || []).map(n => ({ ...n }));
  return {
    items,
    unread: items.filter(n => !n.read).length,
    rewards: (s.rewards || []).length,
    trophies: (s.trophies || 0),
    trophiesOn: true,
    celebrations: [],
  };
}

function chatState(user) {
  const s = user.state;
  return {
    settings: { enabled: true, global: true, private: true, images: true, reactions: true },
    threads: (s.chatThreads || []).map(t => ({ ...t })),
    cursor: s.chatCursor || 0,
    moderator: false,
    globalUnread: false,
  };
}

function waitersView(user, helpers) {
  const base = JSON.parse(JSON.stringify(FIXTURES.waiters));
  const s = user.state;
  base.employees = (s.employees || []).map(e => ({ ...e }));
  base.slots = s.waiterSlots || 1;
  base.cafeName = user.cafeName || null;
  base.owner = { id: user.id, name: user.displayName || user.name, appearance: appearanceJson(s) };
  return base;
}

function achievementsView(user) {
  const base = JSON.parse(JSON.stringify(FIXTURES.achievements));
  const claimed = new Set((user.state.achievementsClaimed || []).map(String));
  base.items = (base.items || []).map(a => ({
    ...a,
    claimed: claimed.has(String(a.id)),
    progress: (user.state.stats && user.state.stats[a.metric]) || a.progress || 0,
  }));
  return base;
}

function mysteryBoxesView(user, helpers) {
  const base = JSON.parse(JSON.stringify(FIXTURES.boxes));
  base.playerState = playerState(user, helpers);
  return base;
}

function resourcesView(user, helpers) {
  return {
    packs: [
      { id: 'small', energy: 50, cash: 4 }, { id: 'medium', energy: 100, cash: 8 },
      { id: 'large', energy: 150, cash: 11 }, { id: 'mega', energy: 200, cash: 15 },
    ],
    incoming: [], outgoing: [], playerState: playerState(user, helpers), rechargeCash: 4,
    serverNow: Date.now(), nextEnergyAt: 0,
  };
}

function rewardsView(user, helpers, page = 0) {
  const entries = (user.state.rewards || []);
  return {
    entries: entries.slice(page * 8, page * 8 + 8), page, pageSize: 8, total: entries.length,
    playerState: playerState(user, helpers),
  };
}

function coffeesView(user, helpers) {
  const s = user.state;
  return {
    selected: s.coffeeSelected || {}, mastery: s.coffeeMastery || {}, groups: ['basic'],
    masteryThresholds: [20, 50, 100], evolutionStage: s.coffeeStage || 1,
    playerState: playerState(user, helpers), rewards: [],
  };
}

function juicesView(user, helpers) {
  const s = user.state;
  return {
    unlocked: false, selected: s.juiceSelected || {}, stock: {}, mastery: {}, groups: ['basic'],
    masteryServings: 80, playerState: playerState(user, helpers),
    evolutionStage: s.juiceStage || 1, unlockCash: 0, rechargeCash: 4,
  };
}

function machineMaterialsView(user, helpers) {
  const s = user.state;
  return {
    requestedToday: !!s.materialsRequestedToday, requests: s.materialRequests || [],
    playerState: playerState(user, helpers), stock: {}, unlocked: [],
  };
}

function staticWithNow(fixture, extra) {
  return { ...JSON.parse(JSON.stringify(fixture)), ...(extra || {}) };
}

module.exports = {
  ITEMS, ITEM_BY_ID, KIND_ITEM, ROOM_CFG, SPICES, FIXTURES,
  playerState, sessionUser, roomView, cookingView, neighborsView, missionsView,
  dailyView, suppliesView, noticesView, chatState, waitersView, achievementsView,
  mysteryBoxesView, resourcesView, rewardsView, coffeesView, juicesView,
  machineMaterialsView, staticWithNow, sqlTime, fortalezaDate, appearanceJson,
};
