import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { defineConfig } from 'vite';
const root = fileURLToPath(new URL('../../', import.meta.url)).replaceAll('\\', '/');
// The stand-in film, with ranges, so the player can jump into it.
const film = (srv) => void srv.middlewares.use('/film.mp4', (q, res) => {
  const p = decodeURIComponent((q.url || '').split('?')[1] || ''); if (!/\.mp4$/.test(p) || !existsSync(p)) { res.statusCode = 404; return res.end(); }
  const n = statSync(p).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : n - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(m ? { 'content-range': `bytes ${a}-${b}/${n}` } : {}) });
  const f = createReadStream(p, { start: a, end: b }); f.pipe(res); res.on('close', () => f.destroy());
});
export default defineConfig({
  root, cacheDir: 'D:/plajah-tmp/vite-fast-lab',
  plugins: [{ name: 'film', configureServer: film }, { name: 'lab-backend', enforce: 'pre', resolveId(s, from) {
    if (/services\/backendService\?real$/.test(s)) return root + 'services/backendService.ts';
    if (/(^|\/)backendService$/.test(s) && /components\/(FastChannelPlayer|tv\/PlajahEpgGuide)\.tsx/.test(from || '')) return root + 'labs/fast-channel/backend.ts';
  } }, react(), tailwindcss()],
  server: { port: 3216, strictPort: true, hmr: { overlay: false }, watch: null }, optimizeDeps: { entries: ['labs/fast-channel/index.html'] },
});
