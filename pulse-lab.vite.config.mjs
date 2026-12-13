// Pulse lab: a playable demo of channel 8.3 (docs/pulse/pulse-channel-spec.md).
//   npx vite --config pulse-lab.vite.config.mjs  ->  http://127.0.0.1:3318/
import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { createReadStream, existsSync, statSync } from 'node:fs';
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
      // The sample library while it is only on this machine (services/pulse/samples.ts):
      // /pulse-samples/v1/... -> D:/plajah-tmp/pulse-samples/v1/... (PULSE_SAMPLES_DIR overrides).
      const root = resolve(process.env.PULSE_SAMPLES_DIR || 'D:/plajah-tmp/pulse-samples');
      server.middlewares.use('/pulse-samples', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
        const file = resolve(root, rel);
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : file.endsWith('.ogg') ? 'audio/ogg' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }],
  optimizeDeps: { entries: ['pulse-lab.html'] },
  build: { rollupOptions: { input: 'pulse-lab.html' } },
  server: { host: '127.0.0.1', port: 3318, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
