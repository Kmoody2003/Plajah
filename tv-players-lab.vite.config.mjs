// Live TV+ players for 8.3 and 8.4.
//   npx vite --config tv-players-lab.vite.config.mjs  ->  http://127.0.0.1:3320/tv-players-lab.html
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-tv-players-lab',
  plugins: [tailwindcss(), {
    // The server root would otherwise load the whole Plajah app (index.html). Serve the lab page at
    // "/" instead — rewritten in place, not redirected, so the address stays the plain origin.
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/tv-players-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }],
  optimizeDeps: { entries: ['tv-players-lab.html'] },
  server: { host: '127.0.0.1', port: 3320, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
