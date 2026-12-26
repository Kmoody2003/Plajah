// Pool. Dev: node node_modules/vite/bin/vite.js --config games/pool/vite.config.mjs   Build: the same with `build`.
// The dev server also runs the real game server (/api/gamer) on an in-memory store and the live link, so two tabs can play each other:
//   http://localhost:3372/?as=ann   and   http://localhost:3372/?as=ben   (sign-in is the name; nothing leaves this computer)
//   POST /__lab?skip=60000 moves the match clock on, for tests.
import { defineConfig } from 'vite';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import express from 'express';
const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), pub = path.resolve(here, '../../public'), repo = path.resolve(here, '../..'), LIVE = 3373;
const lab = { name: 'pool-online-lab', apply: 'serve', configureServer: async (server) => {
  const load = (f) => server.ssrLoadModule(path.resolve(repo, f)), [{ createGamerRouter }, { memoryGamerStore }, { startRealtimeServer }] = await Promise.all(['routes/gamerNet.ts', 'services/gamerNet/store.ts', 'services/realtime/server.ts'].map(load));
  const ticketSecret = randomBytes(24).toString('hex'), resultSecret = randomBytes(24).toString('hex'), app = express(); let skip = 0;
  const rt = await startRealtimeServer({ port: LIVE, host: '127.0.0.1', ticketSecret, postResult: async () => true }).catch((e) => { console.warn('[pool] no live link:', e.message); return null; }); server.httpServer?.once('close', () => { void rt?.close(); });
  app.post('/__lab', (q, r) => { skip += Number(q.query.skip) || 0; r.json({ skip }); });
  app.use('/api/gamer', express.json({ limit: '8kb' }), createGamerRouter({ store: memoryGamerStore(), now: () => Date.now() + skip, verify: async (t) => (t.startsWith('tok-') ? t.slice(4) : null), userCard: async (u) => ({ name: u[0].toUpperCase() + u.slice(1) }), isAdmin: async (u) => u === 'admin', ...(rt ? { realtime: { ticketSecret, resultSecret, urls: [`ws://127.0.0.1:${LIVE}`] } } : {}) })); server.middlewares.use(app);
} };
export default defineConfig(({ command }) => ({
  root: here, base: command === 'build' ? '/games/pool/play/' : '/', publicDir: command === 'build' ? false : pub, cacheDir: 'D:/plajah-tmp/vite-pool', plugins: [lab],
  server: { port: 3372, strictPort: true, fs: { allow: [path.resolve(here, '../..')] } },
  build: { outDir: path.resolve(pub, 'games/pool/play'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 3000 },
}));
