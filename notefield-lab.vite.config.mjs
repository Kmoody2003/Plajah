// NoteField lab: note-seeded visuals + the VJ council show, without audio.
//   npx vite --config notefield-lab.vite.config.mjs  ->  http://127.0.0.1:3322/notefield-lab.html
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  cacheDir: 'node_modules/.vite-notefield-lab',
  plugins: [tailwindcss(), {
    // The server root would otherwise load the whole Plajah app (index.html). Serve the lab page at
    // "/" instead — rewritten in place, not redirected, so the address stays the plain origin.
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/notefield-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }],
  optimizeDeps: { entries: ['notefield-lab.html'] },
  server: { host: '127.0.0.1', port: 3322, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
