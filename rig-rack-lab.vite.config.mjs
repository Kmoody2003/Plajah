// Rig Rack lab — the real RigRackEditor + FxChainHost on a FULGUR guitar played DI (or a bass / synth sketch),
// playable live, with a live-vs-offline render check:
//   npx vite --config rig-rack-lab.vite.config.mjs  ->  http://127.0.0.1:3207/rig-rack-lab.html
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  // node_modules is a junction onto C: (nearly full): keep the dep cache on D:.
  cacheDir: 'D:/plajah-tmp/vite-cache/rig-rack-lab',
  plugins: [
    react(), tailwindcss(),
    // '/' is the lab too: the app's own index.html would load the whole site (and its PWA import,
    // which this lab doesn't serve) the moment the preview opens on the server root.
    { name: 'rig-rack-lab-root', configureServer(server) { server.middlewares.use((req, _res, next) => { const [path, q] = (req.url ?? '').split('?'); if (path === '/' || path === '/index.html') req.url = '/rig-rack-lab.html' + (q ? '?' + q : ''); next(); }); } },
  ],
  build: { assetsInlineLimit: (filePath) => (filePath.endsWith('.worklet.js') ? false : undefined) },
  optimizeDeps: { entries: ['rig-rack-lab.html'] },
  // hmr off: other sessions edit sources constantly, and every edit would reload the lab.
  server: { host: '127.0.0.1', port: 3207, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
