// Chora Teach Me to Play — Guide Play lab:  npx vite --config guide-play-lab.vite.config.mjs
//   -> http://127.0.0.1:3321/guide-play-lab.html
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

export default defineConfig({
  cacheDir: 'node_modules/.vite-guide-play-lab',
  plugins: [react(), tailwindcss()],
  define: { __PJ_VERSION__: JSON.stringify('lab'), 'process.env.API_KEY': '""', 'process.env.GEMINI_API_KEY': '""' },
  resolve: { alias: { '@': path.resolve('.') } },
  optimizeDeps: { entries: ['guide-play-lab.html'] },
  server: { host: '127.0.0.1', port: 3321, strictPort: true, open: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
