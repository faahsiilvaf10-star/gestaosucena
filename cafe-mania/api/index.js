'use strict';
// Entrada serverless (Vercel): reutiliza o servidor HTTP do jogo sem listen().
// O estado vive no Supabase (cafe_game_state); a cada cold start o snapshot é
// carregado antes do primeiro atendimento (store.whenReady no handler).
const { handler } = require('../server/index.cjs');

module.exports = handler;
