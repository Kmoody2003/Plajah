// games/apex/tools/film/courseFilm.mjs
//
// The course films: each race course photographed in the real game at its fullest, with no racing cars, one file per shot. The race-day show cuts them
// together (src/broadcast/courseFilm.ts) while the race is built behind them.
//   node games/apex/tools/film/courseFilm.mjs <circuit id> [--stills] [--only=wide-orbit,road] [--skip=shot,shot] [--at=0,0.5,1] [--out=D:/plajah-tmp/coursefilm] [--fps=30] [--tod=golden] [--port=]
// --stills: three frames a shot on one sheet, to judge the framing before filming. Otherwise every shot is filmed and written as AV1 to public/games/apex/broadcast/film/<id>/.
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { execFileSync, spawn } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
const plan = () => import('./courseShots.mjs?v=' + fs.statSync(new URL('./courseShots.mjs', import.meta.url)).mtimeMs);      // read afresh: --watch reshoots when it changes
// --watch: after the stills, wait for courseShots.mjs to change and shoot them again (D:/plajah-tmp/coursefilm/STOP ends it; so do 25 quiet minutes)
import { GRADE } from './grade.mjs';
const argv = process.argv.slice(2), flags = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), id = argv.find((a) => !a.startsWith('--')) ?? 'ironport_grand_circuit';
/** --play=<folder>: another build of the game, so the one in the repo can be rebuilt meanwhile */
const at = (u) => { const c = path.normalize(u).replace(/^[\\/]+/, ''), k = path.join('games', 'apex', 'play') + path.sep; return flags.play && c.startsWith(k) ? path.join(flags.play, c.slice(k.length)) : path.join(pub, c); };
const big = (flags.size ?? '2560x1440').split('x').map(Number);   // drawn at this size, kept at 1080p
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../public'), out = path.join(flags.out ?? 'D:/plajah-tmp/coursefilm', id), film = path.join(pub, 'games/apex/broadcast/film', id);
const FPS = Number(flags.fps ?? 30), FF = flags.ffmpeg ?? 'D:/plajah-tmp/appcheck/out/ffmpeg/ffmpeg.exe', stills = 'stills' in flags, tod = flags.tod ?? (id.startsWith('lumina') ? 'night' : 'golden');

const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-film'], { stdio: 'ignore' });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary' };
const server = http.createServer((q, r) => { const f = at(decodeURIComponent(q.url.split('?')[0])); let st; try { st = fs.statSync(f); } catch { /* missing */ } if (!st?.isFile()) { r.writeHead(404); r.end(); return; }
  const h = { 'Content-Type': T[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=600' }, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  if (m) { const a = +m[1], b = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1; r.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(r); } else { r.writeHead(200, { ...h, 'Content-Length': st.size }); fs.createReadStream(f).pipe(r); } });
const t0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...a), wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** the game's clock, stepped by hand: every film frame is exactly 1/fps of a second of the world, however long it takes to draw */
const CLOCK = () => {
  const realNow = performance.now.bind(performance), realRaf = requestAnimationFrame.bind(window); let mode = 'real', shift = 0, base = 0, anchor = 0, last = 0, ids = 0; const queue = new Map();
  const now = () => { let t = mode === 'real' ? realNow() - shift : base + (realNow() - anchor) * 0.002; if (t < last) t = last; return (last = t); };
  performance.now = now;
  window.requestAnimationFrame = (cb) => { const n = ++ids; if (mode === 'real') realRaf(() => { if (queue.delete(n)) cb(now()); }); queue.set(n, cb); return n; };
  window.cancelAnimationFrame = (n) => { queue.delete(n); };
  window.__film = { freeze() { if (mode === 'step') return; base = now(); anchor = realNow(); mode = 'step'; },
    run() { if (mode === 'real') return; const t = now(); mode = 'real'; shift = realNow() - t; for (const n of [...queue.keys()]) realRaf(() => { const cb = queue.get(n); if (cb && queue.delete(n)) cb(now()); }); },
    step(ms) { base = Math.max(base + ms, last); anchor = realNow(); const cbs = [...queue.values()]; queue.clear(); const t = now(); for (const cb of cbs) { try { cb(t); } catch (e) { console.error(e); } } } };
};
fs.mkdirSync(out, { recursive: true }); lock('acquire'); const beat = setInterval(() => { try { fs.writeFileSync('D:/plajah-tmp/browserlock/LOCK', `apex-film ${Date.now()}`); } catch { /* */ } }, 60000);   // a long shoot keeps its turn
await new Promise((r) => server.listen(0, '127.0.0.1', r)); let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-film', { channel: 'chromium', viewport: { width: big[0], height: big[1] }, deviceScaleFactor: 1, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); page.setDefaultTimeout(300000); const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 200))); page.on('console', (m) => { const s = m.text(); if (/tree|forest|foliage/i.test(s)) say('·', s.slice(0, 200)); });
  await page.addInitScript(CLOCK); await page.addInitScript(() => { try { localStorage.setItem('apex.assist', JSON.stringify({ line: false })); } catch { /* */ } });
  await page.goto(`http://127.0.0.1:${server.address().port}/games/apex/play/region.html?telemetry=off&intro=off&gridcuts=0&tier=high&scale=1${flags.query ? '&' + flags.query : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.regionViewer && (document.getElementById('bootSplash') === null || document.getElementById('bootSplash')?.classList.contains('boot-done')), undefined, { polling: 200 }); say('the menu is up');
  await page.evaluate(({ id, tod }) => { window.setTod(tod); const R = regionViewer; R.filmDetail(true); R.startDrive(id); }, { id, tod });
  await page.waitForFunction(() => regionViewer.readyToRace(), undefined, { polling: 300 });
  // every district, wood and verge is built one after another once the menu is up: a shoot that starts before the last of them films empty fields
  await page.waitForFunction(() => !regionViewer.worldDone || regionViewer.worldDone(), undefined, { polling: 500, timeout: 600000 }).catch(() => say('! the world is not finished')); say('on the grid', JSON.stringify(await page.evaluate(() => { const f = regionViewer.frameStats(); return { heroTrees: f.heroTrees, atlas: f.atlasTrees, tier: f.tier, scale: f.scale }; })));
  // nothing that belongs to the race itself: no cars, no labels, no markers
  await page.evaluate(() => { const R = regionViewer, s = document.createElement('style'); s.textContent = 'body *{visibility:hidden!important} canvas{visibility:visible!important}'; document.head.append(s);
    const gone = new WeakSet(), off = (o) => { if (!o || gone.has(o)) return; gone.add(o); Object.defineProperty(o, 'visible', { get: () => false, set() { /* stays out of the film */ }, configurable: true }); };
    let calls = 0; window.__hide = (all) => { if (!all && calls++ % 45) return; off(R.drive()?.car); for (const m of R.aiMeshes()) off(m); R.scene.traverse((o) => { if (/chevron|racing-line|driving-line|schematic/i.test(o.name)) off(o); }); const l = R.scene.getObjectByName('labels'); if (l) l.visible = false; R.scene.traverse((o) => { if (o.isSprite && o.material?.depthTest === false) o.visible = false; }); };
    const c = R.camera; let fov = c.fov; Object.defineProperty(c, 'fov', { get: () => fov, set() { /* the shot's own lens stays on */ }, configurable: true }); window.__lens = (f) => { fov = f; c.updateProjectionMatrix(); }; });
  await page.evaluate(() => { let enc, bits = [], shade = null, k, g; window.__aim = (k, u, f) => { const n = k.length - 1, x = Math.min(n - 1e-6, u * n), i = Math.floor(x), t = x - i, a = k[i], b = k[i + 1], m = a.map((v, j) => v + (b[j] - v) * t); regionViewer.cam(m[0], m[1], m[2], m[3], m[4], m[5]); __lens(m[6]); regionViewer.focus(f ? { at: m[7], ...f } : null); __hide(); };
    window.__reel = {
      async open(w, h) { k = document.createElement('canvas'); k.width = w; k.height = h; g = k.getContext('2d', { alpha: false }); g.imageSmoothingQuality = 'high'; bits = [];
        enc = new VideoEncoder({ output: (c, m) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); bits.push(b); if (m?.decoderConfig?.colorSpace) shade = m.decoderConfig.colorSpace; }, error: (e) => console.error('encoder', e) });
        enc.configure({ codec: 'avc1.640034', width: w, height: h, bitrate: 110e6, framerate: 30, bitrateMode: 'variable', latencyMode: 'quality', hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } }); },
      async shoot({ from, to, N, k: keys, f, ms }) { for (let i = from; i < to; i++) { __aim(keys, i / (N - 1), f); __film.step(ms); g.drawImage(regionViewer.renderer.domElement, 0, 0, k.width, k.height); const v = new VideoFrame(k, { timestamp: Math.round(i * 1e6 / 30) }); enc.encode(v, { keyFrame: i % 30 === 0 }); v.close(); await new Promise((r) => setTimeout(r)); while (enc.encodeQueueSize > 3) await new Promise((r) => setTimeout(r, 2)); }
        if (to >= N) await enc.flush(); return this.take(); },
      take() { let n = 0; for (const b of bits) n += b.length; const all = new Uint8Array(n); let at = 0; for (const b of bits) { all.set(b, at); at += b.length; } bits = []; let s = ''; for (let i = 0; i < n; i += 32768) s += String.fromCharCode.apply(null, all.subarray(i, i + 32768)); return btoa(s); },
      close() { enc.close(); return shade && { primaries: shade.primaries, transfer: shade.transfer, matrix: shade.matrix, full: shade.fullRange }; } }; });
  const facts = await page.evaluate((id) => { const R = regionViewer, C = R.meta.circuits[id], pts = (C.xz ?? C).map((p) => Array.isArray(p) ? [p[0], p[1]] : [p.x, p.z]);
    return { route: pts.map(([x, z]) => [x, R.groundH(x, z), z]), buildings: (R.debug().cityItems ?? []).map((b) => { const x = b.bx ?? b.x, z = b.bz ?? b.z; return [x, z, Math.hypot(b.w, b.d) / 2, b.h ?? 0, b.w / 2, b.d / 2, b.rotY ?? 0, R.groundH(x, z)]; }) }; }, id);
  // the landmark towers, works and halls are drawn from their own plans: their real sizes, and a little more (crowns, spires, overhangs)
  const extra = []; for (const [f, k] of [['ironport_architecture_plan', 'towers'], ['industrial_architecture_plan', 'buildings'], ['cultural_architecture_plan', 'buildings'], ['lumina_city', 'towers']]) for (const b of JSON.parse(fs.readFileSync(path.join(pub, `games/apex/region/${f}.json`)))[k]) extra.push([b.x, b.z, Math.hypot(b.w, b.d) / 2 + 6, Math.max(b.heightM ?? 0, b.approxHeightM ?? 0, b.h ?? 0) * 1.1, b.w / 2 + 5, b.d / 2 + 5, b.rotY ?? 0]);
  { const g = await page.evaluate((p) => p.map(([x, z]) => regionViewer.groundH(x, z)), extra); extra.forEach((b, i) => { b.push(g[i]); facts.buildings.push(b); }); }
  facts.sun = tod === 'sunrise' ? [12400, 2200] : [-13000, -2400];
  // the map itself: where it ends, and its ground every 120 m (the lake bed's apron starts from the map's corners)
  facts.land = await page.evaluate(() => { const R = regionViewer, bed = R.scene.getObjectByName('lake-bed-apron')?.geometry.getAttribute('position').array; if (!bed) return null; const F = 40000, x0 = bed[0] + F, z0 = bed[2] + F, z1 = bed[11] - F, x1 = x0 + R.meta.width * R.meta.mpp, step = 120, nx = Math.floor((x1 - x0 - 24) / step) + 1, nz = Math.floor((z1 - z0 - 24) / step) + 1, h = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h.push(Math.round(R.groundH(x0 + 12 + i * step, z0 + 12 + j * step) * 10) / 10); return { x0, z0, x1, z1, step, nx, nz, h }; }); say('map', facts.land && [facts.land.x0, facts.land.z0, facts.land.x1, facts.land.z1].map(Math.round).join(' '));
  facts.trees = await page.evaluate((route) => { if (!regionViewer.treesNear) return []; const seen = new Set(), out = []; for (let i = 0; i < route.length; i++) for (const t of regionViewer.treesNear(route[i][0], route[i][2], 230)) if (!seen.has(t)) { seen.add(t); out.push([t.x, t.z, t.h, regionViewer.groundH(t.x, t.z), t.conifer ? 0.2 : 0.27]); } return out; }, facts.route); say(facts.trees.length, 'trees along it');
  const ground = async (pts) => page.evaluate((pts) => pts.map(([x, z]) => regionViewer.groundH(x, z)), pts);
  const roundOf = async () => {
  const mod = await plan(); await page.evaluate(mod.LIGHT, tod); await wait(1500);
  let shots = await mod.planCourseShots(id, facts, ground); if (mod.ONLY && stills) shots = shots.filter((s) => mod.ONLY.includes(s.name)); if (flags.only) shots = shots.filter((s) => flags.only.split(',').includes(s.name)); if (flags.skip) shots = shots.filter((s) => !flags.skip.split(',').includes(s.name)); say(shots.length, 'shots,', facts.buildings.length, 'buildings');
  fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify(shots));
  const aim = (s, u) => page.evaluate(({ k, u, f }) => { const n = k.length - 1, x = Math.min(n - 1e-6, u * n), i = Math.floor(x), t = x - i, a = k[i], b = k[i + 1], m = a.map((v, j) => v + (b[j] - v) * t); regionViewer.cam(m[0], m[1], m[2], m[3], m[4], m[5]); __lens(m[6]); regionViewer.focus(f ? { at: m[7], ...f } : null); __hide(); }, { k: s.keys, u, f: s.focus ?? null });
  const step = (n = 1, ms = 1000 / FPS) => page.evaluate(({ n, ms }) => { for (let i = 0; i < n; i++) { __hide(); __film.step(ms); } }, { n, ms });
  const pending = () => page.evaluate(() => (regionViewer.asyncPipelines()?.compile?.ahead ?? regionViewer.asyncPipelines()?.pending ?? 0) + (regionViewer.builds()?.queued ?? 0) + (regionViewer.builds()?.pending ?? 0));
  const settle = async (max = 40) => { await page.evaluate(() => __film.run()); let quiet = 0; for (let i = 0; i < max * 2 && quiet < 3; i++) { await wait(400); quiet = (await pending()) ? 0 : quiet + 1; } await page.evaluate(() => __film.freeze()); await step(10); };
  const grab = (w, h, q) => page.evaluate(({ w, h, q }) => { const c = regionViewer.renderer.domElement, k = window.__k ??= document.createElement('canvas'); if (k.width !== w) { k.width = w; k.height = h; } const g = k.getContext('2d'); g.imageSmoothingQuality = 'high'; __hide(); __film.step(window.__ms); g.drawImage(c, 0, 0, w, h); return k.toDataURL('image/jpeg', q); }, { w, h, q }).then((u) => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64'));
  await page.evaluate((ms) => { window.__ms = ms; }, 1000 / FPS);
  for (const s of shots) {
    if (!stills && !('again' in flags) && fs.existsSync(path.join(out, s.name + '.mp4'))) { say(s.name, 'is there already'); continue; }
    const a = Date.now();
    if (stills) { for (const u of (flags.at ?? '0,0.5,1').split(',').map(Number)) { await aim(s, u); await settle(u ? 1.5 : 4); fs.writeFileSync(path.join(out, `${s.name}-${u}.jpg`), await grab(960, 540, 0.85)); if (flags.probe) { const m = await import(pathToFileURL(path.resolve(flags.probe)).href); await m.default({ page, grab, step, say, out, name: `${s.name}-${u}`, fs, path }); } } say(s.name, ((Date.now() - a) / 1000).toFixed(0), 's'); continue; }
    // the whole move once, fast, so everything it will see is loaded and built before the first frame is kept
    for (const u of [1, 0.75, 0.5, 0.25, 0]) { await aim(s, u); await settle(10); }
    // drawn, scaled and encoded on the card, 12 frames a call (a still picture per frame took 0.4 s each)
    const N = Math.round(s.sec * FPS), master = path.join(out, s.name + '.mp4'), raw = master + '.h264', fd = fs.openSync(raw, 'w'); await page.evaluate(() => { __hide(true); return __reel.open(1920, 1080); });
    if ('profile' in flags) {   // where a frame's time goes: 12 frames, the 45 functions with the most time of their own
      const c = await ctx.newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start'); const t = Date.now();
      await page.evaluate((o) => __reel.shoot(o), { from: 0, to: 12, N, k: s.keys, f: s.focus ?? null, ms: 1000 / FPS }); const took = Date.now() - t, { profile } = await c.send('Profiler.stop'), own = new Map(), at = new Map(profile.nodes.map((n) => [n.id, n]));
      profile.samples.forEach((id, i) => { const f = at.get(id).callFrame, k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().slice(0, 28)}:${f.lineNumber + 1}:${f.columnNumber}`; own.set(k, (own.get(k) ?? 0) + profile.timeDeltas[i]); });
      fs.writeFileSync(path.join(out, 'profile.cpuprofile'), JSON.stringify(profile)); say('12 frames in', took, 'ms'); for (const [k, v] of [...own].sort((a, b) => b[1] - a[1]).slice(0, 45)) say('  ', (v / 12000).toFixed(1).padStart(6), 'ms a frame', k); break;
    }
    for (let i = 0; i < N; i += 12) fs.writeSync(fd, Buffer.from(await page.evaluate((o) => __reel.shoot(o), { from: i, to: Math.min(N, i + 12), N, k: s.keys, f: s.focus ?? null, ms: 1000 / FPS }), 'base64'));
    const shade = await page.evaluate(() => __reel.close()); fs.closeSync(fd);
    execFileSync(FF, ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-f', 'h264', '-i', raw, '-c', 'copy', master]); fs.rmSync(raw); if (s === shots[0]) say('colour', JSON.stringify(shade));
    say(s.name, N, 'frames in', ((Date.now() - a) / 1000).toFixed(0), 's');
  }
  };
  await roundOf(); if (stills && !flags.probe) sheet();
  if ('watch' in flags) { const f = new URL('./courseShots.mjs', import.meta.url), stop = path.join(out, '../STOP'); fs.rmSync(stop, { force: true }); let was = fs.statSync(f).mtimeMs, quiet = Date.now(); say('watching'); while (!fs.existsSync(stop) && Date.now() - quiet < 25 * 60e3) { await wait(700); const m = fs.statSync(f).mtimeMs; if (m !== was) { was = m; quiet = Date.now(); try { await roundOf(); sheet(); } catch (e) { say('!', e.message); } say('watching'); } } }
  say('errors', JSON.stringify([...new Set(errors)].slice(0, 5)));
} finally { clearInterval(beat); await ctx?.close().catch(() => {}); server.close(); server.closeAllConnections?.(); lock('release'); }

function sheet() { const n = JSON.parse(fs.readFileSync(path.join(out, 'shots.json'))), at = (flags.at ?? '0,0.5,1').split(','), files = n.flatMap((s) => at.map((u) => path.join(out, `${s.name}-${u}.jpg`)));
  execFileSync(FF, ['-y', '-loglevel', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', files.map((_, i) => `[${i}:v]scale=640:360[v${i}]`).join(';') + ';' + files.map((_, i) => `[v${i}]`).join('') + `xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % at.length) * 640}_${Math.floor(i / at.length) * 360}`).join('|')},${GRADE}`, path.join(out, 'sheet.jpg')]); console.log(path.join(out, 'sheet.jpg'));
}
