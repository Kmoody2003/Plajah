// Standalone Apex Elohim engine dev server. Scoped root + explicit dep entries
// so Vite never crawls the whole Plajah repo.
import { defineConfig } from 'vite';
import path from 'node:path';
import fs from 'node:fs';
import { worldKeyPlugin } from '../../scripts/games/worldKey.mjs';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const IRONPORT_DIR = 'D:\\plajah game assets deign from promtps\\racer\\ironport-complete';
const RACER_REFS_DIR = 'D:\\plajah game assets deign from promtps\\racer\\Nov 15 - 14_22';
const VEHICLE_LIB_DIR = 'D:\\plajah game assets deign from promtps\\racer\\3D Vehicle Asset Library';
const CARS_DIR = path.resolve(here, 'assets-src/cars');
const PROPS_DIR = path.resolve(here, 'assets-src/props');

const MIME = {
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.json': 'application/json',
};

function mountStaticDir(prefix, rootDir) {
  return {
    name: `mount-${prefix}`,
    configureServer(server) {
      server.middlewares.use(prefix, (req, res, next) => {
        const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        const full = path.resolve(rootDir, rel);
        if (!full.startsWith(path.resolve(rootDir)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          next();
          return;
        }
        const ext = path.extname(full).toLowerCase();
        res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', prefix === '/cars' || prefix === '/props' ? 'no-store' : 'public, max-age=3600');
        fs.createReadStream(full).pipe(res);
      });
    },
  };
}

// dev only: serves the PJPK stream pack (docs/PLAYKIT_STREAMING.md) from D: with HTTP Range, the way Bunny serves it in
// production. Kept out of public/ so a multi-hundred-MB pack never lands in a deploy. ?stream=1 in region.html uses it.
const PJPK_DIR = process.env.PJPK_APEX_DIR || 'D:/plajah-tmp/pjpk/apex';
function streamPackDev() {
  return {
    name: 'pjpk-dev',
    configureServer(server) {
      server.middlewares.use('/games/apex/stream', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
        const full = path.resolve(PJPK_DIR, rel);
        if (!full.startsWith(path.resolve(PJPK_DIR)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { next(); return; }
        const size = fs.statSync(full).size;
        const isPack = full.endsWith('.pjpk');
        const headers = {
          'Content-Type': isPack ? 'application/octet-stream' : 'application/json',
          'Accept-Ranges': 'bytes',
          'Cache-Control': isPack ? 'public, max-age=31536000, immutable' : 'no-cache',
        };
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
}

// dev only: the map editor (src/mapEditor.ts) saves the roads and zones the developer draws to region/user_map.json
function userMapSave() {
  return {
    name: 'user-map-save',
    configureServer(server) {
      server.middlewares.use('/__dev/user-map', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end('POST only'); return; }
        let body = '';
        req.on('data', (c) => { body += c; if (body.length > 8e6) req.destroy(); });
        req.on('end', () => {
          try {
            const j = JSON.parse(body);
            if (!j || !Array.isArray(j.features)) throw new Error('features missing');
            fs.writeFileSync(path.resolve(here, '../../public/games/apex/region/user_map.json'), JSON.stringify(j));
            res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, features: j.features.length }));
          } catch (e) { res.statusCode = 400; res.end(String(e)); }
        });
      });
    },
  };
}

// dev only: the page at the server's root used to be the old engine test scene (index.html). Opening the server now always opens the current game, and the old scene cannot be reached.
function currentVersionOnly() {
  return {
    name: 'current-version-only',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url || '/').split('?')[0];
        if (path === '/' || path === '/index.html') { res.statusCode = 302; res.setHeader('Location', '/region.html'); res.end(); return; }
        next();
      });
    },
  };
}

/**
 * Apex uses @dgreenheck/ez-tree only to grow branch/leaf geometry; EzTreeField (src/ezforest.ts) draws it with Plajah's own bark and
 * leaf textures. The package's prebuilt file inlines its 20 images as base64 (~4 MB of JS) and decodes them all on import, so Apex
 * builds the package from its ES source instead, with its texture module swapped for src/ezTreeNoTextures.ts. Other games are untouched.
 */
const EZ_TREE_LIB = path.resolve(here, '../../node_modules/@dgreenheck/ez-tree/src/lib');
function ezTreeLean() {
  const norm = (p) => p.replace(/\\/g, '/').toLowerCase();
  const lib = norm(EZ_TREE_LIB);
  return {
    name: 'apex-ez-tree-lean',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === '@dgreenheck/ez-tree') return path.join(EZ_TREE_LIB, 'index.js');
      if (importer && norm(importer).startsWith(lib) && /^\.\/textures(\.js)?$/.test(id)) return path.resolve(here, 'src/ezTreeNoTextures.ts');
      return null;
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [
    worldKeyPlugin({ publicDir: path.resolve(here, '../../public'), level: path.resolve(here, '../../public/games/apex/world/level.json') }),
    ezTreeLean(),
    {
      name: 'apex-local-frame-samples',
      configureServer(server) {
        const cache = path.join(here, 'node_modules/.cache/apex-frames.json');
        fs.mkdirSync(path.dirname(cache), {recursive:true});
        const samples = [];
        try { samples.push(...JSON.parse(fs.readFileSync(cache,'utf8')).slice(-300)); } catch {}
        let saving = false;
        server.middlewares.use('/__dev/frames', (req, res) => {
          const host = req.headers.host;
          if (req.socket.remoteAddress !== '127.0.0.1' || !/^127\.0\.0\.1:\d+$/.test(host) ||
              (req.headers.origin && req.headers.origin !== 'http://' + host)) {
            res.writeHead(403).end(); return;
          }
          if (req.method === 'GET') {
            res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
            res.end(JSON.stringify(samples)); return;
          }
          if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
              !(Number(req.headers['content-length']) <= 1024)) {
            res.writeHead(400).end(); return;
          }
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', () => {
            try {
              const row = JSON.parse(body);
              if (!row || typeof row.fps !== 'number') throw Error();
              samples.push({...row, time: Date.now()});
              if (samples.length > 300) samples.shift();
              if (!saving) {
                saving = true;
                fs.writeFile(cache, JSON.stringify(samples), () => { saving = false; });
              }
              res.writeHead(204).end();
            } catch { res.writeHead(400).end(); }
          });
        });
      },
    },
    currentVersionOnly(),
    userMapSave(),
    mountStaticDir('/games/apex/stream/terrain', process.env.PJPK_GRID_DIR || 'D:/plajah-tmp/temp/pjpk-terrain'),
    streamPackDev(),
    mountStaticDir('/ironport-assets', IRONPORT_DIR),
    mountStaticDir('/racer-refs', RACER_REFS_DIR),
    mountStaticDir('/vehicle-lib', VEHICLE_LIB_DIR),
    mountStaticDir('/cars', CARS_DIR),
    mountStaticDir('/props', PROPS_DIR),
  ],
  root: here,
  base: command === 'build' ? '/games/apex/play/' : '/',
  publicDir: command === 'build' ? false : path.resolve(here, '../../public'),
  cacheDir: path.resolve(here, '../../node_modules/.vite-apex'),
  optimizeDeps: {
    entries: [path.resolve(here, 'index.html')],
    include: ['three', 'three/webgpu', 'three/tsl', 'three/addons/csm/CSMShadowNode.js'],
    // served from source through apex-ez-tree-lean (no prebundle, which would inline the base64 build again)
    exclude: ['@dgreenheck/ez-tree'],
  },
  server: {
    host: '127.0.0.1',
    port: 4332,
    fs: { allow: [path.resolve(here, '../..'), IRONPORT_DIR, RACER_REFS_DIR, VEHICLE_LIB_DIR] },
  },
  build: {
    outDir: path.resolve(here, '../../public/games/apex/play'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    // the racing game page (region.html) is what the Plajah Games catalog launches. The engine test scene (index.html, main.ts) is left out of the build:
    // it imports ./replay, which does not exist yet.
    rollupOptions: { input: { region: path.resolve(here, 'region.html'), garage: path.resolve(here, 'showroom.html'), archLab: path.resolve(here, 'arch-lab.html') } },
  },
}));
