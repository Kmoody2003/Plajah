// Apex full laps, faster than real time: drives whole courses one after another in one tab on the game's own drive step (window.apexStep, dev server only),
// drawing a frame now and then so the world keeps loading. Reports the lap, wall hits, jolts, bad road heights and stalls, each with where it happened.
// usage (from repo root): node scripts/apex-fastlaps.mjs out.json course_id [course_id …]   env: APEX_URL, WAIT (s of loading before each lap, 25), MAXREAL (s per lap, 170)
import {chromium} from 'playwright';
import fs from 'node:fs';
const [out, ...ids] = process.argv.slice(2), all = {};
const browser = await chromium.launch({channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']});
const page = await browser.newPage({viewport: {width: 640, height: 360}});
const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
await page.addInitScript(() => {                                        // a clock the laps can run ahead, and frames they can hold back
  const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), held = [];
  const T = window.__T = {ahead: 0, hold: false, real, release() { for (const f of held.splice(0)) raf(f); }};
  performance.now = () => real() + T.ahead;
  window.requestAnimationFrame = (f) => (T.hold ? held.push(f) : raf((t) => f(t + T.ahead)));
});
await page.goto((process.env.APEX_URL || 'http://127.0.0.1:4339') + '/region.html?intro=off&telemetry=off', {timeout: 120000});
await page.waitForFunction(() => window.regionViewer && window.apexStep, null, {timeout: 300000, polling: 1000});
await page.waitForTimeout(8000);
for (const id of ids) {
  const began = Date.now();
  try {
    await page.evaluate(([id, veh]) => { window.__T.hold = false; window.__T.release(); window.regionViewer.stopDrive?.(); const w = window.apexWorld, ev = w?.venues?.events?.().find((e) => e.kind === 'race' && e.circuit === id); if (ev) w.startVenueEvent(ev, veh || ev.vehicle); else window.regionViewer.startDrive(id); return ev ? veh || ev.vehicle : 'car'; }, [id, process.env.VEHICLE || '']).then((v) => { if (v !== 'car') console.log(id, 'on a', v); });   // a venue's race brings its own vehicle: motorbikes to motocross and supercross
    await page.waitForFunction(() => window.regionViewer.readyToRace(), null, {timeout: 60000, polling: 500}).catch(() => console.log(id, 'not ready after 60 s, driving anyway'));
    await page.waitForTimeout(+(process.env.WAIT || 25) * 1000);
    const r = await page.evaluate(async ([id, maxReal]) => {
      const R = window.regionViewer, T = window.__T, K = R.keys, H = 1 / 60, d0 = R.drive(); if (!d0) return {error: 'no drive'};
      const built = window.coursePaths?.()[id], c = R.meta.circuits[id];
      let raw = built?.length > 10 ? built.map((p) => [p.x, p.z]) : c?.xz; if (!raw) return {error: 'no line'};
      const closed = Math.hypot(raw[0][0] - raw.at(-1)[0], raw[0][1] - raw.at(-1)[1]) < 40;
      const L = []; const P = closed ? [...raw, raw[0]] : raw;           // every 2 m along the line
      for (let k = 0, left = 0; k < P.length - 1; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1], len = Math.hypot(bx - ax, bz - az); let t = left; for (; t < len; t += 2) L.push([ax + (bx - ax) * t / len, az + (bz - az) * t / len]); left = t - len; }
      const n = L.length, at = (k) => L[closed ? ((k % n) + n) % n : Math.max(0, Math.min(n - 1, k))];
      const v = L.map((_, k) => { const a = at(k - 5), b = at(k), e = at(k + 5), t = Math.atan2(b[0] - a[0], b[1] - a[1]) - Math.atan2(e[0] - b[0], e[1] - b[1]), w = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); return Math.min(36, Math.sqrt(3 * 10 / Math.max(w, 0.004))); });
      for (let j = 0; j < 2; j++) for (let k = n - 1; k >= 0; k--) { const q = k + 1 < n ? v[k + 1] : closed ? v[0] : 99; v[k] = Math.min(v[k], Math.sqrt(q * q + 2 * 2.2 * 2)); }
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), near = (p, from, span) => { let b = from, bd = 1e18; for (let k = -10; k < span; k++) { const q = at(from + k), e = (q[0] - p.x) ** 2 + (q[1] - p.z) ** 2; if (e < bd) { bd = e; b = from + k; } } return [b, Math.sqrt(bd)]; };
      let [i] = near(d0.ps.pos, 0, n); const i0 = i, end = closed ? i0 + n : n - 6;
      const ev = [], note = (kind, p, x) => { const l = ev.findLast((e) => e.kind === kind); if (l && Math.hypot(l.x - p.x, l.z - p.z) < 25) { l.n++; l.worst = Math.max(l.worst, x); return; } if (ev.length < 400) ev.push({kind, x: Math.round(p.x), z: Math.round(p.z), m: Math.round((i - i0) * 2), n: 1, worst: +x.toFixed(2), kmh: Math.round(d.ps.forwardSpeed * 3.6)}); };
      let d = d0, sgn = 0, cal, calN = 0, step = 0, slow = 0, wasHit = 0, py = d.ps.pos.y, pvy = 0, pg = 0, pgv = 0, yaw0 = 0, total = 0, tr = [], px = 0, pz = 0, resets = 0, stalls = 0, maxOff = 0, moving = 0, sumV = 0, stepMs = 0;
      const SLICE = 500, t0 = T.real(); T.hold = true;
      while (i < end && (T.real() - t0) / 1000 < maxReal) {
        const s0 = T.real();
        while (T.real() - s0 < SLICE && i < end) {
          d = R.drive(); if (!d) return {error: 'drive ended', at: i, ev};
          const ps = d.ps, p = ps.pos; let off; [i, off] = near(p, i, 60);
          if (off > 40) { const g = near(p, 0, n); if (g[1] < off - 15) { i = g[0] < i0 ? g[0] + n : g[0]; off = g[1]; } }
          const press = new Set();
          const go = d.lock <= 0 && ps.forwardSpeed > 8;
          if (!sgn) { press.add('KeyW'); if (go) { cal ??= ps.yaw; press.add('KeyD'); if (++calN > 14) sgn = Math.sign(wrap(ps.yaw - cal)) || 1; } }
          else {
            const q = at(i + 4 + Math.round(Math.max(0, ps.forwardSpeed) * 0.42)), e = wrap(Math.atan2(q[0] - p.x, q[1] - p.z) - ps.yaw) - wrap(ps.yaw - yaw0) / H * 0.18; yaw0 = ps.yaw;
            if (slow > 2.5) {                                              // held by something: noted, put back on the line a little further on, and on with the lap
              const a = at(i + 6), b = at(i + 10); p.x = a[0]; p.z = a[1]; p.y = R.groundH(a[0], a[1]) + 0.1; ps.yaw = yaw0 = Math.atan2(b[0] - a[0], b[1] - a[1]); ps.vel.x = Math.sin(ps.yaw) * 8; ps.vel.z = Math.cos(ps.yaw) * 8; ps.angularVel = 0; d.pos.x = p.x; d.pos.y = p.y; d.pos.z = p.z; slow = 0; moving = 0; px = p.x; pz = p.z; py = p.y; }
            { if (e * sgn > 0.025) press.add('KeyD'); else if (e * sgn < -0.025) press.add('KeyA'); const w = v[((i % n) + n) % n]; if (ps.forwardSpeed < w) press.add('KeyW'); else if (ps.forwardSpeed > w + 2) press.add('KeyS'); }
          }
          for (const k of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) if (press.has(k)) { if (!K.has(k)) K.add(k); } else if (K.has(k)) K.delete(k);
          if (step % 15 === 0) { const c = at(i), c2 = at(i + 2); tr.push([+p.x.toFixed(1), +p.z.toFixed(1), Math.round(ps.forwardSpeed * 3.6), +(Math.sign((c2[1] - c[1]) * (p.x - c[0]) - (c2[0] - c[0]) * (p.z - c[1])) * off).toFixed(1), [...'WASD'].filter((k) => K.has('Key' + k)).join(''), +v[((i % n) + n) % n].toFixed(1), ps.gear, +(d.hit || 0).toFixed(2), +(ps.throttle ?? ps.throttleSmoothed ?? -1).toFixed(2), +wrap(Math.atan2(at(i + 4)[0] - p.x, at(i + 4)[1] - p.z) - ps.yaw).toFixed(2)]); if (tr.length > 40) tr.shift(); }
          T.ahead += H * 1000; const a0 = T.real(); window.apexStep(H); K.endFrame(performance.now()); stepMs += T.real() - a0; step++;
          if (d.lock > 0) { py = p.y; px = p.x; pz = p.z; continue; }
          moving++; total++; sumV += Math.max(0, ps.forwardSpeed); if (sgn) maxOff = Math.max(maxOff, off);
          if (Math.hypot(p.x - px, p.z - pz) > 6 && moving > 2) { resets++; note('reset', p, Math.hypot(p.x - px, p.z - pz)); pvy = 0; }
          else { const vy = (p.y - py) / H; const g = R.groundH(p.x, p.z), gv = (g - pg) / H; if (moving > 5 && Math.abs(vy - pvy) > 2.2) note(d.hit > 0.05 ? 'jolt-contact' : Math.abs(gv - pgv) > 1.5 ? 'jolt-road' : 'jolt-other', p, Math.abs(vy - pvy)); if (moving > 5 && Math.abs(gv - pgv) * H > 0.09) note('step', p, Math.abs(gv - pgv) * H); pvy = vy; pg = g; pgv = gv; }
          py = p.y; px = p.x; pz = p.z;
          if (d.hit > wasHit + 0.05) note(i - i0 > 0 && (d.opponents ?? d.ai ?? []).some?.((o) => Math.hypot((o.pos ?? o).x - p.x, (o.pos ?? o).z - p.z) < 7) ? 'hit-car' : 'hit', p, off); wasHit = d.hit;
          if (off > 9) note('wide', p, off);
          const dy = p.y - R.groundH(p.x, p.z); if (dy < -0.5 || dy > 2.5) note('height', p, dy);
          if (Math.abs(ps.forwardSpeed) < 1) { slow += H; if (Math.abs(slow - 2.5) < H / 2) { stalls++; note('stall', p, off); ev.at(-1).trace ??= tr.slice(-40); } } else slow = 0;
        }
        T.release(); await new Promise((ok) => setTimeout(ok, 12)); moving = 0;         // a frame of the picture, so the world goes on loading
      }
      K.clear(); T.hold = false; T.release();
      return {done: i >= end, metres: (i - i0) * 2, of: (end - i0) * 2, lapS: Math.round(total / 60), realS: Math.round((T.real() - t0) / 1000), avgKmh: Math.round(sumV / total * 3.6), msPerStep: +(stepMs / step).toFixed(2), maxOff: +maxOff.toFixed(1), stalls, resets, ev};
    }, [id, +(process.env.MAXREAL || 170)]);
    all[id] = r; const by = {}; for (const e of r.ev ?? []) by[e.kind] = (by[e.kind] || 0) + 1;
    console.log(id, JSON.stringify({...r, ev: by}), Math.round((Date.now() - began) / 1000) + ' s');
  } catch (e) { all[id] = {error: String(e).slice(0, 300)}; console.log(id, 'ERROR', all[id].error); }
  fs.writeFileSync(out, JSON.stringify({all, errors}));
}
console.log('page errors', errors.length, errors.slice(0, 4));
await browser.close(); process.exit(0);
