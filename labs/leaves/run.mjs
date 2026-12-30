// Checks playkit/render/leafLight.ts on the real graphics card.  node labs/leaves/run.mjs
import http from 'node:http'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import esbuild from 'esbuild'; import { chromium } from 'playwright';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', NAME = 'leaves-lab', js = (await esbuild.build({ entryPoints: ['labs/leaves/main.ts'], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error' })).outputFiles[0].contents;
const server = http.createServer((q, r) => { const j = q.url.startsWith('/lab.js'); r.writeHead(200, { 'content-type': j ? 'text/javascript' : 'text/html' }).end(j ? js : '<!doctype html><body><script type="module" src="/lab.js"></script>'); }); await new Promise((z) => server.listen(0, '127.0.0.1', z));
if (fs.existsSync(LOCK)) execFileSync(process.execPath, [LOCK, 'acquire', NAME]); let browser, bad = 1;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] }); const page = await browser.newPage(); page.on('pageerror', (e) => console.log(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log(m.text().slice(0, 900)); });
  await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => window.lab || window.labError, null, { timeout: 45e3 }); const { lab, err } = await page.evaluate(() => ({ lab: window.lab, err: window.labError })); if (err) throw new Error(err);
  const { checks, ...n } = lab; console.log(JSON.stringify(n)); for (const [k, v] of Object.entries(checks)) console.log(v ? 'ok    ' : 'WRONG ', k); bad = Object.values(checks).includes(false) ? 1 : 0;
} catch (e) { console.log(String(e?.stack ?? e)); } finally { await browser?.close(); server.close(); if (fs.existsSync(LOCK)) execFileSync(process.execPath, [LOCK, 'release', NAME]); }
process.exitCode = bad;
