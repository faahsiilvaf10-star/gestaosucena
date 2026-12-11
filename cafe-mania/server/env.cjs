'use strict';
// Carrega .env da raiz se existir (sem dependências). Variáveis do ambiente têm prioridade.
const fs = require('fs');
const path = require('path');
try {
  const file = path.join(__dirname, '..', '.env');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)?\s*$/);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
        process.env[m[1]] = (m[2] || '').replace(/^["']|["']$/g, '');
      }
    }
  }
} catch {}
