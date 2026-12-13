// Times Era Clash 3D's opening (games/era-clash-3d/src/opening.ts) the way a player meets it: load the built game,
// click "To Battle" on the story card, and wait for the opening to hand off to the boat. Prints the click-to-first-shot
// wait (the opening's own loads), each beat's start, the frames drawn and the total, as JSON.
//   node scripts/eraclash3d/openingTime.mjs [playDir] [query] [port]
// playDir: a built bundle (default public/games/era-clash/3d/play); it is served at /games/era-clash/3d/play/ with
// every other path from public/, so a scratch build (vite build --outDir D:/…) can be timed against the live assets.
// Chrome (channel) with WebGPU, 1280×720; the same flags as openingShots.mjs.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const playDir = path.resolve(process.argv[2] ?? 'public/games/era-clash/3d/play');
const query = process.argv[3] ?? '';
const port = Number(process.argv[4] ?? 4353);
const PUBLIC = path.resolve('public');
const PLAY = '/games/era-clash/3d/play/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ktx2': 'image/ktx2', '.mp3': 'audio/mpeg', '.hdr': 'application/octet-stream', '.bin': 'application/octet-stream' };

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = url.startsWith(PLAY) ? path.join(playDir, url.slice(PLAY.length)) : path.join(PUBLIC, url);
  if (file.endsWith(path.sep) || url.endsWith('/')) file = path.join(file, 'index.html');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': st.size });
    fs.createReadStream(file).pipe(res);
  });
});
await new Promise((r) => server.listen(port, '127.0.0.1', r));

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${port}${PLAY}?${query}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.eraclash3d?.opening, null, { timeout: 600000 });
const loadSec = (Date.now() - t0) / 1000;
const readMs = Number(process.env.EC3D_READ_MS ?? 3000);
await page.waitForTimeout(readMs);   // the story card is up; a player reads it for a moment (EC3D_READ_MS)
await page.evaluate(() => document.getElementById('stGo').click());   // (headless: the card's entrance animation never settles for Playwright's visibility wait)
await page.waitForFunction(() => { const t = window.eraclash3d.opening.timing; return t.ended > 0; }, null, { timeout: 600000, polling: 500 });
const t = await page.evaluate(() => window.eraclash3d.opening.timing);
const s = (ms) => Math.round(ms) / 1000;
const report = {
  bundle: playDir, loadSec,
  waitBeforeFirstShot: s(t.started - t.clicked),
  beats: t.beats.map((b, i) => ({ line: b.line, startsAt: s(b.at - t.started), lasted: s((t.beats[i + 1]?.at ?? t.ended) - b.at), planned: b.dur, voiceIn: b.spoke ? s(b.spoke - b.at) : null, lineEnds: b.said ? s(b.said - b.at) : null })),
  filmSec: s(t.ended - t.started), totalSec: s(t.ended - t.clicked),
  prepMs: await page.evaluate(() => window.eraclash3d.opening.prep),
  fps: Math.round((t.frames / ((t.ended - t.started) / 1000)) * 10) / 10, skipped: t.skipped,
};
console.log(JSON.stringify(report, null, 1));
await browser.close();
server.close();
