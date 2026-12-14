// Apex perf + feel probe (headless Chrome, WebGPU): what Kenne felt in play — frame drops when the rain comes in, engine/SFX dropping out,
// controls lost in stutters, a countdown longer than 3 s. Runs against the built game on the static server and prints one JSON summary.
//   weather : rAF frame times for 3 s of clear, then through the onset of a storm (10 s), then a second onset (already warmed) for comparison
//   audio   : an AudioWorklet meter on the engine and SFX buses counts gaps (≥ 25 ms with the bus under 8 % of its running level while the car
//             revs on the grid) across forced 250 ms main-thread stalls; Chrome's playoutStats (underruns) when the browser exposes them
//   input   : 20 taps of W, each pressed and released inside a forced 250 ms stall; a tap counts as seen if the game's own read of the key
//             (keys.has('KeyW')) ever returned true for it
//   countdown: wall time from the '3' on screen to GO (the lights out, driving.lock <= 0), clean and with a 400 ms stall every second
// usage (repo root): APEX_URL=http://127.0.0.1:4342/games/apex/play TIER=low|mid|high node scripts/apex-perf-feel.mjs D:/plajah-tmp/apex-perf/before-low
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'D:/plajah-tmp/apex-perf/run'); fs.mkdirSync(out, {recursive: true});
const BASE = process.env.APEX_URL || 'http://127.0.0.1:4342/games/apex/play', TIER = process.env.TIER || 'mid';
const ONLY = (process.env.ONLY || 'countdown,weather,audio,input').split(',');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=no-user-gesture-required',
    '--enable-blink-features=AudioContextPlayoutStats', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.goto(`${BASE}/region.html?renderer=webgpu&telemetry=off&tier=${TIER}`, {timeout: 180000});
await page.waitForFunction(() => window.regionViewer, null, {timeout: 600000, polling: 1000});
await page.evaluate(() => { window.govOff = true; });                 // hold the tier the run asked for
await page.waitForTimeout(8000);
const result = {tier: TIER, url: BASE, renderer: await page.evaluate(() => (window.regionViewer.renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2'))};

// ---- page helpers
await page.evaluate(() => {
  const W = window;
  /** a stall: the next animation frame spends `ms` busy on the main thread (a shader compile, a GC, a texture upload) */
  W.__stall = (ms) => new Promise((res) => requestAnimationFrame(() => { const t = performance.now(); while (performance.now() - t < ms) { /* busy */ } res(); }));
  W.__frames = null;
  W.__recStart = () => { W.__frames = []; let last = performance.now(); const f = (now) => { if (!W.__frames) return; W.__frames.push([+(now).toFixed(1), +(now - last).toFixed(2)]); last = now; requestAnimationFrame(f); }; requestAnimationFrame(f); };
  W.__recStop = () => { const r = W.__frames; W.__frames = null; return r; };
  W.__skipTips = () => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); W.plajahPlaythrough?.skip?.(); };
});
const stats = (ms) => {
  if (!ms.length) return null;
  const s = [...ms].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return {frames: ms.length, median: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), p99: +q(0.99).toFixed(1), max: +s[s.length - 1].toFixed(1),
    over50: ms.filter((x) => x > 50).length, over100: ms.filter((x) => x > 100).length, over250: ms.filter((x) => x > 250).length,
    stallMs: Math.round(ms.reduce((a, x) => a + Math.max(0, x - 33.4), 0))};
};
async function startRace() {
  await page.evaluate(() => { const R = window.regionViewer; R.wx.setWeather('clear', true, true); R.startDrive('free'); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__skipTips());
  await page.getByRole('button', {name: 'Skip'}).click({timeout: 2000}).catch(() => {});
}
async function waitGo(timeout = 240000) {
  await page.waitForFunction(() => { const d = window.regionViewer.drive(); return d && d.lock <= 0 && d.readyHold <= 0; }, null, {timeout, polling: 100});
}
async function stopRace() { await page.evaluate(() => window.regionViewer.stopDrive?.()); await page.waitForTimeout(2500); }

// ---- countdown: watch the count element; '3' first shown → GO (lock reaches 0)
async function countdownRun(stalls) {
  await page.evaluate((st) => {
    const W = window; W.__cd = {three: null, go: null, seq: []};
    const el = document.getElementById('raceCount');
    const mark = () => { const t = performance.now(), txt = el.style.display === 'none' ? '' : el.textContent; const S = W.__cd; if (S.seq[S.seq.length - 1]?.[1] !== txt) S.seq.push([+t.toFixed(0), txt]); if (txt === '3' && S.three === null) S.three = t; };
    W.__cdObs = new MutationObserver(mark); W.__cdObs.observe(el, {childList: true, characterData: true, subtree: true, attributes: true});
    W.__cdPoll = setInterval(() => { const d = W.regionViewer.drive(); if (!d) return; const S = W.__cd;
      if (S.lock35 === undefined && d.readyHold <= 0 && d.lock > 0 && d.lock <= 3.5) S.lock35 = performance.now();
      if (S.three !== null && S.go === null && d.lock <= 0) S.go = performance.now();
      if (S.lock35 !== undefined && S.go2 === undefined && d.lock <= 0) S.go2 = performance.now(); }, 5);
    W.__cdFrames = []; let lf = performance.now(); const fr = (now) => { if (!W.__cdFrames) return; W.__cdFrames.push(now - lf); lf = now; requestAnimationFrame(fr); }; requestAnimationFrame(fr);
    if (st) W.__cdStall = setInterval(() => { if (W.__cd.three !== null && W.__cd.go === null) void W.__stall(400); }, 1000);
  }, stalls);
  await startRace();
  await page.waitForFunction(() => window.__cd.go !== null || window.__cd.go2 !== undefined, null, {timeout: 480000, polling: 100}).catch(() => log("countdown never reached GO"));
  const r = await page.evaluate(() => { const W = window; W.__cdObs.disconnect(); clearInterval(W.__cdPoll); clearInterval(W.__cdStall); const f = W.__cdFrames; W.__cdFrames = null; return {...W.__cd, frames: f}; });
  await stopRace();
  const span = r.lock35 !== undefined && r.go2 !== undefined ? [r.lock35, r.go2] : null;
  const seqRel = r.seq.map(([t, x]) => [span ? +((t - span[0]) / 1000).toFixed(2) : t, x]);
  return {threeToGoSec: r.three !== null && r.go !== null ? +((r.go - r.three) / 1000).toFixed(2) : null,
    lock35ToGoSec: span ? +((span[1] - span[0]) / 1000).toFixed(2) : null, seq: seqRel.slice(-10), framesDuringRace: stats(r.frames ?? [])};
}
if (ONLY.includes('countdown')) {
  result.countdown = {clean: await countdownRun(false), stalled: await countdownRun(true)};
  log('countdown', JSON.stringify(result.countdown));
}

// ---- weather: frame times through a storm onset, then a second onset
if (ONLY.includes('weather')) {
  await startRace(); await waitGo();
  await page.waitForTimeout(4000);
  await page.evaluate(() => window.__recStart());
  await page.waitForTimeout(3000);
  const tOn = await page.evaluate(() => { window.regionViewer.wx.setWeather('storm', false, true); return performance.now(); });
  await page.waitForTimeout(10000);
  const f1 = await page.evaluate(() => window.__recStop());
  await page.evaluate(() => window.regionViewer.wx.setWeather('clear', false, true));
  await page.waitForTimeout(9000);
  await page.evaluate(() => window.__recStart());
  const tOn2 = await page.evaluate(() => { window.regionViewer.wx.setWeather('storm', false, true); return performance.now(); });
  await page.waitForTimeout(10000);
  const f2 = await page.evaluate(() => window.__recStop());
  result.weather = {
    clear: stats(f1.filter(([t]) => t < tOn).map(([, d]) => d)),
    firstOnset: stats(f1.filter(([t]) => t >= tOn).map(([, d]) => d)),
    secondOnset: stats(f2.filter(([t]) => t >= tOn2).map(([, d]) => d)),
    worstFirst: f1.filter(([t]) => t >= tOn).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, d]) => [Math.round(t - tOn), d]),
  };
  log('weather', JSON.stringify(result.weather));
  await page.evaluate(() => window.regionViewer.wx.setWeather('clear', true, true));
  await stopRace();
}

// ---- audio: a gap meter on the engine and SFX buses, stalls while the engine revs
if (ONLY.includes('audio')) {
  await startRace(); await waitGo();
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2500);
  await page.keyboard.up('KeyW');
  const setup = await page.evaluate(async () => {
    const A = window.regionViewer.audio, ctx = A.ctx ?? A.context;
    if (!ctx) return {ok: false, why: 'no audio context'};
    const src = `class GapMeter extends AudioWorkletProcessor {
      constructor() { super(); this.lvl = 0; this.quiet = 0; this.gaps = 0; this.gapMs = 0; this.blocks = 0; this.on = false;
        this.port.onmessage = (e) => { if (e.data === 'on') { this.on = true; this.gaps = 0; this.gapMs = 0; this.blocks = 0; } else if (e.data === 'off') { this.on = false; this.port.postMessage({gaps: this.gaps, gapMs: Math.round(this.gapMs), blocks: this.blocks, lvl: this.lvl}); } }; }
      process(inputs) {
        const ch = inputs[0] && inputs[0][0]; let s = 0; if (ch) for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
        const rms = ch ? Math.sqrt(s / ch.length) : 0, blockMs = 128 / sampleRate * 1000;
        if (!this.on) { this.lvl = this.lvl * 0.995 + rms * 0.005; return true; }
        this.blocks++;
        if (rms < this.lvl * 0.08) { this.quiet += blockMs; } else { if (this.quiet >= 25) { this.gaps++; this.gapMs += this.quiet; } this.quiet = 0; this.lvl = this.lvl * 0.995 + rms * 0.005; }
        return true;
      }
    } registerProcessor('gap-meter', GapMeter);`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], {type: 'application/javascript'})));
    const mk = (bus) => { const n = new AudioWorkletNode(ctx, 'gap-meter'); const z = ctx.createGain(); z.gain.value = 0; bus.connect(n); n.connect(z); z.connect(ctx.destination); return n; };
    window.__meters = {engine: mk(A.engineBus), sfx: mk(A.sfxBus)};
    window.__ps0 = ctx.playoutStats ? {...JSON.parse(JSON.stringify(ctx.playoutStats.toJSON ? ctx.playoutStats.toJSON() : {}))} : null;
    return {ok: true, latency: ctx.baseLatency, sampleRate: ctx.sampleRate, state: ctx.state, playoutStats: !!ctx.playoutStats};
  });
  result.audio = {setup};
  if (setup.ok) {
    await page.keyboard.down('KeyW');                                    // hold the engine on the limiter on the grid / at speed
    await page.waitForTimeout(2500);
    await page.evaluate(() => { window.__meters.engine.port.postMessage('on'); window.__meters.sfx.port.postMessage('on'); });
    for (let i = 0; i < 12; i++) { await page.evaluate(() => window.__stall(250)); await page.waitForTimeout(350); }
    const read = async () => page.evaluate(() => Promise.all(['engine', 'sfx'].map((k) => new Promise((res) => { const m = window.__meters[k]; m.port.onmessage = (e) => res([k, e.data]); m.port.postMessage('off'); }))));
    result.audio.stalls12x250 = Object.fromEntries(await read());
    // and through a weather onset (the real-world case)
    await page.evaluate(() => { window.__meters.engine.port.postMessage('on'); window.__meters.sfx.port.postMessage('on'); window.regionViewer.wx.setWeather('rain', false, true); });
    await page.waitForTimeout(8000);
    result.audio.rainOnset = Object.fromEntries(await read());
    await page.keyboard.up('KeyW');
    result.audio.playoutStats = await page.evaluate(() => { const A = window.regionViewer.audio, ctx = A.ctx ?? A.context; const p = ctx.playoutStats; return p ? JSON.parse(JSON.stringify(p.toJSON ? p.toJSON() : p)) : null; });
    result.audio.contexts = await page.evaluate(() => ({weatherOwnCtx: !!(window.regionViewer.wx.actx && window.regionViewer.wx.actx !== (window.regionViewer.audio.ctx ?? window.regionViewer.audio.context))}));
  }
  log('audio', JSON.stringify(result.audio));
  await page.evaluate(() => window.regionViewer.wx.setWeather('clear', true, true));
  await stopRace();
}

// ---- input: taps inside stalls
if (ONLY.includes('input')) {
  await startRace(); await waitGo();
  await page.waitForTimeout(1500);
  // the drive reads keys through has() (old builds) or frac() (held share of the frame, new builds); count frames by endFrame (new) or rAF (old)
  await page.evaluate(() => {
    const W = window, K = W.regionViewer.keys; W.__seen = false; W.__lift = false; W.__liftArm = false; W.__frames = 0;
    const oh = K.has.bind(K); K.has = (k) => { const r = oh(k); if (k === 'KeyW') { if (r) W.__seen = true; else if (W.__liftArm) W.__lift = true; } return r; };
    if (K.frac) { const of = K.frac.bind(K); K.frac = (k, n) => { const r = of(k, n); if (k === 'KeyW') { if (r > 0) W.__seen = true; if (W.__liftArm && r < 0.999) W.__lift = true; } return r; }; }
    const tick = () => { W.__frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  });
  const twoFrames = async () => { const f0 = await page.evaluate(() => window.__frames); await page.waitForFunction((f) => window.__frames >= f + 2, f0, {timeout: 20000, polling: 20}).catch(() => {}); };
  let seen = 0, n = 20; const cdp = await page.context().newCDPSession(page);
  const key = (type) => cdp.send('Input.dispatchKeyEvent', {type, code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87});
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => { window.__seen = false; window.__stallP = window.__stall(250); });
    await page.waitForTimeout(40);                                       // inside the stall: press and release (the events queue behind it)
    await Promise.all([key('keyDown'), key('keyUp')]);
    await twoFrames();                                                   // judged after two real frames, not a fixed wait (headless frames run 0.1-10 s)
    if (await page.evaluate(() => window.__seen)) seen++;
  }
  // the release side: hold W, then in one stall release and press again (a brief lift); seen if a frame read W as up or only partly held
  let lifts = 0; const nl = 10;
  for (let i = 0; i < nl; i++) {
    await key('keyDown'); await twoFrames();
    await page.evaluate(() => { window.__lift = false; window.__liftArm = true; window.__stallP = window.__stall(250); });
    await page.waitForTimeout(40);
    await key('keyUp'); await page.waitForTimeout(60); await key('keyDown');   // a 60 ms lift, all inside the stall
    await twoFrames();
    if (await page.evaluate(() => window.__lift)) lifts++;
    await page.evaluate(() => { window.__liftArm = false; }); await key('keyUp'); await twoFrames();
  }
  result.input = {tapsInStalls: `${seen}/${n}`, liftsInStalls: `${lifts}/${nl}`};
  log('input', JSON.stringify(result.input));
  await stopRace();
}
result.errors = errors.slice(0, 8);
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(result, null, 1));
log('done', path.join(out, 'summary.json'));
await browser.close();
