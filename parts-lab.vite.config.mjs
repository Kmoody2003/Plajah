// Plajah Parts lab (docs/plajah-parts.md): pick a part family, move its sliders, see LODs, collision and sockets,
// hold it on a stand-in character, download the GLB + manifest. Everything builds in the page (no server).
//   npx vite --config parts-lab.vite.config.mjs  ->  http://127.0.0.1:4394/parts-lab.html
//   the shelf (saved parts, organised): http://127.0.0.1:4394/parts-shelf.html
import { defineConfig } from 'vite';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const root = process.cwd();

export default defineConfig({
  root,
  cacheDir: path.join(root, 'node_modules/.vite-parts-lab'),
  plugins: [react(), tailwindcss()],
  build: { rollupOptions: { input: ['parts-lab.html', 'parts-shelf.html'] } },
  optimizeDeps: { entries: ['parts-lab.html', 'parts-shelf.html'] },
  server: { host: '127.0.0.1', port: 4394, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
