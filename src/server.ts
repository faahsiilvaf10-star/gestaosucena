import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

/* ------------------------------------------------------------------ */
/* Café Mania embutido (mesma origem, sem subdomínio):                 */
/* - este servidor sobe ele como processo filho na porta interna e     */
/* - em runtime sem Node (ex.: Cloudflare), o jogo precisa estar       */
/* ------------------------------------------------------------------ */

type NodeFns = {
  fs: typeof import('node:fs');
  path: typeof import('node:path');
  cp: typeof import('node:child_process');
  url: typeof import('node:url');
};
let nodeFnsPromise: Promise<NodeFns | null> | undefined;

function loadNode(): Promise<NodeFns | null> {
  if (!nodeFnsPromise) {
    nodeFnsPromise = (async () => {
      try {
        const [fs, path, cp, url] = await Promise.all([
          import('node:fs'),
          import('node:path'),
          import('node:child_process'),
          import('node:url'),
        ]);
        return { fs, path, cp, url };
      } catch {
        return null;
      }
    })();
  }
  return nodeFnsPromise;
}

function cafeInternalPort(): string {
}

function cafeExternalBase(): string {
  if (v) return v.replace(/\/$/, '');
  // Produção: o jogo roda em container próprio (processo Node persistente com
  // WebSocket) e o iframe vai direto para ele. Em dev, fica embutido aqui.
  if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
  }
  return '';
}

async function resolveCafeDir(): Promise<string | null> {
  const node = await loadNode();
  if (!node) return null;
  if (typeof process === 'undefined' || !process.cwd) return null;
  const candidates = [
  ];
  for (const dir of candidates) {
    try {
      if (node.fs.existsSync(node.path.join(dir, 'server', 'index.cjs'))) return dir;
    } catch {}
  }
  return null;
}

const cafeGlobal = globalThis as any;

async function ensureCafeChild(): Promise<string | null> {
  const external = cafeExternalBase();
  if (external) return external;
  const node = await loadNode();
  if (!node || typeof process === 'undefined' || !process.cwd) return null;
  if (cafeGlobal.__cafeChild && cafeGlobal.__cafeChild.exitCode === null) return `http://127.0.0.1:${cafeInternalPort()}`;
  cafeGlobal.__cafeChild = null;

  const cafeDir = await resolveCafeDir();
  if (!cafeDir) return null;
  const entry = node.path.join(cafeDir, 'server', 'index.cjs');
  // Mesmo segredo que o cafe-sso.ts assina com: ambiente -> .env -> reserva de dev.
  if (!secret) {
    try {
      const txt = node.fs.readFileSync(node.path.join(process.cwd(), '.env'), 'utf8');
      if (m) secret = m[1].trim().replace(/^["']|["']$/g, '');
    } catch {}
  }
  if (!secret) {
    secret = 'e94a6f3e738188ed98b6a79f2e92ea87c557687c987981ddff2586e1a499cde6';
  }
  if (!secret) {
    return null;
  }
  const spawnChild = () => {
    try {
      const child = node.cp.spawn(process.execPath, [entry], {
        cwd: cafeDir,
        env: {
          ...process.env,
          PORT: cafeInternalPort(),
          HOST: '127.0.0.1',
        },
        stdio: ['ignore', 'inherit', 'inherit'],
      });
      cafeGlobal.__cafeChild = child;
      child.on('exit', () => {
        if (cafeGlobal.__cafeChild === child) cafeGlobal.__cafeChild = null;
        if (!cafeGlobal.__cafeShuttingDown) {
          setTimeout(() => { void ensureCafeChild(); }, 3000).unref?.();
        }
      });
    } catch (e) {
      cafeGlobal.__cafeChild = null;
    }
  };
  spawnChild();
  if (typeof process !== 'undefined' && typeof process.on === 'function') {
    process.on('exit', () => {
      cafeGlobal.__cafeShuttingDown = true;
      try { cafeGlobal.__cafeChild?.kill(); } catch {}
    });
  }
  return `http://127.0.0.1:${cafeInternalPort()}`;
}

async function cafeUpstreamPath(url: URL, request?: Request): Promise<string | null> {
  const p = url.pathname;
  if (p === '/game/ws') return p;
  // Arquivos de raiz que o HTML do jogo carrega por caminho absoluto.
  // Exclusivos do jogo: sempre proxy. Compartilhados (manifest/favicon) existem nos
  // dois apps — só proxy quando o referer é do jogo. /sw.js NÃO é proxied para evitar
  // conflito com o PWA do GestãoSucena na mesma origem.
  const sharedRoot = new Set(['/manifest.json', '/favicon.ico']);
  if (gameOnlyRoot.has(p)) return p;
  if (sharedRoot.has(p)) {
    const ref = request?.headers.get('referer') || '';
    if (fromGame) return p;
    const node = await loadNode();
    if (node && typeof process !== 'undefined' && process.cwd) {
      try {
        const cafeDir = await resolveCafeDir();
        if (cafeDir) {
          const rel = decodeURIComponent(p);
          const inGame = node.fs.existsSync(node.path.join(cafeDir, 'public', rel));
          const inGestao = node.fs.existsSync(node.path.join(process.cwd(), 'public', rel));
          if (inGame && !inGestao) return p;
        }
      } catch {}
    }
    return null;
  }
  // Páginas SPA do jogo. As sem conflito com o GestãoSucena vão direto.
  // /admin conflita com o admin do GestãoSucena: só proxy em contexto do jogo.
  const gameOnlyPages = ['/conta', '/convite', '/cadastro/confirmar', '/lista/confirmar', '/senha', '/termos', '/privacidade', '/conduta'];
  if (gameOnlyPages.some((r) => p === r || p.startsWith(r + '/'))) return p;
  if (p === '/admin' || p.startsWith('/admin/')) {
    const ref = request?.headers.get('referer') || '';
    if (fromGame) return p;
  }
  if (p.startsWith('/assets/')) {
    const node = await loadNode();
    if (!node || typeof process === 'undefined' || !process.cwd) return null;
    try {
      const cafeDir = await resolveCafeDir();
      if (!cafeDir) return null;
      const rel = decodeURIComponent(p);
      const inGame = node.fs.existsSync(node.path.join(cafeDir, 'public', rel));
      const inGestao = node.fs.existsSync(node.path.join(process.cwd(), 'public', rel));
      // Assets que existem nos dois: o do GestãoSucena tem prioridade.
      if (inGame && !inGestao) return p;
    } catch {}
    return null;
  }
  return null;
}

// Sobe o processo do jogo já na carga do módulo (em dev o proxy do Vite pode
// atender antes do primeiro request SSR chegar a este fetch).
void ensureCafeChild();

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      const upstreamPath = await cafeUpstreamPath(url, request);
      if (upstreamPath !== null) {
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
