// Builds Kenne's Flow assets (non-character) into game GLBs and renders them for scoring.
//
//   node scripts/eraclash3d/flowAssets/run.mjs [ids…] [--no-glb] [--no-masks] [--no-beauty]
//
// Serves the repo (/repo) and the cropped textures (/tex, textures.py) to headless Chrome, where page.html runs each
// assets/<id>.js build(); writes public/games/era-clash/3d/assets/flow/<id>.glb, beauty views and a silhouette
// mask grid (yaw × elevation) to D:/plajah-tmp/eraassets/renders/<id>/ for score.py.
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const TEX = 'D:/plajah-tmp/eraassets/tex';
const OUT = path.join(REPO, 'public/games/era-clash/3d/assets/flow');
const RENDERS = 'D:/plajah-tmp/eraassets/renders';
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
let ids = args.filter((a) => !a.startsWith('--'));
if (!ids.length) ids = fs.readdirSync(path.join(HERE, 'assets')).filter((f) => f.endsWith('.js') && !f.startsWith('_')).map((f) => f.slice(0, -3));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = null;
  if (u.startsWith('/repo/')) file = path.join(REPO, u.slice(6));
  else if (u.startsWith('/tex/')) file = path.join(TEX, u.slice(5));
  else if (u.startsWith('/scripts/')) file = path.join(REPO, u);
  if (!file || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${port}/scripts/eraclash3d/flowAssets/page.html`);
await page.waitForFunction(() => window.ready === true);

const save = (file, dataUrl) => fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
fs.mkdirSync(OUT, { recursive: true });
for (const id of ids) {
  const t0 = Date.now();
  const mod = await import(`./assets/${id}.js`).catch(() => ({}));
  const info = await page.evaluate((i) => window.load(i), id);
  const dir = path.join(RENDERS, id); fs.mkdirSync(dir, { recursive: true });
  if (!flags.has('--no-glb') && mod.EXPORT !== false) {
    const b64 = await page.evaluate(() => window.exportGLB());
    fs.writeFileSync(path.join(OUT, `${id}.glb`), Buffer.from(b64, 'base64'));
    info.glbKB = Math.round(Buffer.from(b64, 'base64').length / 1024);
  }
  // the sheet's views (front, side, three-quarter …), as the asset declares them
  if (!flags.has('--no-beauty')) {
    const views = mod.VIEWS ?? [{ yaw: 0, elev: 5 }, { yaw: 90, elev: 5 }, { yaw: 40, elev: 22 }];
    const imgs = await page.evaluate(([v]) => window.render(v, 'beauty', 768, 768), [views]);
    imgs.forEach((d, i) => save(path.join(dir, `view${i}.png`), d));
  }
  if (!flags.has('--no-masks')) {
    const grid = [];
    for (const elev of mod.ELEVS ?? [0, 10, 20, 32, 45]) for (let yaw = 0; yaw < 360; yaw += 10) grid.push({ yaw, elev, fov: 22 });
    const imgs = await page.evaluate(([v]) => window.render(v, 'mask', 224, 224), [grid]);
    const mdir = path.join(dir, 'masks'); fs.mkdirSync(mdir, { recursive: true });
    imgs.forEach((d, i) => save(path.join(mdir, `y${grid[i].yaw}_e${grid[i].elev}.png`), d));
  }
  // score.py's matched cameras: a beauty render from each, for the side-by-sides
  const mf = path.join(dir, 'matched.json');
  if (flags.has('--match') && fs.existsSync(mf)) {
    const views = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const imgs = await page.evaluate(([v]) => window.render(v, 'beauty', 640, 640), [views]);
    imgs.forEach((d, i) => save(path.join(dir, `match_${i}.png`), d));
  }
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify(info, null, 1));
  console.log(id, JSON.stringify(info), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
await browser.close(); server.close();
