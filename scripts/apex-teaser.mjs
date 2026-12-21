// Apex teaser, shot in the real game: the real map, circuits, cars, airfield and helicopter, filmed by the game's own cameras.
//   1. RACE      the Sovereign + the AI pack on a real circuit (pick it with --area), recorded live, then re-shot by the broadcast replay director
//                in its 'cinema' style (replayDirector.ts): telephoto, kerb, chase, drone, rotor cams
//   2. LIFTOFF   Meadowbrook Airfield: the car rolls onto the apron, the driver gets out, boards the in-game Heron helicopter, it lifts off
//   3. COLLAGE   6 s of quick cuts across the world: the showcase reel's places (city, bridges, harbor, coast, countryside) between race action
//   4. TITLE     the Apex card
//   5. CRESCENDO 3 s of faster cuts, then the logo hit
// The game runs on a clock this script steps (TEASER_CLOCK below), one frame at a time, so physics, the AI and the cameras run at full rate however slowly
// the GPU draws, and every saved frame is a clean, full-quality render. The HUD and overlays are hidden; the picture is cut to 2.39:1.
//
// WebGPU on the RTX: Playwright's Chromium can't load dxil.dll (requestDevice fails, the game drops to the WebGL fallback and stalls for minutes), so Dawn uses FXC (use_dxc off).
// usage (repo root, apex-check server on 4333, no hot reload):  node scripts/apex-teaser.mjs [--area great_lakes_cliff_raceway] [--tod golden] [--out D:/plajah-tmp/apex-teaser]
//   --tier mid       render tier (default high)
//   --test           short takes (checks the pipeline in a few minutes)
//   --only a,b       capture only these takes (world,race,liftoff,title); the rest are reused from an earlier run in the same --out
//   --edit           after the review: cut and encode the takes on disk (no shoot)
//   --encode         shoot, then cut and encode straight away (no stop for review)
//   --ffmpeg <exe>   the encoder (default: imageio-ffmpeg's binary in D:/plajah-tmp/pytools)
// Areas: ironport_grand_circuit, great_lakes_cliff_raceway, ironworks_industrial_circuit, harbor_district_circuit, civic_riverfront_circuit,
//        riverwalk_arts_short_course. The page takes several GB of RAM.
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const has = (k) => process.argv.includes('--' + k);
const TEST = has('test');
const AREA = arg('area', 'great_lakes_cliff_raceway');
const TOD = arg('tod', 'golden');
const TIER = arg('tier', 'high');        // high is the look; mid loads far faster (high stalls the page for minutes while the world streams)
const OUT = path.resolve(arg('out', 'D:/plajah-tmp/apex-teaser'));
const URL0 = arg('url', 'http://127.0.0.1:4337');
const FFMPEG = arg('ffmpeg', 'D:/plajah-tmp/pytools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe');
const ONLY = arg('only', 'world,race,liftoff,title').split(',');
const EDIT = has('edit');                // cut and encode the takes already shot (after the review)
const ENCODE = EDIT || has('encode');    // without it the run stops at the review sheet
const FPS = 30, W = 1920, H = 1080, SCOPE_H = 804;
const RACE_SEC = TEST ? 8 : 36;          // live race recorded
const ACT1_SEC = TEST ? 4 : 22;          // of it, re-shot as act 1
const WORLD_SEC = TEST ? 0.6 : 1.6;      // each showcase place
const ACTION_SEC = TEST ? 0.6 : 1.2;     // each action insert

fs.mkdirSync(OUT, {recursive: true});
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s]`, ...a);
const dir = (name) => { const d = path.join(OUT, name); fs.mkdirSync(d, {recursive: true}); return d; };
const clear = (name) => { fs.rmSync(path.join(OUT, name), {recursive: true, force: true}); return dir(name); };

if (!EDIT) {                                                            // the shoot (skipped by --edit, which only cuts what is on disk)
// Installed Chrome, headless: Playwright's own Chromium can't load dxil.dll, so its WebGPU device fails and the game drops to the WebGL fallback
// (minutes-long shader stalls, the first-build look); forcing the old FXC compiler instead leaves the big post shaders uncompiled and the frame empty.
// Chrome's screenshots don't include a WebGPU canvas, so each frame is read off the game's canvas inside the step that drew it (grab below).
const browser = await chromium.launch({headless: true, channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required']});
const page = await browser.newPage({viewport: {width: W, height: H}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
// The teaser clock, installed before the game loads. 'real': time runs as normal (loading, compiling, the countdown). 'step': the frame
// callbacks run only when step(ms) is called and see exactly ms more time. Inside a step, performance.now still creeps forward (1/50 of real time),
// so the game's time-budgeted loops (streaming, uploads) still end: a fully frozen clock (Playwright's page.clock) hangs them forever.
const TEASER_CLOCK = () => {
  const realNow = performance.now.bind(performance), realRaf = window.requestAnimationFrame.bind(window);
  let mode = 'real', shift = 0, base = 0, anchor = 0, last = 0, ids = 0;
  const queue = new Map();
  const now = () => { let t = mode === 'real' ? realNow() - shift : base + (realNow() - anchor) * 0.02; if (t < last) t = last; return (last = t); };
  performance.now = now;
  window.requestAnimationFrame = (cb) => { const id = ++ids; if (mode === 'real') { realRaf(() => { if (queue.delete(id)) cb(now()); }); } queue.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { queue.delete(id); };
  window.__teaserClock = {
    freeze() { if (mode === 'step') return; base = now(); anchor = realNow(); mode = 'step'; },
    run() { if (mode === 'real') return; const t = now(); mode = 'real'; shift = realNow() - t; for (const [id, cb] of [...queue]) realRaf(() => { if (queue.delete(id)) cb(now()); }); },
    step(ms) { base = Math.max(base + ms, last); anchor = realNow(); const cbs = [...queue.values()]; queue.clear(); const t = now(); for (const cb of cbs) { try { cb(t); } catch (e) { console.error(e); } } },
  };
};
const frame = () => page.evaluate(() => window.__teaserClock.step(1000 / 60));
const stepFor = (ms) => page.evaluate((ms) => window.__teaserClock.step(ms), ms);
const realWait = (ms) => new Promise((r) => setTimeout(r, ms));
async function settle(n) { for (let i = 0; i < n; i++) await frame(); }
async function freeze() { await page.evaluate(() => window.__teaserClock.freeze()); }
async function run() { await page.evaluate(() => window.__teaserClock.run()); }

/** one step of the teaser clock, then the frame it drew, read off the game's canvas in the same task (a WebGPU canvas is only readable there), scope-cropped.
 *  `skipped` counts draws the game left out because their shaders were still building in the background (deferredBuilds.ts): such a frame is not kept. */
const GRAB = ({ms, aspect, force}) => {
  const ab = () => window.regionViewer.asyncBuilds?.()?.skipped ?? 0, s0 = ab();
  window.__teaserClock.step(ms);
  const skipped = ab() - s0;
  if (skipped > 0 && !force) return {skipped, url: null};
  const c = window.regionViewer.renderer.domElement, w = c.width, h = Math.min(c.height, Math.round(c.width / aspect));
  const k = window.__teaserGrab || (window.__teaserGrab = document.createElement('canvas'));
  if (k.width !== w || k.height !== h) { k.width = w; k.height = h; }
  k.getContext('2d').drawImage(c, 0, Math.round((c.height - h) / 2), w, h, 0, 0, w, h);
  return {skipped: 0, url: k.toDataURL('image/jpeg', 0.93)};
};
/** a complete frame `ms` on from the last: while anything sat out for its shaders, wait (real time) for the builds and redraw the same moment */
async function grabFrame(ms) {
  let g = await page.evaluate(GRAB, {ms, aspect: W / SCOPE_H});
  // capped: something that re-asks for a build every frame would otherwise hold the take forever (kept as drawn after that)
  for (let k = 0; g.skipped > 0 && k < 40; k++) {
    for (let j = 0; j < 40 && (await page.evaluate(() => window.regionViewer.asyncBuilds?.()?.pending ?? 0)) > 0; j++) await realWait(250);
    g = await page.evaluate(GRAB, {ms: 0, aspect: W / SCOPE_H, force: k === 39});
  }
  return g.url;
}
/** one take: `n` frames at FPS, `before` runs in the page ahead of each frame (a camera move); saved as dir/00000.jpg ... */
async function shoot(name, n, before) {
  const d = clear(name);
  for (let i = 0; i < n; i++) {
    if (before) await page.evaluate(before, {i, n});
    const url = await grabFrame(1000 / FPS);
    fs.writeFileSync(path.join(d, String(i).padStart(5, '0') + '.jpg'), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    if (i % 60 === 59) log(`  ${name} ${i + 1}/${n}`);
  }
  return d;
}

// ---------- the world ----------
await page.addInitScript(TEASER_CLOCK);
log('loading the region', AREA, TOD, TEST ? '(test takes)' : '');
await page.goto(`${URL0}/region.html?intro=off&telemetry=off&tier=${TIER}`, {timeout: 300000});
// polled from here: a page-side wait runs on the page's timers
for (let k = 0; !(await page.evaluate(() => !!(window.regionViewer && window.apexWorld && window.replay)).catch(() => false)); k++) { if (k > 600) throw new Error('the region never loaded'); await realWait(1000); }
log('region up', JSON.stringify(await page.evaluate(() => window.regionViewer.asyncBuilds?.(true, 48) ?? 'no deferred builds')));
await realWait(15000);                                                  // the city streams in
await page.evaluate(() => {
  // a clean picture: only the game's canvas (the HUD, banners, captions, letterbox and fades are all DOM)
  // the picture is the largest canvas on screen (the renderer may draw through a canvas of its own, not renderer.domElement)
  const area = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height; };
  const c = [...document.querySelectorAll('canvas')].sort((a, b) => area(b) - area(a))[0]; c.classList.add('teaser-cam');
  window.__teaserCanvas = {tag: c.tagName, id: c.id, cls: c.className, w: c.width, h: c.height, isRenderer: c === window.regionViewer.renderer.domElement, all: document.querySelectorAll('canvas').length};
  const s = document.createElement('style'); s.textContent = 'body *{visibility:hidden!important} canvas.teaser-cam{visibility:visible!important}'; document.head.append(s);
  // the first-drive coach card would hold the race
  window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.();
});
const look = (tod) => page.evaluate((tod) => { window.__apexDbg?.setTimeOfDay(tod); window.regionViewer.wx.setWeather('clear', true); }, tod);
log('clean picture', JSON.stringify(await page.evaluate(() => window.__teaserCanvas))); await look(TOD); log('light set', TOD);

// ---------- 3/5. the world: the showcase reel's places, for the collage and the crescendo ----------
let worldTakes = [];
if (ONLY.includes('world')) {
  const titles = await page.evaluate(() => window.cineGoto(0, 1));
  log('showcase places', titles);
  for (let i = 0; i < titles.length; i++) {
    await run();
    await page.evaluate((i) => window.cineGoto(i, 1.2), i);
    // behind the fade the shot waits for its view to compile: let that run in real time, then freeze on the first playing frame
    for (let k = 0; k < 240 && !(await page.evaluate(() => window.apexCine().phase === 'play')); k++) await realWait(500);
    await freeze();
    await page.evaluate((i) => window.cineGoto(i, 1.2), i);              // back to the dolly's start (it moved on while compiling)
    await settle(8);
    log('place', i, titles[i]);
    await shoot(`world_${String(i).padStart(2, '0')}`, Math.round(WORLD_SEC * FPS));
  }
  await run();
  await page.evaluate(() => { window.cineGoto && document.dispatchEvent(new KeyboardEvent('keydown', {code: 'Escape'})); });
  await look(TOD);
}
worldTakes = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter((d) => d.startsWith('world_')).sort() : [];

// ---------- 1. the race ----------
let actionTakes = [];
if (ONLY.includes('race')) {
  await run();
  await page.evaluate((area) => window.regionViewer.startDrive(area), AREA);
  await realWait(2500);
  await page.evaluate(() => { const b = [...document.querySelectorAll('.pt-btn')].find((x) => /skip/i.test(x.textContent)); b?.click(); document.activeElement?.blur?.(); });
  // autopilot for the Sovereign: steer for a point ahead on the circuit's line, brake for the corners that are coming (speed from the curvature)
  await page.evaluate((area) => {
    const R = window.regionViewer, P = window.coursePaths()[area], n = P.length, K = R.keys;
    const S = new Float64Array(n); for (let k = 1; k < n; k++) S[k] = S[k - 1] + Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z);
    const at = (i) => P[((i % n) + n) % n];
    const ahead = (i, m) => { let j = i, d = 0; while (d < m && j - i < n) { const a = at(j), b = at(j + 1); d += Math.hypot(b.x - a.x, b.z - a.z); j++; } return j; };
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const head = (i) => { const a = at(i), b = at(ahead(i, 6)); return Math.atan2(b.x - a.x, b.z - a.z); };
    const vCorner = (i) => { const j = ahead(i, 14), turn = Math.abs(wrap(head(j) - head(i))); return turn < 0.02 ? 80 : Math.sqrt(8.5 * 14 / turn); };   // v = sqrt(a·r), r = arc / turn
    const st = window.__ap = {i: 0, sgn: undefined};
    { const p = R.drive().ps.pos; let bd = 1e18; for (let k = 0; k < n; k++) { const d = (P[k].x - p.x) ** 2 + (P[k].z - p.z) ** 2; if (d < bd) { bd = d; st.i = k; } } }
    window.__apTimer = setInterval(() => {
      const d = R.drive(); if (!d || window.replay.active) { K.clear(); return; }
      const ps = d.ps, p = ps.pos, v = Math.abs(ps.forwardSpeed);
      if (d.lock > 0) { K.clear(); return; }
      if (st.sgn === undefined) {                                    // which way D turns the yaw (measured, not assumed)
        if (v < 8) { K.add('KeyW'); return; }
        if (st.cal === undefined) { st.cal = ps.yaw; st.calN = 0; K.add('KeyD'); return; }
        if (++st.calN < 20) { K.add('KeyD'); return; }
        st.sgn = Math.sign(wrap(ps.yaw - st.cal)) || 1; K.delete('KeyD');
      }
      let best = st.i, bd = 1e18; for (let k = -10; k < 120; k++) { const j = ((st.i + k) % n + n) % n, q = P[j], dd = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (dd < bd) { bd = dd; best = j; } }
      st.i = best;
      const tgt = at(ahead(st.i, 7 + v * 0.45));
      const err = wrap(Math.atan2(tgt.x - p.x, tgt.z - p.z) - ps.yaw);
      // the slowest corner within braking distance sets the speed
      let want = 80; for (let m = 0; m < 40 + v * v / 12; m += 6) want = Math.min(want, vCorner(ahead(st.i, m)) + m * 0.18);
      K.delete('KeyA'); K.delete('KeyD'); K.delete('KeyW'); K.delete('KeyS');
      if (err * st.sgn > 0.025) K.add('KeyD'); else if (err * st.sgn < -0.025) K.add('KeyA');
      if (v < want - 1) K.add('KeyW'); else if (v > want + 2.5) K.add('KeyS');
    }, 16);
  }, AREA);
  log('grid: waiting for the lights');
  // the grid compiles and counts down in real time; the race itself runs on the stepped clock (1/30 s a step: the physics sub-steps it)
  for (let k = 0; k < 1200 && await page.evaluate(() => (window.regionViewer.drive()?.lock ?? 9) > 0.35); k++) await realWait(250);
  await freeze();
  log('lights out');
  for (let k = 0; ; k++) {
    await stepFor(1000 / 30);
    const s = await page.evaluate(() => ({lock: window.regionViewer.drive()?.lock ?? 9, n: window.replay.n, len: window.replay.length}));
    if (s.n > 0 && s.len >= RACE_SEC) { log('race recorded', s); break; }
    if (k % 150 === 149) log('  race', s);
    if (k > 30 * 60 * 6) throw new Error('the race never recorded');
  }
  await page.evaluate(() => { clearInterval(window.__apTimer); window.regionViewer.keys.clear(); });

  // act 1: the director's cut
  await page.evaluate(() => { const r = window.replay; r.start(); r.setStyle('cinema'); r.pt = 0.2; r.envSnap = true; });
  await settle(6);
  await shoot('race_act1', Math.round(ACT1_SEC * FPS));
  // the action inserts: each of the director's cameras, picked by hand, somewhere along the race
  const cams = [['Digit5', 'rotor'], ['Digit2', 'kerb'], ['Digit8', 'drone'], ['Digit4', 'battle'], ['Digit3', 'dolly'], ['Digit1', 'telephoto'], ['Digit9', 'onboard'], ['Digit7', 'heli']];
  for (let i = 0; i < cams.length; i++) {
    const [code, name] = cams[i];
    await page.evaluate(({code, f}) => { const r = window.replay; r.pt = Math.min(r.length - 3, 3 + f * (r.length - 6)); r.envSnap = true; r.key(code); }, {code, f: (i + 0.5) / cams.length});
    await settle(8);
    await shoot(`action_${String(i).padStart(2, '0')}_${name}`, Math.round(ACTION_SEC * FPS));
  }
  await page.evaluate(() => window.replay.stop());
}
actionTakes = fs.readdirSync(OUT).filter((d) => d.startsWith('action_')).sort();

// ---------- 2. Meadowbrook: the drive in, out on foot, the Heron lifts off ----------
if (ONLY.includes('liftoff')) {
  await run();
  await page.evaluate(() => window.regionViewer.stopDrive?.());
  await realWait(1500);
  const spot = await page.evaluate(() => {
    const A = window.apexWorld.air, h = A?.crafts.find((c) => c.heli);
    if (!A || !h) return null;
    const ap = A.apron(), hp = h.heli.pos;
    // start 75 m out along the line from the apron to the helicopter, so the car rolls straight up to it
    const dx = hp.x - ap.x, dz = hp.z - ap.z, L = Math.hypot(dx, dz) || 1;
    return {from: [hp.x - dx / L * 75, hp.z - dz / L * 75], heli: [hp.x, hp.y, hp.z]};
  });
  if (!spot) throw new Error('Meadowbrook has no helicopter (air not built)');
  log('Meadowbrook', spot);
  await page.evaluate(({from, heli}) => window.regionViewer.freeAt(from, [heli[0], heli[2]]), spot);
  await realWait(6000);
  await page.evaluate(() => { const b = [...document.querySelectorAll('.pt-btn')].find((x) => /skip/i.test(x.textContent)); b?.click(); });
  for (let k = 0; k < 600 && await page.evaluate(() => (window.regionViewer.drive()?.lock ?? 1) > 0); k++) await realWait(250);
  await freeze();
  await settle(10);
  // the car rolls up and stops 14 m short, beside the helicopter
  const hx = spot.heli[0], hz = spot.heli[2];
  const camAt = (fn) => page.evaluate(fn, {hx, hz});
  const keysSet = (on, off) => page.evaluate(({on, off}) => { const K = window.regionViewer.keys; off.forEach((k) => K.delete(k)); on.forEach((k) => K.add(k)); }, {on, off});
  const carCam = () => {
    const c = window.regionViewer.drive().car.position, R = window.regionViewer;
    if (!window.__lc) window.__lc = {x: c.x + 9, z: c.z + 22};
    R.cam(window.__lc.x, R.groundH(window.__lc.x, window.__lc.z) + 0.55, window.__lc.z, c.x, c.y + 0.7, c.z);
  };
  // L1: the arrival, a low lens beside the apron line as the car comes through
  await page.evaluate(({hx, hz}) => { const c = window.regionViewer.drive().car.position, dx = hx - c.x, dz = hz - c.z, L = Math.hypot(dx, dz); window.__lc = {x: c.x + dx / L * 46 + dz / L * 7, z: c.z + dz / L * 46 - dx / L * 7}; }, {hx, hz});
  await keysSet(['KeyW'], []);
  const arrive = Math.round((TEST ? 1.5 : 3.2) * FPS);
  await shoot('lift_1_arrive', arrive, async () => {
    const R = window.regionViewer, d = R.drive(), c = d.car.position;
    R.cam(window.__lc.x, R.groundH(window.__lc.x, window.__lc.z) + 0.55, window.__lc.z, c.x, c.y + 0.7, c.z);
  });
  // brake to a stop
  await keysSet(['KeyS'], ['KeyW']);
  for (let k = 0; k < 400 && await page.evaluate(() => Math.abs(window.regionViewer.drive().ps.forwardSpeed) > 0.4); k++) { await page.evaluate(carCam); await frame(); }
  await keysSet([], ['KeyS']);
  await settle(20);
  // L2: out of the door (F), a medium shot from the front quarter
  await page.keyboard.down('KeyF'); await frame(); await page.keyboard.up('KeyF');
  await shoot('lift_2_out', Math.round((TEST ? 1 : 2.2) * FPS), () => {
    const R = window.regionViewer, d = R.drive(), c = d.car.position, y = d.ps.yaw;
    const x = c.x + Math.sin(y) * 5.5 + Math.cos(y) * 3.2, z = c.z + Math.cos(y) * 5.5 - Math.sin(y) * 3.2;
    R.cam(x, R.groundH(x, z) + 1.3, z, c.x - Math.cos(y) * 0.9, c.y + 1.1, c.z + Math.sin(y) * 0.9);
  });
  // he is at the helicopter: board (F), the engine catches on the collective (W)
  await page.evaluate(({hx, hz}) => { const W = window.apexWorld, R = window.regionViewer; W.walker.pos.set(hx + 3.2, R.groundH(hx + 3.2, hz), hz + 1.5); }, {hx, hz});
  await settle(4);
  await page.keyboard.down('KeyF'); await frame(); await page.keyboard.up('KeyF');
  await settle(4);
  const boarded = await page.evaluate(() => !!window.apexWorld.air.flying);
  log('boarded', boarded);
  await keysSet(['KeyW'], []);
  // L3: the rotor spins up, a low lens under the disc
  await shoot('lift_3_spinup', Math.round((TEST ? 1 : 2.6) * FPS), ({i, n}) => {
    const R = window.regionViewer, h = window.apexWorld.air.flying?.heli ?? window.apexWorld.air.crafts.find((c) => c.heli).heli, p = h.pos;
    const a = 2.2 + i / n * 0.35, x = p.x + Math.sin(a) * 9, z = p.z + Math.cos(a) * 9;
    R.cam(x, R.groundH(x, z) + 0.6, z, p.x, p.y + 2.2, p.z);
  });
  // L4: liftoff, the wide that climbs with it (the car below in frame)
  await shoot('lift_4_liftoff', Math.round((TEST ? 1.5 : 4.8) * FPS), ({i, n}) => {
    const R = window.regionViewer, h = window.apexWorld.air.flying?.heli ?? window.apexWorld.air.crafts.find((c) => c.heli).heli, p = h.pos, c = R.drive().car.position;
    const k = i / n, x = c.x + (c.x - p.x) * 0.9 + 6, z = c.z + (c.z - p.z) * 0.9 + 4;
    R.cam(x, R.groundH(x, z) + 2.2 + k * 9, z, p.x, p.y + 1.5 + k * 2, p.z);
  });
  await keysSet([], ['KeyW']);
  await page.evaluate(() => window.regionViewer.cam());
}

// ---------- 4. the title card ----------
if (ONLY.includes('title')) {
  const logo = fs.readFileSync('public/games/apex/brand/apex-logo.svg').toString('base64');
  const card = await browser.newPage({viewport: {width: W, height: SCOPE_H}});
  await card.setContent(`<body style="margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:radial-gradient(ellipse at 50% 115%,#5a240c,transparent 58%),#050608;color:#faf8ef;font:700 30px Arial">
    <div id=c style="opacity:0"><img style="width:1080px" src="data:image/svg+xml;base64,${logo}"><div style="margin:44px 0 16px;letter-spacing:.24em">BE FIRST ON THE GRID.</div>
    <div style="font-weight:400;font-size:24px">Play developer builds now at <b style="color:#ff9357">plajah.com</b></div></div></body>`);
  const d = clear('title');
  const n = Math.round((TEST ? 1.5 : 3.6) * FPS);
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, i / 16), s = 1.06 - 0.06 * (1 - (1 - Math.min(1, i / n)) ** 3);
    await card.evaluate(({k, s}) => { const c = document.getElementById('c'); c.style.opacity = k; c.style.transform = `scale(${s})`; }, {k, s});
    await card.screenshot({path: path.join(d, String(i).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 95});
  }
  // the end hit: the logo alone
  await card.evaluate(() => { document.querySelectorAll('#c > div').forEach((e) => e.remove()); document.getElementById('c').style.cssText = 'opacity:1'; });
  const e = clear('endlogo');
  for (let i = 0; i < Math.round(1.4 * FPS); i++) await card.screenshot({path: path.join(e, String(i).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 95});
  await card.close();
}
log('page errors', errors.slice(0, 8));
await browser.close();
}

// ---------- the review sheet: stills from every take, in running order, before anything is cut ----------
{
  const order = ['race_act1', 'lift_', 'world_', 'action_', 'title', 'endlogo'];
  const all = fs.readdirSync(OUT).filter((d) => !d.startsWith('_') && fs.statSync(path.join(OUT, d)).isDirectory());
  const rows = order.flatMap((p) => all.filter((d) => d.startsWith(p)).sort()).map((take) => {
    const f = fs.readdirSync(path.join(OUT, take)).filter((x) => x.endsWith('.jpg')).sort();
    const picks = [0, 0.33, 0.66, 0.99].map((k) => f[Math.min(f.length - 1, Math.floor(k * f.length))]).filter(Boolean);
    return `<h2>${take} <small>${(f.length / FPS).toFixed(1)} s</small></h2><div>${[...new Set(picks)].map((x) => `<img src="${take}/${x}">`).join('')}</div>`;
  });
  fs.writeFileSync(path.join(OUT, 'review.html'), `<!doctype html><meta charset=utf-8><title>Apex teaser review</title><style>body{background:#0b0b0d;color:#eee;font:14px system-ui;margin:24px}h2{font-size:15px;margin:22px 0 6px}small{color:#999;font-weight:400}div{display:flex;gap:6px}img{width:24%}</style><h1>Apex teaser: takes for review (${AREA}, ${TOD})</h1>${rows.join('')}`);
  log('review sheet', path.join(OUT, 'review.html'));
  if (!ENCODE) { log('stopped for review: run again with --edit to cut and encode'); process.exit(0); }
}

// ---------- the edit ----------
const takes = (prefix) => fs.readdirSync(OUT).filter((d) => d.startsWith(prefix)).sort();
const frames = (take) => fs.readdirSync(path.join(OUT, take)).filter((f) => f.endsWith('.jpg')).sort().map((f) => path.join(OUT, take, f));
const edl = [];                                                         // [take, first frame, count]
const cut = (take, from, sec) => { const f = frames(take); const n = Math.min(Math.round(sec * FPS), f.length - from); if (n > 0) edl.push(f.slice(from, from + n)); };
// shots dropped in review: the close director camera on the lead car, where its rear wing fills half the frame
// [first frame, end frame) in race_act1, from the cut detection on the 12-21 full shoot
const RACE_DROP = TEST ? [] : [[90, 148], [343, 455], [652, 660]];
const DROP_TAKES = ['action_00_rotor'];                                  // the car side fills the frame: a red wall
for (const t of takes('race_act1')) {
  const f = frames(t).slice(0, Math.round(ACT1_SEC * FPS));
  let a = 0;
  for (const [s, e] of [...RACE_DROP, [f.length, f.length]]) { if (s > a) edl.push(f.slice(a, s)); a = Math.max(a, e); }
}
for (const t of takes('lift_')) cut(t, 0, 99);
// collage: 6 s, world and action alternating, 0.5 s a cut
const world = takes('world_'), action = takes('action_').filter((t) => !DROP_TAKES.includes(t));
for (let k = 0; k < 12; k++) { const pool = k % 2 ? action : world; if (pool.length) cut(pool[Math.floor(k / 2) % pool.length], 4, 0.5); }
for (const t of takes('title')) cut(t, 0, 99);
// crescendo: 3 s, 0.25 s a cut, from later in each take (fresh frames), then the logo hit
for (let k = 0; k < 12; k++) { const pool = k % 2 ? world : action; if (pool.length) cut(pool[(k * 5 + 3) % pool.length], 20, 0.25); }
for (const t of takes('endlogo')) cut(t, 0, 99);
const seq = clear('_edit');
let n = 0;
for (const part of edl) for (const f of part) fs.copyFileSync(f, path.join(seq, String(n++).padStart(6, '0') + '.jpg'));
const mp4 = path.join(OUT, `apex-teaser-${AREA}${TEST ? '-test' : ''}.mp4`);
log('encoding', n, 'frames', (n / FPS).toFixed(1) + ' s');
execFileSync(FFMPEG, ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(seq, '%06d.jpg'),
  '-vf', `fade=in:0:15,fade=out:${n - 10}:10,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-movflags', '+faststart', mp4], {stdio: 'inherit'});
log('done', mp4);
