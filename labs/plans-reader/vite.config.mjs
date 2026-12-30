// Standalone dev server for the drawing reader, on its own with the built-in sheets.
//   npx vite --config labs/plans-reader/vite.config.mjs  ->  http://127.0.0.1:3433/labs/plans-reader/
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from '../../vite.watch-ignore.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export default defineConfig({
  root, cacheDir: path.join(root, 'node_modules/.vite-plans-reader'), plugins: [react(), tailwindcss()], resolve: { alias: { '@': root }, dedupe: ['react', 'react-dom'] }, optimizeDeps: { entries: ['labs/plans-reader/index.html'] }, worker: { format: 'es' }, publicDir: false,
  server: { host: '127.0.0.1', port: 3433, strictPort: true, hmr: false, fs: { strict: false }, watch: { ignored: [watchIgnored] } },
});
