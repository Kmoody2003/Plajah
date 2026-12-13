// Headless stills of each beat of Era Clash 3D's naval opening (games/era-clash-3d/src/naval.ts), from the dev server.
//   node node_modules/vite/bin/vite.js --config games/era-clash-3d/vite.config.mjs      (http://127.0.0.1:4340)
//   node scripts/eraclash3d/navalShots.mjs [outDir] [query]
// The mission is driven through the dev hooks (eraclash3d.naval): the boat is placed by each ship, crews are cut
// down, fires are set, exactly as the G actions do it, so each beat is photographed in the game's own state.
// Chrome (channel) with WebGPU; temp profile on D:.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'games/era-clash-3d/review/naval';
const query = process.argv[3] ?? 'hour=18.8&sky=cloudy&season=spring&q=high&opening=0';
const only = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
// a frame counter from the first moment: new materials compile on the main thread (a minute or more on first sight),
// so every shot waits for frames to flow again before it is taken
await page.addInitScript(() => { window.__f = 0; const f = () => { window.__f++; requestAnimationFrame(f); }; requestAnimationFrame(f); });
const base = process.env.NAVAL_URL ?? 'http://127.0.0.1:4340/';
// while the raider looks (wako_*.glb, another session's work) are still being written, stand the base raider in
if (process.env.NAVAL_BASE_RAIDER) await page.route(/characters\/wako_[a-z]+\.glb/, (route) => route.fulfill({ path: 'public/games/era-clash/3d/assets/characters/raider.glb', contentType: 'model/gltf-binary' }));
page.on('console', (m) => { const t = m.text(); if (/error|naval|warn|eraclash3d\]/i.test(t) && !/DevTools/.test(t)) console.log('[page]', t.slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${base}?${query}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => document.getElementById('loading')?.classList.contains('done') && window.eraclash3d?.naval, null, { timeout: 900000, polling: 3000 });
await page.waitForTimeout(1500);
await page.evaluate(() => {
  const E = window.eraclash3d, T = E.THREE;
  E.begin();
  // helpers the beats share
  const n = E.naval, r = E.rafts, P = E.player;
  window.__nv = {
    look(x, z) { const p = P.object.position; P.camYaw = Math.atan2(x - p.x, z - p.z) + Math.PI; },
    /** Put the boat (with Haru in it) at a point, bow toward (tx, tz). */
    boat(x, z, tx, tz) {
      const b = r.list[n.boat];
      if (r.riding !== n.boat) n.toBoat();
      b.pos.set(x, b.pos.y, z); b.yaw = Math.atan2(tx - x, tz - z);
      P.teleport(r.drive(new T.Vector3(), 0), b.yaw);
      n.seatAllies();
      this.look(tx, tz);
    },
    /** The boat alongside a ship's side (port side), then board her. */
    alongside(ship) {
      const side = new T.Vector3(Math.cos(ship.yaw), 0, -Math.sin(ship.yaw));
      const x = ship.pos.x + side.x * 4.3, z = ship.pos.z + side.z * 4.3;
      this.boat(x, z, x + Math.sin(ship.yaw), z + Math.cos(ship.yaw));
    },
    /** Ships straight to where they heave to (they'd take minutes at their pace). */
    arrive() { for (const s of n.raiders) { s.ship.pos.copy(s.course); s.ship.speed = 0; s.ship.targetSpeed = 0; s.ship.state = 'heave'; } },
    /** Haru on foot at (x, z) (y from the ground, decks included), facing (tx, tz); the camera follows his facing. */
    stand(x, z, tx, tz) {
      const E = window.eraclash3d; E.rafts.riding = -1; E.player.carrier = null;
      const yaw = Math.atan2(tx - x, tz - z);
      E.player.teleport(new T.Vector3(x, E.world.heightAt(x, z) + 0.05, z), yaw); this.look(tx, tz);
    },
    cut(list) { for (const m of list) if (m.alive) m.damage(99999, m.object.position.clone().add(new T.Vector3(1, 0, 0))); },
  };
});
/** Wait until the page has drawn `n` frames in a row without a long stall (shaders compiling). */
const settle = async (n = 6, limit = 180000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    const a = await page.evaluate(() => window.__f, null).catch(() => null);
    await page.waitForTimeout(2500);
    const b = await page.evaluate(() => window.__f, null).catch(() => null);
    if (a !== null && b !== null && b - a >= n) return;
  }
  console.log('settle: gave up');
};
const shot = async (name, wait = 3500) => {
  if (only && !only.has(name.split('-')[0])) return;
  await page.waitForTimeout(wait);
  await settle();
  const f = path.join(out, `${name}.jpg`);
  await page.screenshot({ path: f, type: 'jpeg', quality: 86, timeout: 300000 });
  const st = await page.evaluate(() => { const n = window.eraclash3d.naval; return { phase: n.phase, burnt: n.burnt, freed: n.freed, mist: +n.mist.toFixed(2), hud: document.getElementById('hudWave')?.textContent, note: document.querySelector('#qNote, .qnote')?.textContent ?? '' }; });
  console.log('wrote', f, JSON.stringify(st));
};
const ev = (fn, arg) => page.evaluate(fn, arg);

// 1. The boat in the fog
await shot('1-boat-fog', 5000);
// 2. A ship sighted: the ships heave to; the boat lies 36 m off the second
await ev(() => { const v = window.__nv, s = window.eraclash3d.naval.raiders[1].ship; v.arrive(); v.boat(s.pos.x + 26, s.pos.z + 25, s.pos.x, s.pos.z); });
await shot('2-ship-sighted', 4500);
// 3. Alongside and boarded: the deck fight
await ev(() => { const v = window.__nv, n = window.eraclash3d.naval, s = n.raiders[1].ship; v.alongside(s); });
await page.waitForTimeout(1500);
await ev(() => { const n = window.eraclash3d.naval, s = n.raiders[1].ship; n.board(s, true); window.__nv.look(s.pos.x, s.pos.z); });
await shot('3-deck-fight', 3000);
// 4. Crew down, fire at the mast, back to the boat and off: the ship burning in the fog
await ev(() => {
  const v = window.__nv, n = window.eraclash3d.naval, r = n.raiders[1], P = window.eraclash3d.player;
  v.cut(r.crew);
  P.teleport(r.ship.world(r.ship.mastFoot, new window.eraclash3d.THREE.Vector3()), P.yaw);
  n.ignite(r);
});
await page.waitForTimeout(6000);
await ev(() => { const v = window.__nv, s = window.eraclash3d.naval.raiders[1].ship; v.boat(s.pos.x + 22, s.pos.z + 20, s.pos.x, s.pos.z); });
await shot('4-ship-burning', 6000);
// 5. A held fishing boat: boarded, the captors on her
await ev(() => { const v = window.__nv, n = window.eraclash3d.naval, h = n.hostages[0]; v.alongside(h.ship); });
await page.waitForTimeout(2500);
await ev(() => { const n = window.eraclash3d.naval, h = n.hostages[0]; n.board(h.ship, false); window.__nv.look(h.ship.pos.x, h.ship.pos.z); });
await shot('5-fishing-boat', 3000);
await ev(() => { const n = window.eraclash3d.naval, h = n.hostages[0], P = window.eraclash3d.player; window.__nv.cut(h.captors); P.teleport(h.ship.world(h.ship.mastFoot, new window.eraclash3d.THREE.Vector3()), P.yaw); n.free(h); });
// the other two ships: spawn their crews, cut them down, burn them (the captain's last)
for (const i of [0, 2]) {
  await ev((i) => { const v = window.__nv, s = window.eraclash3d.naval.raiders[i].ship; v.alongside(s); }, i);
  await page.waitForTimeout(2000);
  await ev((i) => {
    const v = window.__nv, n = window.eraclash3d.naval, r = n.raiders[i], P = window.eraclash3d.player;
    n.board(r.ship, true); v.cut(r.crew);
    P.teleport(r.ship.world(r.ship.mastFoot, new window.eraclash3d.THREE.Vector3()), P.yaw); n.ignite(r);
  }, i);
  if (i === 2) await shot('6-captain-burning', 5000);
}
// 7. The misty approach: rowing in with three fires astern, the quay coming out of the mist
await ev(() => { window.__nv.boat(-22, -548, -24, -470); });
await shot('7-misty-approach', 5000);
await ev(() => { window.__nv.boat(-22, -505, -24, -470); });
await shot('8-mist-lifting', 5000);
// 9. Landed on the quay: the dock fight
await ev(() => {
  const E = window.eraclash3d, n = E.naval, T = E.THREE;
  window.__nv.stand(-20, -468, -40, -465);
});
await shot('9-dock-fight', 5000);
// 10. The port ship at the west pier, her guards on deck and pier
await ev(() => { window.__nv.stand(-41, -480, -47, -494); });
await shot('10-port-ship', 5000);
await ev(() => { const E = window.eraclash3d, n = E.naval, T = E.THREE; window.__nv.cut(n.portCrew); E.player.teleport(n.portAt(), 0); n.ignitePort(); });
await page.waitForTimeout(2500);
await ev(() => { window.__nv.stand(-33, -466, -47, -492); });
await shot('11-port-burning', 6000);
// 12. The harbour from the beach: fish market, boatyard, breakwater
await ev(() => { window.__nv.stand(16, -472, -40, -478); });
await shot('12-harbour', 5000);
// 13. On to the forest road
await ev(() => { window.eraclash3d.warp(-380); });
await shot('13-road', 5000);
console.log(JSON.stringify(await ev(() => window.eraclash3d.state)));
await browser.close();
