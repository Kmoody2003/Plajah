// Apex play-test of the open-world additions, driven with real key presses in the running game (check server, port 4333, no file watching):
//   1. free roam: get out on foot (F), walk and run (W, Shift), get back in (F)
//   2. the airfield card: start on foot at Meadowbrook, board a Skylark (F), take off (Shift throttle, S to rotate), climb; then (placed at 600 m to save
//      time) jump (J), freefall, open the canopy (Space), land on foot; the co-pilot brings the plane home
//   3. the Heron helicopter: board, collective up (W), climb, cyclic forward (arrow up)
//   4. the satnav: N, search "Meadowbrook", Enter: a route, the HUD panel, the spoken lines (speechSynthesis.speak is spied on)
// Screenshots at each stage, a JSON report. The game takes ~9 GB of RAM in one tab: check free memory first.
// usage (repo root): node scripts/apex-playtest-air.mjs outDir
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'playtest'); fs.mkdirSync(out, {recursive: true});
const browser = await chromium.launch({args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 1280, height: 720}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
const report = {};
const step = (k, v) => { report[k] = v; console.log(k, JSON.stringify(v)); };
const shot = (n) => page.screenshot({path: path.join(out, n + '.jpg'), quality: 82, timeout: 60000});
const wait = (ms) => page.waitForTimeout(ms);
// the first-drive tutorial card takes keyboard focus (and keeps game keys away from the game) until it is answered: skip it, as a player would
const skipCoach = () => page.evaluate(() => { const b = [...document.querySelectorAll('.pt-btn')].find((x) => /skip/i.test(x.textContent)); if (b) { b.click(); return true; } (document.activeElement)?.blur?.(); return false; });
const key = async (code, ms = 120) => { await skipCoach(); await page.keyboard.down(code); await wait(ms); await page.keyboard.up(code); };
const S = () => page.evaluate(() => {
  const W = window.apexWorld, R = window.regionViewer, d = R.drive(), wk = W.walker, a = W.air, f = a?.flying, sim = f ? (f.plane ?? f.heli) : null;
  return {
    driving: !!d, circuit: d?.circuitId, car: d ? [Math.round(d.ps.pos.x), Math.round(d.ps.pos.y), Math.round(d.ps.pos.z)] : null, lock: d?.lock,
    walker: wk.active, walkerPos: [Math.round(wk.pos.x), +wk.pos.y.toFixed(1), Math.round(wk.pos.z)], walkerSpeed: +wk.speed.toFixed(2),
    flying: f ? (f.plane ? f.plane.type.id : 'heron') : null, alt: sim ? Math.round(sim.pos.y - R.groundH(sim.pos.x, sim.pos.z)) : null, airspeed: sim ? +sim.airspeed.toFixed(1) : null,
    onGround: sim?.onGround ?? null, crashed: sim?.crashed ?? null, diving: a?.diving ?? false, canopy: a?.diver.canopy ?? false,
    diverAlt: a?.diving ? Math.round(a.diver.pos.y - R.groundH(a.diver.pos.x, a.diver.pos.z)) : null,
    camToPlayer: (() => { const F = wk.active ? wk.pos : a?.focus()?.pos ?? d?.car.position; return F ? Math.round(R.camera.position.distanceTo(F)) : null; })(),
    speedo: getComputedStyle(document.querySelector('.race-instruments') ?? document.body).display,
    crafts: a?.crafts.map((c) => c.state + ':' + (c.plane ? c.plane.type.id : 'heron')) ?? [],
    msg: document.getElementById('msg')?.textContent?.slice(0, 140) ?? '',
  };
});
await page.goto(`http://127.0.0.1:${process.env.APEX_PORT || 4333}/region.html`, {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexWorld, null, {timeout: 400000, polling: 1000});
await wait(8000);
await page.evaluate(() => {
  window.__said = [];
  const ss = window.speechSynthesis;
  if (ss) ss.speak = (u) => { window.__said.push(u.text); };                     // record the satnav's spoken lines (headless has no audio)
});

// 1. walking
await page.evaluate(() => window.regionViewer.startDrive('free'));
await wait(9000);
let s0 = await S(); step('freeRoamStart', s0);
await key('KeyF'); await wait(800);
let s1 = await S(); step('afterF', {walker: s1.walker, walkerPos: s1.walkerPos, car: s1.car, msg: s1.msg});
await page.keyboard.down('KeyW'); await wait(3000); const sWalk = await S(); await page.keyboard.down('ShiftLeft'); await wait(3000); const sRun = await S(); await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
step('walkRun', {camToPlayer: sRun.camToPlayer, speedo: sRun.speedo, walkSpeed: sWalk.walkerSpeed, runSpeed: sRun.walkerSpeed, moved: Math.round(Math.hypot(sRun.walkerPos[0] - s1.walkerPos[0], sRun.walkerPos[2] - s1.walkerPos[2])), carStayed: JSON.stringify(sRun.car) === JSON.stringify(s1.car)});
await key('Space'); await wait(250); const sJump = await S(); step('jump', {y: sJump.walkerPos[1], ground: s1.walkerPos[1]});
await shot('1_on_foot');
// back to the car: turn round and walk back
await page.evaluate(() => { const W = window.apexWorld, d = window.regionViewer.drive(); W.walker.pos.set(d.car.position.x + 2, d.car.position.y, d.car.position.z); });
await wait(300); await key('KeyF'); await wait(500);
step('backIn', {walker: (await S()).walker});

// 2. the airfield: start on foot at the apron, board a Skylark, take off
await page.evaluate(() => { const cards = [...document.querySelectorAll('#mapCards > div')]; const c = cards.find((d) => /AIRFIELD/.test(d.innerText)); c?.click(); return !!c; }).then((ok) => step('airfieldCard', ok));
for (let t = 0; t < 60 && !(await S()).walker; t++) await wait(1000);        // the start countdown (and the camera fly-in) end before the player steps out
let a0 = await S(); step('atAirfield', {walker: a0.walker, walkerPos: a0.walkerPos, crafts: a0.crafts});
await page.evaluate(() => { const W = window.apexWorld, c = W.air.crafts.find((c) => c.plane?.type.id === 'skylark' && c.state === 'parked'); const p = c.plane.pos; W.walker.pos.set(p.x + 3, window.regionViewer.groundH(p.x + 3, p.z), p.z); });
await wait(300); await key('KeyF'); await wait(800);
let a1 = await S(); step('boarded', {flying: a1.flying, msg: a1.msg});
await shot('2_boarded_skylark');
// line up: point it along the runway (the apron faces it) and take off
await page.evaluate(() => { const W = window.apexWorld, f = W.air.flying, d = W.air.design; const r = d.L(0, -400); f.plane.place(r.x, window.regionViewer.groundH(r.x, r.z), r.z, W.air.spec.heading); });
await skipCoach(); await page.keyboard.down('ShiftLeft'); await wait(4000); await page.keyboard.up('ShiftLeft');
let liftoff = null, maxAlt = 0;
for (let t = 0; t < 150; t++) {        // the headless page runs the sim slower than real time: give the climb room
  const s = await S();
  maxAlt = Math.max(maxAlt, s.alt ?? 0);
  if (s.crashed) { step('takeoffCrash', s); break; }
  if (s.airspeed > 28 && s.alt < 60) { await page.keyboard.down('KeyS'); await wait(400); await page.keyboard.up('KeyS'); } else await wait(400);
  if (!liftoff && s.onGround === false && s.alt > 5) liftoff = s;
  if (s.alt > 120) break;
}
const a2 = await S(); step('takeoff', {liftoff: liftoff && {airspeed: liftoff.airspeed}, camToPlayer: a2.camToPlayer, speedo: a2.speedo, alt: a2.alt, airspeed: a2.airspeed, maxAlt, crashed: a2.crashed, msg: a2.msg});
await shot('3_climbing');
// bank left for a moment: the plane should turn
const h0 = await page.evaluate(() => window.apexWorld.air.flying?.plane?.heading ?? 0);
if (((await S()).alt ?? 0) > 60) { await page.keyboard.down('KeyA'); await wait(1500); await page.keyboard.up('KeyA'); await wait(1500); }
const h1 = await page.evaluate(() => window.apexWorld.air.flying?.plane?.heading ?? 0);
step('turn', {headingChangeDeg: Math.round((h1 - h0) * 180 / Math.PI), alt: (await S()).alt});
// if the plane is down (a crash ends the flight), board the other Skylark for the jump
if (!(await S()).flying) { step('reboard', (await S()).crafts); await page.evaluate(() => { const W = window.apexWorld, c = W.air.crafts.find((c) => c.plane?.type.id === 'skylark' && c.state === 'parked'); const p = c.plane.pos; if (!W.walker.active) W.walker.exit(p.x + 3, p.y, p.z, 0, window.regionViewer.groundH); W.walker.pos.set(p.x + 3, window.regionViewer.groundH(p.x + 3, p.z), p.z); }); await wait(300); await key('KeyF'); await wait(800); }
// the jump: put the plane at 600 m over the airfield's approach to save the climb
await page.evaluate(() => { const W = window.apexWorld, f = W.air.flying, p = f.plane, d = W.air.design, q = d.L(300, -1800); p.pos.set(q.x, window.regionViewer.groundH(q.x, q.z) + 600, q.z); p.vel.set(Math.sin(W.air.spec.heading) * 45, 0, Math.cos(W.air.spec.heading) * 45); p.quat.setFromAxisAngle({ x: 0, y: 1, z: 0, isVector3: true }, W.air.spec.heading); p.onGround = false; });
await wait(500);
await key('KeyJ'); await wait(500);
let j0 = await S(); step('jumped', {diving: j0.diving, diverAlt: j0.diverAlt, crafts: j0.crafts});
await wait(6000); await shot('4_freefall');
let j1 = await S(); step('freefall', {camToPlayer: j1.camToPlayer, diverAlt: j1.diverAlt, msg: j1.msg});
await key('Space'); await wait(4000);
let j2 = await S(); step('canopy', {canopy: j2.canopy, diverAlt: j2.diverAlt}); await shot('5_canopy');
let landed = null;
for (let t = 0; t < 160; t++) { await wait(1000); const s = await S(); if (!s.diving) { landed = s; break; } }
step('landed', landed ? {walker: landed.walker, walkerPos: landed.walkerPos, msg: landed.msg, crafts: landed.crafts} : 'still in the air after 160 s');
await shot('6_landed');
// the co-pilot: wait for the plane to get home
let home = null;
for (let t = 0; t < 120; t++) { const st = await page.evaluate(() => window.apexWorld.air.crafts.map((c) => c.state)); if (!st.includes('copilot')) { home = st; break; } await wait(1000); }
step('copilotHome', home ?? 'still flying after 120 s');
await shot('7_plane_home');

// 3. the helicopter
await page.evaluate(() => { const W = window.apexWorld, c = W.air.crafts.find((c) => c.heli && c.state === 'parked'); const p = c.heli.pos; W.walker.active || W.walker.exit(p.x + 3, p.y, p.z, 0, window.regionViewer.groundH); W.walker.pos.set(p.x + 3, window.regionViewer.groundH(p.x + 3, p.z), p.z); });
await wait(300); await key('KeyF'); await wait(600);
let hb = await S(); step('heliBoarded', {flying: hb.flying});
await skipCoach(); await page.keyboard.down('KeyW'); await wait(3500); await page.keyboard.up('KeyW'); await wait(5000);
let h2 = await S(); step('heliClimb', {alt: h2.alt, crashed: h2.crashed});
await page.keyboard.down('ArrowUp'); await wait(3000); await page.keyboard.up('ArrowUp');
let h3 = await S(); step('heliForward', {camToPlayer: h3.camToPlayer, alt: h3.alt, airspeed: h3.airspeed});
await shot('8_helicopter');

// 4. the satnav, in a car
await page.evaluate(() => window.apexWorld.startDrive('free'));
for (let t = 0; t < 40 && ((await S()).lock ?? 1) > 0; t++) await wait(1000);
await key('KeyN'); await wait(2500);
await page.keyboard.type('Meadowbrook', {delay: 40}); await wait(300); await page.keyboard.press('Enter'); await wait(1500);
const g = await page.evaluate(() => { const ui = window.apexWorld.satnav(); const r = ui?.route; return { route: !!r, km: r ? +(r.length / 1000).toFixed(2) : 0, steps: r?.steps.map((s) => s.turn + (s.road ? ':' + s.road : '')).slice(0, 8), said: window.__said.slice(), panel: [...document.querySelectorAll('body > div')].find((d) => d.style.top === '64px' && d.style.display === 'flex')?.innerText?.replace(/\s+/g, ' ').slice(0, 160) ?? null }; });
step('satnav', g);
await shot('9_satnav');

step('errors', errors.slice(0, 10));
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
await browser.close();
