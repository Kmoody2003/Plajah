// Opus 8.4 lab: Grand Concert Hall Classical & Generative Symphonic Channel.
//   npm run lab:opus  ->  http://127.0.0.1:3319/
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-opus-lab',
  publicDir: false,
  plugins: [{
    name: 'opus-lab-root-and-scores',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // Serve the on-platform 3,292-score public-domain catalog right inside the lab!
        if (req.url === '/scores/catalog.json') {
          const catalogPath = path.resolve(process.cwd(), 'public/scores/catalog.json');
          if (fs.existsSync(catalogPath)) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            fs.createReadStream(catalogPath).pipe(res);
            return;
          }
        }
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/opus-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }],
  optimizeDeps: { entries: ['opus-lab.html'] },
  build: { rollupOptions: { input: 'opus-lab.html' } },
  server: {
    host: '127.0.0.1',
    port: 3319,
    strictPort: true,
    hmr: false,
    watch: {
      ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'],
    },
  },
});
