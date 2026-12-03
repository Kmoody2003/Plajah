// Endless Hour lab: code-driven scenescapes, device signatures, and the breath/phase controls.
//   npx vite --config endless-hour-lab.vite.config.mjs  ->  http://127.0.0.1:3312/endless-hour-lab.html
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-endless-hour-lab',
  plugins: [tailwindcss(), {
    // The server root would otherwise load the whole Plajah app (index.html). Serve the lab page at
    // "/" instead — rewritten in place, not redirected, so the address stays the plain origin.
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/endless-hour-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }],
  optimizeDeps: { entries: ['endless-hour-lab.html'] },
  server: { host: '127.0.0.1', port: 3312, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
