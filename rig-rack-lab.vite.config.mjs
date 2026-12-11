// Rig Rack lab — the real RigRackEditor + FxChainHost on a synthesized DI guitar / bass / synth,
// playable live, with a live-vs-offline render check:
//   npx vite --config rig-rack-lab.vite.config.mjs  ->  http://127.0.0.1:3207/rig-rack-lab.html
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  // node_modules is a junction onto C: (nearly full): keep the dep cache on D:.
  cacheDir: 'D:/plajah-tmp/vite-cache/rig-rack-lab',
  plugins: [react(), tailwindcss()],
  build: { assetsInlineLimit: (filePath) => (filePath.endsWith('.worklet.js') ? false : undefined) },
  optimizeDeps: { entries: ['rig-rack-lab.html'] },
  // hmr off: other sessions edit sources constantly, and every edit would reload the lab.
  server: { host: '127.0.0.1', port: 3207, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
