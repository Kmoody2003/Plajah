// Plajah Make lab (docs/plajah-make.md). The REAL Make UI + engine; cloud steps go through the REAL
// /api/gen-cloud router on an in-memory ledger with fake providers (every engine answers with a labelled
// SVG card, video included). "This PC" steps use in-browser fakes (labs/make/labEngine.ts), music is a
// real synthesized pad. Lab account: Nova (200 monthly) + a 1,240 bonus = 1,440 credits.
//   npx vite --config make-lab.vite.config.mjs  ->  http://127.0.0.1:3270/make-lab.html
import { defineConfig } from 'vite';
import express from 'express';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const root = process.cwd();
const SHIMS = { [path.join(root, 'services', 'firebase')]: path.join(root, 'labs/gencloud/firebaseShim.ts') };
const shims = () => ({
  name: 'make-lab-shims',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || !source.startsWith('.')) return null;
    const abs = path.resolve(path.dirname(importer.split('?')[0]), source).replace(/\.(ts|tsx)$/, '');
    return SHIMS[abs] || null;
  },
});

const esc = s => String(s).replace(/[<&>"]/g, '').slice(0, 46);

const api = () => ({
  name: 'make-lab-api',
  async configureServer(server) {
    const { createGenCloudRouter } = await server.ssrLoadModule('/routes/genCloud.ts');
    const { memoryCasStore } = await server.ssrLoadModule('/services/casCore.ts');
    const { ledgerStore, jobStore } = await server.ssrLoadModule('/services/genCloud/store.ts');
    const { grantBonus } = await server.ssrLoadModule('/services/genCloud/ledger.ts');
    const ledger = ledgerStore(memoryCasStore());
    await ledger.update('lab-user', l => grantBonus(l, 'lab-launch', 1240, Date.now()));
    const docs = new Map(); const files = new Map();
    let n = 0;
    const card = (kind, req, i) => {
      const [w, h] = req.aspect === '9:16' ? [432, 768] : req.aspect === '1:1' ? [768, 768] : req.aspect === '3:4' ? [576, 768] : [768, 432];
      const hue = (i * 67 + n * 41) % 360;
      const tag = kind === 'video' ? `▶ ${req.seconds ?? ''} s clip · Plajah Cloud (lab)` : kind === 'voice' ? '♪ voice read · Plajah Cloud (lab)' : 'Plajah Cloud (lab)';
      return new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="g" cx="0.6" cy="0.35" r="0.9">` +
        `<stop offset="0" stop-color="hsl(${hue},70%,62%)"/><stop offset="0.45" stop-color="hsl(${(hue + 160) % 360},45%,22%)"/><stop offset="1" stop-color="#06050a"/></radialGradient></defs>` +
        `<rect width="${w}" height="${h}" fill="url(#g)"/>` +
        (kind === 'video' ? `<circle cx="${w / 2}" cy="${h / 2}" r="34" fill="rgba(0,0,0,.45)"/><path d="M${w / 2 - 10} ${h / 2 - 16} L${w / 2 + 18} ${h / 2} L${w / 2 - 10} ${h / 2 + 16} Z" fill="white"/>` : '') +
        `<text x="24" y="${h - 52}" font-family="sans-serif" font-size="20" fill="white">${esc(req.prompt)}</text>` +
        `<text x="24" y="${h - 24}" font-family="sans-serif" font-size="15" fill="rgba(255,255,255,.75)">${tag}</text></svg>`);
    };
    const fake = (id, kind) => ({
      id, configured: () => true,
      async submit(_r, req) {
        n++;
        await new Promise(r => setTimeout(r, kind === 'video' ? 2500 : 900));
        const count = kind === 'image' ? (req.count || 1) : 1;
        return { providerJobId: 'sync:lab', outputs: Array.from({ length: count }, (_, i) => ({ bytes: card(kind, req, i), mime: 'image/svg+xml' })) };
      },
      async poll() { return { status: 'failed' }; },
      async download() { return new Uint8Array(); },
    });
    // Each provider answers for whatever engine routes to it; the card says image/video/voice from the request.
    const any = id => {
      const img = fake(id, 'image'), vid = fake(id, 'video'), voice = fake(id, 'voice');
      return { id, configured: () => true, poll: img.poll, download: img.download,
        submit: (r, req) => (req.text && !req.seconds ? voice : req.seconds ? vid : img).submit(r, req) };
    };
    const deps = {
      enabled: () => true,
      callerUid: async req => (req.headers.authorization === 'Bearer lab-token' ? 'lab-user' : null),
      isAdmin: async () => false,
      account: async uid => ({ plan: 'nova', verifiedAdult: false, restricted: false, owner: uid }),
      ledger,
      jobs: jobStore({ get: async p => docs.get(p) ?? null, set: async (p, d) => { docs.set(p, d); return true; } }),
      adapters: { runware: any('runware'), google: any('google'), fal: any('fal'), minimax: any('minimax'), elevenlabs: any('elevenlabs') },
      moderate: async () => ({ ok: true }),
      persist: async (bytes, out, { job, index }) => { const k = `${job.id}-${index}`; files.set(k, { bytes, mime: out.mime }); return `/lab-files/${k}`; },
      now: () => Date.now(),
      newId: () => `labjob${Math.random().toString(36).slice(2, 12)}`,
      origin: () => 'http://127.0.0.1:3270',
      createCheckout: async () => '/make-lab.html',
    };
    const app = express();
    app.use('/api/gen-cloud', express.json(), createGenCloudRouter(deps));
    app.get('/lab-files/:k', (req, res) => { const f = files.get(req.params.k); if (!f) return res.sendStatus(404); res.type(f.mime).send(Buffer.from(f.bytes)); });
    server.middlewares.use(app);
  },
});

export default defineConfig({
  root,
  plugins: [shims(), react(), tailwindcss(), api()],
  build: { rollupOptions: { input: 'make-lab.html' } },
  // Scan only the lab page (the app's index.html pulls in PWA virtual modules this lab doesn't load).
  optimizeDeps: { entries: ['make-lab.html'] },
  server: { host: '127.0.0.1', port: 3270, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
