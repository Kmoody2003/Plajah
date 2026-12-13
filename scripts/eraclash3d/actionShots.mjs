// Era Clash 3D: test the Action button (core/interact.ts) and climbing (core/traverse.ts) in the real game.
//   static bundle: python -m http.server 3240 --directory public   (after the vite build)
//   node scripts/eraclash3d/actionShots.mjs [outDir] [query]
// Finds a climbable wall, a ledge, a pot, a camp fire and a raft by reading the world, puts Haru in front of each,
// photographs the hint, presses Action (and Jump) through the real key handler, and logs what Haru did.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'games/era-clash-3d/review/action';
const query = process.argv[3] ?? 'hour=15&sky=clear&season=spring&q=low&opening=0&nosea';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.addInitScript(() => { window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
const base = process.env.ERA_URL ?? 'http://127.0.0.1:3240/games/era-clash/3d/play/';
page.on('console', (m) => { const t = m.text(); if (/error|parkour|traverse|interact|eraclash3d\]/i.test(t) && !/DevTools|vec3\(\)/.test(t)) console.log('[page]', t.slice(0, 240)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${base}?${query}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.eraclash3d?.actions, null, { timeout: 900000, polling: 3000 });
await page.evaluate(() => window.eraclash3d.begin());
const settle = async (n = 6, limit = 240000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    const a = await page.evaluate(() => window.__f).catch(() => null);
    await page.waitForTimeout(2000);
    const b = await page.evaluate(() => window.__f).catch(() => null);
    if (a !== null && b !== null && b - a >= n) return;
  }
  console.log('settle: gave up');
};
await settle();
const state = () => page.evaluate(() => {
  const E = window.eraclash3d, p = E.player.object.position, o = E.actions.current;
  return { at: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], mode: E.traverse.mode, offer: o ? `${o.kind}: ${o.label}` : null, hint: document.getElementById('qHint')?.textContent ?? '' };
});
const shot = async (name) => { await settle(4); const f = path.join(out, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 85, timeout: 300000 }); console.log('wrote', f, JSON.stringify(await state())); };
/** Haru at (x,z) facing yaw, camera behind him. */
const place = (x, z, yaw) => page.evaluate(([x, z, yaw]) => {
  const E = window.eraclash3d, T = E.THREE;
  E.rafts.riding = -1; E.player.carrier = null;
  E.player.teleport(new T.Vector3(x, E.world.heightAt(x, z) + 0.05, z), yaw); E.player.camYaw = yaw + Math.PI;
}, [x, z, yaw]);
const key = async (code, hold = 60) => { await page.keyboard.down(code); await page.waitForTimeout(hold); await page.keyboard.up(code); };

// ── find things by reading the world ─────────────────────────────────────────────────────────────────────
const found = await page.evaluate(() => {
  const E = window.eraclash3d, T = E.THREE, tr = E.traverse, W = E.world;
  const c = W.otsu?.spots?.otemon ?? E.player.object.position;
  const res = { mantle: null, scale: null, scales: [] };
  for (let r = 6; r < 140 && !(res.mantle && res.scales.length > 40); r += 3) for (let a = 0; a < 24; a++) {
    const x = c.x + Math.cos(a / 24 * Math.PI * 2) * r, z = c.z + Math.sin(a / 24 * Math.PI * 2) * r;
    const p = new T.Vector3(x, W.heightAt(x, z), z);
    for (let d = 0; d < 8; d++) {
      const yaw = d / 8 * Math.PI * 2, f = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const w = tr.probe(p, f, 0.9);
      if (!w || w.top === null) continue;
      const h = w.top - p.y;
      if (!res.mantle && h > 1.0 && h < 2.3) res.mantle = { x, z, yaw, h: +h.toFixed(2) };
      if (h > 3.2 && h < 11 && res.scales.length < 60) res.scales.push({ x, z, yaw, h: +h.toFixed(2) });
    }
  }
  const camp = E.camps?.list?.[0];
  const pot = E.props?.bodies?.find?.((b) => !b.gone && !b.held);
  return { ...res, fire: camp ? { x: camp.fireAt.x, z: camp.fireAt.z } : null, pot: pot ? { x: pot.mesh.position.x, z: pot.mesh.position.z } : null,
    raft: E.rafts.list[0] ? { x: E.rafts.list[0].pos.x, z: E.rafts.list[0].pos.z } : null };
});
console.log('found', JSON.stringify({ ...found, scales: found.scales.length }));

// 1) a low wall: the hint, then Action climbs up and over
if (found.mantle) {
  const m = found.mantle; await place(m.x, m.z, m.yaw); await page.waitForTimeout(600);
  await shot('01-mantle-hint');
  await key('KeyG'); await page.waitForTimeout(250); console.log('mantle mid', JSON.stringify(await state()));
  await page.waitForTimeout(1200); await shot('02-mantle-done');
}
// 2) a tall wall: scale it, climb up with W, hang at the top, pull over
// a tall wall the game itself offers to climb (the probe from the terrain height can sit under a step or a ledge)
for (const c of found.scales) {
  await place(c.x, c.z, c.yaw); await page.waitForTimeout(350);
  const o = await page.evaluate(() => window.eraclash3d.actions.current?.label ?? '');
  if (/wall/i.test(o)) { found.scale = c; console.log('scale spot', JSON.stringify(c), o); await shot('03-scale-hint'); await key('KeyG'); break; }
}
if (found.scale) {
  await page.waitForTimeout(400); console.log('after G', JSON.stringify(await state()));
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await shot('04-climbing'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
  await shot('05-top');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1300); await page.keyboard.up('KeyW');
  await page.waitForTimeout(600); await shot('06-over');
}
// 2b) a wall run: run alongside the tall wall, jump
if (found.scale) {
  const m = found.scale;
  const run = await page.evaluate(([x, z, yaw]) => {
    const E = window.eraclash3d, T = E.THREE, W = E.world;
    const p = new T.Vector3(x, W.heightAt(x, z), z), w = E.traverse.probe(p, new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), 1.5);
    if (!w) return null;
    const n = w.normal, along = new T.Vector3(-n.z, 0, n.x);
    const s = w.point.clone().addScaledVector(n, 0.75).addScaledVector(along, -4);
    return { x: s.x, z: s.z, yaw: Math.atan2(along.x, along.z) };
  }, [m.x, m.z, m.yaw]);
  if (run) {
    await place(run.x, run.z, run.yaw); await page.waitForTimeout(500);
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); await page.waitForTimeout(700);
    await key('Space', 40); await page.waitForTimeout(250); console.log('wallrun', JSON.stringify(await state()));
    await shot('06b-wallrun'); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  }
}
// 3) a camp fire: take a torch
if (found.fire) {
  const f = found.fire; await place(f.x - 2, f.z, Math.PI / 2); await page.waitForTimeout(600);
  await shot('07-torch-hint'); await key('KeyG'); await page.waitForTimeout(800); await shot('08-torch-taken');
}
// 4) a pot: lift it
if (found.pot) {
  const f = found.pot; await place(f.x - 1.2, f.z, Math.PI / 2); await page.waitForTimeout(600);
  await shot('09-lift-hint'); await key('KeyG'); await page.waitForTimeout(800); await shot('10-lifted');
}
// 5) a raft
if (found.raft) { const f = found.raft; await place(f.x - 2.2, f.z, Math.PI / 2); await page.waitForTimeout(600); await shot('11-raft-hint'); }
await browser.close();
