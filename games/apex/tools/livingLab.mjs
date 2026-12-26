// Runs living-lab.html (step 2 of docs/PLAYKIT_LIVING_SURFACES.md) in installed Chrome on the real GPU. Waits its turn on the shared browser lock.
//   node games/apex/tools/livingLab.mjs <outDir> "<page query>" <job> [<job> ...]
//   job = bench:<mode,mode,...>[:frames]   GPU and CPU time, modes taking turns place by place
//       | shot:<mode,...>:<metres round the lap,...>   pictures        | run:<lab method>[:json args]   any other lab method, its answer printed
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild'; import { chromium } from 'playwright';
const [, , out, query, ...jobs] = process.argv, LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', NAME = 'living-lab';
fs.mkdirSync(out, { recursive: true });
const asIs = (await esbuild.build({ entryPoints: ['games/apex/src/livingLab.ts'], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error' })).outputFiles[0].contents;
const html = fs.readFileSync('games/apex/living-lab.html', 'utf8'), root = path.resolve('public');
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), send = (type, body) => res.writeHead(200, { 'content-type': type, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }).end(body);   // isolated: microsecond clock
  if (p === '/') return send('text/html', html.replace('/src/livingLab.ts', '/lab.js'));
  if (p === '/lab.js') return send('text/javascript', asIs);
  const f = path.resolve(root, '.' + p); if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return res.writeHead(404).end();
  send(f.endsWith('.json') ? 'application/json' : f.endsWith('.webp') ? 'image/webp' : 'image/jpeg', fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const queued = Date.now(); execFileSync(process.execPath, [LOCK, 'acquire', NAME], { stdio: 'inherit' });
let browser; const log = [];
try {
  browser = await chromium.launch({ channel: /\bintel\b/.test(query) ? 'chromium' : 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--disable-dawn-features=timestamp_quantization'] });   // Windows gives Chrome the NVIDIA card here, and Playwright's own Chromium the Intel one
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/404|powerPreference/.test(m.text())) log.push(m.text().slice(0, 900)); }); page.on('pageerror', (e) => log.push(String(e)));
  const t0 = Date.now(); await page.goto(`http://127.0.0.1:${server.address().port}/?manual&${query}`);
  await page.waitForFunction(() => window.lab?.ready || window.labError, null, { timeout: 90e3 });
  const err = await page.evaluate(() => window.labError); if (err) throw new Error(err);
  console.log('ready', ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(await page.evaluate(() => lab.info)));
  for (const job of jobs) {
    const [kind, a, ...rest] = job.split(':');
    if (kind === 'bench') for (const r of await page.evaluate(([m, n]) => lab.compare(m, n), [a.split(','), Number(rest[0] ?? 60)])) console.log(`${r.mode.padEnd(28)} gpu ${r.gpu.toFixed(2)} ms  (95%: ${r.gpu95.toFixed(2)})  cpu ${r.cpu.toFixed(2)}  ${r.passes ?? ''}`);
    else if (kind === 'shot') for (const s of rest[0].split(',')) for (const m of a.split(',')) { await page.evaluate(async ([m, s]) => { for (let i = 0; i < (lab.settle ?? 2); i++) { lab.draw(m, s); await new Promise(requestAnimationFrame); } }, [m, Number(s)]); await page.screenshot({ path: `${out}/${m}-${s}.png` }); }
    else console.log(a, JSON.stringify(await page.evaluate(([f, x]) => lab[f](...x), [a, rest.length ? JSON.parse(rest.join(':')) : []])));
  }
  log.push(...await page.evaluate(() => lab.errors));
} catch (e) { log.push(String(e?.stack ?? e)); } finally { await browser?.close(); server.close(); execFileSync(process.execPath, [LOCK, 'release', NAME]); }
console.log(log.length ? 'PROBLEMS\n' + [...new Set(log)].slice(0, 8).join('\n') : 'no errors');
