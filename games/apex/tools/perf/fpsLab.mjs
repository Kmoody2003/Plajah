// games/apex/tools/perf/fpsLab.mjs
//
// What a race frame costs and which switch buys it back: drives the car round the circuit, holds the quality level, and turns switches on and off in
// short alternating blocks of the same drive. Per block: frame time, the game thread's share, and how long the card needs to finish the frame.
//   node games/apex/tools/perf/fpsLab.mjs <tag> [query] [--pairs=shadow,probe] [--secs=2.5] [--profile] [--raw: do not wait for the build queue]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s)));
const [tag = 'fps', query = 'tier=high&pjcity=1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const url = flags.url ?? 'http://127.0.0.1:4333', outDir = flags.outDir ?? 'D:/plajah-tmp/perf/fps', secs = Number(flags.secs ?? 22), PAIRS = (flags.pairs ?? 'shadow,probe').split(',');
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-fps-' + tag], { stdio: 'inherit' });
fs.mkdirSync(outDir, { recursive: true });
lock('acquire');
let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--disable-dawn-features=timestamp_quantization', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  ctx.setDefaultTimeout(600000);
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  const t0 = Date.now(), say = (s) => console.log(`+${Math.round((Date.now() - t0) / 1000)}s ${s}`);
  await page.goto(`${url}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.regionViewer?.frameStats && window.coursePaths?.().ironport_grand_circuit?.length && !document.getElementById('bootStage')?.offsetParent), undefined, { timeout: 600000, polling: 500 });
  if (!('raw' in flags)) await page.waitForFunction(() => performance.getEntriesByName('apex-step:end').length > 0, undefined, { timeout: 480000, polling: 2000 }).catch(() => say('build queue not finished'));
  // --near: only wait until the Plajah city near the start stops growing
  if ('near' in flags) await page.waitForFunction(() => { const n = window.pjCity?.stats.triangles ?? 0, w = window.__near ??= { n: -1, t: 0 }; if (n !== w.n) { w.n = n; w.t = performance.now(); } return n > 1e6 && performance.now() - w.t > 8000; }, undefined, { timeout: 200000, polling: 1000 }).catch(() => say('city still growing'));
  say('built'); await page.bringToFront();
  await page.evaluate((T) => { if (T) window.setTod(T); window.regionViewer.startDrive('ironport_grand_circuit'); }, flags.tod ?? '');
  await page.waitForTimeout(2000);
  await page.evaluate(() => { window.postMessage({ type: 'plajah.tutorial.skip' }, '*'); window.plajahPlaythrough?.skip?.(); });
  await page.waitForFunction(() => window.regionViewer.drive()?.car?.userData?.kit || window.regionViewer.drive()?.car, undefined, { timeout: 120000 });
  await page.evaluate(() => {
    const R = window.regionViewer, P = window.coursePaths().ironport_grand_circuit, n = P.length, K = R.keys, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), st = { i: -1 };
    window.__crash = false;
    window.__ap = setInterval(() => {
      const d = R.drive(); if (!d || window.replay.active) return;
      const ps = d.ps, p = ps.pos;
      if (window.__crash) { K.delete('KeyA'); K.add('KeyD'); K.add('KeyW'); return; }
      let bd = 1e18, a = st.i < 0 ? 0 : -10, b = st.i < 0 ? n : 80, best = 0; for (let k = a; k < b; k++) { const j = (((st.i < 0 ? 0 : st.i) + k) % n + n) % n, q = (P[j].x - p.x) ** 2 + (P[j].z - p.z) ** 2; if (q < bd) { bd = q; best = j; } } st.i = best;
      const v = Math.abs(ps.forwardSpeed), l = (st.i + 3 + Math.round(v * 0.2)) % n, e = wrap(Math.atan2(P[l].x - p.x, P[l].z - p.z) - ps.yaw);
      for (const k of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) K.delete(k);
      if (e > 0.03) K.add('KeyA'); else if (e < -0.03) K.add('KeyD');
      if (v < (Math.abs(e) > 0.3 ? 14 : 34)) K.add('KeyW');
    }, 16);
  });
  await page.waitForFunction(() => (window.regionViewer.drive()?.ps?.speedMps ?? 0) > 12, undefined, { timeout: 180000 }); await page.waitForTimeout(3000);
  await page.evaluate(() => {
    const R = window.regionViewer, q = R.renderer.backend.device.queue, md = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
    window.__sw = { base: () => {}, lists: (on) => { window.pjLean.lists = on; }, depth: (on) => { window.pjLean.depth = on; }, city: (on) => { window.pjCityShow(on); }, night: (on) => { const l = R.scene.getObjectByName('night-radiance'); if (l) l.enabled = on; }, settled: (on) => { if (window.settledDraws) window.settledDraws.enabled = on; }, shadow: (on) => R.shadowEvery(on ? 1 : 3), probe: (on) => R.liveProbe(on), builds: (on) => R.asyncBuilds(on), freeze: (on) => R.freezeStatic(on), arena: (on) => R.arena(on), bundles: (on) => R.bundles(on),
      trees: (on) => R.scene.traverse((o) => { if (/tree|forest|veget|grass/i.test(o.name) && !o.isMesh) o.layers.mask = o.layers.mask, o.visible = on; }), post: (on) => { window.__webgpuPostDisabled = !on; } };
    const R0 = R; window.__block = (secs) => new Promise((res) => { const fr = [], gpu = [], js = [], dr = [], I = R.renderer.info.render, S = window.__seg; let last = 0; const end = performance.now() + secs * 1000;
      const f = (now) => { if (last) { fr.push(now - last); dr.push(I.drawCalls); const k = S.sim.length - 1; js.push(S.sim[k] + S.mid[k] + S.city[k] + S.render[k]); } last = now; const a = performance.now(); q.onSubmittedWorkDone().then(() => gpu.push(performance.now() - a)); if (a < end) requestAnimationFrame(f); else res({ fr, gpu, js, dr }); }; requestAnimationFrame(f); });
    window.__pair = async (name, secs, rounds) => { const out = { on: { fr: [], gpu: [], js: [], dr: [] }, off: { fr: [], gpu: [], js: [], dr: [] } };
      for (let r = 0; r < rounds; r++) for (const on of r % 2 ? [true, false] : [false, true]) { window.__sw[name](on); await window.__block(0.6); const b = await window.__block(secs); for (const k in b) out[on ? 'on' : 'off'][k].push(...b[k]); }
      window.__sw[name](true); const s = (o) => { const t = [...o.fr].sort((a, b) => a - b); return `frame ${md(o.fr).toFixed(1)} (95%: ${t[Math.floor(t.length * .95)].toFixed(0)}) thread ${md(o.js).toFixed(1)} draws ${md(o.dr)} card done after ${md(o.gpu).toFixed(1)}`; }; return `on: ${s(out.on)}   off: ${s(out.off)}`; };
  });
  const smi = () => { try { return execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu,clocks.gr,power.draw,memory.used,clocks_throttle_reasons.active', '--format=csv,noheader'], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  say('tier ' + await page.evaluate(() => { window.govOff = true; const s = window.regionViewer.frameStats(); return JSON.stringify([window.perfTier, s.scale, s.calls, s.triangles, innerWidth, devicePixelRatio, navigator.userAgent.match(/Chrome.[0-9]+/)?.[0]]); }) + ' card ' + smi());
  // --curbs, with --still: the curbs' distance limit on and off, from the street and from above: same picture? how long on the card? (curbCheck.js)
  if ('curbs' in flags) await page.evaluate(fs.readFileSync(new URL('./curbCheck.js', import.meta.url), 'utf8'));
  // --hidden, with --still: how much of the city is hidden, and what the frame costs without it (hiddenCity.js)
  if ('hidden' in flags) { const src = fs.readFileSync('playkit/world/pjworld/shaders.ts', 'utf8'), part = (n) => src.split(`const ${n} = /* wgsl */\``)[1].split('`;')[0];
    await page.evaluate((c) => { window.__pjVertex = c; }, part('STRUCTS') + part('VERTEX').replace(/@vertex fn vs\([^)]*\)[^)]*\)[^)]*\)/, 'fn vs(vi: u32, ii: u32)') + `
      override BASE: u32 = 0u; struct I { @invariant @builtin(position) clip: vec4f, @location(0) @interpolate(flat) i: u32 };
      @vertex fn idv(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> I { return I(vs(vi, ii).clip, ii); }
      @fragment fn idf(in: I) -> @location(0) u32 { return BASE + in.i; }`);
    await page.evaluate(fs.readFileSync(new URL('./hiddenCity.js', import.meta.url), 'utf8')); }
  // --still=<stops>: hold a frame of the drive and draw its scene again and again with window.pjLean off, depth only, and with lamp lists: same pixels? how long on the card?
  if (flags.still) { await page.evaluate((T) => { if (T) window.setTod(T); }, flags.tod ?? ''); await page.waitForTimeout(6000); await page.evaluate(() => {
    const R = window.regionViewer, r = R.renderer, was = r.render, raf = window.requestAnimationFrame.bind(window), kept = []; let hold = false, shot = null;
    window.requestAnimationFrame = (f) => (hold ? (kept.push(f), 0) : raf(f));
    r.render = function (scene, camera) { const rt = this.getRenderTarget(); if (scene === R.scene && !hold && !scene.overrideMaterial && camera.isPerspectiveCamera && (!shot || !rt || rt.width >= innerWidth / 3)) shot = { camera, rt, mrt: this.getMRT() }; return was.apply(this, arguments); };
    window.__still = async (picture) => {
      shot = null; for (let i = 0; !shot && i < 600; i++) await new Promise((z) => setTimeout(z, 100)); if (!shot) throw new Error('no frame drawn in a minute');
      hold = true; await new Promise((z) => setTimeout(z, 400)); const { camera, rt, mrt } = shot, q = r.backend.device.queue, out = { size: [rt?.width, rt?.height, rt?.textures?.length, rt?.samples], kmh: Math.round(R.drive().ps.speedMps * 3.6), lamps: R.scene.getObjectByName('night-radiance')?.enabled };
      if (window.__curbCheck) { try { out.curbs = await window.__curbCheck({ r, R, q, camera, rt, draw: () => { const t = r.getRenderTarget(), m = r.getMRT(); r.setRenderTarget(rt); r.setMRT(mrt); was.call(r, R.scene, camera); r.setRenderTarget(t); r.setMRT(m); } }); } finally { hold = false; for (const f of kept.splice(0)) raf(f); } return out; }
      const F = window.pjLean, modes = { off: [false, false], depth: [true, false], lists: [false, true], nolamps: [false, false] }, hosts = F.members.map((m) => m.host), lit = hosts.map((h) => h.nightLight), set = (m) => { window.__cityMode = m; [F.depth, F.lists] = modes[m] ?? modes.off; hosts.forEach((h, i) => { h.nightLight = m === 'nolamps' ? undefined : lit[i]; }); }, draw = () => { const t = r.getRenderTarget(), m = r.getMRT(); r.setRenderTarget(rt); r.setMRT(mrt); was.call(r, R.scene, camera); r.setRenderTarget(t); r.setMRT(m); };
      const px = async (m) => { set(m); for (let i = 0; i < 2; i++) { draw(); await q.onSubmittedWorkDone(); } const all = []; for (let i = 0; i < rt.textures.length; i++) all.push(await r.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height, i)); return all; };
      const diff = (a, b) => a.map((x, i) => { let n = 0, big = 0; for (let k = 0; k < x.length; k++) if (x[k] !== b[i][k]) { n++; big = Math.max(big, Math.abs(x[k] - b[i][k])); } return n ? `${n} of ${x.length} differ, by up to ${big}` : 'same'; });
      const P = camera.projectionMatrix, plain = P.clone(), inv = camera.projectionMatrixInverse.clone();
      const H = window.__hiddenCity ? await window.__hiddenCity({ r, dev: r.backend.device, q, F, camera, rt, draw: () => { set('off'); draw(); } }) : null;
      if (H) { out.hidden = H.info; const a = await px('off'); out.same = { 'off again': diff(a, await px('off')) }; for (const m of H.modes) out.same[m] = diff(a, await px(m)); }
      else for (const jitter of [0, 1]) { if (jitter) { P.elements[8] += 0.6 / rt.width; P.elements[9] -= 0.8 / rt.height; camera.projectionMatrixInverse.copy(P).invert(); }
        const v0 = F.stats.lists, a = await px('off'), b = await px('off'), c = await px('depth'), d = await px('lists'); out[jitter ? 'jittered' : 'plain'] = { 'off again': diff(a, b), depth: diff(a, c), lists: diff(a, d), listsMade: F.stats.lists - v0 }; if (F.stats.lists === v0) out.WARNING = 'no lamp lists were made: this says nothing about them'; }
      P.copy(plain); camera.projectionMatrixInverse.copy(inv);
      // the card's own clock for every pass of a frame: ours carry a label, the rest are three's; the pass with four pictures is the scene itself
      const dev = r.backend.device, city = [...(F.members ?? [])].map((m) => m.host.object), runs = {}; out.night = R.night?.(); out.lamps = (({ count, on }) => [count.value, +on.value.toFixed(2)])(R.scene.getObjectByName('night-radiance').nodes);
      if (dev.features.has('timestamp-query')) {
        const N = 256, qs = dev.createQuerySet({ type: 'timestamp', count: N }), buf = dev.createBuffer({ size: N * 8, usage: 0x200 | 4 }), back = dev.createBuffer({ size: N * 8, usage: 1 | 8 }), make = dev.createCommandEncoder.bind(dev); let names = [];
        const timed = (m) => { names = []; dev.createCommandEncoder = (d) => { const e = make(d), rp = e.beginRenderPass.bind(e), cp = e.beginComputePass.bind(e), ts = (n) => { const i = names.push(n) - 1; return { querySet: qs, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 }; };
            e.beginRenderPass = (x) => rp({ ...x, timestampWrites: ts(d?.label === 'pjworld-lamps' ? 'lists' : [...(x.colorAttachments ?? [])].length === rt.textures.length ? 'scene' : 'other') }); e.beginComputePass = (x) => { const real = cp({ ...x, timestampWrites: ts(d?.label === 'pjworld-lamps' ? 'lists' : d?.label === 'pjworld-cull' ? 'cull' : 'other') }); if (m !== 'grouped' || d?.label !== 'pjworld-cull') return real;
              // grouped: the same culling, but every arena's first step, then every second, then every third, so the card need not wait between arenas
              const jobs = []; let g, p, n = 0; return { setBindGroup: (i, b) => { g = b; n = 0; }, setPipeline: (v) => { p = v; }, dispatchWorkgroups: (c) => { jobs.push([n++, g, p, c]); }, end: () => { for (const [, b, v, c] of jobs.sort((q, w) => q[0] - w[0])) { real.setBindGroup(0, b); real.setPipeline(v); real.dispatchWorkgroups(c); } real.end(); } }; }; return e; };
          set(m === 'none' ? 'off' : m); const on = city.map((o) => o.visible); if (m === 'none') city.forEach((o) => { o.visible = false; }); try { draw(); } finally { city.forEach((o, i) => { o.visible = on[i]; }); delete dev.createCommandEncoder; } };
        const order = H ? ['none', 'off', ...H.modes] : ['none', 'off', 'lists', 'nolamps', 'depth'], L = order.length; for (let k = 0; k < 45; k++) for (let j = 0; j < L; j++) { const m = order[(k % 2 ? L - 1 - j : j + k) % L]; timed(m); const e = make(); e.resolveQuerySet(qs, 0, names.length * 2, buf, 0); e.copyBufferToBuffer(buf, 0, back, 0, N * 8); q.submit([e.finish()]); await back.mapAsync(1); const t = new BigUint64Array(back.getMappedRange().slice(0)); back.unmap();
          const sum = { scene: 0, lists: 0, cull: 0, other: 0 }; names.forEach((n, i) => { sum[n] += Number(t[i * 2 + 1] - t[i * 2]) / 1e6; }); if (k > 2) (runs[m] ??= []).push(sum); }
        const at = (x, f) => +x.sort((p, q) => p - q)[Math.floor(x.length * f)].toFixed(2);
        out.cardMs = Object.fromEntries(Object.entries(runs).map(([m, x]) => [m, { scenePlusLists: at(x.map((y) => y.scene + y.lists), 0.5), quarter: at(x.map((y) => y.scene + y.lists), 0.25), lists: at(x.map((y) => y.lists), 0.5), cull: at(x.map((y) => y.cull), 0.5), other: at(x.map((y) => y.other), 0.5) }])); out.savedPerRound = Object.fromEntries(order.filter((m) => m !== 'off').map((m) => [m, [0.25, 0.5, 0.75].map((f) => at(runs.off.map((y, i) => y.scene + y.cull + y.other - runs[m][i].scene - runs[m][i].lists - runs[m][i].cull - runs[m][i].other), f))])); qs.destroy(); buf.destroy(); back.destroy();
      } else out.cardMs = 'no timestamps';
      out.city = window.pjCity?.stats.triangles;
      H?.done(); set(H ? 'off' : 'lists'); hold = false; for (const f of kept.splice(0)) raf(f); return out; }; });
    for (let i = 0; i < Number(flags.still); i++) { await page.waitForTimeout(i ? 9000 : 1500); const st = await page.evaluate(() => window.__still()); for (const [n, u] of Object.entries(st.curbs?.pictures ?? {})) fs.writeFileSync(path.join(outDir, `${tag}-curbs${i}-${n}.png`), Buffer.from(u.split(',')[1], 'base64')); if (st.curbs) delete st.curbs.pictures; say(`still ${i} ` + JSON.stringify(st)); await page.waitForTimeout(700); await page.screenshot({ path: path.join(outDir, `${tag}-still${i}.png`) }); } }
  // --route=drive,hill,rail,board,train, with --still=0: the curbs' distance limit at many stops on the move (curbRoute.js). --keep: then wait for more legs, written
  // to <outDir>/<tag>.next, with the tool read afresh; "quit" (or ten idle minutes) ends it
  if (flags.route) { const next = path.join(outDir, tag + '.next'), count = {}; fs.rmSync(next, { force: true });
    const stop = async (name) => { const t = Date.now(); let c; for (let k = 0; k < 4; k++) { c = (await page.evaluate(() => window.__still())).curbs; if (Math.max(...c.unsettled) < 20000) break; await page.waitForTimeout(3000); }
      const bad = Boolean(c.pictures.limit), n = count[name] = (count[name] ?? 0) + 1; if (bad || n % 6 === 1) for (const [k, u] of Object.entries(c.pictures)) fs.writeFileSync(path.join(outDir, `${tag}-${name}${n}-${k}.png`), Buffer.from(u.split(',')[1], 'base64')); delete c.pictures; say(`${bad ? 'DIFFERENT ' : ''}${name} ${n} ` + JSON.stringify(c) + ` ${((Date.now() - t) / 1000).toFixed(1)} s`); };
    const found = {}; for (let legs = flags.route; legs !== 'quit';) { await page.evaluate(fs.readFileSync(new URL('./curbRoute.js', import.meta.url), 'utf8'));
      for (const [leg, stops = 24] of legs.split(',').map((l) => l.split(':'))) try {
        if (leg === 'drive') for (let i = 0; i < +stops; i++) { await page.waitForTimeout(1200); await stop('drive'); }
        if (leg === 'hill' || leg === 'rail') { const spots = found[leg] ??= await page.evaluate((r) => window.__curbSpots(14, r), leg === 'rail'); { say(`${leg}: ${spots.open} of ${spots.tried} spots see curbs the limit leaves out`); } for (const s of spots.spots.slice(0, +stops)) { await page.evaluate((s) => window.regionViewer.cam(s.x, s.y, s.z, ...s.at), s); await page.waitForTimeout(3000); say(`at ${s.name}`); await stop(leg); } await page.evaluate(() => window.regionViewer.cam()); }
        if (leg === 'board') say('trains ' + JSON.stringify(await page.evaluate(() => window.__curbTrain())));
        if (leg === 'train') for (let i = 0; i < +stops; i++) { await page.waitForTimeout(1500); if (i && i % 6 === 0) { await page.evaluate(() => window.__ride.ride().flip()); await page.waitForTimeout(1000); } say('from curbs ' + await page.evaluate(() => window.__trainFar())); await stop('train'); }
      } catch (e) { say(`${leg} FAILED ${e.message.slice(0, 600)}`); }
      say('legs done ' + legs); legs = 'quit'; if ('keep' in flags) for (let i = 0; i < 600; i++) { if (fs.existsSync(next)) { legs = fs.readFileSync(next, 'utf8').trim(); fs.rmSync(next); break; } await page.waitForTimeout(1000); } } }
  for (const n of PAIRS.filter(Boolean)) { const p = page.evaluate(([n, s, r]) => window.__pair(n, s, r), [n, Number(flags.secs ?? 2.5), Number(flags.rounds ?? 3)]); await page.waitForTimeout(6000); const c = smi(); say(n.padEnd(8) + ' ' + await p + '   card ' + c); }
  // --verify=<secs>: what the settled shortcut would skip runs in full, and whatever had changed after all is listed; then the share it skips
  if (flags.verify) say('settled ' + await page.evaluate(async (secs) => { const S = window.settledDraws; if (!S) return 'not installed'; const wait = (t) => new Promise((r) => setTimeout(r, t * 1000)), zero = () => { for (const k in S.counts) S.counts[k] = 0; };
    S.verify = true; S.wrong.clear(); zero(); await wait(secs); const seen = { ...S.counts }, wrong = [...S.wrong].sort((a, b) => b[1] - a[1]).slice(0, 20); S.verify = false; await wait(1); zero(); S.changes.why = new Map(); await wait(4); const why = [...S.changes.why].sort((a, b) => b[1] - a[1]).slice(0, 25); S.changes.why = null;
    const B = window.regionViewer.renderer.backend, dr = B.draw, keys = new Map(), mats = new Set(), states = new Set(), groups = {}; let n = 0, rest = 0, nodes = 0, bindN = 0;
    B.draw = function (ro, i) { n++; mats.add(ro.material); states.add(ro._nodeBuilderState); const r = ro.__pkSettled; if (r) { keys.set(r.key, (keys.get(r.key) ?? 0) + 1); nodes += r.key.nodes.length; } for (const g of ro._bindings) for (const b of g.bindings) { bindN++; rest += b._pkRest?.length ?? 0; } let o = ro.object; while (o.parent && o.parent !== window.regionViewer.scene) o = o.parent; const s = o.name || o.type; groups[s] = (groups[s] ?? 0) + 1; return dr.call(this, ro, i); };
    let f = 0; await new Promise((r) => { const g = () => (++f < 20 ? requestAnimationFrame(g) : r()); requestAnimationFrame(g); }); B.draw = dr;
    const shape = { perFrame: n / f, keys: keys.size, keysOfOne: [...keys.values()].filter((v) => v <= f).length, materials: mats.size, states: states.size, restPerDraw: rest / n, nodesPerDraw: nodes / n, bindingsPerDraw: bindN / n, groups: Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => [k, Math.round(v / f)]) };
    return JSON.stringify({ checked: seen, wrong, live: { ...S.counts }, why, shape, unsafe: [...S.unsafe] }); }, Number(flags.verify)));
  if ('profile' in flags) { const c = await ctx.newCDPSession(page); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 }); await c.send('Profiler.start'); await page.waitForTimeout(10000); const { profile } = await c.send('Profiler.stop'); fs.writeFileSync(path.join(outDir, tag + '.cpuprofile'), JSON.stringify(profile)); }
  await page.screenshot({ path: path.join(outDir, tag + '.png') });
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6)));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
