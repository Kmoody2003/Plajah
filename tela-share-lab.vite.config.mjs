// Tela share lab: the shared-document reader (Viewer mode) and the Viewer/Editor share panel, no sign-in, no Firebase.
//   npx vite --config tela-share-lab.vite.config.mjs  ->  http://127.0.0.1:3302/tela-share-lab.html
// services/firebase is swapped for a signed-in stub, and /api/coedit/projects/:pid/responses is served in memory with
// the same checks the server runs (services/tela/share/shareModes), including viewer-vs-editor read rights.
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { watchIgnored } from './vite.watch-ignore.mjs';

const firebaseReal = path.resolve('services/firebase.ts');
const firebaseStub = path.resolve('labs/tela-share/firebaseStub.ts');

function responsesApi(server) {
  const sheets = new Map(); // pid -> Map(uid -> sheet)
  const roleOf = (req) => (req.headers['x-lab-role'] || 'viewer');
  server.middlewares.use(async (req, res, next) => {
    const m = /^\/api\/coedit\/projects\/([^/]+)\/responses(\/fold)?$/.exec((req.url || '').split('?')[0]);
    if (!m) return next();
    const share = await server.ssrLoadModule('/services/tela/share/shareModes.ts');
    const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
    if (!String(req.headers.authorization || '').startsWith('Bearer ')) return send(401, { error: 'Sign in first.' });
    const pid = decodeURIComponent(m[1]);
    const uid = String(req.headers['x-lab-uid'] || 'viewer1');
    const role = roleOf(req);
    const all = sheets.get(pid) || new Map();
    sheets.set(pid, all);
    if (req.method === 'GET') return send(200, { role, sheets: share.canReadAllResponses(role) ? [...all.values()] : all.has(uid) ? [all.get(uid)] : [] });
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    if (m[2]) {
      if (!share.canReadAllResponses(role)) return send(403, { error: 'Only the owner or an editor can add responses to the document.' });
      return send(200, { ok: true, folded: 0 });
    }
    const clean = share.cleanResponse(body.response);
    if (!clean.ok) return send(400, { error: clean.error });
    const next2 = share.addResponse(all.get(uid) || null, uid, 'Lab Viewer', clean.response);
    if (!next2.ok) return send(409, { error: next2.error });
    all.set(uid, next2.sheet);
    return send(200, { ok: true, sheet: next2.sheet });
  });
}

export default defineConfig({
  cacheDir: 'node_modules/.vite-tela-share-lab',
  esbuild: { jsx: 'automatic' },
  plugins: [
    tailwindcss(),
    {
      name: 'stub-pwa-register',
      resolveId: (id) => (id === 'virtual:pwa-register' ? 'virtual-pwa-stub' : null),
      load: (id) => (id === 'virtual-pwa-stub' ? 'export const registerSW = () => () => {};' : null),
    },
    {
      name: 'stub-firebase',
      enforce: 'pre',
      async resolveId(id, importer) {
        if (!importer || !/(^|\/)firebase$/.test(id) || id.startsWith('firebase')) return null;
        const r = await this.resolve(id, importer, { skipSelf: true });
        return r && path.resolve(r.id) === firebaseReal ? firebaseStub : null;
      },
    },
    { name: 'responses-api', configureServer: responsesApi },
  ],
  resolve: { alias: { '@': path.resolve('.'), jsmediatags: path.resolve('node_modules/jsmediatags/dist/jsmediatags.min.js') }, dedupe: ['react', 'react-dom'] },
  optimizeDeps: { entries: ['tela-share-lab.html'] },
  server: { host: '127.0.0.1', port: 3302, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
