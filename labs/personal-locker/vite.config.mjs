// Personal movie locker lab: the REAL locker, film page, players, upload code and /api/video-host router, on an
// in-memory database and a stand-in for Bunny that refuses any request without a valid signed link.
// No Firebase, no Bunny, no production data.
//   HLS_DIR=<folder with playlist.m3u8 + segments> npx vite --config labs/personal-locker/vite.config.mjs
//   -> http://127.0.0.1:4391/labs/personal-locker/index.html   (?as=u2 = another account)
import { defineConfig } from 'vite';
import express from 'express';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from '../../vite.watch-ignore.mjs';

const HLS = process.env.HLS_DIR || '';
const PORT = 4391;
const HOST = `127.0.0.1:${PORT}`;
const SHIM = path.resolve('labs/personal-locker/firebaseShim.ts').replace(/\\/g, '/');

const firebase = () => ({
  name: 'lab-firebase', enforce: 'pre',
  resolveId: id => (/^firebase\//.test(id) ? `\0lab:${id}` : null),
  async load(id) {
    if (!id.startsWith('\0lab:')) return null;
    const names = Object.keys(await import(id.slice(5))).filter(n => n !== 'default');
    return `import * as o from ${JSON.stringify(SHIM)};\n` + names.map(n => `export const ${n} = o[${JSON.stringify(n)}] ?? ${/^[A-Z]/.test(n) ? 'class { addScope() {} setCustomParameters() {} static now() { return new Date(); } }' : 'function () { return Promise.resolve(null); }'};`).join('\n');
  },
});

const db = new Map(); // 'collection/id' → data
const rowsOf = col => [...db].filter(([k]) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes('/')).map(([k, data]) => ({ id: k.slice(col.length + 1), data }));
const hits = { signed: 0, refused: 0, deleted: [] };

const server = () => ({
  name: 'lab-server',
  async configureServer(vite) {
    const { createBunnyStreamRouter } = await vite.ssrLoadModule('/routes/bunnyStream.ts');
    const { signedPlayback, tusUploadAuth } = await vite.ssrLoadModule('/services/bunnyStream/server.ts');
    const shared = { libraryId: '1', apiKey: 'k', readOnlyKey: 'r', cdnHost: HOST, resolutions: '' };
    const priv = { libraryId: '2', apiKey: 'k2', readOnlyKey: 'r2', cdnHost: HOST, resolutions: '', tokenKey: 'lab-token-key' };
    const now = Date.now();
    const READY = '11111111-1111-4111-8111-111111111111', SLOW = '22222222-2222-4222-8222-222222222222';
    db.set(`hostedVideos/${READY}`, { provider: 'bunny', library: 'private', ownerUid: 'u1', title: 'Ready', state: 'ready', createdAt: now, updatedAt: now });
    db.set(`hostedVideos/${SLOW}`, { provider: 'bunny', library: 'private', ownerUid: 'u1', title: 'Slow', state: 'processing', createdAt: now, updatedAt: now });
    const film = (id, title, more) => db.set(`personal_videos/${id}`, { id, ownerId: 'u1', title, category: 'MOVIE', isPersonalMedia: true, isPrivate: true, url: '', timestamp: now, ...more });
    // Invented home-movie titles with drawn posters, so the shelf looks lived in.
    const poster = (t, h) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},60%,48%)"/><stop offset="1" stop-color="hsl(${(h + 50) % 360},55%,14%)"/></linearGradient></defs><rect width="400" height="600" fill="url(#g)"/><circle cx="290" cy="190" r="90" fill="white" opacity=".18"/><path d="M0 430 L130 300 L230 400 L320 330 L400 410 V600 H0Z" fill="black" opacity=".35"/></svg>`)}`;
    ['Summer at the Lake', 'The Long Drive Home', 'Rooftop Sessions', 'Grandma\'s Kitchen', 'Winter Recital'].forEach((t, i) => {
      const g = `4444444${i}-4444-4444-8444-444444444444`;
      db.set(`hostedVideos/${g}`, { provider: 'bunny', library: 'private', ownerUid: 'u1', title: t, state: 'ready', createdAt: now, updatedAt: now });
      const img = poster(t, 20 + i * 70);
      film(`pvid_s${i}`, t, { privateVideoId: g, thumbnailUrl: img, coverImageUrl: img, timestamp: now + 10 - i, ...(i === 3 ? { tvMetadata: { seriesTitle: t, seasonNumber: 1, episodeNumber: 2 } } : {}) });
      if (i < 2) db.set(`users/u1/watchHistory/pvid_s${i}`, { id: `pvid_s${i}`, kind: 'TALEO', title: t, thumbnailUrl: img, positionSec: 60 + i * 50, durationSec: 180, updatedAt: now - i, uid: 'u1', completed: false });
    });
    film('pvid_ready', 'Ready film', { privateVideoId: READY });
    film('pvid_slow', 'Processing film', { muxUploadId: `bunny:${SLOW}` });
    let ttl = 3600, made = 0;
    const auth = (req, res, next) => { const t = /^Bearer lab-(\w+)$/.exec(req.headers.authorization || ''); if (!t) return res.status(401).json({ error: 'Unauthorized' }); req.uid = t[1]; next(); };
    const app = express();
    app.get('/lab/state', (_q, r) => r.json({ hits, db: Object.fromEntries(db) }));
    app.post('/lab/finish', (_q, r) => { film('pvid_slow', 'Processing film', { privateVideoId: SLOW, status: 'ready' }); r.json({}); });
    app.post('/lab/ttl/:s', (q, r) => { ttl = Number(q.params.s); r.json({ ttl }); });
    app.get('/lab/embed', (_q, r) => r.type('html').send('<body style="background:#223;color:#fff">embedded player</body>'));
    app.use('/lab/db', express.json({ limit: '2mb' }), (q, r) => {
      const p = decodeURIComponent(q.path.slice(1)), even = p.split('/').length % 2 === 0;
      if (q.method === 'GET') return r.json(even ? { doc: db.get(p) ?? null } : { rows: rowsOf(p) });
      if (q.method === 'PUT') db.set(p, q.body);
      if (q.method === 'PATCH') db.set(p, { ...db.get(p), ...q.body });
      if (q.method === 'DELETE') db.delete(p);
      r.json({});
    });
    // Just enough TUS for tus-js-client: create, then one or more PATCHes.
    let size = 0;
    app.post('/lab/tus', (q, r) => { size = 0; r.set({ Location: `http://${HOST}/lab/tus/1`, 'Tus-Resumable': '1.0.0' }).status(201).end(); });
    app.patch('/lab/tus/1', (q, r) => { q.on('data', b => { size += b.length; }); q.on('end', () => r.set({ 'Upload-Offset': String(size), 'Tus-Resumable': '1.0.0' }).status(204).end()); });
    app.use('/api/video-host', express.json(), createBunnyStreamRouter({
      config: () => shared, privateConfig: () => priv, uploadGuards: [auth], readGuards: [auth], isAdmin: async () => false,
      sign: (c, g) => { const s = signedPlayback(c, g, ttl); return { ...s, hlsUrl: s.hlsUrl.replace('https:', 'http:') }; },
      store: { get: async g => db.get(`hostedVideos/${g}`) ?? null, set: async (g, v) => { db.set(`hostedVideos/${g}`, v); return true; }, patch: async (g, f) => { db.set(`hostedVideos/${g}`, { ...db.get(`hostedVideos/${g}`), ...f }); return true; } },
      api: {
        createVideo: async () => ({ guid: `33333333-3333-4333-8333-${String(++made).padStart(12, '0')}` }),
        getVideo: async (_c, g) => ({ guid: g, status: g === SLOW ? 3 : 4, length: 180, width: 640, height: 360, availableResolutions: '360p', encodeProgress: 100 }),
        tusUploadAuth: (c, g) => ({ ...tusUploadAuth(c, g), endpoint: `http://${HOST}/lab/tus` }),
      },
      locker: {
        getDoc: async id => db.get(`personal_videos/${id}`) ?? null, getHosted: async g => db.get(`hostedVideos/${g}`) ?? null,
        usedElsewhere: async () => false, deleteDoc: async id => db.delete(`personal_videos/${id}`), deleteVideo: async (_c, g) => { hits.deleted.push(g); },
      },
    }));
    // The CDN with Token Authentication on, checked the way Bunny documents it.
    app.use((q, r, next) => {
      const m = /^\/(?:bcdn_token=([^&/]+)&token_path=([^&/]+)&expires=(\d+)\/)?([0-9a-f-]{36})\/([\w.-]+)$/.exec(q.path);
      if (!m) return next();
      const dir = decodeURIComponent(m[2] || '');
      const want = 'HS256-' + createHmac('sha256', priv.tokenKey).update(`${dir}${m[3]}token_path=${dir}`).digest('base64url');
      if (m[1] !== want || dir !== `/${m[4]}/` || Number(m[3]) * 1000 < Date.now()) { hits.refused++; return r.status(403).end(); }
      hits.signed++;
      r.sendFile(path.join(HLS, m[5]), { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    });
    app.use('/api', (_q, r) => r.status(404).json({}));
    vite.middlewares.use(app);
  },
});

export default defineConfig({
  root: process.cwd(), cacheDir: process.env.LAB_CACHE || 'node_modules/.vite-personal-locker', publicDir: false,
  plugins: [firebase(), server(), react(), tailwindcss()],
  optimizeDeps: { entries: ['labs/personal-locker/main.tsx'], include: ['react', 'react-dom/client', 'hls.js', 'tus-js-client'] },
  server: { host: '127.0.0.1', port: PORT, strictPort: true, hmr: false, watch: { ignored: watchIgnored } },
});
