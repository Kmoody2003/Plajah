// Pulse lab: a playable demo of channel 8.3 (docs/pulse/pulse-channel-spec.md).
//   npx vite --config pulse-lab.vite.config.mjs  ->  http://127.0.0.1:3318/
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-pulse-lab',
  publicDir: false,
  plugins: [{
    // Serve the lab page at "/" instead of the whole Plajah app (index.html).
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/pulse-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }],
  optimizeDeps: { entries: ['pulse-lab.html'] },
  build: { rollupOptions: { input: 'pulse-lab.html' } },
  server: { host: '127.0.0.1', port: 3318, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
