// Runs the ground test scene on the real graphics card and waits its turn on the shared browser lock.
//   node labs/ground/run.mjs <outDir> "<page query>" shot:<tier,...>:<view,...>[:seconds[:wet[:show]]]  bench:<tier,...>:<view,...>[:frames]  agree:<tier,...>:<seconds>
// "intel" in the query picks the built-in Intel graphics.
import http from 'node:http'; import fs from 'node:fs'; import { execFileSync } from 'node:child_process'; import esbuild from 'esbuild'; import { chromium } from 'playwright';
const [, , out, query = '', ...jobs] = process.argv, LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', NAME = 'ground-lab'; fs.mkdirSync(out, { recursive: true });
const js = (await esbuild.build({ entryPoints: ['labs/ground/main.ts'], bundle: true, format: 'esm', target: 'es2022', write: false, logLevel: 'error' })).outputFiles[0].contents, html = fs.readFileSync('labs/ground/index.html', 'utf8').replace('./main.ts', '/lab.js');
const server = http.createServer((q, r) => { const js1 = q.url.startsWith('/lab.js'); if (!js1 && !/^\/(\?|$)/.test(q.url)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': js1 ? 'text/javascript' : 'text/html' }).end(js1 ? js : html); }); await new Promise((r) => server.listen(0, '127.0.0.1', r));
execFileSync(process.execPath, [LOCK, 'acquire', NAME], { stdio: 'inherit' }); let browser; const log = [];
try {
  browser = await chromium.launch({ channel: /\bintel\b/.test(query) ? 'chromium' : 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--disable-dawn-features=timestamp_quantization'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } }); page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/404|powerPreference/.test(m.text())) log.push(m.text().slice(0, 1500)); }); page.on('pageerror', (e) => log.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/?manual&${query}`); await page.waitForFunction(() => window.lab?.ready || window.labError, null, { timeout: 60e3 }); const err = await page.evaluate(() => window.labError); if (err) throw new Error(err); console.log(await page.evaluate(() => lab.info.card));
  for (const job of jobs) {
    const [kind, tiers, views, a, b, c] = job.split(':');
    if (kind === 'bench') { const r = await page.evaluate(([t, v, n]) => lab.bench(t, v, n), [tiers.split(','), views.split(','), Number(a || 120)]); fs.writeFileSync(`${out}/bench${/intel/.test(query) ? '-intel' : ''}.json`, JSON.stringify(r, null, 1)); for (const e of r) console.log(e.id.padEnd(26), `ground ${e.ground.toFixed(2)} (95%: ${e.ground95.toFixed(2)})  marks ${e.marks.toFixed(3)} (95%: ${e.marks95.toFixed(3)}, ${(e.marksOften * 100).toFixed(0)}% of frames)  game thread ${e.cpu.toFixed(3)} (95%: ${e.cpu95.toFixed(3)})  ${(e.triangles / 1000).toFixed(0)}k tri  ${e.megabytes.toFixed(0)} MB  made in ${e.made.toFixed(0)} ms`); }
    else if (kind === 'agree') for (const t of tiers.split(',')) console.log(t, JSON.stringify(await page.evaluate(([t, n]) => lab.agree(t, n), [t, Number(views || 40)])));
    else for (const t of tiers.split(',')) for (const v of views.split(',')) { const name = `${t}-${v}${a ? `-${a}` : ''}${b ? `-w${b}` : ''}${c ? `-s${c}` : ''}.png`; const url = await page.evaluate(async ([t, v, at, wet, show]) => { for (let i = 0; i < 12; i++) lab.draw(t, v, at, { ...(wet === '' ? {} : { wet: Number(wet) }), show, budget: 999 }); const u = document.querySelector('canvas').toDataURL('image/png'); await lab.done(); return u; }, [t, v, Number(a || 47), b ?? '', Number(c || 0)]); fs.writeFileSync(`${out}/${name}`, Buffer.from(url.split(',')[1], 'base64')); console.log(name); }
  }
  log.push(...await page.evaluate(() => lab.errors));
} catch (e) { log.push(String(e?.stack ?? e)); } finally { await browser?.close(); server.close(); execFileSync(process.execPath, [LOCK, 'release', NAME]); }
console.log(log.length ? 'PROBLEMS\n' + [...new Set(log)].slice(0, 6).join('\n') : 'no errors'); process.exitCode = log.length ? 1 : 0;
