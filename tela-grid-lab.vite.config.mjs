// Tela workbook lab: the Grid device's workbook UI (components/tela/TelaWorkbook) on a sample workbook.
//   npx vite --config tela-grid-lab.vite.config.mjs  ->  http://127.0.0.1:3306/tela-grid-lab.html
import { defineConfig } from 'vite';
import path from 'node:path';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-tela-grid-lab',
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.resolve('.') }, dedupe: ['react', 'react-dom'] },
  optimizeDeps: { entries: ['tela-grid-lab.html'] },
  server: { host: '127.0.0.1', port: 3306, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
