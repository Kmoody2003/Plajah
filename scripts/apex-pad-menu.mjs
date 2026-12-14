// Apex menus on a controller (headless Chrome, synthetic gamepad): do presses register at once and every time, and can Settings be reached and used?
// A scripted navigator.getGamepads() stands in for an Xbox pad. Each check runs on the map menu at its own pace and again with the menu loop made
// slow (every animation frame busy 120 ms, as while the world streams in), with short 30 ms taps that can fall between two frames.
//   start   : Start opens Settings (and how long it took), a focus ring is shown inside it
//   dpad    : 12 D-pad-down taps in Settings: how many moved the focus ring, press → move latency
//   slider  : D-pad right on the focused slider changes its value
//   section : RB jumps the focus to another section
//   toggle  : A on a checkbox flips it
//   back    : B closes Settings
//   menu    : 10 D-pad taps on the map menu: how many changed the menu
//   keys    : the keyboard: Tab walks focus through Settings, Space flips a checkbox
// usage (repo root): APEX_URL=http://127.0.0.1:4342/games/apex/play node scripts/apex-pad-menu.mjs D:/plajah-tmp/apex-perf/pad-before
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'D:/plajah-tmp/apex-perf/pad'); fs.mkdirSync(out, {recursive: true});
const BASE = process.env.APEX_URL || 'http://127.0.0.1:4342/games/apex/play', TIER = process.env.TIER || 'mid';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
await page.addInitScript(() => {
  const buttons = Array.from({length: 17}, () => ({pressed: false, touched: false, value: 0}));
  const pad = {id: 'Xbox Controller (synthetic, STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons, timestamp: performance.now(), vibrationActuator: null};
  navigator.getGamepads = () => [pad, null, null, null];
  window.__pad = {
    set(i, on) { buttons[i].pressed = on; buttons[i].touched = on; buttons[i].value = on ? 1 : 0; pad.timestamp = performance.now(); },
    // a tap: down for `ms` of wall clock (a timer, so it lands wherever the frame loop is)
    tap(i, ms = 30) { return new Promise((res) => { window.__pad.set(i, true); window.__pad.at = performance.now(); setTimeout(() => { window.__pad.set(i, false); res(); }, ms); }); },
  };
  setTimeout(() => dispatchEvent(new Event('gamepadconnected')), 500);
});
await page.goto(`${BASE}/region.html?renderer=webgpu&telemetry=off&tier=${TIER}`, {timeout: 180000});
await page.waitForFunction(() => window.regionViewer && !document.getElementById('bootSplash'), null, {timeout: 600000, polling: 1000});
await page.waitForTimeout(6000);
await page.evaluate(() => { window.postMessage({type: 'plajah.tutorial.skip'}, '*'); window.plajahPlaythrough?.skip?.(); });
await page.getByRole('button', {name: 'Skip'}).click({timeout: 2000}).catch(() => {});

await page.evaluate(() => {
  const W = window;
  W.__slow = false;
  const burn = () => { if (W.__slow) { const t = performance.now(); while (performance.now() - t < 120) { /* a slow menu frame */ } } requestAnimationFrame(burn); };
  requestAnimationFrame(burn);
  W.__panelOpen = () => document.getElementById('panel').style.display === 'block';
  W.__focus = () => document.querySelector('.gp-focus');
  W.__focusKey = () => { const f = W.__focus(); return f ? (f.id || f.textContent?.trim().slice(0, 30) || f.tagName) : null; };
  /** tap a button; resolve with ms until `changed()` became true (null if it never did within `wait` ms) */
  W.__tapUntil = (i, changed, wait = 900, ms = 30) => new Promise((res) => {
    const t0 = performance.now(); void W.__pad.tap(i, ms);
    const chk = () => { if (changed()) return res(performance.now() - t0); if (performance.now() - t0 > wait) return res(null); setTimeout(chk, 2); };
    chk();
  });
});
const med = (a) => { const s = a.filter((x) => x !== null).sort((x, y) => x - y); return s.length ? +s[Math.floor(s.length / 2)].toFixed(0) : null; };

async function suite(slow) {
  const r = {};
  await page.evaluate((s) => { window.__slow = s; }, slow);
  await page.waitForTimeout(400);
  if (await page.evaluate(() => window.__panelOpen())) await page.evaluate(() => { document.getElementById('panel').style.display = 'none'; });
  // start
  const startMs = await page.evaluate(() => window.__tapUntil(9, () => window.__panelOpen(), 1500, 60));
  await page.waitForTimeout(300);
  r.start = {opened: startMs !== null, ms: startMs === null ? null : Math.round(startMs), focusRing: await page.evaluate(() => !!window.__focus() && document.getElementById('panel').contains(window.__focus()))};
  if (!r.start.opened) { await page.evaluate(() => { document.getElementById('panel').style.display = 'block'; }); await page.waitForTimeout(200); }
  // dpad in settings (the first tap may only place the ring)
  const lat = []; let moved = 0;
  for (let k = 0; k < 12; k++) {
    const before = await page.evaluate(() => window.__focusKey());
    const ms = await page.evaluate((b) => window.__tapUntil(13, () => window.__focusKey() !== b), before);
    if (ms !== null) { moved++; lat.push(ms); }
    await page.waitForTimeout(120);
  }
  r.dpad = {moved: `${moved}/12`, medianMs: med(lat), maxMs: lat.length ? Math.round(Math.max(...lat)) : null};
  // slider: walk to the first range input
  await page.evaluate(() => { const p = document.getElementById('panel'); p.scrollTop = 0; });
  for (let k = 0; k < 40; k++) {
    if (await page.evaluate(() => window.__focus()?.matches?.('input[type=range]'))) break;
    await page.evaluate(() => window.__tapUntil(12, () => false, 60));
  }
  const sl = await page.evaluate(async () => { const f = window.__focus(); if (!f?.matches?.('input[type=range]')) return {onSlider: false}; const v0 = f.value; await window.__tapUntil(15, () => f.value !== v0); const v1 = f.value; await window.__tapUntil(14, () => f.value !== v1); return {onSlider: true, id: f.id, changed: f.value !== v0 || v1 !== v0}; });
  r.slider = sl;
  // section
  const s0 = await page.evaluate(() => window.__focusKey());
  const secMs = await page.evaluate((b) => window.__tapUntil(5, () => window.__focusKey() !== b), s0);
  r.section = {moved: secMs !== null, from: s0, to: await page.evaluate(() => window.__focusKey())};
  // toggle: walk to a checkbox
  for (let k = 0; k < 40; k++) {
    if (await page.evaluate(() => window.__focus()?.matches?.('input[type=checkbox]:not(#tHar)'))) break;   // the harbor toggle draws (compiles) a district: a scene cost, not input
    await page.evaluate(() => window.__tapUntil(13, () => false, 60));
  }
  r.toggle = await page.evaluate(async () => { const f = window.__focus(); if (!f?.matches?.('input[type=checkbox]')) return {onCheckbox: false}; const c0 = f.checked; let at = null; const t0 = performance.now(); f.addEventListener('change', () => { at ??= performance.now() - t0; }, {once: true}); const ms0 = await window.__tapUntil(0, () => f.checked !== c0); const ms = at ?? ms0; const flipped = f.checked !== c0; if (flipped) { f.checked = c0; f.dispatchEvent(new Event('change', {bubbles: true})); } return {onCheckbox: true, id: f.id, flipped, ms: ms === null ? null : Math.round(ms)}; });
  // back
  const backMs = await page.evaluate(() => window.__tapUntil(1, () => !window.__panelOpen(), 1500, 60));
  r.back = {closed: backMs !== null, ms: backMs === null ? null : Math.round(backMs)};
  if (await page.evaluate(() => window.__panelOpen())) await page.evaluate(() => { document.getElementById('panel').style.display = 'none'; });
  // the map menu
  await page.waitForTimeout(300);
  const mlat = []; let mchg = 0;
  for (let k = 0; k < 10; k++) {
    const ms = await page.evaluate((dirBtn) => new Promise((res) => {
      const menu = document.getElementById('menu'); let hit = null; const t0 = performance.now();
      const mo = new MutationObserver(() => { if (hit === null) hit = performance.now() - t0; }); mo.observe(menu ?? document.body, {subtree: true, attributes: true, attributeFilter: ['class', 'style', 'aria-selected'], childList: true});
      void window.__pad.tap(dirBtn, 30);
      setTimeout(() => { mo.disconnect(); res(hit); }, 700);
      void menu;
    }), k % 2 ? 13 : 12);
    if (ms !== null) { mchg++; mlat.push(ms); }
  }
  r.menu = {changed: `${mchg}/10`, medianMs: med(mlat)};
  await page.evaluate(() => { window.__slow = false; });
  return r;
}

const result = {url: BASE};
result.normal = await suite(false); log('normal', JSON.stringify(result.normal));
result.slowMenu = await suite(true); log('slowMenu', JSON.stringify(result.slowMenu));
// the keyboard, for comparison
await page.evaluate(() => { document.getElementById('panel').style.display = 'block'; document.getElementById('musicVol')?.focus(); });
let tabMoves = 0;
for (let k = 0; k < 8; k++) { const a = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName); await page.keyboard.press('Tab'); const b = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName); if (a !== b) tabMoves++; }
const cb = await page.evaluate(() => { const c = document.getElementById('tLine'); c?.focus(); return c ? c.checked : null; });
await page.keyboard.press('Space');
const cb2 = await page.evaluate(() => document.getElementById('tLine')?.checked ?? null);
result.keys = {tabMoves: `${tabMoves}/8`, spaceToggles: cb !== null && cb !== cb2};
await page.evaluate(() => { document.getElementById('panel').style.display = 'none'; });
log('keys', JSON.stringify(result.keys));
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(result, null, 1));
log('done', path.join(out, 'summary.json'));
await browser.close();
