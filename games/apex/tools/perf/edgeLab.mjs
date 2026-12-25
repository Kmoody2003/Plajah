// games/apex/tools/perf/edgeLab.mjs
//
// The same still view at several drawing sizes, in one running game: how solid the edges are. Crops at 3x.
//   node games/apex/tools/perf/edgeLab.mjs <tag> [query]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'replay', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/replay', secs = Number(flags.secs ?? 22), repS = Number(flags.replay ?? 30);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-edge-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  await ctx.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'), log = window.__seeks = [];
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...d, set(v) { log.push({ at: Math.round(performance.now()), file: (this.src || '').split('/').pop(), from: +d.get.call(this).toFixed(2), to: +Number(v).toFixed(2) }); d.set.call(this, v); } });
    const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { log.push({ at: Math.round(performance.now()), play: (this.src || '').split('/').pop(), from: +d.get.call(this).toFixed(2), ended: this.ended }); return play.call(this); };
  });
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent), undefined, { timeout: 600000, polling: 500 });
  await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  say('built'); await page.bringToFront();
  await page.evaluate(() => window.regionViewer.startDrive('ironport_grand_circuit'));
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
  await page.waitForFunction(() => window.regionViewer.drive()?.car?.userData?.kit || window.regionViewer.drive()?.car, undefined, { timeout: 120000 });
  await page.evaluate(() => { window.govOff = true; });
  await page.waitForTimeout(12000);
  say('passes ' + await page.evaluate(() => JSON.stringify({ p: window.regionViewer.post()?.activePasses, s: window.regionViewer.frameStats().scale, tier: window.perfTier })));
  const calls = () => page.evaluate(() => window.regionViewer.renderer.info.render.calls);
  if ('why' in flags) {
    // is the smoothing's sub-pixel shake reaching the scene, and is its history kept?
    say('why ' + await page.evaluate(() => new Promise((done) => {
      const R = window.regionViewer, c = R.camera, p = R.post(), r = R.renderer; const o = { cuts: 0, offs: [], proj: [], copies: 0, cam: [] };
      const cut = p.cut, svo = c.setViewOffset, rr = r.render, cp = r.copyTextureToTexture, upm = c.updateProjectionMatrix; o.upm = 0;
      p.cut = () => { o.cuts++; cut(); };
      c.setViewOffset = function (...a) { if (o.offs.length < 8) o.offs.push(a.map((x) => +x.toFixed(3))); return svo.apply(this, a); };
      r.copyTextureToTexture = function (a, b, ...z) { o.copies++; o.last = [a?.name, a?.image?.width, b?.name, b?.image?.width]; return cp.call(this, a, b, ...z); };
      r.render = function (sc, cam) { if (cam === c && o.proj.length < 12) o.proj.push([+c.projectionMatrix.elements[8].toFixed(6), +c.projectionMatrix.elements[9].toFixed(6), !!c.view?.enabled]); return rr.apply(this, arguments); };
      let n = 0; const f = () => { if (n < 12) o.cam.push(c.position.toArray().map((x) => +x.toFixed(4)).join()); if (++n < 40) requestAnimationFrame(f); else { p.cut = cut; delete c.setViewOffset; r.render = rr; r.copyTextureToTexture = cp; done(JSON.stringify(o)); } }; requestAnimationFrame(f);
    })));
    await page.evaluate(() => { const c = window.regionViewer.camera, P = Object.getPrototypeOf(c).setViewOffset; c.setViewOffset = function (w, h, x, y, a, b) { return P.call(this, w, h, 60, 0, a, b); }; });
    await page.waitForTimeout(5000); await page.screenshot({ path: path.join(outDir, tag + '-shift.png') });
    await page.evaluate(() => { delete window.regionViewer.camera.setViewOffset; }); await page.waitForTimeout(5000);
  }
  for (const s of [1, 0.85, 0.65]) {
    await page.evaluate((v) => { const p = window.regionViewer.post(); (p.__set ??= p.setInternalScale)(v); }, s);
    const n = await calls(); await page.waitForFunction((k) => window.regionViewer.renderer.info.render.calls > k, n + 400, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(outDir, `${tag}-${s}.png`) });
    say('scale ' + s);
  }
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 8)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
