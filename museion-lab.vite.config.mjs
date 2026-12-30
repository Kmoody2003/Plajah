// Standalone dev server for Museion peer review + Integrity Desk, with the real routes over an in-memory store.
//   npx vite --config museion-lab.vite.config.mjs  ->  http://127.0.0.1:3421/museion-lab.html
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-museion-lab',
  plugins: [
    {
      name: 'stub-pwa-register',
      resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
      load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
    },
    {
      // The root index.html is the whole Plajah app, which this lab can't run. Send / to the lab page.
      name: 'lab-root-redirect',
      async configureServer(server) {
        let api;
        server.middlewares.use(async (req, res, next) => {
          if (!/^\/api\/(museion|museum\/reports)/.test(req.url ?? '')) return next();
          try { api ??= server.ssrLoadModule('/labs/museion/server.ts').then(m => m.createLabApi()); (await api)(req, res, next); } catch (e) { next(e); }
        });
        // The app's reader fetches free books through /api/proxy. The lab only allows Project Gutenberg.
        server.middlewares.use('/api/proxy', async (req, res) => {
          try {
            const u = new URL(new URL(req.url, 'http://x').searchParams.get('url'));
            if (!/^(www\.)?gutenberg\.org$/.test(u.hostname)) throw new Error('not allowed');
            const r = await fetch(u);
            res.statusCode = r.status; res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
            res.end(Buffer.from(await r.arrayBuffer()));
          } catch (e) { res.statusCode = 400; res.end(String(e.message)); }
        });
        server.middlewares.use((req, res, next) => {
          const url = req.url || '/';
          if (url === '/' || url === '/index.html' || url.startsWith('/?')) {
            res.statusCode = 302;
            res.setHeader('Location', '/museion-lab.html');
            res.end();
            return;
          }
          next();
        });
      },
    },
    // LAB_LITE=1 builds without the full Tutto editor, which needs more memory than a check should use.
    process.env.LAB_LITE && { name: 'lab-lite', enforce: 'pre', load: (id) => (/\/components\/tela\/TelaView\.tsx$/.test(id.replace(/\\/g, '/')) ? 'export default () => null;' : null) },
    react(), tailwindcss(),
  ],
  define: { __PJ_VERSION__: JSON.stringify('lab'), 'process.env.API_KEY': '""', 'process.env.GEMINI_API_KEY': '""' },
  resolve: { alias: { '@': path.resolve('.'), jsmediatags: path.resolve('node_modules/jsmediatags/dist/jsmediatags.min.js') }, dedupe: ['react', 'react-dom', 'three'] },
  optimizeDeps: { entries: ['museion-lab.html'], include: ['three', 'three/webgpu', 'three/tsl', 'three/addons/objects/SkyMesh.js', 'three/addons/environments/RoomEnvironment.js', 'three/addons/utils/BufferGeometryUtils.js'] },
  worker: { format: 'es' },
  publicDir: false,
  build: { rollupOptions: { input: 'museion-lab.html' } },
  server: { host: '127.0.0.1', port: 3421, strictPort: true, hmr: false, fs: { strict: false }, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/scripts/**'] } },
});
