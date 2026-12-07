// Chora Discover lab: the Discover home, the Radio dial and the artist "elsewhere" panel against LIVE
// Audius data, with a stub player (no Firebase, no audio engine).
//   npx vite --config chora-discover-lab.vite.config.mjs  ->  http://127.0.0.1:3341
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const stub = (f) => path.resolve('labs/chora-discover', f);
export default defineConfig({
  cacheDir: 'node_modules/.vite-chora-discover-lab',
  plugins: [react(), tailwindcss(), {
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/chora-discover-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }, {
    // Swap app-wide singletons for lab stubs: the player (records plays) and the taste vector (no sign-in).
    name: 'chora-discover-stubs',
    enforce: 'pre',
    resolveId(id) {
      if (/contexts\/GlobalPlayerContext$/.test(id)) return stub('playerStub.tsx');
      if (/services\/tasteService$/.test(id)) return stub('tasteStub.ts');
      return null;
    },
  }],
  optimizeDeps: { noDiscovery: true, entries: [], include: ['react', 'react/jsx-dev-runtime', 'react-dom/client', 'lucide-react'] },
  server: { host: '127.0.0.1', port: 3341, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
