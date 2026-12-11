'use strict';
/** Expansão do café — mesma matemática do cliente real.
 *
 * O cliente (`expansionCards`) mostra os degraus de `room.expansions` cujo
 * `floorX + 1 > tilesX` ou `floorY + 1 > tilesY`; o primeiro é o comprável.
 * `floorX/floorY` são as dimensões internas do piso; a sala tem uma parede em
 * volta, então `tilesX = floorX + 1` e `tilesY = floorY + 1`.
 *
 * O snapshot precisa devolver `tilesX/tilesY` já crescidos e `expansion`
 * apontando para o próximo degrau. O `POST /room/expand` recebe
 * `{ payment: "gold"|"cash" }` e cobra `priceGold`/`priceCash` do degrau.
 */
const CFG = require('./data/room-config.json');

const TIERS = Array.isArray(CFG.expansions) ? CFG.expansions : [];
const BASE_X = CFG.tilesX || 8;
const BASE_Y = CFG.tilesY || 10;

function currentTiles(state) {
  const room = (state && state.room) || {};
  if (Number.isInteger(room.tilesX) && Number.isInteger(room.tilesY)) {
    return { tilesX: room.tilesX, tilesY: room.tilesY };
  }
  // Migração: o contador antigo `expansions` registrava compras que nunca
  // mudavam o tamanho. Cada compra vira um degrau real a partir do 7x9.
  let idx = 0;
  if (Number.isInteger(room.expansions) && room.expansions > 0) {
    idx = Math.min(TIERS.length - 1, room.expansions);
  }
  const tier = TIERS[idx];
  return {
    tilesX: Math.max(BASE_X, tier ? tier.floorX + 1 : BASE_X),
    tilesY: Math.max(BASE_Y, tier ? tier.floorY + 1 : BASE_Y),
  };
}

/** Próximo degrau comprável no formato exato que o cliente espera. */
function nextExpansion(state) {
  const { tilesX, tilesY } = currentTiles(state);
  const idx = TIERS.findIndex(t => t.floorX + 1 > tilesX || t.floorY + 1 > tilesY);
  if (idx < 0) return null;
  return { ...TIERS[idx], step: idx + 1, steps: TIERS.length };
}

/** Compra o próximo degrau. Devolve `{ ok, status, message }`. */
function purchase(state, payment, level) {
  const tier = nextExpansion(state);
  if (!tier) return { ok: false, status: 409, message: 'Seu café já está no tamanho máximo.' };
  if (payment === 'cash') {
    if ((state.cash || 0) < tier.priceCash) {
      return { ok: false, status: 409, message: 'caféGranas insuficientes.' };
    }
    state.cash -= tier.priceCash;
  } else if (payment === 'gold') {
    if ((level || 1) < tier.level) {
      return { ok: false, status: 409, message: `Você precisa do nível ${tier.level} para esta expansão.` };
    }
    if ((state.gold || 0) < tier.priceGold) {
      return { ok: false, status: 409, message: 'caféOuros insuficientes.' };
    }
    state.gold -= tier.priceGold;
  } else {
    return { ok: false, status: 400, message: 'Forma de pagamento inválida.' };
  }
  const room = state.room || (state.room = {});
  room.tilesX = tier.floorX + 1;
  room.tilesY = tier.floorY + 1;
  delete room.expansions;
  return { ok: true, tier };
}

module.exports = { currentTiles, nextExpansion, purchase, TIERS, BASE_X, BASE_Y };
