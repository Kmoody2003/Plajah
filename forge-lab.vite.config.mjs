// Plajah Forge lab. The REAL Forge workspace; cloud calls go through the REAL /api/gen-cloud router on an
// in-memory ledger with fake providers. Default account = Plajah staff; ?as=member = a Free member.
//   npx vite --config forge-lab.vite.config.mjs  ->  http://127.0.0.1:3277/forge-lab.html
import { defineConfig } from 'vite';
import express from 'express';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const root = process.cwd();
const SHIMS = {
  [path.join(root, 'services', 'firebase')]: path.join(root, 'labs/forge/firebaseShim.ts'),
  [path.join(root, 'services', 'searchUsersSafe')]: path.join(root, 'labs/forge/searchShim.ts'),
};
const shims = () => ({
  name: 'forge-lab-shims',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || !source.startsWith('.')) return null;
    const abs = path.resolve(path.dirname(importer.split('?')[0]), source).replace(/\.(ts|tsx)$/, '');
    return SHIMS[abs] || null;
  },
});

const api = () => ({
  name: 'forge-lab-api',
  async configureServer(server) {
    const { createGenCloudRouter } = await server.ssrLoadModule('/routes/genCloud.ts');
    const { memoryCasStore } = await server.ssrLoadModule('/services/casCore.ts');
    const { ledgerStore, jobStore } = await server.ssrLoadModule('/services/genCloud/store.ts');
    const files = new Map(); const docs = new Map();
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="768" height="432"><rect width="768" height="432" fill="#3b1060"/><text x="24" y="400" fill="white" font-size="22">Plajah Cloud (lab)</text></svg>');
    const fake = id => ({ id, configured: () => true, submit: async () => ({ providerJobId: 'sync:lab', outputs: [{ bytes: svg, mime: 'image/svg+xml' }] }), poll: async () => ({ status: 'failed' }), download: async () => new Uint8Array() });
    const uidOf = req => ({ 'Bearer staff-token': 'lab-staff', 'Bearer member-token': 'lab-member' })[req.headers.authorization] ?? null;
    const app = express();
    app.use('/api/gen-cloud', express.json(), createGenCloudRouter({
      enabled: () => true,
      callerUid: async req => uidOf(req),
      isAdmin: async (_req, uid) => uid === 'lab-staff',
      account: async uid => ({ plan: 'free', verifiedAdult: false, restricted: false, owner: uid }),
      recipient: async uid => ({ name: uid === 'lab-member' ? 'Sample Member' : 'Sample Friend', staff: uid === 'lab-staff' }),
      ledger: ledgerStore(memoryCasStore()),
      jobs: jobStore({ get: async p => docs.get(p) ?? null, set: async (p, d) => { docs.set(p, d); return true; } }),
      adapters: { runware: fake('runware'), google: fake('google'), fal: fake('fal'), minimax: fake('minimax'), elevenlabs: fake('elevenlabs') },
      moderate: async () => ({ ok: true }),
      persist: async (bytes, out, { job, index }) => { const k = `${job.id}-${index}`; files.set(k, { bytes, mime: out.mime }); return `/lab-files/${k}`; },
      now: () => Date.now(),
      newId: () => `labjob${Math.random().toString(36).slice(2, 12)}`,
    }));
    app.get('/lab-files/:k', (req, res) => { const f = files.get(req.params.k); if (!f) return res.sendStatus(404); res.type(f.mime).send(Buffer.from(f.bytes)); });
    server.middlewares.use(app);
  },
});

export default defineConfig({
  root,
  plugins: [shims(), react(), tailwindcss(), api()],
  optimizeDeps: { entries: ['forge-lab.html'] },
  server: { host: '127.0.0.1', port: 3277, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
