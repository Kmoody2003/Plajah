// The real Newsstand, outlet website and Publication Studio over example data that lives in memory only.
//   npx vite --config newsstand-lab.vite.config.mjs  ->  http://127.0.0.1:3431/newsstand-lab.html
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const swap = { '/services/publication/periodicalStore.ts': '/labs/newsstand/store.ts', '/components/plan/planClient.ts': '/labs/newsstand/plan.ts' };
export default defineConfig({
  cacheDir: 'node_modules/.vite-newsstand-lab',
  plugins: [
    { name: 'stub-pwa', resolveId: id => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null), load: id => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null) },
    {
      name: 'lab', enforce: 'pre',
      // Nothing here may reach the real database: the two stores the screens write to are swapped for in-memory ones.
      load(id) { const f = id.replace(/\\/g, '/').split('?')[0], k = Object.keys(swap).find(x => f.endsWith(x)); return k ? `export * from '${swap[k]}';` : null; },
      configureServer(s) { s.middlewares.use((req, res, next) => (/^\/(index\.html)?(\?|$)/.test(req.url || '/') ? (res.writeHead(302, { Location: '/newsstand-lab.html' }), res.end()) : next())); },
    },
    react(), tailwindcss(),
  ],
  define: { __PJ_VERSION__: JSON.stringify('lab'), 'process.env.API_KEY': '""', 'process.env.GEMINI_API_KEY': '""' },
  resolve: { alias: { '@': path.resolve('.'), jsmediatags: path.resolve('node_modules/jsmediatags/dist/jsmediatags.min.js') }, dedupe: ['react', 'react-dom', 'three'] },
  optimizeDeps: { entries: ['newsstand-lab.html'] },
  worker: { format: 'es' }, publicDir: false,
  build: { rollupOptions: { input: 'newsstand-lab.html' } },
  server: { host: '127.0.0.1', port: 3431, strictPort: true, hmr: false, fs: { strict: false }, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/scripts/**'] } },
});
