// Opus 8.4 lab: Grand Concert Hall Classical & Generative Symphonic Channel + Plajah LAN Audio Compute Host.
//   npm run lab:opus  ->  http://127.0.0.1:3319/
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vite';
import { watchIgnored } from './vite.watch-ignore.mjs';

const ALLOWED_MUSEUM_HOSTS = new Set([
  'www.artic.edu',
  'api.artic.edu',
  'images.metmuseum.org',
  'collectionapi.metmuseum.org',
  'openaccess-cdn.clevelandart.org',
  'openaccess-api.clevelandart.org',
]);

const ALLOWED_SCORE_HOSTS = new Set([
  'raw.githubusercontent.com',
  'www.mutopiaproject.org',
  'mutopiaproject.org',
  'firebasestorage.googleapis.com',
]);

async function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > maxBytes) throw new Error('Payload too large');
    chunks.push(ch);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export default defineConfig({
  cacheDir: 'node_modules/.vite-opus-lab',
  publicDir: false,
  plugins: [{
    name: 'opus-lab-root-and-scores',
    configureServer(server) {
      // Lazy-compiled Rust/WASM ABI v23 LAN Audio Compute Host for Smart TV / Phone Offload!
      let wasmModPromise = null;
      const sessions = new Map();
      const wasmPath = path.resolve(process.cwd(), 'services/melos/beats/engine/dsp/plajah_audio.wasm');

      async function getWasmModule() {
        if (!wasmModPromise) {
          wasmModPromise = WebAssembly.compile(fs.readFileSync(wasmPath));
        }
        return wasmModPromise;
      }

      server.middlewares.use(async (req, res, next) => {
        // 1. Plajah Distributed Audio Compute Host Status (allows TVs & tablets on LAN to discover this PC!)
        if (req.url === '/api/opus/compute/status') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.end(JSON.stringify({
            ready: fs.existsSync(wasmPath),
            hostName: os.hostname(),
            cpuCores: os.cpus().length,
            abiVersion: 23,
            engine: 'plajah_audio.wasm (Node LAN Compute Host)',
            activeSessions: sessions.size,
          }));
          return;
        }

        // 2. Plajah Distributed Audio Compute Chunk Renderer (`POST /api/opus/compute/render-chunk`)
        //    Executes the real Rust/WASM ABI v23 orchestra on this PC and streams lossless 16-bit WAV back to the TV!
        if (req.url === '/api/opus/compute/render-chunk' && req.method === 'POST') {
          try {
            const payload = await readJsonBody(req);
            const score = payload?.score;
            const startSec = Math.max(0, Number(payload?.startSec ?? 0));
            const durationSec = Math.max(0.5, Math.min(12, Number(payload?.durationSec ?? 5)));
            const sampleRate = Number(payload?.sampleRate ?? 44100);
            const venue = payload?.venue || score?.venue || 'orchestra-hall-detroit';
            if (!score || !Array.isArray(score.events)) {
              res.statusCode = 400;
              res.end('Missing Opus score payload');
              return;
            }

            const [coreMod, relayMod, wasmMod] = await Promise.all([
              server.ssrLoadModule('/services/opus/opusRendererCore.ts'),
              server.ssrLoadModule('/services/opus/distributedAudioRelay.ts'),
              getWasmModule(),
            ]);

            const key = `${score.id}:${venue}:${sampleRate}`;
            let entry = sessions.get(key);
            if (!entry || Math.abs(entry.cursorSec - startSec) > 0.25) {
              if (entry) {
                try { entry.session.dispose(); } catch { /* */ }
                sessions.delete(key);
              }
              if (sessions.size >= 4) {
                const oldestKey = sessions.keys().next().value;
                if (oldestKey) {
                  try { sessions.get(oldestKey)?.session.dispose(); } catch { /* */ }
                  sessions.delete(oldestKey);
                }
              }
              const session = new coreMod.OpusRendererCore(wasmMod, score, sampleRate, startSec, {
                venue,
                hallMix: 1.0,
                roomAir: true,
              });
              entry = { session, cursorSec: startSec };
              sessions.set(key, entry);
            }

            const t0 = performance.now();
            const chunk = entry.session.renderChunk(durationSec);
            const elapsedMs = Math.max(1, performance.now() - t0);
            const renderedDur = chunk.frames / Math.max(1, chunk.sampleRate);
            const rtf = renderedDur / (elapsedMs * 0.001);
            entry.cursorSec = chunk.startSec + renderedDur;

            const wav = relayMod.encodeStereoPcm16Wav(chunk.left, chunk.right, chunk.sampleRate);
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Expose-Headers', 'X-Opus-Telemetry');
            res.setHeader('X-Opus-Telemetry', JSON.stringify({
              startSec: chunk.startSec,
              durationSec: renderedDur,
              finished: entry.session.isFinished,
              rtf: Number(rtf.toFixed(2)),
              dynamicEnergy: chunk.dynamicEnergy,
              chairLevels: chunk.chairLevels,
              activeRigs: chunk.activeRigs,
            }));
            res.end(Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength));
            return;
          } catch (err) {
            res.statusCode = 500;
            res.end(`Compute render error: ${String(err?.message ?? err)}`);
            return;
          }
        }

        // 3. Same-origin proxy for open-access public-domain museum paintings (zero CORS taint on 3D art wall!)
        if (req.url?.startsWith('/api/opus/art-img?')) {
          try {
            const parsed = new URL(req.url, 'http://127.0.0.1:3319');
            const target = parsed.searchParams.get('url') || '';
            const targetUrl = new URL(target);
            if (targetUrl.protocol !== 'https:' || !ALLOWED_MUSEUM_HOSTS.has(targetUrl.hostname)) {
              res.statusCode = 403;
              res.end('Forbidden museum host');
              return;
            }
            const upstream = await fetch(targetUrl.toString(), {
              headers: { 'User-Agent': 'Plajah-Opus/8.4 (OpenAccess Educational Concert Hall)' },
              signal: AbortSignal.timeout(9000),
            });
            if (!upstream.ok) {
              res.statusCode = upstream.status;
              res.end('Upstream error');
              return;
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(buf);
            return;
          } catch {
            res.statusCode = 502;
            res.end('Museum proxy unavailable');
            return;
          }
        }

        // 3b. Same-origin proxy for CC0/PD OpenScore Orchestra `.mxl` & Mutopia `.mid` full symphonies!
        if (req.url?.startsWith('/api/opus/score-file?')) {
          try {
            const parsed = new URL(req.url, 'http://127.0.0.1:3319');
            const target = parsed.searchParams.get('url') || '';
            const targetUrl = new URL(target);
            if (targetUrl.protocol !== 'https:' || !ALLOWED_SCORE_HOSTS.has(targetUrl.hostname)) {
              res.statusCode = 403;
              res.end('Forbidden score host');
              return;
            }
            const upstream = await fetch(targetUrl.toString(), {
              headers: { 'User-Agent': 'Plajah-Opus/8.4 (PublicDomain Score Loader)' },
              signal: AbortSignal.timeout(15000),
            });
            if (!upstream.ok) {
              res.statusCode = upstream.status;
              res.end('Upstream score unavailable');
              return;
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(buf);
            return;
          } catch {
            res.statusCode = 502;
            res.end('Score proxy unavailable');
            return;
          }
        }

        // 4. Serve the on-platform 3,388-score public-domain catalog right inside the lab!
        if (req.url === '/scores/catalog.json') {
          const catalogPath = path.resolve(process.cwd(), 'public/scores/catalog.json');
          if (fs.existsSync(catalogPath)) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            fs.createReadStream(catalogPath).pipe(res);
            return;
          }
        }

        // 5. Serve Plajah Character Designer avatar assets (`/games/apex/avatar/*`) cleanly inside the lab!
        if (req.url?.startsWith('/opus/plates/')) {
          // Outdoor venue background plates (public/opus/plates, scripts/opus/generateOutdoorPlates.mjs)
          const plateRoot = path.resolve(process.cwd(), 'public/opus/plates');
          const fullPath = path.resolve(plateRoot, req.url.split('?')[0].slice('/opus/plates/'.length));
          if (fullPath.startsWith(plateRoot + path.sep) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
            const ext = path.extname(fullPath).toLowerCase();
            res.setHeader('Content-Type', ext === '.json' ? 'application/json; charset=utf-8' : ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'application/octet-stream');
            res.setHeader('Cache-Control', 'no-cache');
            fs.createReadStream(fullPath).pipe(res);
            return;
          }
        }
        if (req.url?.startsWith('/games/apex/avatar/')) {
          const rawPath = req.url.split('?')[0];
          const avatarRoot = path.resolve(process.cwd(), 'public/games/apex/avatar');
          const relPath = rawPath.slice('/games/apex/avatar/'.length);
          const fullPath = path.resolve(avatarRoot, relPath);
          if (fullPath.startsWith(avatarRoot + path.sep) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
            const ext = path.extname(fullPath).toLowerCase();
            const mime = ext === '.glb'
              ? 'model/gltf-binary'
              : ext === '.json'
                ? 'application/json; charset=utf-8'
                : ext === '.webp'
                  ? 'image/webp'
                  : ext === '.jpg' || ext === '.jpeg'
                    ? 'image/jpeg'
                    : ext === '.png'
                      ? 'image/png'
                      : 'application/octet-stream';
            res.setHeader('Content-Type', mime);
            res.setHeader('Cache-Control', 'public, max-age=3600');
            fs.createReadStream(fullPath).pipe(res);
            return;
          }
        }
        if (req.url === '/' || req.url === '/index.html' || req.url?.startsWith('/?')) {
          req.url = '/opus-lab.html' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '');
        }
        next();
      });
    },
  }],
  optimizeDeps: { entries: ['opus-lab.html'] },
  build: { rollupOptions: { input: 'opus-lab.html' } },
  server: {
    host: '127.0.0.1',
    port: 3319,
    strictPort: true,
    hmr: false,
    watch: {
      ignored: [watchIgnored, '**/dist*/**', '**/docs/**', '**/public/**', '**/.claude/**', '**/tests/**', '**/scripts/**'],
    },
  },
});
