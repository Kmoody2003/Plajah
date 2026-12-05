// Channel 8.9 Blue Lantern (jazz).
//   npx vite --config jazz-lab.vite.config.mjs  ->  http://127.0.0.1:3343
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
import tailwindcss from '@tailwindcss/vite';

// A second copy (a git worktree, `--port 3349`) gets its own dep cache, and must not ignore its
// own files: a worktree lives under .claude/worktrees, which the main checkout's watcher skips.
const portArg = process.argv.indexOf('--port');
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 3343;
const inWorktree = /[\\/]\.claude[\\/]/.test(process.cwd());

export default defineConfig({
  cacheDir: port === 3343 ? 'node_modules/.vite-jazz-lab' : `node_modules/.vite-jazz-lab-${port}`,
  plugins: [tailwindcss(), {
    // The server root would otherwise load the whole Plajah app (index.html). Serve the lab page at
    // "/" instead — rewritten in place, not redirected, so the address stays the plain origin.
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/jazz-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }, {
    name: 'stub-pwa-register',
    resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
    load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
  }],
  optimizeDeps: { entries: ['jazz-lab.html'] },
  server: { host: '127.0.0.1', port: 3343, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', ...(inWorktree ? [] : ['**/.claude/**']), '**/tests/**', '**/scripts/**'] } },
});
