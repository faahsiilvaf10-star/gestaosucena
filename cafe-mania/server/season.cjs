'use strict';
/** Eventos sazonais: Natal, Academia Internacional e Celebração.
 *
 * Estrutura de resposta e dados de catálogo vêm das capturas reais
 * (_referencia/api/natal.json, academy.json, celebration.json). O estado do
 * jogador (luzes, chaves, missões, utensílios, livros) fica em user.state e é
 * persistido no db.json, como no original.
 *
 * OBSERVAÇÃO DE FIDELIDADE: a conta usada para capturar a API real está no
 * nível 1, então só a primeira missão do Natal e o convite da Academia puderam
 * ser lidos do servidor oficial. As missões seguintes foram reconstruídas a
 * partir dos dados reais de pratos, renas, utensílios e livros que o próprio
 * cliente expõe (mesmos ids, mesmos custos, mesmas metas por prato). Nada aqui
 * é dado fictício de catálogo: os ids vêm de data/recipes.json e do fixture.
 */
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, 'data');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name + '.json'), 'utf8'));
const FORTALEZA_OFFSET = -3 * 3600 * 1000;
const fortalezaDate = (ts = Date.now()) => new Date(ts + FORTALEZA_OFFSET).toISOString().slice(0, 10);

const NATAL = readJson('natal');
const ACADEMY = readJson('academy');
const CELEBRATION = readJson('celebration');
const RECIPES = (() => {
  try { return require(path.join(__dirname, '..', 'data', 'recipes.json')).recipes; }
  catch { return []; }
})();
const RECIPE_BY_ID = new Map(RECIPES.map(r => [r.id, r]));
const recipeName = (id) => (RECIPE_BY_ID.get(id) || {}).name || id;

const TREE_ITEM = 9190201;
const MAX_RECIPIENTS = 30;

function err(status, message) { const e = new Error(message); e.status = status; e.exposed = true; return e; }
function clone(v) { return JSON.parse(JSON.stringify(v)); }
function localToday() { return fortalezaDate(); }
function midnightTs() {
  const d = new Date(Date.now() - 3 * 3600e3);
  d.setUTCHours(24, 0, 0, 0);
  return d.getTime() + 3 * 3600e3;
}

// ---------------------------------------------------------------- Natal ----

// Missão 1 exatamente como o servidor oficial devolveu; as demais seguem a
// mesma progressão de pratos/chaves do evento (12 missões no total).
const NATAL_MISSIONS = [
  clone(NATAL.mission),
  {
    id: 'natal_02', number: 2, title: 'Chocotone para todos',
    text: 'Roberto adorou o cheiro dos Chocotones. Agora o café precisa estar cheio deles para os duendes voltarem.',
    goals: [
      { key: 'cook', event: 'cook', target: 'chocotone', text: 'Cozinhe 6 Chocotones', total: 6 },
      { key: 'serve', event: 'serve', target: 'chocotone', text: 'Sirva 125 porções de Chocotone', total: 125 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 5 }, { kind: 'gold', quantity: 300 }],
    trenoStage: 2,
  },
  {
    id: 'natal_03', number: 3, title: 'Biscoitos natalinos',
    text: 'Erasmo, o duende verde, só aparece quando o café cheira a biscoito quentinho.',
    goals: [
      { key: 'cook', event: 'cook', target: 'biscoitos_natalinos', text: 'Cozinhe 5 Biscoitos Natalinos', total: 5 },
      { key: 'keys', event: 'key', target: 'green', text: 'Pegue 10 chaves verdes', total: 10 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 5 }, { kind: 'gold', quantity: 400 }],
    trenoStage: 3,
  },
  {
    id: 'natal_04', number: 4, title: 'Mesa de biscoitos',
    text: 'Os clientes do café descobriram os Biscoitos Natalinos. Encha o balcão!',
    goals: [
      { key: 'serve', event: 'serve', target: 'biscoitos_natalinos', text: 'Sirva 500 porções de Biscoitos Natalinos', total: 500 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 8 }, { kind: 'gold', quantity: 600 }],
    trenoStage: 0,
  },
  {
    id: 'natal_05', number: 5, title: 'Arroz à Grega',
    text: 'Carlos, o duende amarelo, é fã de Arroz à Grega. Prepare a receita para atraí-lo.',
    goals: [
      { key: 'cook', event: 'cook', target: 'arroz_a_grega', text: 'Cozinhe 5 Arroz à Grega', total: 5 },
      { key: 'keys', event: 'key', target: 'yellow', text: 'Pegue 10 chaves amarelas', total: 10 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 5 }, { kind: 'gold', quantity: 500 }],
    trenoStage: 4,
  },
  {
    id: 'natal_06', number: 6, title: 'Ceia de Natal',
    text: 'A ceia precisa estar completa: arroz à grega no balcão até o último cliente.',
    goals: [
      { key: 'serve', event: 'serve', target: 'arroz_a_grega', text: 'Sirva 850 porções de Arroz à Grega', total: 850 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 8 }, { kind: 'gold', quantity: 800 }],
    trenoStage: 0,
  },
  {
    id: 'natal_07', number: 7, title: 'Chaves azuis',
    text: 'Roberto juntou as chaves azuis do trenó. Ele troca por luzes se você ajudar a encontrar mais.',
    goals: [
      { key: 'keys', event: 'key', target: 'blue', text: 'Pegue 30 chaves azuis', total: 30 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 10 }, { kind: 'gold', quantity: 700 }],
    trenoStage: 5,
  },
  {
    id: 'natal_08', number: 8, title: 'Chaves verdes',
    text: 'Erasmo perdeu as chaves verdes no meio dos biscoitos. Cozinhe e recupere.',
    goals: [
      { key: 'keys', event: 'key', target: 'green', text: 'Pegue 40 chaves verdes', total: 40 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 10 }, { kind: 'gold', quantity: 700 }],
    trenoStage: 0,
  },
  {
    id: 'natal_09', number: 9, title: 'Chaves amarelas',
    text: 'Carlos prometeu um presente especial para quem achar todas as chaves amarelas.',
    goals: [
      { key: 'keys', event: 'key', target: 'yellow', text: 'Pegue 40 chaves amarelas', total: 40 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 10 }, { kind: 'gold', quantity: 700 }],
    trenoStage: 0,
  },
  {
    id: 'natal_10', number: 10, title: 'A oficina dos duendes',
    text: 'Os três duendes querem ver os três pratos especiais saindo do forno ao mesmo tempo.',
    goals: [
      { key: 'cook_choco', event: 'cook', target: 'chocotone', text: 'Cozinhe 10 Chocotones', total: 10 },
      { key: 'cook_bisc', event: 'cook', target: 'biscoitos_natalinos', text: 'Cozinhe 10 Biscoitos Natalinos', total: 10 },
      { key: 'cook_arroz', event: 'cook', target: 'arroz_a_grega', text: 'Cozinhe 10 Arroz à Grega', total: 10 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 15 }, { kind: 'gold', quantity: 1500 }],
    trenoStage: 0,
  },
  {
    id: 'natal_11', number: 11, title: 'A grande ceia',
    text: 'O café lotado é o melhor presente. Sirva os três pratos até o último cliente sair satisfeito.',
    goals: [
      { key: 'serve_choco', event: 'serve', target: 'chocotone', text: 'Sirva 1.000 porções de Chocotone', total: 1000 },
      { key: 'serve_bisc', event: 'serve', target: 'biscoitos_natalinos', text: 'Sirva 1.000 porções de Biscoitos Natalinos', total: 1000 },
      { key: 'serve_arroz', event: 'serve', target: 'arroz_a_grega', text: 'Sirva 1.000 porções de Arroz à Grega', total: 1000 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 20 }, { kind: 'gold', quantity: 2000 }],
    trenoStage: 0,
  },
  {
    id: 'natal_12', number: 12, title: 'Feliz Natal!',
    text: 'Última etapa: reúna as chaves das três cores e acenda a árvore para fechar o Natal do Café.',
    goals: [
      { key: 'key_b', event: 'key', target: 'blue', text: 'Pegue 50 chaves azuis', total: 50 },
      { key: 'key_g', event: 'key', target: 'green', text: 'Pegue 50 chaves verdes', total: 50 },
      { key: 'key_y', event: 'key', target: 'yellow', text: 'Pegue 50 chaves amarelas', total: 50 },
    ],
    prizes: [{ kind: 'natal_light', quantity: 25 }, { kind: 'gold', quantity: 3000 }],
    trenoStage: 0,
  },
];

function natalState(s) {
  s.natal = s.natal || {};
  const n = s.natal;
  const today = localToday();
  if (n.day !== today) {
    n.day = today;
    n.litToday = 0;
    n.giftLightsToday = 0;
    n.asked = [];
  }
  if (typeof n.lights !== 'number') n.lights = 0;
  if (!n.keys || typeof n.keys !== 'object') n.keys = { blue: 0, green: 0, yellow: 0 };
  for (const k of ['blue', 'green', 'yellow']) n.keys[k] = n.keys[k] || 0;
  if (!n.goals || typeof n.goals !== 'object') n.goals = {};
  if (!n.reindeer || typeof n.reindeer !== 'object') n.reindeer = {};
  if (!n.prizesTaken || typeof n.prizesTaken !== 'object') n.prizesTaken = {};
  if (typeof n.missionIndex !== 'number' || n.missionIndex < 0 || n.missionIndex >= NATAL_MISSIONS.length) n.missionIndex = 0;
  if (typeof n.completed !== 'number') n.completed = 0;
  if (!Array.isArray(n.claimed)) n.claimed = [];
  if (!Array.isArray(n.asked)) n.asked = [];
  // Luzes recebidas por presente entram no saldo do evento.
  if (s.natalLights) { n.lights += s.natalLights; s.natalLights = 0; }
  return n;
}

function natalMissionView(s) {
  const n = natalState(s);
  const def = NATAL_MISSIONS[n.missionIndex];
  if (!def) return null;
  const st = n.goals[def.id] || {};
  const openAt = def.opensAt || NATAL.edition.startsAt;
  const isOpen = Date.now() >= openAt;
  const goals = (def.goals || []).map(g => ({ ...g, count: Math.min(st[g.key] || 0, g.total) }));
  const ready = goals.length > 0 && goals.every(g => g.count >= g.total);
  return {
    ...clone(def),
    goals,
    open: isOpen,
    ready: isOpen && ready,
    trenoStage: def.trenoStage || 0,
  };
}

function natalReindeerView(s) {
  const n = natalState(s);
  return (NATAL.reindeerMissions || []).map(r => {
    const st = n.reindeer[r.id] || {};
    const goals = (r.goals || []).map(g => ({ ...g, count: Math.min(st[g.key] || 0, g.total) }));
    const ready = goals.every(g => g.count >= g.total);
    const open = Date.now() >= (r.opensAt || 0);
    return { ...clone(r), goals, open, ready: open && ready, trenoStage: 0 };
  });
}

function levelOf(user, helpers) {
  if (helpers && typeof helpers.level === 'function') {
    try { return helpers.level(user.state.xp).level; } catch { /* fallback */ }
  }
  return user.state.level || 1;
}

function natalView(user, helpers) {
  const s = user.state;
  const n = natalState(s);
  const base = clone(NATAL);
  const nowMs = Date.now();
  const treeOwned = (s.room && s.room.items || []).some(u => u.itemId === TREE_ITEM);
  const treePlaced = (s.room && s.room.items || []).some(u => u.itemId === TREE_ITEM && u.placed);
  const eligible = (() => {
    // O evento é elegível a partir do nível mínimo; abaixo dele o servidor real
    // não entrega a árvore. Recalculado a cada leitura (como no original).
    const lvl = levelOf(user, helpers);
    return base.edition.status === 'active' && lvl >= (base.minLevel || 1);
  })();

  // A árvore é entregue uma única vez na Caixa de Presentes.
  if (eligible && !n.treeGifted) {
    n.treeGifted = true;
    s.rewards = s.rewards || [];
    if (!s.rewards.some(r => r.natalTree)) {
      s.rewards.push({
        id: 'rw_natal_tree', natalTree: true, kind: 'item', itemId: TREE_ITEM,
        target: String(TREE_ITEM), name: 'Árvore de Natal com Presentes', quantity: 1,
        count: 1, source: 'Natal', saleGold: 0,
      });
    }
  }

  base.now = nowMs;
  base.day = n.day;
  base.dayEndsAt = midnightTs();
  base.lights = n.lights;
  base.keys = { ...n.keys };
  base.litToday = n.litToday;
  base.lightLimit = base.lightLimit || 8;
  base.energyPerLight = base.energyPerLight || 5;
  base.trenoStage = NATAL_MISSIONS.slice(0, n.missionIndex).reduce((m, x) => Math.max(m, x.trenoStage || 0), 0);
  base.mission = natalMissionView(s);
  base.missionCount = NATAL_MISSIONS.length;
  base.completed = n.completed;
  base.reindeerMissions = natalReindeerView(s);
  base.reindeerClaimed = !!n.reindeerClaimed;
  base.pendingVisits = n.pendingVisits || 0;
  base.converted = !!n.converted;
  base.giftLightsToday = n.giftLightsToday || 0;
  base.giftLightsLimit = 0;
  base.treePlaced = treePlaced;
  base.treeOwned = treeOwned;
  base.treeEligible = eligible;
  base.satisfied = Array.isArray(n.satisfied) ? n.satisfied : [];
  base.prizes = base.prizes.map(p => {
    const taken = n.prizesTaken[p.id] || 0;
    const locked = taken >= (p.limit || Infinity) || n.completed < (p.minCampaignMissions || 0);
    return { ...p, taken, locked };
  });
  base.localObjectives = false;
  return base;
}

function addKey(s, color, qty) {
  const n = natalState(s);
  if (!n.keys[color]) n.keys[color] = 0;
  n.keys[color] += qty;
  natalAdvanceGoals(s, 'key', color, qty);
  // renas também contam chaves
  for (const r of NATAL.reindeerMissions || []) {
    const goal = (r.goals || []).find(g => g.event === 'key' && g.target === color);
    if (goal) {
      const st = (n.reindeer[r.id] = n.reindeer[r.id] || {});
      st[goal.key] = (st[goal.key] || 0) + qty;
    }
  }
}

function natalAdvanceGoals(s, event, target, qty) {
  const n = natalState(s);
  const mission = NATAL_MISSIONS[n.missionIndex];
  if (!mission) return;
  if (Date.now() < (mission.opensAt || 0)) return;
  const st = (n.goals[mission.id] = n.goals[mission.id] || {});
  for (const g of mission.goals || []) {
    if (g.event !== event) continue;
    if (g.target && String(g.target) !== String(target)) continue;
    st[g.key] = Math.min(g.total, (st[g.key] || 0) + qty);
  }
}

function grantNatalPrize(user, prize, helpers) {
  return grantReward(user, prize, 'Natal', helpers);
}

function natalAction(user, action, body, helpers) {
  const s = user.state;
  const n = natalState(s);
  const active = NATAL.edition.status === 'active' && Date.now() >= NATAL.edition.startsAt && Date.now() < NATAL.edition.exchangeEndsAt;
  if (!active) throw err(409, 'O Natal deste ano já terminou.');

  if (action === 'light') {
    if (body.requestId && (s._jobIds || []).includes(body.requestId)) return natalView(user, helpers);
    const hasTree = (s.room && s.room.items || []).some(u => u.itemId === TREE_ITEM && u.placed);
    if (!hasTree) throw err(409, 'Coloque a Árvore de Natal com Presentes no seu Café para usar as trocas e as luzes.');
    if (n.litToday >= (NATAL.lightLimit || 8)) throw err(409, 'Você já acendeu todas as luzes de hoje.');
    const cost = NATAL.energyPerLight || 5;
    if ((s.energy || 0) < cost) throw err(409, 'Energia insuficiente.');
    if (body.requestId) { s._jobIds = s._jobIds || []; s._jobIds.push(body.requestId); }
    s.energy -= cost;
    n.lights += 1;
    n.litToday += 1;
    return natalView(user, helpers);
  }

  if (action === 'buy') {
    const pack = (NATAL.packs || []).find(p => p.id === body.packId);
    if (!pack) throw err(404, 'Pacote de luzes não encontrado.');
    if (body.requestId && (s._jobIds || []).includes(body.requestId)) return natalView(user, helpers);
    if ((s.cash || 0) < pack.cash) throw err(409, 'caféGranas insuficientes.');
    if (body.requestId) { s._jobIds = s._jobIds || []; s._jobIds.push(body.requestId); }
    s.cash -= pack.cash;
    n.lights += pack.lights;
    return natalView(user, helpers);
  }

  if (action === 'exchange') {
    const prize = (NATAL.prizes || []).find(p => p.id === body.prizeId);
    if (!prize) throw err(404, 'Prêmio não encontrado.');
    const hasTree = (s.room && s.room.items || []).some(u => u.itemId === TREE_ITEM && u.placed);
    if (!hasTree) throw err(409, 'Coloque a Árvore de Natal com Presentes no seu Café para usar as trocas e as luzes.');
    const taken = n.prizesTaken[prize.id] || 0;
    if (taken >= (prize.limit || Infinity)) throw err(409, 'Você já trocou este prêmio.');
    if (n.completed < (prize.minCampaignMissions || 0)) throw err(409, 'Complete mais missões do Natal para liberar este prêmio.');
    if (body.requestId && (s._jobIds || []).includes(body.requestId)) return natalView(user, helpers);
    const needLights = prize.lights || 0;
    const needKeys = prize.keys || {};
    if (n.lights < needLights) throw err(409, 'Luzes de Natal insuficientes.');
    for (const [k, q] of Object.entries(needKeys)) if ((n.keys[k] || 0) < q) throw err(409, 'Chaves insuficientes.');
    if (body.requestId) { s._jobIds = s._jobIds || []; s._jobIds.push(body.requestId); }
    n.lights -= needLights;
    for (const [k, q] of Object.entries(needKeys)) n.keys[k] -= q;
    n.prizesTaken[prize.id] = taken + 1;
    grantNatalPrize(user, prize.reward || { kind: 'item', target: prize.reward && prize.reward.target }, helpers);
    return natalView(user, helpers);
  }

  if (action === 'claim') {
    const missionId = String(body.missionId || '');
    if (missionId === 'reindeer') {
      if (n.reindeerClaimed) throw err(409, 'O Globo de Neve já foi resgatado.');
      const list = natalReindeerView(s);
      if (!list.length || !list.every(r => r.open && r.ready)) throw err(409, 'Ainda faltam renas para encontrar.');
      n.reindeerClaimed = true;
      grantNatalPrize(user, { kind: 'item', target: '9190204', quantity: 1 }, helpers);
      return natalView(user, helpers);
    }
    if (n.claimed.includes(missionId)) throw err(409, 'Esta missão do Natal já foi resgatada.');
    const def = NATAL_MISSIONS[n.missionIndex];
    if (!def || def.id !== missionId) throw err(409, 'Esta missão do Natal ainda não está aberta.');
    const view = natalMissionView(s);
    if (!view.open) throw err(409, 'Esta missão do Natal ainda não está aberta.');
    if (!view.ready) throw err(409, 'A missão ainda não está completa.');
    for (const p of def.prizes || []) grantNatalPrize(user, p, helpers);
    n.claimed.push(def.id);
    n.completed += 1;
    n.missionIndex = Math.min(NATAL_MISSIONS.length, n.missionIndex + 1);
    if (n.missionIndex >= NATAL_MISSIONS.length) n.missionIndex = NATAL_MISSIONS.length - 1;
    return natalView(user, helpers);
  }

  if (action === 'local-objectives') {
    const def = NATAL_MISSIONS[n.missionIndex];
    if (!def) throw err(409, 'Nenhuma missão aberta.');
    const st = (n.goals[def.id] = n.goals[def.id] || {});
    for (const g of def.goals || []) st[g.key] = g.total;
    return natalView(user, helpers);
  }

  if (action === 'light-requests') {
    if (body.playerIds) {
      const ids = [...new Set((body.playerIds || []).filter(Boolean))].slice(0, MAX_RECIPIENTS);
      for (const id of ids) {
        const t = storeUser(id);
        if (!t || n.asked.includes(id)) continue;
        n.asked.push(id);
        const notice = {
          id: 'ntc_' + Math.random().toString(36).slice(2, 10),
          kind: 'light_request',
          player: { playerId: user.id, displayName: user.displayName || user.name, level: s.level || 1, photo: user.photoVersion ? `/api/coffe/account/photo?v=${user.photoVersion}` : null },
          requestId: 'lr_' + Math.random().toString(36).slice(2, 10),
          pending: true, answered: false, read: false, at: Date.now(), createdAt: Date.now(),
          text: 'pediu uma Luz de Natal a você',
        };
        t.state.notices = t.state.notices || [];
        t.state.notices.push(notice);
      }
      return { asked: n.asked, maxRecipients: MAX_RECIPIENTS };
    }
    return { asked: n.asked, maxRecipients: MAX_RECIPIENTS };
  }

  if (action === 'light-requests/send') {
    const id = String(body.id || '');
    const list = s.notices || [];
    const notice = list.find(x => x.requestId === id || x.id === id);
    if (!notice) throw err(404, 'Pedido de luz não encontrado.');
    if (notice.answered) throw err(409, 'Este pedido já foi respondido.');
    notice.answered = true;
    notice.pending = false;
    notice.read = true;
    const from = notice.player && notice.player.playerId ? storeUser(notice.player.playerId) : null;
    if (from) {
      const fn = natalState(from.state);
      fn.lights += 1;
      notice.amount = 1;
      from.state.notices = from.state.notices || [];
      from.state.notices.push({
        id: 'ntc_' + Math.random().toString(36).slice(2, 10), kind: 'light_received',
        player: { playerId: user.id, displayName: user.displayName || user.name, level: levelOf(user, helpers), photo: user.photoVersion ? `/api/coffe/account/photo?v=${user.photoVersion}` : null },
        amount: 1, stored: true, pending: false, answered: true, read: false,
        at: Date.now(), createdAt: Date.now(), text: 'enviou +1 Luz de Natal para você!',
      });
      n.giftLightsToday = (n.giftLightsToday || 0) + 1;
    }
    return { ok: true };
  }

  throw err(404, 'Ação de Natal desconhecida.');
}

let _store = null;
function storeUser(id) {
  return _store ? _store.userById(id) : null;
}

// -------------------------------------------------------------- Academia ---

const ACAD_COUNTRIES = ACADEMY.countries;
const ACAD_BY_COUNTRY = new Map(ACAD_COUNTRIES.map(c => [c.id, c]));

/** 29 missões: convite + 7 por país (viagem, 4 pratos, prova, livro). */
const ACADEMY_MISSIONS = (() => {
  const invite = clone(ACADEMY.mission);
  invite.goals = [{ key: 'travel', event: 'travel', target: 'bag', text: 'Viaje para o Restaurante do Hiro', total: 1 }];
  invite.scene = 'travel';
  invite.unlocks = ['supply_delivery', 'dish:sopa_miso'];
  const list = [invite];
  let number = 2;
  for (const c of ACAD_COUNTRIES) {
    const dishes = c.dishes;
    const countryName = c.name;
    const chef = c.chef;
    const travelItems = ACADEMY.travelItems.map(x => x.id);
    const travelItem = travelItems[Math.min(list.length % travelItems.length, travelItems.length - 1)];
    list.push({
      id: `aca_${c.id}_1`, country: c.id, speaker: 'chef', scene: 'travel', number: number++,
      title: `Bem-vindo ${c.id === 'japao' ? 'ao Japão' : c.id === 'espanha' ? 'à Espanha' : c.id === 'eua' ? 'aos EUA' : 'à França'}!`,
      text: `${chef} abriu as portas do ${c.restaurant} para você. Prepare a bagagem e comece o curso de culinária ${countryName}.`,
      hint: 'Viaje para o restaurante do chef para começar as aulas.',
      unlocks: [`dish:${dishes[0]}`, 'utensil'], prizes: [{ kind: 'gold', quantity: 400 }],
      goals: [{ key: 'travel', event: 'travel', target: travelItem, text: `Viaje para o ${c.restaurant}`, total: 1 }],
    });
    for (let i = 0; i < 3; i++) {
      list.push({
        id: `aca_${c.id}_${i + 2}`, country: c.id, speaker: 'chef', scene: 'dish', number: number++,
        title: `Aula de ${recipeName(dishes[i])}`,
        text: `${chef} quer ver o seu talento: prepare ${3} ${recipeName(dishes[i])} no seu ${c.utensil.name} e sirva no café.`,
        hint: `Cozinhe ${recipeName(dishes[i])} para avançar no curso.`,
        unlocks: [`dish:${dishes[i + 1]}`], prizes: [{ kind: 'gold', quantity: 500 + i * 200 }],
        goals: [{ key: 'cook', event: 'cook', target: dishes[i], text: `Cozinhe 3 ${recipeName(dishes[i])}`, total: 3 }],
      });
    }
    list.push({
      id: `aca_${c.id}_5`, country: c.id, speaker: 'chef', scene: 'dish', number: number++,
      title: `Aula de ${recipeName(dishes[3])}`,
      text: `${chef} guardou o prato mais difícil para o fim: ${recipeName(dishes[3])}. Mostre que aprendeu tudo.`,
      hint: `Cozinhe ${recipeName(dishes[3])} para avançar no curso.`,
      unlocks: [], prizes: [{ kind: 'gold', quantity: 1200 }],
      goals: [{ key: 'cook', event: 'cook', target: dishes[3], text: `Cozinhe 3 ${recipeName(dishes[3])}`, total: 3 }],
    });
    list.push({
      id: `aca_${c.id}_6`, country: c.id, speaker: 'chef', scene: 'bravo', number: number++,
      title: 'Prova final do curso',
      text: `O ${c.restaurant} está cheio de clientes. Sirva ${recipeName(dishes[0])} para provar que domina a cozinha ${countryName}.`,
      hint: `Sirva 150 porções de ${recipeName(dishes[0])} no seu café.`,
      unlocks: ['utensil'], prizes: [{ kind: 'gold', quantity: 1500 }],
      goals: [{ key: 'serve', event: 'serve', target: dishes[0], text: `Sirva 150 porções de ${recipeName(dishes[0])}`, total: 150 }],
    });
    list.push({
      id: `aca_${c.id}_7`, country: c.id, speaker: 'chef', scene: 'book', number: number++,
      title: `Livro de ${countryName}`,
      text: `Última etapa: sirva ${recipeName(dishes[3])} para receber o Livro de Receitas de ${countryName}.`,
      hint: `Sirva 200 porções de ${recipeName(dishes[3])} para ganhar o livro.`,
      unlocks: ['book'], prizes: [{ kind: 'gold', quantity: 2500 }],
      goals: [{ key: 'serve', event: 'serve', target: dishes[3], text: `Sirva 200 porções de ${recipeName(dishes[3])}`, total: 200 }],
    });
  }
  return list;
})();

function acadState(s) {
  s.academy = s.academy || {};
  const a = s.academy;
  if (typeof a.missionIndex !== 'number' || a.missionIndex < 0 || a.missionIndex >= ACADEMY_MISSIONS.length) a.missionIndex = 0;
  if (typeof a.completed !== 'number') a.completed = 0;
  if (!Array.isArray(a.claimed)) a.claimed = [];
  if (!Array.isArray(a.opened)) a.opened = [];
  if (!a.goals || typeof a.goals !== 'object') a.goals = {};
  a.countries = a.countries || {};
  for (const c of ACAD_COUNTRIES) {
    const cs = (a.countries[c.id] = a.countries[c.id] || {});
    if (!Array.isArray(cs.unlocked)) cs.unlocked = [];
    if (typeof cs.utensils !== 'number') cs.utensils = 1;
    if (typeof cs.purchasedUtensils !== 'number') cs.purchasedUtensils = 0;
    cs.busy = 0;
    cs.book = !!cs.book;
    cs.done = !!cs.done;
  }
  return a;
}

function acadMissionView(s) {
  const a = acadState(s);
  const def = ACADEMY_MISSIONS[a.missionIndex];
  if (!def) return null;
  const isOpen = a.opened.includes(def.id);
  const st = a.goals[def.id] || {};
  const goals = isOpen ? (def.goals || []).map(g => ({ ...g, count: Math.min(st[g.key] || 0, g.total) })) : [];
  const ready = isOpen && goals.length > 0 && goals.every(g => g.count >= g.total);
  const mission = {
    ...clone(def), goals, open: isOpen, ready,
    scene: isOpen ? def.scene : (def.scene === 'travel' ? 'travel' : def.scene),
  };
  delete mission.opensAt;
  return mission;
}

function academyView(user, helpers) {
  const s = user.state;
  const a = acadState(s);
  const base = clone(ACADEMY);
  const lvl = levelOf(user, helpers);
  const current = ACADEMY_MISSIONS[a.missionIndex];
  base.completed = a.completed;
  base.claimed = a.claimed.slice();
  base.missionCount = ACADEMY_MISSIONS.length;
  base.level = 1;
  base.localObjectives = false;
  base.mission = acadMissionView(s);
  base.countries = ACAD_COUNTRIES.map(c => {
    const cs = a.countries[c.id];
    return {
      ...clone(c),
      unlocked: cs.unlocked.slice(),
      utensils: cs.utensils,
      purchasedUtensils: cs.purchasedUtensils,
      book: cs.book,
      done: cs.done,
      busy: 0,
      current: !!(current && current.country === c.id),
      travel: c.travel,
      nextPrice: c.nextPrice || 10000,
    };
  });
  // utensílios: o valor do fixture é a base do país; players começam com 1.
  base.minLevel = ACADEMY.minLevel || 1;
  base.travelSkipCash = ACADEMY.travelSkipCash || 4;
  base.maxUtensils = ACADEMY.maxUtensils || 4;
  return base;
}

function acadAdvance(s, event, target, qty) {
  const a = s.academy;
  if (!a) return;
  const def = ACADEMY_MISSIONS[a.missionIndex];
  if (!def || !a.opened.includes(def.id)) return;
  const st = (a.goals[def.id] = a.goals[def.id] || {});
  for (const g of def.goals || []) {
    if (g.event !== event) continue;
    if (g.target && String(g.target) !== String(target)) continue;
    st[g.key] = Math.min(g.total, (st[g.key] || 0) + qty);
  }
}

function academyAction(user, action, body, helpers) {
  const s = user.state;
  const a = acadState(s);
  const lvl = levelOf(user, helpers);
  if (lvl < (ACADEMY.minLevel || 1)) throw err(409, 'Você ainda não tem o nível para esta etapa da Academia.');
  const def = ACADEMY_MISSIONS[a.missionIndex];

  if (action === 'claim') {
    if (!def || def.id !== String(body.missionId || '')) {
      throw err(409, 'Esta etapa da Academia não está aberta.');
    }
    if (a.claimed.includes(def.id)) throw err(409, 'Esta etapa da Academia já foi concluída.');
    if (!a.opened.includes(def.id)) {
      a.opened.push(def.id);
      return academyView(user, helpers);
    }
    const view = acadMissionView(s);
    if (!view.ready) throw err(409, 'A etapa ainda não está completa.');
    for (const p of def.prizes || []) grantReward(user, p, `Academia ${def.country}`, helpers);
    for (const u of def.unlocks || []) {
      if (u.startsWith('dish:')) {
        const dish = u.slice(5);
        const cs = a.countries[def.country];
        if (cs && !cs.unlocked.includes(dish)) cs.unlocked.push(dish);
      } else if (u === 'utensil') {
        const cs = a.countries[def.country];
        if (cs) cs.utensils = (cs.utensils || 0) + 1;
      } else if (u === 'book') {
        const cs = a.countries[def.country];
        if (cs) {
          cs.book = true;
          const c = ACAD_BY_COUNTRY.get(def.country);
          for (const d of (c ? c.dishes : [])) if (!cs.unlocked.includes(d)) cs.unlocked.push(d);
        }
      }
    }
    if (!a.claimed.includes(def.id)) a.claimed.push(def.id);
    a.completed += 1;
    if (def.country) {
      const c = ACAD_BY_COUNTRY.get(def.country);
      const cs = a.countries[def.country];
      if (cs && c && def.number === ACADEMY_MISSIONS.filter(x => x.country === def.country).pop().number) {
        cs.done = true;
        const idx = ACAD_COUNTRIES.findIndex(x => x.id === def.country);
        // destrava a viagem para o próximo país
        if (idx >= 0 && ACAD_COUNTRIES[idx + 1]) {
          const nextId = ACAD_COUNTRIES[idx + 1].id;
          a.countries[nextId].travel = true;
        }
      }
    }
    if (a.missionIndex < ACADEMY_MISSIONS.length - 1) a.missionIndex += 1;
    return academyView(user, helpers);
  }

  if (action === 'local-objectives') {
    if (!def) throw err(409, 'Nenhuma etapa aberta.');
    if (!a.opened.includes(def.id)) a.opened.push(def.id);
    const st = (a.goals[def.id] = a.goals[def.id] || {});
    for (const g of def.goals || []) st[g.key] = g.total;
    return academyView(user, helpers);
  }

  if (action === 'travel') {
    const view = acadMissionView(s);
    if (!view) throw err(409, 'Nenhuma etapa aberta.');
    const goal = (view.goals || []).find(g => g.event === 'travel' && (g.count || 0) < g.total);
    if (!goal) throw err(409, 'Não há viagem pendente nesta etapa.');
    const item = String(body.item || '');
    if (goal.target && item && goal.target !== item) throw err(409, 'Item de viagem incorreto para esta etapa.');
    const cost = ACADEMY.travelSkipCash || 4;
    if ((s.cash || 0) < cost) throw err(409, 'caféGranas insuficientes.');
    if (body.requestId && (s._jobIds || []).includes(body.requestId)) return academyView(user, helpers);
    if (body.requestId) { s._jobIds = s._jobIds || []; s._jobIds.push(body.requestId); }
    s.cash -= cost;
    const st = (a.goals[def.id] = a.goals[def.id] || {});
    st[goal.key] = goal.total;
    return academyView(user, helpers);
  }

  if (action === 'utensil') {
    const countryId = String(body.country || '');
    const c = ACAD_BY_COUNTRY.get(countryId);
    const cs = a.countries[countryId];
    if (!c || !cs) throw err(404, 'País da Academia não encontrado.');
    if (cs.purchasedUtensils >= (ACADEMY.maxUtensils || 4)) throw err(409, 'Você já comprou todos os utensílios deste país.');
    const price = c.nextPrice || 10000;
    if ((s.gold || 0) < price) throw err(409, 'caféOuros insuficientes.');
    if (body.requestId && (s._jobIds || []).includes(body.requestId)) return academyView(user, helpers);
    if (body.requestId) { s._jobIds = s._jobIds || []; s._jobIds.push(body.requestId); }
    s.gold -= price;
    cs.purchasedUtensils += 1;
    cs.utensils += 1;
    return academyView(user, helpers);
  }

  throw err(404, 'Ação da Academia desconhecida.');
}

// ----------------------------------------------------------- Celebração ---

function celebrationView() {
  return { ...clone(CELEBRATION), now: Date.now() };
}

function celebrationClaim(user, helpers) {
  const view = celebrationView();
  if (!(view.status === 'active' && Date.now() >= view.startsAt && Date.now() < view.endsAt)) {
    throw err(409, 'A celebração não está ativa.');
  }
  if (user.state.celebrationClaimed === view.revision) throw err(409, 'O prêmio desta celebração já foi resgatado.');
  user.state.celebrationClaimed = view.revision;
  if (view.prize) grantReward(user, view.prize, 'Celebração', helpers);
  return celebrationView();
}

// ------------------------------------------------------------- Recompensas -

function grantReward(user, reward, source, helpers) {
  const s = user.state;
  if (!reward) return;
  const qty = reward.quantity || 1;
  const K = require('./contract.cjs');
  const G = require('./game.cjs');
  if (reward.kind === 'energy') {
    const max = K.playerState(user, helpers).energy.maximum;
    s.energy = Math.min(max, (s.energy || 0) + qty);
    return;
  }
  if (reward.kind === 'cash') { s.cash = (s.cash || 0) + qty; return; }
  if (reward.kind === 'gold') { s.gold = (s.gold || 0) + qty; return; }
  if (reward.kind === 'xp') { G.grantXp(s, qty, helpers.cfg ? helpers.cfg() : undefined); return; }
  if (reward.kind === 'spice') {
    const id = reward.target || 'salt';
    s.spices = s.spices || {};
    s.spices[id] = (s.spices[id] || 0) + qty;
    return;
  }
  if (reward.kind === 'natal_light') {
    natalState(s).lights += qty;
    return;
  }
  if (reward.kind === 'item') {
    const id = parseInt(reward.target, 10) || 0;
    const def = K.ITEM_BY_ID.get(id);
    if (def && def.kind === 'stove') { G.addUnit(s, id, null, null, false); return; }
    s.rewards = s.rewards || [];
    s.rewards.push({
      id: 'rw_' + Math.random().toString(36).slice(2, 10), kind: 'item', itemId: id,
      target: String(id), name: (def && def.name) || reward.name || 'Presente', quantity: qty,
      count: 1, source, saleGold: Math.round(((def && def.priceGold) || 0) * 0.3),
    });
    return;
  }
}

// ------------------------------------------------------------------ Hooks ---

function onCook(s, recipeId) {
  const recipe = RECIPE_BY_ID.get(recipeId);
  if (!recipe) return;
  if (s.academy) acadAdvance(s, 'cook', recipeId, 1);
  if (s.natal) natalAdvanceGoals(s, 'cook', recipeId, 1);
  if (s.natal) {
    const n = natalState(s);
    for (const r of NATAL.reindeerMissions || []) {
      const goal = (r.goals || []).find(g => g.event === 'cook' && g.target === recipeId);
      if (!goal) continue;
      const st = (n.reindeer[r.id] = n.reindeer[r.id] || {});
      st[goal.key] = Math.min(goal.total, (st[goal.key] || 0) + 1);
    }
  }
}

function onServe(s, recipeId, portions) {
  const recipe = RECIPE_BY_ID.get(recipeId);
  if (s.academy) acadAdvance(s, 'serve', recipeId, portions);
  if (recipe && recipe.category === 'specials') {
    // Servir um prato de Natal rende as chaves do duende responsável.
    const info = (NATAL.dishes || {})[recipeId];
    if (info) addKey(s, info.color, info.keys || 1);
  }
  if (s.natal) {
    natalAdvanceGoals(s, 'serve', recipeId, portions);
    const n = natalState(s);
    for (const r of NATAL.reindeerMissions || []) {
      const goal = (r.goals || []).find(g => g.event === 'serve' && g.target === recipeId);
      if (!goal) continue;
      const st = (n.reindeer[r.id] = n.reindeer[r.id] || {});
      st[goal.key] = Math.min(goal.total, (st[goal.key] || 0) + portions);
    }
  }
}

function setStore(store) { _store = store; }

module.exports = {
  NATAL_MISSIONS, ACADEMY_MISSIONS, natalView, natalAction, academyView, academyAction,
  celebrationView, celebrationClaim, onCook, onServe, setStore,
};
