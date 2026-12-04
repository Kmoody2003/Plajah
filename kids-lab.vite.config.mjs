// Kids channel lab (K–2 pilot segment).
//   npx vite --config kids-lab.vite.config.mjs  ->  http://127.0.0.1:3330/kids-lab.html
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-kids-lab',
  plugins: [{
    // serve the lab at "/" so the server root does not load the whole Plajah app
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/kids-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }],
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { entries: ['kids-lab.html', 'kids-channel-lab.html'] },
  server: { host: '127.0.0.1', port: 3330, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**'] } },
});
