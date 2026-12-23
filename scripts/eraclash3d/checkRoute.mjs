// The hero's road, walked through the running game's own collision: town gate → plaza → ōtemon → forecourt → castle
// gate → yard → keep door, and the temple. Then what the building kit costs a frame (drawn, then hidden).
// node scripts/eraclash3d/checkRoute.mjs   (ERA_URL for another server)
import { chromium } from 'playwright';
import { browserTurn } from './browserTurn.mjs';
await browserTurn();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-unsafe-webgpu'] });
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => { bad++; console.error('pageerror', e.message); });
  await page.goto(`${process.env.ERA_URL ?? 'http://127.0.0.1:4340/'}?opening=0&hour=15&sky=clear&q=high&fps&nosea&quickwarm&tex=2k&look=gold`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => document.querySelector('#loading')?.classList.contains('done') && !!window.eraclash3d?.actions, null, { timeout: 300000, polling: 500 });
  const legs = await page.evaluate(() => {
    const g = window.eraclash3d, C = g.collision, W = g.world, T = g.THREE, o = W.otsu.spots, h = W.castleHill.spots;
    const v = (x, z) => new T.Vector3(x, W.heightAt(x, z), z);
    const pts = [['outside the town gate', v(1, -46)], ['plaza', v(0, -8)], ['before the ōtemon', v(o.otemon.x, 108)], ['forecourt', o.forecourt], ['castle gate', h.castleGate], ['yard', h.yard], ['keep door', h.keepDoor]];
    const temple = [['temple gate', h.templeGate], ['temple court', h.bellHouse], ['stable', h.stable]];
    // every kind of bridge, bank to bank
    const B = W.river.bridge, bd = (k) => { const d = k * (B.len / 2 + 3); return v(B.x + Math.sin(B.yaw) * d, B.z + Math.cos(B.yaw) * d); };
    const over = [[['river, south bank', bd(-1)], ['river, north bank', bd(1)]], [['channel, west bank', v(-76, 12)], ['channel, east bank', v(-62, 12)]], [['canal, south bank', v(-86, 35)], ['canal, north bank', v(-86, 49)]]];
    const R = 0.34, S = 0.5, out = [], tmp = new T.Vector3();
    const stand = (x, z, y) => { const gy = C.groundAt(x, z, y + 1.1, 3); if (gy === null || Math.abs(gy - y) > 0.62) return null; tmp.set(x, gy + 0.36, z); const r = C.resolve(tmp, R, 1.35); return Math.hypot(r.pos.x - x, r.pos.z - z) < 0.12 ? gy : null; };
    const walk = (a, b) => {
      const y0 = C.groundAt(a.x, a.z, a.y + 1.6, 6) ?? a.y, D = (x, z) => Math.hypot(x - b.x, z - b.z), key = (i, j) => i * 10007 + j;
      const buckets = [], push = (f, n) => (buckets[Math.round(f * 2)] ??= []).push(n), seen = new Map(); let best = D(a.x, a.z), bp = a, n = 0;
      push(best, [0, 0, y0, 0]); seen.set(0, 1);
      for (let q = 0; q < buckets.length && n < 400000;) {
        const L = buckets[q]; if (!L?.length) { q++; continue; }
        const [i, j, y, len] = L.pop(), x = a.x + i * S, z = a.z + j * S, d = D(x, z); n++;
        if (d < best) { best = d; bp = { x, y, z }; }
        if (d < 1.2) return { ok: true, len: Math.round(len), straight: Math.round(D(a.x, a.z)) };
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(i + di, j + dj); if (seen.has(k)) continue; const ny = stand(x + di * S, z + dj * S, y); if (ny === null) continue; seen.set(k, 1); const f = len + S + D(x + di * S, z + dj * S); push(Math.max(f, q / 2), [i + di, j + dj, ny, len + S]); }
      }
      return { ok: false, stuck: [bp.x, bp.y, bp.z].map((t) => +t.toFixed(1)), left: +best.toFixed(1) };
    };
    for (const list of [pts, temple, ...over]) for (let i = 0; i + 1 < list.length; i++) out.push({ from: list[i][0], to: list[i + 1][0], ...walk(list[i][1], list[i + 1][1]) });
    return out;
  });
  for (const l of legs) { if (!l.ok) bad++; console.log(l.ok ? 'PASS' : 'FAIL', l.from, '→', l.to, l.ok ? `${l.len} m (${l.straight} straight)` : `stopped ${l.left} m short at ${l.stuck}`); }
  await page.evaluate(() => window.eraclash3d.begin());
  await page.waitForFunction(() => window.eraclash3d.state.mode === 'play', null, { timeout: 120000 });
  for (const [name, eye, to] of [['street', [1, 2.2, 4], [6, 5, 15]], ['wards', [-86, 2.2, -8], [-86, 6, 10]], ['castle', [38, 14, 318], [62, 66, 400]]]) {
    const r = await page.evaluate(async ({ eye, to }) => {
      const g = window.eraclash3d, e = [eye[0], g.world.heightAt(eye[0], eye[2]) + eye[1], eye[2]];
      g.player.teleport(new g.THREE.Vector3(eye[0], g.world.heightAt(eye[0], eye[2]) + 1, eye[2] - 5), 0);
      g.hold(() => { g.camera.position.set(...e); g.camera.lookAt(...to); });
      const kit = ['townKit', 'castle', 'castleBailey'].map((n) => g.scene.getObjectByName(n)), wait = (ms) => new Promise((f) => setTimeout(f, ms));
      const read = async () => { const a = []; for (let i = 0; i < 24; i++) { await new Promise(requestAnimationFrame); const t = document.getElementById('fps').textContent; a.push([+(/(\d+) draws/.exec(t)?.[1] ?? 0), +(/gpu ([\d.]+)/.exec(t)?.[1] ?? 0), +(/cpu ([\d.]+)/.exec(t)?.[1] ?? 0)]); await wait(60); } const med = (k) => a.map((x) => x[k]).sort((x, y) => x - y)[12]; return { draws: med(0), gpu: med(1), cpu: med(2) }; };
      await wait(2500); const res = [];
      for (const on of [true, false, true, false]) { kit.forEach((k) => { k.visible = on; }); await wait(1200); res.push(await read()); }
      kit.forEach((k) => { k.visible = true; }); return res;
    }, { eye, to });
    console.log(name, 'kit drawn', JSON.stringify([r[0], r[2]]), 'hidden', JSON.stringify([r[1], r[3]]));
  }
} finally { await browser.close(); }
if (bad) process.exitCode = 1;
