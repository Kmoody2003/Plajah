// Runs world-lab.html in installed Chrome on the real GPU. Waits its turn on the shared browser lock.
//   node games/apex/tools/worldLab.mjs <outDir> <job> [<job> ...]      job = shots:<towers> | bench:<towers>:<render scale> | layers:<towers>
// shots  self-check of the GPU culling, and pictures of three.js (shared shaders as in the game, then one shader per material as the reference) and Plajah
// bench  CPU time of render(), time until the GPU is done, and GPU pass time, modes alternating frame by frame
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild'; import { chromium } from 'playwright';
const [, , out, ...jobs] = process.argv, LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', NAME = 'pjworld-lab';
fs.mkdirSync(out, { recursive: true });
// BEFORE=<file>: also shoot three.js with this older copy of playkit/parts/photorealArchMaterials.ts
const BEFORE = process.env.BEFORE, older = { name: 'older-shader', setup(b) { b.onLoad({ filter: /photorealArchMaterials\.ts$/ }, (a) => ({ loader: 'ts', contents: fs.readFileSync(BEFORE, 'utf8'), resolveDir: path.dirname(a.path) })); } };
const bundle = async (plugins) => (await esbuild.build({ entryPoints: ['games/apex/src/worldLab.ts'], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error', plugins })).outputFiles[0].contents;
const [asIs, before] = await Promise.all([bundle([]), BEFORE && bundle([older])]);
const html = fs.readFileSync('games/apex/world-lab.html', 'utf8'), root = path.resolve('public');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), send = (type, body) => res.writeHead(200, { 'content-type': type, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }).end(body);   // isolated: microsecond clock
  if (p === '/') return send('text/html', html.replace('/src/worldLab.ts', u.searchParams.has('before') ? '/before.js' : '/lab.js'));
  if (p === '/lab.js') return send('text/javascript', asIs); if (p === '/before.js') return send('text/javascript', before);
  const f = path.resolve(root, '.' + p); if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return res.writeHead(404).end();
  send(f.endsWith('.json') ? 'application/json' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg', fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const queued = Date.now(); execFileSync(process.execPath, [LOCK, 'acquire', NAME], { stdio: 'inherit' });
let browser; const report = { waitedForLock: Math.round((Date.now() - queued) / 1000), console: [], jobs: {} };
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--disable-dawn-features=timestamp_quantization'] });
  const open = async (query) => {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) report.console.push(m.text().slice(0, 600)); }); page.on('pageerror', (e) => report.console.push(String(e)));
    await page.goto(`http://127.0.0.1:${server.address().port}/?manual&${query}`);
    await page.waitForFunction(() => window.lab?.ready || window.labError, null, { timeout: 90e3 });
    const err = await page.evaluate(() => window.labError); if (err) throw new Error(err); return page;
  };
  for (const job of jobs) {
    const [kind, towers, px = '1'] = job.split(':'), t0 = Date.now(), r = report.jobs[job] = {};
    if (kind === 'layers') {   // layers:<towers>: the extra pictures the game's frame needs (normal, metal + rough, motion), three.js against Plajah
      const page = await open(`modes=game&towers=${towers}&ownkeys${px === 'env' ? '&env' : ''}`);   // one shader per material: the reference the shots use
      for (const m of ['game', 'plajah']) await page.evaluate((x) => lab.warm(x), m);
      r.layers = []; for (const k of [0.3, 0.45, 0.8]) r.layers.push({ k, ...await page.evaluate((kk) => lab.layers(kk), k) }); r.plain = await page.evaluate(() => lab.layers(0.3, 0.002, true));
      r.errors = await page.evaluate(() => lab.errors); await page.close();
    } else
    if (kind === 'shots') for (const [tag, query, modes] of [...(BEFORE ? [['before', '&before', ['game']]] : []), ['ownkeys', '&ownkeys', ['game']], ['shared', '', ['game', 'plajah']]]) {
      const page = await open(`modes=game&towers=${towers}${query}`);
      for (const m of modes) await page.evaluate((x) => lab.warm(x), m); await page.waitForTimeout(2000);
      if (tag === 'shared') { r.info = await page.evaluate(() => lab.info); r.cull = await page.evaluate(async () => [await lab.verifyCull(0.1), await lab.verifyCull(0.45), await lab.verifyCull(0.8)]); }
      for (const [name, k, night] of [['day-a', 0.3, 0], ['day-b', 0.45, 0], ['day-c', 0.8, 0], ['night-a', 0.45, 1]]) for (const m of modes) {
        await page.evaluate(async ([x, kk, n]) => { lab.setNight(n); lab.setMode(x); for (let i = 0; i < 3; i++) { lab.place(kk); lab.render(); await new Promise(requestAnimationFrame); } }, [m, k, night]);
        await page.screenshot({ path: `${out}/${name}-${m === 'plajah' ? m : tag}.png` });
      }
      (r.errors ??= []).push(...await page.evaluate(() => lab.errors)); await page.close();
    } else {
      const modes = ['none', 'game', 'bundles', 'cells', 'plajah']; r.summary = [];
      for (const stamps of ['', '&gpu']) {
        const page = await open(`towers=${towers}&px=${px}${stamps}`); r.info = await page.evaluate(() => lab.info);
        for (let i = 0; i < 2; i++) for (const x of await page.evaluate((m) => lab.compare(m), modes)) r.summary.push(`${stamps ? 'gpu run' : 'cpu run'} ${i + 1} ${x.mode.padEnd(8)} draws ${String(x.draws).padStart(4)}  ${stamps ? `gpu ${x.gpu}  added ${x.added.gpu}` : `cpu ${x.cpu}  added cpu ${x.added.cpu} whole ${x.added.whole}`}`);
        (r.errors ??= []).push(...await page.evaluate(() => lab.errors)); await page.close();
      }
    }
    r.seconds = (Date.now() - t0) / 1000;
  }
} catch (e) { report.failed = String(e?.stack ?? e); } finally { await browser?.close(); server.close(); execFileSync(process.execPath, [LOCK, 'release', NAME]); }
report.console = [...new Set(report.console)].filter((l) => !/404|powerPreference/.test(l)).slice(0, 12);
fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
for (const [k, j] of Object.entries(report.jobs)) console.log(k, `${j.seconds}s`, JSON.stringify({ cull: j.cull, errors: j.errors, info: j.info }), '\n' + (j.summary ?? []).join('\n'));
console.log(JSON.stringify({ waited: report.waitedForLock, console: report.console, failed: report.failed }));
