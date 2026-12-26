// Era Clash 3D: the same still frames drawn by three.js and by the Plajah world renderer, in one session (docs/PLAYKIT_LIVING_SURFACES.md, step 1).
// node scripts/eraclash3d/plajahCompare.mjs <outDir> [hour=10] [sky=clear]   against the :4352 server (launch.json "eraclash-3d-playkit")
// The game's boat pictures are filtered at 1x by three, so Plajah is held to 1x here too (&pjaniso=1); in play it uses 8x and is sharper.
// Each view is shot four ways: three, Plajah, three again (how much the picture moves by itself), and with the taken pieces missing (which pixels are theirs).
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import sharp from 'sharp';
const [, , out, hour = '10', sky = 'clear'] = process.argv, LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', NAME = 'pj-era';
fs.mkdirSync(out, { recursive: true });
const base = new URL(process.env.ERA_URL ?? 'http://127.0.0.1:4352/');
base.search = `?opening=0&fps60&hour=${hour}&sky=${sky}&nosea&nofoewarm&quickwarm&dynres=0&res=900&pjworld&pjaniso=1&fps${process.env.FLAGS ?? ''}`;
execFileSync(process.execPath, [LOCK, 'acquire', NAME], { stdio: 'inherit' });
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-webgpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), t0 = Date.now(), said = [];
  page.on('pageerror', (e) => said.push('pageerror ' + e.message));
  page.on('console', (m) => { if (/plajah|pjworld|WebGPU|GPUValidation|WGSL/i.test(m.text()) && m.type() !== 'info') said.push(m.type() + ' ' + m.text().slice(0, 900)); });
  await page.goto(base.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => !!window.eraclash3d?.world, null, { timeout: 240000, polling: 500 });
  await page.evaluate(() => window.eraclash3d.begin());
  const took = await page.waitForFunction(() => { const p = window.eraclash3d.plajah; return p && p.stats.taken > 0 && p.stats.waiting === 0; }, null, { timeout: 90000, polling: 500 }).then(() => true, () => false);
  if (!took) { console.log('nothing taken', JSON.stringify(await page.evaluate(() => ({ s: window.eraclash3d.plajah?.stats, st: window.eraclash3d.state.mode })))); console.log(said.slice(0, 12).join('\n')); process.exitCode = 1; }
  else {
    await page.evaluate(() => { const E = window.eraclash3d; E.warp(10); E.pause(true); document.querySelectorAll('body *').forEach((e) => { if (!e.contains(E.renderer.domElement) && e !== E.renderer.domElement) e.style.visibility = 'hidden'; }); });
    console.log('ready', Date.now() - t0, 'ms', JSON.stringify(await page.evaluate(() => window.eraclash3d.plajah.stats)));
    // views: standing off the biggest clumps of what was taken, picked by the scene itself so they follow it when it changes
    const views = await page.evaluate(() => {
      const E = window.eraclash3d, V = E.THREE.Vector3, list = [];
      E.world.group.traverse((o) => { if (o.isMesh && o.layers.mask === (1 << 30)) { const b = new E.THREE.Box3().setFromObject(o), s = b.getSize(new V()).length(); if (s < 40) list.push(b.getCenter(new V())); } });
      const views = [], left = [...list]; let sun = new V(1, 0, 0); E.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) sun = o.position.clone().sub(o.target.position); });
      while (left.length && views.length < 4) {
        let best = left[0], n = 0; for (const c of left) { const k = left.filter((d) => d.distanceTo(c) < 9).length; if (k > n) { n = k; best = c; } }
        for (let i = left.length - 1; i >= 0; i--) if (left[i] !== best && left[i].distanceTo(best) < 25) left.splice(i, 1);
        left.splice(left.indexOf(best), 1); const a = [Math.atan2(sun.z, sun.x), Math.atan2(sun.z, sun.x) + 1.2, Math.atan2(sun.z, sun.x) - 2, 0][views.length];   // the first two from the sunny side
        views.push({ to: best.toArray(), from: [best.x + Math.cos(a) * 9, Math.max(best.y, E.world.heightAt(best.x + Math.cos(a) * 9, best.z + Math.sin(a) * 9)) + 3.2, best.z + Math.sin(a) * 9], n });
      }
      return views;
    });
    const raw = async (f) => (await sharp(f).removeAlpha().raw().toBuffer());
    for (const [i, v] of views.entries()) {
      await page.evaluate((v) => { const E = window.eraclash3d; E.hold(() => { E.camera.position.fromArray(v.from); E.camera.lookAt(...v.to); E.camera.updateMatrixWorld(); });
        // three gives fresh sky light only to the first object drawn with a material that has no nodes (NodeMaterialObserver.needsRefresh), the rest keep
        // what they were built with: refresh them all, or its own picture is wrong
        for (const st of E.renderer._nodes.nodeBuilderCache.values()) if (st.observer && !st.observer.hasNode) { st.observer.hasNode = true; (window.__forced ??= []).push(st.observer); } }, v);
      await page.waitForTimeout(1500);
      const shot = {};
      for (const how of ['three', 'plajah', 'again', 'without']) {
        await page.evaluate((h) => { const p = window.eraclash3d.plajah; p.show(h === 'plajah' || h === 'without'); if (h === 'without') p.host.object.visible = false; }, how);
        await page.waitForTimeout(how === 'three' && i === 0 ? 4000 : 1000);
        await page.screenshot({ path: `${out}/${i}-${how}.png` }); shot[how] = await raw(`${out}/${i}-${how}.png`);
      }
      await page.evaluate(() => window.eraclash3d.plajah.show(true));
      const A = shot.three, B = shot.plajah, C = shot.again, H = shot.without; let n = 0, moving = 0, ab = 0, ac = 0, big = 0, signed = [0, 0, 0]; const over = Buffer.alloc(A.length);
      for (let p = 0; p < A.length; p += 3) {   // flames, grass and smoke that moved between the shots prove nothing: left out
        const d = (X, Y) => (Math.abs(X[p] - Y[p]) + Math.abs(X[p + 1] - Y[p + 1]) + Math.abs(X[p + 2] - Y[p + 2])) / 3;
        const e = d(A, B); over[p] = over[p + 1] = over[p + 2] = Math.min(255, e * 6);
        if (d(A, H) < 8) continue; if (d(A, C) > 3) { moving++; continue; } n++; ab += e; ac += d(A, C); if (e > 12) big++; for (let k = 0; k < 3; k++) signed[k] += B[p + k] - A[p + k];
      }
      await sharp(over, { raw: { width: 1600, height: 900, channels: 3 } }).png().toFile(`${out}/${i}-diff.png`);
      const f = (x) => (x / Math.max(1, n)).toFixed(2);
      console.log(`view ${i} around ${v.n} pieces: ${(n / 14400).toFixed(1)}% of the picture is theirs (${(moving / 14400).toFixed(1)}% more moved, left out) · Plajah differs ${f(ab)}/255 (three from itself ${f(ac)}) · over 12: ${(100 * big / Math.max(1, n)).toFixed(1)}% · by channel ${signed.map(f)}`);
    }
    if (process.env.TIME) {   // blocks of 2.5 s, three and Plajah by turns, at the first view: the frame's own CPU and GPU times (?fps). Headless: compare the two, never quote the fps
      await page.evaluate((v) => { const E = window.eraclash3d; E.hold(() => { E.camera.position.fromArray(v.from); E.camera.lookAt(...v.to); E.camera.updateMatrixWorld(); }); }, views[0]);
      const got = await page.evaluate(async () => { const E = window.eraclash3d, p = E.plajah, r = E.renderer, rows = { three: [], plajah: [] }, wait = (ms) => new Promise((k) => setTimeout(k, ms));
        for (const o of window.__forced ?? []) o.hasNode = false;                     // the pictures' forced refresh would cost three time it does not spend in play
        let depth = 0, cpu = 0; const render = r.render, update = p.update; r.render = function (...a) { const t = performance.now(); depth++; try { return render.apply(this, a); } finally { if (!--depth) cpu += performance.now() - t; } };
        p.update = () => { const t = performance.now(); update(); cpu += performance.now() - t; };
        const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
        for (let b = 0; b < 12; b++) { const k = b % 2 ? 'plajah' : 'three'; p.show(k === 'plajah'); await wait(900); const c = [], g = [], d = [];
          for (let i = 0; i < 40; i++) { cpu = 0; await new Promise(requestAnimationFrame); await new Promise((n) => queueMicrotask(n)); await new Promise((n) => setTimeout(n, 0)); const t = performance.now(); await r.backend.device.queue.onSubmittedWorkDone(); c.push(cpu); g.push(performance.now() - t); d.push(r.info.render.drawCalls); }
          rows[k].push([med(c), med(g), med(d)]); }
        r.render = render; p.update = update; return rows; });
      for (const k of ['three', 'plajah']) console.log(k.padEnd(7), 'per block, render() ms | wait for the GPU ms | three draws:', got[k].map((x) => `${x[0].toFixed(1)}|${x[1].toFixed(1)}|${x[2]}`).join('  '));
    }
    console.log('end', JSON.stringify(await page.evaluate(() => window.eraclash3d.plajah.stats)));
    console.log([...new Set(said)].slice(0, 12).join('\n') || 'no warnings');
  }
} finally { await browser?.close(); execFileSync(process.execPath, [LOCK, 'release', NAME]); }
