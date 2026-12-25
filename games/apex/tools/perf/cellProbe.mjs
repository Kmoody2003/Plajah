// games/apex/tools/perf/cellProbe.mjs
//
// What is each pixel of a building made of? Samples how far the city has streamed, then casts rays at fixed screen points of the hero block and names
// the object, material and texture hit, including parts that exist but are hidden. Compares merged city cells with per-part instances.
//   node games/apex/tools/perf/cellProbe.mjs <tag> [query] [--seconds=90] [--closeups=4] [--seams]
// --closeups: low photographs of that many painted crossings, nearest the hero block first and at least 120 m apart
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'probe', query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', out = flags.outDir ?? 'D:/plajah-tmp/perf', secs = Number(flags.seconds ?? 90);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-cells-' + tag], { stdio: 'inherit' });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(400000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  page.on('console', (m) => { const t = m.text(); if (/city|CityCell|skipped|apex-stream/i.test(t)) say('log ' + t.slice(0, 220)); });
  page.on('pageerror', (e) => say('error ' + e.message));
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => { const v = window.regionViewer, el = document.getElementById('bootStage'); if (!v?.frameStats || !window.coursePaths?.().ironport_grand_circuit?.length) return false; if (!el) return true; const c = getComputedStyle(el); return el.hidden || c.display === 'none' || c.visibility === 'hidden' || c.opacity === '0' || el.offsetParent === null; });
  say('booted');
  await page.evaluate(() => { const rv = window.regionViewer, p = window.coursePaths().ironport_grand_circuit; window.setTod?.('clear'); rv.wx?.setWeather?.('clear', false, true); const q = (a) => [a.x ?? a[0], a.z ?? a.at(-1)]; rv.freeAt(q(p[0]), q(p[1])); });
  await page.waitForFunction(() => Boolean(window.regionViewer.drive()));
  await page.evaluate(() => { const rv = window.regionViewer, g = (x, z) => rv.meshH ? rv.meshH(x, z) : rv.groundH(x, z); rv.cam(7020.1, g(7020.1, -15.9) + 4.8, -15.9, 7007.2, g(7007.2, 15.6) + 2, 15.6); });
  const state = () => page.evaluate(() => { const c = window.regionViewer.scene.getObjectByName('city'); let n = 0, vis = 0; c.traverse((o) => { if (o.isMesh) { n++; if (o.visible) vis++; } }); const ph = new Set(), all = new Set(); let phShown = 0;
    // facade materials still on their flat stand-in: .map is only set once the real texture has arrived (__setStreamedAlbedo)
    c.traverse((o) => { if (!o.isMesh || !o.material.userData?.__setStreamedAlbedo) return; all.add(o.material); if (!o.material.map || o.material.map.userData?._isPlaceholder) { ph.add(o.material); if (o.visible) phShown++; } });
    return { facades: all.size, standIn: ph.size, standInShown: phShown, which: [...ph].slice(0, 6).map((m) => m.name), meshes: n, visible: vis, placed: window.cityCount ?? null, builds: window.regionViewer.asyncBuilds?.()?.pending }; });
  for (let e = Date.now() + secs * 1000; Date.now() < e;) { say(JSON.stringify(await state())); await page.waitForTimeout(12000); }
  const hits = await page.evaluate(() => {
    const rv = window.regionViewer, cam = rv.camera, city = rv.scene.getObjectByName('city'), list = []; city.traverse((o) => { if (o.isMesh) list.push(o); });
    const V = cam.position.constructor; cam.updateMatrixWorld();
    // plain ray / triangle test, so nothing has to be imported into the page
    const ray = (px, py) => { const d = new V((px / 1920) * 2 - 1, 1 - (py / 1080) * 2, 0.5).unproject(cam).sub(cam.position).normalize(), o = cam.position, r = [];
      const a = new V(), b = new V(), c = new V(), e1 = new V(), e2 = new V(), h = new V(), s = new V(), q = new V(), M = cam.matrixWorld.constructor;
      for (const m of list) { const g = m.geometry, P = g.attributes.position, I = g.index, n = I ? I.count : P.count, k = m.isInstancedMesh ? m.count : 1;
        if (!g.boundingSphere) g.computeBoundingSphere();
        for (let i = 0; i < k; i++) { const W = new M().copy(m.matrixWorld); if (m.isInstancedMesh) W.multiply(new M().fromArray(m.instanceMatrix.array, i * 16));
          const bs = g.boundingSphere.clone().applyMatrix4(W), oc = s.copy(bs.center).sub(o), t = oc.dot(d); if (oc.lengthSq() - t * t > bs.radius ** 2 || t < -bs.radius || t - bs.radius > 80) continue;
          let best = 1e9; for (let j = 0; j < n; j += 3) { const v = (x, u) => u.fromBufferAttribute(P, I ? I.getX(j + x) : j + x).applyMatrix4(W); v(0, a); v(1, b); v(2, c);
            e1.subVectors(b, a); e2.subVectors(c, a); h.crossVectors(d, e2); const det = e1.dot(h); if (Math.abs(det) < 1e-9) continue; const f = 1 / det; s.subVectors(o, a); const uu = f * s.dot(h); if (uu < 0 || uu > 1) continue; q.crossVectors(s, e1); const vv = f * d.dot(q); if (vv < 0 || uu + vv > 1) continue; const tt = f * e2.dot(q); if (tt > 0.05 && tt < best) best = tt; }
          if (best < 80) { let vs = m.visible; for (let x = m.parent; x; x = x.parent) vs = vs && x.visible; r.push({ t: +best.toFixed(2), mesh: m.name, shown: vs, mat: m.material.name, key: m.material.userData.tslKey, side: m.material.side }); } } }
      return r.sort((x, y) => x.t - y.t).slice(0, 4); };
    return { wall: ray(1820, 530), wallLeft: ray(1560, 500), cornice: ray(1830, 290), pilaster: ray(1720, 500), farCornice: ray(1200, 440) };
  });
  for (const [k, v] of Object.entries(hits)) { console.log(k); for (const h of v) console.log('   ', JSON.stringify(h)); }
  await page.screenshot({ path: `${out}/${tag}.png`, timeout: 60000 });
  if ('seams' in flags) {
    await page.waitForFunction(() => { let n = 0; window.regionViewer.scene.traverse((o) => { if (o.name === 'junction-zebra') n += o.count; }); return n > 0; });
    // neighbouring pieces of painted lines: how far apart their touching corners are, in the world (mm) and on this screen (px of a 1080p frame)
    say('seams ' + JSON.stringify(await page.evaluate(() => { const rv = window.regionViewer, cam = rv.camera, V = cam.position.constructor, M = cam.matrixWorld.constructor, res = {}, all = {}; cam.updateMatrixWorld();
      const px = (v) => { const n = v.clone().project(cam); return [n.x * 960, n.y * 540]; };
      rv.scene.traverse((o) => { if (o.name !== 'junction-zebra' && o.name !== 'junction-line') return; const P = (all[o.name] ??= []);
        for (let i = 0; i < o.count; i++) { const m = new M().fromArray(o.instanceMatrix.array, i * 16); m.premultiply(o.matrixWorld); const e = m.elements; if (Math.hypot(e[12] - 7010, e[14]) > 40) continue; P.push([[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, z]) => new V(x, 0, z).applyMatrix4(m))); }
      });
      for (const [name, P] of Object.entries(all)) { const mm = [], sp = []; for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (const a of P[i]) for (const b of P[j]) if (Math.hypot(a.x - b.x, a.z - b.z) < 0.02) { mm.push(Math.abs(a.y - b.y) * 1000); const u = px(a), w = px(b); sp.push(Math.hypot(u[0] - w[0], u[1] - w[1])); }
        mm.sort((a, b) => a - b); sp.sort((a, b) => a - b); const q = (l, f) => l.length ? +l[Math.min(l.length - 1, Math.floor(l.length * f))].toFixed(2) : null;
        res[name] = { pieces: P.length, corners: mm.length, mm: [q(mm, .5), q(mm, .95), q(mm, 1)], px: [q(sp, .5), q(sp, .95), q(sp, 1)] }; }
      return { ...res, scale: window.govState?.renderScale, buffer: [rv.renderer?.domElement?.width, document.querySelector('canvas')?.width] }; })));
  }
  if (flags.closeups) {
    const at = await page.evaluate((n) => { const rv = window.regionViewer, all = []; rv.scene.traverse((o) => { if (o.name !== 'junction-zebra') return; const a = o.instanceMatrix.array; for (let i = 0; i < o.count; i++) all.push([a[i * 16 + 12], a[i * 16 + 13], a[i * 16 + 14]]); });
      all.sort((p, q) => Math.hypot(p[0] - 7010, p[2]) - Math.hypot(q[0] - 7010, q[2])); const out = []; for (const p of all) if (out.length < n && out.every((q) => Math.hypot(p[0] - q[0], p[2] - q[2]) > 120)) out.push(p); return out; }, Number(flags.closeups));
    for (const [i, p] of at.entries()) { await page.evaluate(([x, y, z]) => window.regionViewer.cam(x + 5, y + 1.7, z + 7, x - 1, y, z - 1.5), p); await page.waitForTimeout(6000); await page.screenshot({ path: `${out}/${tag}-paint${i}.png`, timeout: 60000 }); say(`paint${i} ${p.map((v) => v.toFixed(1))}`); }
  }
} finally { await ctx?.close(); lock('release'); }
