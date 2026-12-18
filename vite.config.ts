// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  vite: {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion)
    },
    // Café Mania embutido (mesma origem): em dev o Vite faz o proxy para o
    // processo interno do jogo (porta 3001, subido pelo plugin acima).
    // Em produção quem faz esse papel é o wrapper em src/server.ts.
    server: {
      proxy: {
        // NOTA: /cafe-mania/* (prefixo) é tratado pelo wrapper em src/server.ts
        // (em dev e em produção); aqui ficam as rotas absolutas que o jogo
        // carrega por caminho próprio (HTML/WS/assets raiz).
        '/api/coffe': { target: 'http://127.0.0.1:3001', changeOrigin: true },
        '/game/ws': { target: 'http://127.0.0.1:3001', ws: true, changeOrigin: true },
        '/play': { target: 'http://127.0.0.1:3001', changeOrigin: true },
        // Raiz exclusiva do jogo (carregada pelo /play). Não existe no GestãoSucena.
        '/session-bridge.js': { target: 'http://127.0.0.1:3001', changeOrigin: true },
        '/boot-watchdog.js': { target: 'http://127.0.0.1:3001', changeOrigin: true },
        '/cafe-close.js': { target: 'http://127.0.0.1:3001', changeOrigin: true },
        '/foods': { target: 'http://127.0.0.1:3001', changeOrigin: true },
        // Manifest/favicon existem nos dois apps: proxy só quando vier do jogo.
        '/manifest.json': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: true,
          bypass: (req: any) => {
            const ref = String(req.headers?.referer || '');
            const fromGame = /\/play(\?|#|$)|\/cafe-mania(\/|\?|#|$)/.test(ref);
            if (fromGame) return undefined;
            const p = (req.url || '').split('?')[0];
            const inGestao = fs.existsSync(path.join(process.cwd(), 'public', p));
            const inGame = fs.existsSync(path.join(process.cwd(), 'cafe-mania', 'public', p));
            return inGame && !inGestao ? undefined : false;
          },
        },
        '/favicon.ico': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: true,
          bypass: (req: any) => {
            const ref = String(req.headers?.referer || '');
            const fromGame = /\/play(\?|#|$)|\/cafe-mania(\/|\?|#|$)/.test(ref);
            if (fromGame) return undefined;
            const p = (req.url || '').split('?')[0];
            const inGestao = fs.existsSync(path.join(process.cwd(), 'public', p));
            const inGame = fs.existsSync(path.join(process.cwd(), 'cafe-mania', 'public', p));
            return inGame && !inGestao ? undefined : false;
          },
        },
        '/assets': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: true,
          bypass: (req: any) => {
            const p = (req.url || '').split('?')[0];
            const inGestao = fs.existsSync(path.join(process.cwd(), 'public', p));
            const inGame = fs.existsSync(path.join(process.cwd(), 'cafe-mania', 'public', p));
            // undefined = proxia p/ o jogo; false = serve local (asset do GestãoSucena)
            return inGame && !inGestao ? undefined : false;
          },
        },
      },
    },
    build: {
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) {
              return 'charts';
            }
            if (id.includes('node_modules/exceljs') || id.includes('node_modules/xlsx')) {
              return 'excel-vendor';
            }
            if (id.includes('node_modules/jspdf') || id.includes('node_modules/jspdf-autotable') || id.includes('node_modules/html2canvas')) {
              return 'pdf-vendor';
            }
          }
        }
      }
    },
    plugins: [
        generateVersionPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        manifest: {
          name: 'App Motorista - Gestão Sucena',
          short_name: 'Sucena Motorista',
          description: 'Gestão operacional de frota',
          theme_color: '#10b981', // Tailwind emerald-500
          background_color: '#ffffff',
          display: 'standalone',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png'
            }
          ]
        },
        workbox: {
          // O jogo (mesma origem) nunca deve cair no App Shell/PWA do sistema.
          navigateFallbackDenylist: [/^\/api\/coffe/, /^\/game\/ws/, /^\/cafe-mania/, /^\/play$/],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,json}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'supabase-cache',
                expiration: {
                  maxEntries: 100,
                  maxAgeSeconds: 60 * 60 * 24 * 7 // 7 days
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            }
          ]
        }
      })
    ]
  }
});
