// node shoot.mjs <out-prefix> <glb>...   → head + chest close-ups, each GLB a row
import { chromium } from 'playwright'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const REPO = 'C:/Users/Kenne/plajah', HERE = 'D:/plajah-tmp/ec-cast/closeup';
const [,, prefix, ...glbs] = process.argv;
const T = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
const srv = http.createServer((q, s) => { const u = decodeURIComponent(new URL(q.url, 'http://x').pathname); let f = u.startsWith('/repo/') ? path.join(REPO, u.slice(6)) : u.startsWith('/f/') ? u.slice(3) : path.join(HERE, u);
  if (!fs.existsSync(f)) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'content-type': T[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, r));
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 900, height: 900 } }); p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`http://localhost:${srv.address().port}/page.html`); await p.waitForFunction(() => window.ready);
const shots = [{ at: 0.07, dist: 0.42, fov: 30, yaw: 0.45 }, { at: 0.3, dist: 0.75, fov: 30, yaw: 0.3 }];
for (const [i, g] of glbs.entries()) {
  const imgs = await p.evaluate(([u, s]) => window.shoot(u, s), [`/f/${g}`, shots]);
  imgs.forEach((d, k) => fs.writeFileSync(`${prefix}-${i}-${k}.png`, Buffer.from(d.split(',')[1], 'base64')));
  console.log('shot', g);
}
await b.close(); srv.close();
