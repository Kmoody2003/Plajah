// Apex pre-race broadcast intro: captures each beat headless (Chrome, WebGPU) against the built game on the static server.
// A frame ~45% into every beat (open, track, lineup, hero, filler…, garage, sky, clouds), then the fly-in out of the clouds and the countdown.
// usage (repo root): node scripts/apex-intro-capture.mjs D:/plajah-tmp/apex-intro/run [circuitId] [format: circuit|festival] [tier]
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'D:/plajah-tmp/apex-intro/run'); fs.mkdirSync(OUT, {recursive: true});
const out = OUT;
const CIRCUIT = process.argv[3] || 'ironport_grand_circuit', FORMAT = process.argv[4] || 'circuit', TIER = process.argv[5] || 'high';
const BASE = process.env.APEX_URL || 'http://127.0.0.1:4342/games/apex/play';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance',
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
const [VW, VH] = (process.env.VIEW || '1600x900').split('x').map(Number);
const page = await browser.newPage({viewport: {width: VW, height: VH}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || t.includes('[apex intro]') || t.includes('broadcast intro')) errors.push(t.slice(0, 300)); });
page.on('console', (m) => { const t = m.text(); if (/\[apex|compiled|warm|intro/i.test(t)) log('console', t.slice(0, 200)); });
await page.goto(`${BASE}/region.html?renderer=webgpu&telemetry=off&tier=${TIER}&intro=${FORMAT}`, {timeout: 180000});
await page.waitForFunction(() => window.regionViewer, null, {timeout: 600000, polling: 1000});
await page.evaluate(() => { window.govOff = true; });
// start the race the way a player does: once the boot splash has lifted (the map is up), not while the region is still streaming in
await page.waitForFunction(() => !document.getElementById('bootSplash'), null, {timeout: 1200000, polling: 2000});
log('splash lifted');
await page.waitForTimeout(6000);
const renderer = await page.evaluate(() => (window.regionViewer.renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2'));
log('renderer', renderer, 'circuit', CIRCUIT, 'format', FORMAT);
// heartbeat: is the page's main thread answering? (a blocked page is a hang, not a slow frame)
let hbOn = true;
void (async () => { while (hbOn) { const t = Date.now(); const ok = await Promise.race([page.evaluate(() => 1).then(() => true).catch(() => false), new Promise((r) => setTimeout(() => r(false), 4000))]); if (!ok) log('heartbeat BLOCKED >4 s'); await new Promise((r) => setTimeout(r, 5000)); } })();
const startRace = async (intro) => {
  await page.evaluate((q) => { const u = new URL(location.href); u.searchParams.set('intro', q); history.replaceState(null, '', u); }, intro);
  await page.evaluate((b) => { window.regionViewer.wx.setWeather('partly', true, true); window.apexOpenBrief(b); }, BRIEF);
  await page.waitForTimeout(20000);
  if (process.env.ANCHOR_OFF) await page.evaluate(() => { window.__apexAnchorOff = true; });   // the show without the anchor on set (a bisect)
  log('pressing START, intro =', intro);
  await page.evaluate(() => document.getElementById('briefGo').click());
  await page.waitForFunction(() => !!window.regionViewer.drive(), null, {timeout: 600000, polling: 500});
  log('race started');
  if (process.env.PROFILE) void profileStall(+process.env.PROFILE || 60);
};
// PROFILE=<s>: a CPU profile of the main thread from race start, its top self-time functions logged (where a stall after START comes from)
async function profileStall(sec) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', {interval: 2000}); await cdp.send('Profiler.start');
  await new Promise((r) => setTimeout(r, sec * 1000));
  const {profile} = await cdp.send('Profiler.stop');
  fs.writeFileSync(path.join(out, 'stall.cpuprofile'), JSON.stringify(profile));
  const self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n]));
  profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0)); });
  for (const [k, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) log('profile', (us / 1000).toFixed(0), 'ms', k);
}
// the player's path: open the circuit's briefing (it starts compiling the drive view), wait as a player would, press START
const BRIEFS = {ironport_grand_circuit: 'city', great_lakes_cliff_raceway: 'cliff', pinewood_rally_stage: 'rally', ironworks_industrial_circuit: 'ind', civic_riverfront_circuit: 'civ', harbor_district_circuit: 'harb', superior_range_circuit: 'superior', escarpment_circuit: 'escarpment', belle_isle_street_circuit: 'isle', belle_isle_heritage_course: 'isle_heritage', vintners_vale_circuit: 'vintner', strait_point_circuit: 'strait', fjordgate_ring: 'fjord'};
let BRIEF = BRIEFS[CIRCUIT];
if (process.env.AB) {                                                   // baseline on the same boot: the race with no show, START to GO
  const ta = Date.now();
  await startRace('off');
  await page.waitForFunction(() => { const d = window.regionViewer.drive(); return d && d.lock <= 0; }, null, {timeout: 900000, polling: 250}).catch(() => log('A: never reached GO'));
  log('A (intro off): START to GO', ((Date.now() - ta) / 1000 - 20).toFixed(1), 's');
  await page.screenshot({path: path.join(out, '00-baseline-go.png'), timeout: 150000}).catch(() => {});
  await page.evaluate(() => window.regionViewer.stopDrive()); await page.waitForTimeout(5000);
}
async function captureRace(circuit, fmt) {
BRIEF = BRIEFS[circuit];
const tb = Date.now();
await startRace(fmt);
await page.waitForTimeout(600);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 1500}).catch(() => {});

const shots = [], timeline = [];
let last = '', n = 0, shotFor = ''; let lastClip = null, lastBurst = 0, burstN = 0;
const out = path.join(OUT, `${circuit}-${fmt}`); fs.mkdirSync(out, {recursive: true});
const t0 = Date.now();
while (Date.now() - t0 < 180000) {
  const st = await page.evaluate(() => window.apexIntro?.());
  if (!st) { log('intro not running'); break; }
  if (st.phase === 'flyin') break;
  const key = `${st.beat}:${st.fillerIndex}`;
  // the anchor (ANCHOR=1): her clip starts against the beats, and a burst of frames while she is on camera (the wind, the lips)
  if (process.env.ANCHOR) {
    const an = await page.evaluate(() => window.__apexAnchor?.() ?? null);
    if (an && an.clip && an.clip !== lastClip) { lastClip = an.clip; timeline.push({at: +((Date.now() - t0) / 1000).toFixed(1), clip: an.clip, clipT: an.clipT, beat: st.beat, beatT: +st.beatT.toFixed(2), audio: an.audio}); log('clip', an.clip, 'at beat', st.beat, st.beatT.toFixed(2), 'audio', an.audio); }
    if (an?.onCamera && Date.now() - lastBurst > 450 && burstN < 40) {
      lastBurst = Date.now(); burstN++;
      const f = path.join(out, `anchor-${String(burstN).padStart(2, '0')}-${st.beat}-${an.clip ?? 'quiet'}-L${(an.level * 100).toFixed(0)}.png`);
      await page.screenshot({path: f, timeout: 150000}); shots.push(path.basename(f));
    }
  }
  if (key !== last) { last = key; timeline.push({at: +((Date.now() - t0) / 1000).toFixed(1), beat: st.beat, ready: st.ready}); log('beat', key, 'ready', st.ready); }
  if (shotFor !== key && (st.beatU >= 0.45 || (st.beat === 'clouds' && st.beatT > 0.3))) {
    shotFor = key;
    const f = path.join(out, `${String(++n).padStart(2, '0')}-${st.beat}${st.beat === 'filler' ? st.fillerIndex : ''}.png`);
    { const ts = Date.now(); await page.screenshot({path: f, timeout: 150000}); log("shot", path.basename(f), Date.now() - ts, "ms"); } shots.push(path.basename(f));
  }
  await page.waitForTimeout(120);
}
// fly-in out of the clouds, then the countdown
for (const [ms, name] of [[350, 'flyin-clouds'], [1500, 'flyin-mid'], [2600, 'flyin-low']]) {
  await page.waitForTimeout(ms - (shots.length ? 0 : 0));
  const f = path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`); { const ts = Date.now(); await page.screenshot({path: f, timeout: 150000}); log("shot", path.basename(f), Date.now() - ts, "ms"); } shots.push(path.basename(f));
}
await page.waitForFunction(() => { const el = document.getElementById('raceCount'); return el && el.style.display !== 'none' && /^[123]$/.test(el.textContent || ''); }, null, {timeout: 30000, polling: 50}).catch(() => log('no countdown seen'));
{ const f = path.join(out, `${String(++n).padStart(2, '0')}-countdown.png`); { const ts = Date.now(); await page.screenshot({path: f, timeout: 150000}); log("shot", path.basename(f), Date.now() - ts, "ms"); } shots.push(path.basename(f)); }
log('B (intro on): START to countdown', ((Date.now() - tb) / 1000 - 20).toFixed(1), 's');
const total = +((Date.now() - t0) / 1000).toFixed(1);
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify({circuit, format: fmt, tier: TIER, renderer, totalSec: total, timeline, shots, errors: errors.slice(0, 30)}, null, 2));
log('done', total, 's', shots.length, 'shots', errors.length, 'errors');
await page.evaluate(() => window.regionViewer.stopDrive()); await page.waitForTimeout(8000);
}
const RACES = (process.env.RACES || `${CIRCUIT}:${FORMAT}`).split(',').map((r) => r.split(':'));
for (const [c, f] of RACES) await captureRace(c, f);
hbOn = false;
await browser.close();
