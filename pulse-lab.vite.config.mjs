// Pulse lab: a playable demo of channel 8.3 (docs/pulse/pulse-channel-spec.md).
//   npx vite --config pulse-lab.vite.config.mjs  ->  http://127.0.0.1:3318/
import { defineConfig } from 'vite';
import { basename, dirname, extname, resolve } from 'node:path';
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { watchIgnored } from './vite.watch-ignore.mjs';

const AUDIO_MIME = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
};

const DEFAULT_DECK_DIR =
  process.env.PULSE_DECK_DIR || 'D:/plajah game assets deign from promtps/racer/Music apex elohim';

function cleanTrackTitle(filename) {
  const noExt = filename.replace(/\.[^.]+$/, '');
  const noNum = noExt.replace(/^\s*\d{1,3}\s*[-._)]\s*/, '');
  return noNum.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || noExt;
}

function dupStem(filename) {
  return cleanTrackTitle(filename)
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s+\d+$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function createLocalDeckMiddleware() {
  /** @type {Map<string, { rootDir: string, files: Map<string, { absPath: string, sizeBytes: number, mimeType: string }> }>} */
  const registry = new Map();

  function scanFolder(dirPath, dedupe = true) {
    const resolved = resolve(String(dirPath || '').trim());
    if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
      throw new Error(`Folder not found: ${resolved}`);
    }
    const entries = readdirSync(resolved, { withFileTypes: true })
      .filter((e) => e.isFile() && Boolean(AUDIO_MIME[extname(e.name).toLowerCase()]))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

    const token = randomBytes(12).toString('hex');
    const folderName = basename(resolved) || resolved;
    const files = new Map();
    const tracks = [];
    const seen = new Set();
    let skippedDuplicates = 0;

    for (const e of entries) {
      const absPath = resolve(resolved, e.name);
      if (dirname(absPath) !== resolved) continue;
      const st = statSync(absPath);
      if (!st.isFile() || st.size <= 0) continue;
      if (dedupe) {
        const sig = `${st.size}:${dupStem(e.name)}`;
        if (seen.has(sig)) {
          skippedDuplicates++;
          continue;
        }
        seen.add(sig);
      }
      const id = createHash('sha1').update(`${resolved}\0${e.name}`).digest('hex').slice(0, 16);
      const mimeType = AUDIO_MIME[extname(e.name).toLowerCase()] || 'application/octet-stream';
      files.set(id, { absPath, sizeBytes: st.size, mimeType });
      tracks.push({
        id,
        title: cleanTrackTitle(e.name),
        filename: e.name,
        sizeBytes: st.size,
        mimeType,
        folderName,
        url: `/api/pulse/deck/stream/${token}/${id}`,
      });
    }

    registry.set(token, { rootDir: resolved, files });
    while (registry.size > 16) {
      const first = registry.keys().next().value;
      if (!first) break;
      registry.delete(first);
    }
    return { token, folderName, folderPath: resolved, tracks, skippedDuplicates };
  }

  return (req, res, next) => {
    const urlPath = (req.url || '').split('?')[0];
    if (req.method === 'GET' && urlPath === '/default') {
      res.setHeader('Content-Type', 'application/json');
      try {
        res.end(JSON.stringify(scanFolder(DEFAULT_DECK_DIR, true)));
      } catch (e) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: String(e?.message ?? e), folderPath: DEFAULT_DECK_DIR }));
      }
      return;
    }

    if (req.method === 'POST' && urlPath === '/scan') {
      let body = '';
      req.on('data', (chunk) => {
        if (body.length < 16384) body += chunk;
      });
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        try {
          const parsed = JSON.parse(body || '{}');
          res.end(JSON.stringify(scanFolder(parsed.folderPath || '', parsed.dedupe !== false)));
        } catch (e) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: String(e?.message ?? e) }));
        }
      });
      return;
    }

    const match = req.method === 'GET' && urlPath.match(/^\/stream\/([a-f0-9]{16,32})\/([a-f0-9]{12,32})$/i);
    if (match) {
      const folder = registry.get(match[1]);
      const item = folder?.files.get(match[2]);
      if (!item || dirname(item.absPath) !== folder.rootDir || !existsSync(item.absPath)) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      const total = item.sizeBytes;
      const range = req.headers.range;
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', item.mimeType);
      if (range && range.startsWith('bytes=')) {
        const [a, b] = range.slice(6).split(',')[0].split('-');
        const start = a === '' ? Math.max(0, total - Number(b)) : Number(a);
        const end = b === '' ? total - 1 : Math.min(total - 1, Number(b));
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || end < start) {
          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${total}`);
          res.end();
          return;
        }
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        createReadStream(item.absPath, { start, end }).pipe(res);
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Length', String(total));
      createReadStream(item.absPath).pipe(res);
      return;
    }

    next();
  };
}

export default defineConfig({
  cacheDir: 'node_modules/.vite-pulse-lab',
  publicDir: false,
  plugins: [{
    // Serve the lab page at "/" instead of the whole Plajah app (index.html).
    name: 'lab-root',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/pulse-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
      // Localhost-only Pulse 8.3 Audio File Playback Deck folder scanner & Range streamer.
      server.middlewares.use('/api/pulse/deck', createLocalDeckMiddleware());
      // The sample library while it is only on this machine (services/pulse/samples.ts):
      // /pulse-samples/v1/... -> D:/plajah-tmp/pulse-samples/v1/... (PULSE_SAMPLES_DIR overrides).
      const root = resolve(process.env.PULSE_SAMPLES_DIR || 'D:/plajah-tmp/pulse-samples');
      server.middlewares.use('/pulse-samples', (req, res, next) => {
        const rel = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
        const file = resolve(root, rel);
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : file.endsWith('.ogg') ? 'audio/ogg' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }],
  optimizeDeps: { entries: ['pulse-lab.html'] },
  build: { rollupOptions: { input: 'pulse-lab.html' } },
  server: { host: '127.0.0.1', port: 3318, strictPort: true, hmr: false, watch: { ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'] } },
});
