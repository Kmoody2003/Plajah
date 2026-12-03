// Channel 8.8 Vigor.
//   npx vite --config vigor-lab.vite.config.mjs  ->  http://127.0.0.1:3341
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-vigor-lab',
  plugins: [tailwindcss(), {
    // The server root would otherwise load the whole Plajah app (index.html). Serve the lab page at
    // "/" instead — rewritten in place, not redirected, so the address stays the plain origin.
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/vigor-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    // Production serves /api/fetch-rss from server.ts. The lab answers it for the channel's three feeds only.
    name: 'lab-health-feeds',
    configureServer(server) {
      server.middlewares.use('/api/fetch-rss', async (req, res) => {
        const url = new URL(req.url, 'http://lab').searchParams.get('url') ?? '';
        const allowed = ['https://tools.cdc.gov/', 'https://www.fda.gov/', 'https://www.who.int/'].some((h) => url.startsWith(h));
        if (!allowed) { res.statusCode = 403; return res.end('not a lab feed'); }
        try {
          const upstream = await fetch(url, { headers: { 'User-Agent': 'Plajah-Podcast-Bot/1.0' }, signal: AbortSignal.timeout(20000) });
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', 'application/xml; charset=utf-8');
          res.end(await upstream.text());
        } catch (e) { res.statusCode = 502; res.end(String(e)); }
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }],
  optimizeDeps: { entries: ['vigor-lab.html'] },
  server: { host: '127.0.0.1', port: 3341, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
