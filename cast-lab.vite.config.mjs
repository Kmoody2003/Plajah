// Plajah Cast lab. The REAL Cast sheet (components/casting/CastingHubModal) + REAL cast service over a
// fake page with a playing <audio>. Firebase auth, the TV receiver mesh and the player context are
// shimmed: two fake Plajah TVs, sends are logged to window.__castLab.
//   npx vite --config cast-lab.vite.config.mjs  ->  http://127.0.0.1:3291/cast-lab.html
import { defineConfig } from 'vite';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const root = process.cwd();
const SHIMS = {
  [path.join(root, 'services', 'backendService')]: path.join(root, 'labs/cast/backendShim.ts'),
  [path.join(root, 'services', 'tv', 'tvReceiverService')]: path.join(root, 'labs/cast/tvShim.ts'),
  [path.join(root, 'contexts', 'GlobalPlayerContext')]: path.join(root, 'labs/cast/playerShim.ts'),
};
const shims = () => ({
  name: 'cast-lab-shims',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || !source.startsWith('.')) return null;
    const abs = path.resolve(path.dirname(importer.split('?')[0]), source).replace(/\.(ts|tsx|js)$/, '');
    return SHIMS[abs] || null;
  },
});

export default defineConfig({
  plugins: [shims(), react(), tailwindcss()],
  optimizeDeps: { entries: ['cast-lab.html'] },
  server: { host: '127.0.0.1', port: 3291, strictPort: true, watch: { ignored: watchIgnored } },
});
