// playkit/tools/menuCheck.mjs: how fast each game's menu is there, how smoothly it runs and how soon it answers a key. Every game the same way, one after another in one browser.
//   node playkit/tools/menuCheck.mjs <tag> [--games=pool,ravencrest] [--sec=8] [--wait=25] [--profile]
// Per game: the page's first paint, when the picture settles (1 s without a stall over 100 ms), then arrows and Tab for a few seconds.
import { chromium } from 'playwright'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2), tag = args.find((a) => !a.startsWith('--')) ?? 'menus', flag = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const trial = flag('trial', ''); // --trial=pool=D:/dir : a trial build in place of that game's page folder
const PAGES = { 'era-clash': 'era-clash/index.html', 'era-clash-3d': 'era-clash/3d/play/index.html', pool: 'pool/play/index.html', ravencrest: 'ravencrest/play/index.html', 'rift-realm': 'rift-realm/play/index.html', lexicon: 'lexicon/play/index.html' };
const root = path.resolve('public'), out = 'D:/plajah-tmp/menu', pick = flag('games', Object.keys(PAGES).join(',')).split(','), SEC = +flag('sec', 8), WAIT = +flag('wait', 25);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', mp4: 'video/mp4' };
const server = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); { const [tg, td] = trial.split('='), base = tg && path.join(root, 'games', path.dirname(PAGES[tg])); if (td && f.startsWith(base)) { f = path.join(td, f.slice(base.length)); } else if (!f.startsWith(root)) { r.writeHead(403).end(); return; } } if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); if (!fs.existsSync(f)) { r.writeHead(404).end(); return; }
  const size = fs.statSync(f).size, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : size - 1; r.writeHead(m ? 206 : 200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream', 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) }); fs.createReadStream(f, { start: a, end: b }).pipe(r); });
const lock = (w) => { const l = 'D:/plajah-tmp/browserlock/lock.mjs'; if (fs.existsSync(l)) execFileSync('node', [l, w, 'menus-' + tag], { stdio: 'inherit' }); };
lock('acquire'); await new Promise((r) => server.listen(0, '127.0.0.1', r)); let ctx; const all = {};
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-menus', { channel: 'chromium', viewport: { width: 1920, height: 1080 }, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  await ctx.addInitScript(() => { const W = window.__m = { gaps: [], keys: [] }; let last = 0; const f = (t) => { requestAnimationFrame(f); if (last) W.gaps.push([t, t - last]); last = t; }; requestAnimationFrame(f); addEventListener('keydown', (e) => { const at = e.timeStamp; requestAnimationFrame(() => setTimeout(() => W.keys.push(performance.now() - at), 0)); }, true); });
  for (const g of pick) {
    const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
    const c = args.includes('--profile') ? await ctx.newCDPSession(page) : null; if (c) { await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 1000 }); await c.send('Profiler.start'); }
    try {
      await page.goto(`http://127.0.0.1:${server.address().port}/games/${PAGES[g]}?telemetry=off${flag('query', '')}`, { waitUntil: 'commit', timeout: 60000 });
      const settle = await page.evaluate((wait) => new Promise((done) => { const id = setInterval(() => { const n = performance.now(), bad = __m.gaps.filter((x) => x[1] > 100).at(-1)?.[0] ?? 0; if ((n - bad > 1500 && n > 4000 && document.readyState === 'complete') || n > wait * 1000) { clearInterval(id); done(Math.round(bad)); } }, 100); }), WAIT);
      await page.screenshot({ path: `${out}/${tag}-${g}-1.jpg`, type: 'jpeg', quality: 75, timeout: 60000 }).catch(() => {});
      const from = await page.evaluate(() => performance.now()), keys = ['ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'Tab'];
      for (let i = 0; i < SEC / 0.4; i++) { await page.keyboard.press(keys[i % keys.length]); await page.waitForTimeout(400); }
      const r = await page.evaluate((from) => { const v = __m.gaps.filter((x) => x[0] >= from).map((x) => x[1]).sort((a, b) => a - b), t = v.reduce((a, b) => a + b, 0), k = __m.keys.sort((a, b) => a - b), p = performance.getEntriesByName('first-contentful-paint')[0]; return { paint: Math.round(p?.startTime ?? -1), fps: +(v.length / t * 1000).toFixed(1), mid: Math.round(v[v.length >> 1]), worst: Math.round(v.at(-1)), stalls: v.filter((x) => x > 100).length, key: Math.round(k[k.length >> 1] ?? -1), keyWorst: Math.round(k.at(-1) ?? -1), mb: Math.round(performance.getEntriesByType('resource').reduce((s, e) => s + (e.encodedBodySize || 0), 0) / 1e6) }; }, from);
      if (c) fs.writeFileSync(`${out}/${tag}-${g}.cpuprofile`, JSON.stringify((await c.send('Profiler.stop')).profile));
      await page.screenshot({ path: `${out}/${tag}-${g}-2.jpg`, type: 'jpeg', quality: 75, timeout: 60000 }).catch(() => {});
      all[g] = { settle, ...r, errors }; console.log(`${g}: first paint ${r.paint} ms, last loading stall at ${settle} ms, ${r.mb} MB; menu ${r.fps} fps, middle ${r.mid} ms, worst ${r.worst} ms, ${r.stalls} stalls; key to screen ${r.key} ms, worst ${r.keyWorst} ms${errors.length ? '; errors ' + JSON.stringify(errors) : ''}`);
    } catch (e) { console.log(`${g}: ${String(e).slice(0, 200)}`); } finally { await page.close().catch(() => {}); }
  }
  fs.writeFileSync(`${out}/${tag}.json`, JSON.stringify(all, null, 1));
} finally { await ctx?.close().catch(() => {}); server.close(); server.closeAllConnections?.(); lock('release'); }
