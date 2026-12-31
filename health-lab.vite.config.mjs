// Heart rate and health records on a made-up account.
//   npx vite --config health-lab.vite.config.mjs  ->  http://127.0.0.1:3352
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-health-lab',
  plugins: [tailwindcss(), {
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/health-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }],
  optimizeDeps: { entries: ['health-lab.html', 'health-hub-lab.html', 'health-trainers-lab.html', 'health-market-lab.html'] },
  server: { host: '127.0.0.1', port: 3352, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
