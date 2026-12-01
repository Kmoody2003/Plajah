// Standalone dev server for the support features: the Aria Support chat, Settings → Help & support and Admin → Support
// The REAL routes/support.ts
// router runs inside this server on an in-memory store (labs/support/fixtures.ts) — no Firebase, no model.
//   npx vite --config support-lab.vite.config.mjs  ->  http://127.0.0.1:3263/support-lab.html
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-support-lab',
  plugins: [
    {
      name: 'stub-pwa-register',
      resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
      load: (id) => (id === 'virtual:pwa-register' || id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
    },
    {
      name: 'support-lab-api',
      configureServer(server) {
        let appP = null;
        server.middlewares.use(async (req, res, next) => {
          const url = req.url || '/';
          if (url === '/' || url === '/index.html' || url.startsWith('/?')) {
            res.statusCode = 302;
            res.setHeader('Location', `/support-lab.html${url.includes('?') ? url.slice(url.indexOf('?')) : ''}`);
            return res.end();
          }
          if (!url.startsWith('/api/support')) return next();
          appP ||= server.ssrLoadModule('/labs/support/fixtures.ts').then(m => m.labApp().app);
          (await appP)(req, res, next);
        });
      },
    },
    react(), tailwindcss(),
  ],
  define: { __PJ_VERSION__: JSON.stringify('lab'), 'process.env.API_KEY': '""', 'process.env.GEMINI_API_KEY': '""' },
  resolve: { alias: { '@': path.resolve('.') }, dedupe: ['react', 'react-dom'] },
  optimizeDeps: { entries: ['support-lab.html'] },
  ssr: { external: ['express'] },
  server: { host: '127.0.0.1', port: 3263, strictPort: true, hmr: false, fs: { strict: false }, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
