// Project review and the drawing reader on their own, without the rest of the app.
//   npx vite --config plans-lab.vite.config.mjs  ->  http://127.0.0.1:3435/plans-lab.html  (#example opens the example house)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';
export default defineConfig({
  cacheDir: 'node_modules/.vite-plans-lab', plugins: [{ name: 'home', configureServer: s => { s.middlewares.use((q, r, n) => { if (/^\/(index\.html)?(\?|$)/.test(q.url)) { r.statusCode = 302; r.setHeader('Location', '/plans-lab.html'); r.end(); } else n(); }); } }, react(), tailwindcss()],
  define: { __PJ_VERSION__: JSON.stringify('lab'), 'process.env.API_KEY': '""', 'process.env.GEMINI_API_KEY': '""' }, resolve: { dedupe: ['react', 'react-dom', 'three'] },
  optimizeDeps: { entries: ['plans-lab.html'], include: ['three', 'three/webgpu', 'three/tsl', 'pdfjs-dist', 'tesseract.js', 'idb-keyval'] }, worker: { format: 'es' }, publicDir: 'public',
  server: { host: '127.0.0.1', port: 3435, strictPort: true, hmr: { overlay: false }, fs: { strict: false }, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/scripts/**'] } },
});
