// Chora Modular lab — the real ModularCanvas driving a real instrument worklet (plajah-audio,
// pa_modular_load) and a real Modular FX insert (Pressing kind 60) on a looping groove:
//   node node_modules/vite/bin/vite.js --config modular-lab.vite.config.mjs  ->  http://127.0.0.1:3209/modular-lab.html
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  // node_modules is a junction onto C: (nearly full): keep the dep cache on D:.
  cacheDir: 'D:/plajah-tmp/vite-cache/modular-lab',
  plugins: [react(), tailwindcss()],
  build: { assetsInlineLimit: (filePath) => (filePath.endsWith('.worklet.js') ? false : undefined) },
  optimizeDeps: { entries: ['modular-lab.html'] },
  server: { host: '127.0.0.1', port: 3209, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**', '**/rust/**'] } },
});
