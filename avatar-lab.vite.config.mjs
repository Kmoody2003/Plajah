// Standalone dev server for the Plajah avatar lab (base bodies → rig builder → VRM, read-back, scoring):
//   npx vite --config avatar-lab.vite.config.mjs  ->  http://127.0.0.1:4397/
import { defineConfig } from 'vite';

const BASES = process.env.AVATAR_BASES_DIR ?? 'D:/Plajah Runtime/avatar/bases';
const ID = /^[a-z0-9-]+$/;
const FILE = /^[a-z0-9_.-]+\.(glb|vrm|json|png|jpg)$/;

const serveLabAtRoot = {
  name: 'avatar-lab-root',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/' || req.url === '/index.html') req.url = '/avatar-lab.html';
      next();
    });
  },
};

// Lab-only file bridge to the base-body work folder on D: — GET reads a file, POST writes one. Fixed folder, plain names.
const basesBridge = {
  name: 'avatar-lab-bases',
  configureServer(server) {
    server.middlewares.use('/__bases', async (req, res) => {
      const [, id, name] = new URL(req.url, 'http://x').pathname.split('/');
      if (!ID.test(id || '') || !FILE.test(name || '')) { res.statusCode = 400; res.end(); return; }
      const fs = await import('node:fs');
      const path = `${BASES}/${id}/${name}`;
      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        fs.mkdirSync(`${BASES}/${id}`, { recursive: true });
        fs.writeFileSync(path, Buffer.concat(chunks));
        res.end('ok');
        return;
      }
      if (!fs.existsSync(path)) { res.statusCode = 404; res.end(); return; }
      res.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
      res.end(fs.readFileSync(path));
    });
  },
};

// Read-only: the designer's live body kit, and the reference sheets it shows in the wardrobe / hair libraries.
const KIT = process.env.AVATAR_KIT_DIR ?? 'D:/Plajah Runtime/avatar/kit';
const RIG_REFS_DIR = process.env.AVATAR_RIG_REFS_DIR ?? 'D:/plajah game assets deign from promtps/Plajah Charcter Rigger Refernces';
// the look sheets, plus the head and face builder's turnaround sheets, plus the new Character Rigger References asset sheets
const REFS = process.env.AVATAR_REFS_DIR ? [process.env.AVATAR_REFS_DIR]
  : ['D:/plajah game assets deign from promtps/racer/Game Avatars & NPCs', 'D:/plajah game assets deign from promtps/racer/head and face builder', RIG_REFS_DIR];
const readOnly = (route, dirs, allow) => ({
  name: `avatar-lab-${route}`,
  configureServer(server) {
    server.middlewares.use(`/__${route}`, async (req, res) => {
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
      const fs = await import('node:fs');
      const list = [dirs].flat();
      if (rel === '' && route === 'refs') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify([...new Set(list.flatMap((d) => fs.readdirSync(d).filter((f) => /\.(jpg|png)$/i.test(f))))]));
        return;
      }
      const dir = list.find((d) => fs.existsSync(`${d}/${rel}`));
      if (rel.includes('..') || !allow.test(rel) || !dir) { res.statusCode = 404; res.end(); return; }
      res.setHeader('Content-Type', rel.endsWith('.json') ? 'application/json' : rel.endsWith('.jpg') ? 'image/jpeg' : rel.endsWith('.png') ? 'image/png' : 'application/octet-stream');
      res.end(fs.readFileSync(`${dir}/${rel}`));
    });
  },
});

// Lab-only: the designer's Save/Load persists the player's avatar on disk for both the designer and Apex production.
const playerSave = {
  name: 'avatar-lab-player',
  configureServer(server) {
    server.middlewares.use('/__player', async (req, res) => {
      const fs = await import('node:fs');
      const playerPath = 'public/games/apex/avatar/player.json';
      if (req.method === 'GET') {
        if (!fs.existsSync(playerPath)) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(fs.readFileSync(playerPath));
        return;
      }
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let cfg;
      try { cfg = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { res.statusCode = 400; res.end(); return; }
      fs.mkdirSync('public/games/apex/avatar/heads', { recursive: true });
      // Persist projected head PNG alongside player.json so Apex production loads a compact texture file instead of inline base64
      if (cfg?.head && typeof cfg.head.tex === 'string' && cfg.head.tex.startsWith('data:image/')) {
        const m = cfg.head.tex.match(/^data:image\/(png|webp|jpeg);base64,(.+)$/);
        if (m) {
          const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
          const fname = `player-head.${ext}`;
          fs.writeFileSync(`public/games/apex/avatar/heads/${fname}`, Buffer.from(m[2], 'base64'));
          cfg.head = { ...cfg.head, tex: fname };
        }
      }
      fs.writeFileSync(playerPath, JSON.stringify(cfg, null, 1));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, headTex: cfg?.head?.tex ?? null }));
    });
    // Publish a fitted broadcast anchor / NPC look directly into lookHeads.json + heads/<id>-anchor-head.png
    // without touching the player's driver avatar (player.json).
    server.middlewares.use('/__look', async (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      const id = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
      if (!ID.test(id)) { res.statusCode = 400; res.end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let cfg;
      try { cfg = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { res.statusCode = 400; res.end(); return; }
      const fs = await import('node:fs');
      fs.mkdirSync('public/games/apex/avatar/heads', { recursive: true });
      let texName = cfg?.head?.tex;
      if (typeof texName === 'string' && texName.startsWith('data:image/')) {
        const m = texName.match(/^data:image\/(png|webp|jpeg);base64,(.+)$/);
        if (m) {
          const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
          texName = `${id}-anchor-head.${ext}`;
          fs.writeFileSync(`public/games/apex/avatar/heads/${texName}`, Buffer.from(m[2], 'base64'));
        }
      }
      const lhPath = 'playkit/avatar/wardrobe/lookHeads.json';
      const lh = fs.existsSync(lhPath) ? JSON.parse(fs.readFileSync(lhPath, 'utf8')) : {};
      const prev = lh[id] ?? {};
      if (cfg?.faceShape) {
        lh[id] = {
          likeness: cfg.faceShape,
          ...(prev.perf ? { perf: prev.perf } : {}),
          ...(texName && cfg.head?.rect ? { tex: texName, rect: cfg.head.rect, paintedScalp: false } : {}),
          ...(cfg.skin ? { skin: cfg.skin } : {}),
          ...(cfg.iris ? { eyes: { iris: cfg.iris } } : {}),
          ...(cfg.outfit?.hairColor ? { hair: cfg.outfit.hairColor } : {}),
          ...(cfg.outfit?.hair ? { hairStyle: cfg.outfit.hair } : {}),
          ...(cfg.outfit?.hairProfile ? { hairProfile: cfg.outfit.hairProfile } : {}),
          ...(cfg.sliders ? { body: cfg.sliders } : {}),
          ...(cfg.sculpt ? { sculpt: cfg.sculpt } : {}),
        };
        fs.writeFileSync(lhPath, `${JSON.stringify(lh, null, 1)}\n`);
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, id, tex: texName ?? null }));
    });
    // Persistent self-learning agentic rig lesson memory (`playkit/avatar/wardrobe/rigPriors.json`)
    server.middlewares.use('/__rig-lessons', async (req, res) => {
      const fs = await import('node:fs');
      const lessonPath = 'playkit/avatar/wardrobe/rigPriors.json';
      if (req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(fs.existsSync(lessonPath) ? fs.readFileSync(lessonPath, 'utf8') : JSON.stringify({ version: 1, totalRuns: 0, lessons: [] }));
        return;
      }
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        fs.writeFileSync(lessonPath, `${JSON.stringify(parsed, null, 2)}\n`);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, count: Array.isArray(parsed?.lessons) ? parsed.lessons.length : 0 }));
      } catch {
        res.statusCode = 400;
        res.end();
      }
    });
    // Persistent recorded voice-line takes (outside git-tracked public/ so actor recordings stay local cleanly)
    server.middlewares.use('/__voice-takes', async (req, res) => {
      const fs = await import('node:fs');
      const os = await import('node:os');
      const path = await import('node:path');
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
      if (!rel || rel.includes('..') || !/^[a-z0-9._-]+\.(webm|wav|m4a|mp3|ogg)$/i.test(rel)) {
        res.statusCode = 400;
        res.end();
        return;
      }
      const dir = fs.existsSync('D:/Plajah Runtime/avatar') ? 'D:/Plajah Runtime/avatar/voice-takes' : path.join(os.tmpdir(), 'plajah-voice-takes');
      const full = path.join(dir, rel);
      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(full, Buffer.concat(chunks));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, url: `/__voice-takes/${encodeURIComponent(rel)}` }));
        return;
      }
      if (req.method === 'GET') {
        if (!fs.existsSync(full)) { res.statusCode = 404; res.end(); return; }
        const ext = rel.toLowerCase().split('.').pop();
        const mime = ext === 'wav' ? 'audio/wav' : ext === 'm4a' ? 'audio/mp4' : ext === 'mp3' ? 'audio/mpeg' : ext === 'ogg' ? 'audio/ogg' : 'audio/webm';
        res.setHeader('Content-Type', mime);
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(full).pipe(res);
        return;
      }
      res.statusCode = 405;
      res.end();
    });
    // Persistent Plajah Motion, Acting & Emotional Performance Capture Dataset (`playkit/character/performanceDataset.json`)
    server.middlewares.use('/__performance-dataset', async (req, res) => {
      const fs = await import('node:fs');
      const dsPath = 'playkit/character/performanceDataset.json';
      if (req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(fs.existsSync(dsPath) ? fs.readFileSync(dsPath) : JSON.stringify({ version: 1, clips: [] }));
        return;
      }
      if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        fs.writeFileSync(dsPath, `${JSON.stringify(parsed, null, 2)}\n`);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, count: Array.isArray(parsed?.clips) ? parsed.clips.length : 0 }));
      } catch {
        res.statusCode = 400;
        res.end();
      }
    });
    // Read-only media bridge for `Plajah Charcter Rigger Refernces` (sheets .jpg/.png + studio acting/walking/turntable .mp4 with Range streaming)
    server.middlewares.use('/__rig-refs', async (req, res) => {
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
      const fs = await import('node:fs');
      if (rel === '') {
        res.setHeader('Content-Type', 'application/json');
        const files = fs.existsSync(RIG_REFS_DIR) ? fs.readdirSync(RIG_REFS_DIR).filter((f) => /\.(jpg|png|mp4|wav|mp3)$/i.test(f)) : [];
        res.end(JSON.stringify(files));
        return;
      }
      if (rel.includes('..') || !/^[^/\\]+\.(jpg|png|mp4|wav|mp3)$/i.test(rel)) { res.statusCode = 400; res.end(); return; }
      const fullPath = `${RIG_REFS_DIR}/${rel}`;
      if (!fs.existsSync(fullPath)) { res.statusCode = 404; res.end(); return; }
      const stat = fs.statSync(fullPath);
      const ext = rel.toLowerCase().split('.').pop();
      const mime = ext === 'mp4' ? 'video/mp4' : ext === 'jpg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'wav' ? 'audio/wav' : 'audio/mpeg';
      const range = req.headers.range;
      if (range && ext === 'mp4') {
        const m = /^bytes=(\d+)-(\d*)$/.exec(range);
        if (m) {
          const start = parseInt(m[1], 10);
          const end = m[2] ? Math.min(stat.size - 1, parseInt(m[2], 10)) : stat.size - 1;
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Length', end - start + 1);
          res.setHeader('Content-Type', mime);
          fs.createReadStream(fullPath, { start, end }).pipe(res);
          return;
        }
      }
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Content-Type', mime);
      fs.createReadStream(fullPath).pipe(res);
    });
  },
};

export default defineConfig({
  cacheDir: 'node_modules/.vite-avatar-lab',
  plugins: [serveLabAtRoot, basesBridge, playerSave, readOnly('kit', KIT, /^[a-z0-9_/-]+\.(glb|json)$/), readOnly('refs', REFS, /^[^/]+\.(jpg|png)$/i)],
  optimizeDeps: { entries: ['avatar-lab.html', 'avatar-designer.html'] },
  // No watcher: parallel sessions edit files across the repo. Restart to pick up changes.
  server: { host: '127.0.0.1', port: 4397, strictPort: true, hmr: false, watch: null },
});
