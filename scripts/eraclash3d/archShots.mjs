// Architecture review shots of the whole town: the castle from every side, then one view per building family.
// node scripts/eraclash3d/archShots.mjs <label> [quality] [view,view…]
// Against the steady dev server (:4342); set ERA_URL for another build. Restart that server to pick up new code.
import { chromium } from 'playwright';
import { browserTurn } from './browserTurn.mjs';
import { mkdir, writeFile } from 'node:fs/promises';

const [label = 'now', quality = 'high', only = ''] = process.argv.slice(2);
const out = `${process.env.ERA_REVIEW ?? 'era-clash-review'}/arch/${label}`;
await mkdir(out, { recursive: true });
const url = new URL(process.env.ERA_URL ?? 'http://127.0.0.1:4342/');
url.search = `?opening=0&hour=${process.env.ERA_HOUR ?? 15}&sky=clear&q=${quality}&fps&nosea&quickwarm&tex=2k&look=${process.env.ERA_LOOK ?? 'gold'}${process.env.ERA_EXTRA ?? ''}`;
// [name, eye, target, metres above the ground (eye y is then ignored)]
const VIEWS = [
  ['castle-approach', [12, 62, 310], [62, 73, 400]],
  ['castle-front', [38, 56, 318], [62, 66, 400]],
  ['castle-east', [150, 74, 380], [62, 66, 400]],
  ['castle-back', [92, 78, 500], [62, 64, 400]],
  ['castle-west', [-30, 70, 420], [62, 64, 400]],
  ['castle-hill', [-70, 95, 470], [62, 40, 410]],
  ['castle-hill-east', [190, 95, 440], [62, 40, 410]],
  ['castle-top', [10, 150, 320], [62, 52, 400]],
  ['castle-gate', [49, 48.4, 334], [57, 51, 357]],
  ['castle-yard', [40, 47.8, 368], [66, 62, 400]],
  ['keep-door', [44, 47.8, 372], [57, 50, 382]],
  ['keep-wall', [38, 48, 384], [56, 60, 396]],
  ['street', [1, 3, 4], [6, 5, 15], 2.2],
  ['market', [-6, 3, -24], [2, 4, -8], 2.6],
  ['otemon', [4, 3, 96], [-0.75, 20, 116], 2],
  ['forecourt', [8, 3, 138], [-18, 22, 163], 2.2],
  ['samurai', [6.5, 3, 56], [4, 13, 74], 2.4],
  ['kura', [-30, 3, -443], [-32, 5, -456], 2.2],
  ['temple', [8, 3, 262], [-28, 23, 262], 2.4],
  ['temple-in', [-15, 3, 276], [-40, 27, 262], 3],
  ['wards', [-86, 3, -8], [-86, 6, 10], 2.2],
  ['roofs', [-70, 24, -20], [-90, 6, 14]],
  ['hill-temple', null, null],
  ['balcony', null, null],
  ['pagoda', [6, 3, 136], [26, 34, 152], 2.4],
  ['tower', [-2, 3, 26], [6, 7, 36], 2],
  ['town-gate', [2, 3, -62], [2, 5, -42], 2.2],
  ['bridge', [4, 3, 30], [7.2, 1.6, 42], 1.9],
  ['canal', [-36, 3, 38], [-53, 1.6, 43], 2.2],
  ['channel', [-62, 3, 18], [-69, 1, 12], 2],
  ['river', null, null],
  ['shrine', [17.2, 3, -172], [26, 3.4, -168.4], 1.9],
  ['camp', [-20, 3, -336], [-28, 1.4, -345], 2],
  ['compound', [-6, 3, 72], [-20, 10, 78], 2.4],
];
await browserTurn();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text().slice(0, 300)); });
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('done') && !!window.eraclash3d?.actions, null, { timeout: 600000, polling: 1000 });
  await page.evaluate(() => window.eraclash3d.begin());
  await page.waitForFunction(() => window.eraclash3d.state.mode === 'play', null, { timeout: 300000 });
  console.log('in play after', Math.round(await page.evaluate(() => performance.now()) / 1000), 's');
  if (!process.env.ERA_HUD) await page.addStyleTag({ content: 'body > *:not(:has(canvas)):not(canvas), body > * > *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' });
  const pick = only ? only.split(',') : null, results = [];
  for (let [name, eye, target, lift] of VIEWS) {
    if (pick && !pick.includes(name)) continue;
    if (name === 'balcony') await page.evaluate(() => { const g = window.eraclash3d, y = g.world.castleHill.spots.yard; g.opening.buildBalcony(new g.THREE.Vector3(y.x, y.y + 12, y.z - 3.5)); });   // Sayo's balcony, as the opening builds it
    if (name === 'balcony') { const y = await page.evaluate(() => { const p = window.eraclash3d.world.castleHill.spots.yard; return [p.x, p.y, p.z]; }); eye = [y[0] - 14, y[1] + 3, y[2] - 17]; target = [y[0], y[1] + 7, y[2] - 3.5]; }
    if (name === 'river') { const b = await page.evaluate(() => window.eraclash3d.world.river.bridge), h = await page.evaluate(([x, z]) => window.eraclash3d.world.heightAt(x, z), [b.x, b.z]), c = Math.cos(b.yaw), n = Math.sin(b.yaw); eye = [b.x + c * 11 + n * -7, h + 2.2, b.z - n * 11 + c * -7]; target = [b.x, h + 0.4, b.z]; }
    if (!eye) {   // the hill temple: from its gate
      const t = await page.evaluate(() => { const p = window.eraclash3d.world.hill?.spots?.temple; return p && [p.x, p.y, p.z]; });
      if (!t) { console.log(name, 'no spot'); continue; }
      eye = [t[0] + 13, t[1] + 7, t[2] - 24]; target = [t[0], t[1] + 4, t[2]];
    }
    await page.evaluate(({ eye, target, lift }) => {
      const g = window.eraclash3d;
      if (lift !== undefined) eye[1] = g.world.heightAt(eye[0], eye[2]) + lift;
      // the hero stands behind the lens (the world streams and lights round the player)
      const dx = eye[0] - target[0], dz = eye[2] - target[2], l = Math.hypot(dx, dz);
      const px = eye[0] + (dx / l) * 5, pz = eye[2] + (dz / l) * 5;
      if (px > -180 && px < 120 && pz < 465) g.player.teleport(new g.THREE.Vector3(px, g.world.heightAt(px, pz) + 1, pz), 0);
      g.hold(() => { g.camera.position.set(...eye); g.camera.lookAt(...target); });
    }, { eye, target, lift });
    await page.waitForTimeout(2500);
    const m = await page.evaluate(async () => {
      const g = window.eraclash3d, t = [];
      for (let i = 0; i <= 60; i++) t.push(await new Promise((r) => requestAnimationFrame(r)));
      const ms = t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b), { calls, triangles } = g.renderer.info.render;
      return { calls, triangles, medianMs: +ms[30].toFixed(1), p95Ms: +ms[56].toFixed(1), ...g.perf() };
    });
    console.log(name, JSON.stringify(m));
    results.push({ name, ...m });
    await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88, timeout: 60000 });
  }
  await writeFile(`${out}/metrics.json`, JSON.stringify(results, null, 1));
} finally { await browser.close(); }
