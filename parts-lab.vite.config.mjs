// Plajah Parts lab (docs/plajah-parts.md): pick a part family, move its sliders, see LODs, collision and sockets,
// hold it on a stand-in character, download the GLB + manifest. Everything builds in the page (no server).
//   npx vite --config parts-lab.vite.config.mjs  ->  http://127.0.0.1:4394/parts-lab.html
//   the shelf (saved parts, organised): http://127.0.0.1:4394/parts-shelf.html
//   the 3D asset lab (buildings from design sheets, trees, tiled materials): http://127.0.0.1:4394/asset-lab.html
import { defineConfig } from 'vite';
import path from 'node:path';
import fs from 'node:fs';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const root = process.cwd();
// the Ironport design sheets the asset lab compares buildings against (Kenne's asset package, outside the repo)
const IRONPORT_DIR = 'D:\\plajah game assets deign from promtps\\racer\\ironport-complete';
const ironportSheets = {
  name: 'ironport-sheets',
  configureServer(server) {
    server.middlewares.use('/ironport-assets', (req, res, next) => {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
      const full = path.resolve(IRONPORT_DIR, rel);
      if (!full.startsWith(path.resolve(IRONPORT_DIR)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { next(); return; }
      res.setHeader('Content-Type', full.endsWith('.webp') ? 'image/webp' : full.endsWith('.png') ? 'image/png' : 'image/jpeg');
      fs.createReadStream(full).pipe(res);
    });
  },
};

export default defineConfig({
  root,
  cacheDir: path.join(root, 'node_modules/.vite-parts-lab'),
  plugins: [react(), tailwindcss(), ironportSheets],
  build: { rollupOptions: { input: ['parts-lab.html', 'parts-shelf.html', 'asset-lab.html'] } },
  optimizeDeps: { entries: ['parts-lab.html', 'parts-shelf.html', 'asset-lab.html'] },
  server: { host: '127.0.0.1', port: 4394, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
