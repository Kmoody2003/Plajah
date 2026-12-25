// Era Clash 3D campaign: standalone engine dev server (the Ravencrest pattern). Scoped root + explicit dep
// entries so Vite never crawls the whole Plajah repo.
//   dev:   node node_modules/vite/bin/vite.js --config games/era-clash-3d/vite.config.mjs  ->  http://127.0.0.1:4340
//   build: node node_modules/vite/bin/vite.js build --config games/era-clash-3d/vite.config.mjs
//          -> public/games/era-clash/3d/play (assets stay at /games/era-clash/3d/assets/…)
import { defineConfig } from 'vite';
import path from 'node:path';
import fs from 'node:fs';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

// Dev-only: POST /__capture?name=foo.png (data-URL body) → games/era-clash-3d/review/foo.png (review evidence).
const capturePlugin = {
  name: 'eraclash3d-capture',
  configureServer(server) {
    server.middlewares.use('/__capture', (req, res) => {
      const name = new URL(req.url, 'http://x').searchParams.get('name')?.replace(/[^\w.-]/g, '') || 'capture.png';
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const dir = path.resolve(here, 'review');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, name), Buffer.from(body.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
        res.end('ok');
      });
    });
    // POST /__mapdoc?f=png|md → docs/era-clash-3d-map.{png,md} (eraclash3d.mapDoc(): the map written from the running game)
    server.middlewares.use('/__mapdoc', (req, res) => {
      const f = new URL(req.url, 'http://x').searchParams.get('f') === 'md' ? 'md' : 'png';
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const out = path.resolve(here, '../../docs', `era-clash-3d-map.${f}`);
        fs.writeFileSync(out, f === 'md' ? body : Buffer.from(body.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
        res.end('ok');
      });
    });
  },
};

// Dev-only: serves the PJPK stream pack (?stream=1; docs/era-clash-3d-playkit-adoption.md) from D: with HTTP Range, the way
// Bunny serves it in production. Kept out of public/ so the pack never lands in a deploy. Built by scripts/eraclash3d/streamPack.mjs.
const PJPK_DIR = process.env.PJPK_ERA_DIR || 'D:/plajah-tmp/pjpk/era-clash-3d';
const streamPackDev = {
  name: 'eraclash3d-pjpk-dev',
  configureServer(server) {
    server.middlewares.use('/games/era-clash/3d/stream', (req, res, next) => {
      const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
      const full = path.resolve(PJPK_DIR, rel);
      if (!full.startsWith(path.resolve(PJPK_DIR)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { next(); return; }
      const size = fs.statSync(full).size, isPack = full.endsWith('.pjpk');
      const headers = { 'Content-Type': isPack ? 'application/octet-stream' : 'application/json', 'Accept-Ranges': 'bytes',
        'Cache-Control': isPack ? 'public, max-age=31536000, immutable' : 'no-cache' };
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (m) {
        const start = Number(m[1]), end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        if (start >= size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
        fs.createReadStream(full, { start, end }).pipe(res);
        return;
      }
      res.writeHead(200, { ...headers, 'Content-Length': size });
      fs.createReadStream(full).pipe(res);
    });
  },
};

export default defineConfig(({ command }) => ({
  plugins: [capturePlugin, streamPackDev],
  root: here,
  base: command === 'build' ? '/games/era-clash/3d/play/' : '/',
  publicDir: command === 'build' ? false : path.resolve(here, '../../public'),
  cacheDir: path.resolve(here, '../../node_modules/.vite-eraclash-3d'),
  optimizeDeps: { entries: [path.resolve(here, 'index.html')], include: ['three', 'three/webgpu', 'three/tsl', 'three-mesh-bvh'] },
  server: { host: '127.0.0.1', port: 4340, strictPort: true, fs: { allow: [path.resolve(here, '../..')] } },
  build: { outDir: path.resolve(here, '../../public/games/era-clash/3d/play'), emptyOutDir: true, target: 'es2022',
    // Haru's campaign, and Palmares, the opening place of Zumbi's
    rollupOptions: { input: [path.resolve(here, 'index.html'), path.resolve(here, 'palmares.html')] }, chunkSizeWarningLimit: 4000 },
}));
