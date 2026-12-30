// Runs the plant field's test on the real graphics card and waits its turn on the shared browser lock.  node labs/plants/run.mjs <outDir> [intel]
import http from 'node:http'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import esbuild from 'esbuild'; import { chromium } from 'playwright';
const [, , out = 'D:/plajah-tmp/perf/plant-field', card = ''] = process.argv, LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', NAME = 'plants-lab'; fs.mkdirSync(out, { recursive: true });
const js = (await esbuild.build({ entryPoints: ['labs/plants/main.ts'], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error' })).outputFiles[0].contents;
const server = http.createServer((q, r) => { const j = q.url.startsWith('/lab.js'); r.writeHead(200, { 'content-type': j ? 'text/javascript' : 'text/html' }).end(j ? js : '<!doctype html><body style="margin:0"><script type="module" src="/lab.js"></script>'); }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
if (fs.existsSync(LOCK)) execFileSync(process.execPath, [LOCK, 'acquire', NAME]); let browser; const log = [];
try {
  browser = await chromium.launch({ channel: card ? 'chromium' : 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--force-device-scale-factor=1'] }); const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) log.push(m.text().slice(0, 900)); }); page.on('pageerror', (e) => log.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/?${card}`); await page.waitForFunction(() => window.lab?.ready || window.labError, null, { timeout: 60e3 }); const err = await page.evaluate(() => window.labError); if (err) throw new Error(err);
  console.log(await page.evaluate(() => `${lab.card}: ${lab.places} places`));
  for (const v of ['low', 'valley', 'hill', 'air']) {
    console.log(v, 'agree', JSON.stringify(await page.evaluate((v) => lab.agree(v), v))); console.log(v, 'hiding changes the picture', JSON.stringify(await page.evaluate((v) => lab.same(v), v)));
    if (v !== 'valley') for (const n of [1, 10]) console.log(v, `${n} a place`, JSON.stringify(await page.evaluate(([v, n]) => lab.time(v, n), [v, n])));
    fs.writeFileSync(`${out}/${v}.png`, Buffer.from((await page.evaluate((v) => lab.shot(v), v)).split(',')[1], 'base64'));
  }
  log.push(...await page.evaluate(() => lab.errors));
} catch (e) { log.push(String(e?.stack ?? e)); } finally { await browser?.close(); server.close(); if (fs.existsSync(LOCK)) execFileSync(process.execPath, [LOCK, 'release', NAME]); }
console.log(log.length ? 'PROBLEMS\n' + [...new Set(log)].slice(0, 5).join('\n') : 'no errors'); process.exitCode = log.length ? 1 : 0;
