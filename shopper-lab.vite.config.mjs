// Standalone dev server for the shopper features: Settings → Plans & billing, the store's Saved
// (wishlist, lists, cart) and Orders tabs, and shared-list links. The REAL routes/shopperAccount.ts
// router runs inside this server on an in-memory store (labs/shopper/fixtures.ts) — no Firebase, no Stripe.
//   npx vite --config shopper-lab.vite.config.mjs  ->  http://127.0.0.1:3259/shopper-lab.html
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-shopper-lab',
  plugins: [
    {
      name: 'stub-pwa-register',
      resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
      load: (id) => (id === 'virtual:pwa-register' || id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
    },
    {
      name: 'shopper-lab-api',
      configureServer(server) {
        let appP = null;
        server.middlewares.use(async (req, res, next) => {
          const url = req.url || '/';
          if (url === '/' || url === '/index.html' || url.startsWith('/?')) {
            res.statusCode = 302;
            res.setHeader('Location', `/shopper-lab.html${url.includes('?') ? url.slice(url.indexOf('?')) : ''}`);
            return res.end();
          }
          if (!url.startsWith('/api/store/me') && !url.startsWith('/api/store/shared-lists')) return next();
          appP ||= server.ssrLoadModule('/labs/shopper/fixtures.ts').then(m => m.labApp().app);
          (await appP)(req, res, next);
        });
      },
    },
    react(), tailwindcss(),
  ],
  define: { __PJ_VERSION__: JSON.stringify('lab'), 'process.env.API_KEY': '""', 'process.env.GEMINI_API_KEY': '""' },
  resolve: { alias: { '@': path.resolve('.') }, dedupe: ['react', 'react-dom'] },
  optimizeDeps: { entries: ['shopper-lab.html'] },
  ssr: { external: ['express'] },
  server: { host: '127.0.0.1', port: 3259, strictPort: true, hmr: false, fs: { strict: false }, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
