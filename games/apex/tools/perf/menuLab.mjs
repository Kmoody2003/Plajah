// games/apex/tools/perf/menuLab.mjs
//
// The way in, as a player takes it: the main menu right after the splash (moving through the cards), a track's page, START, the race-day broadcast, the lights.
// For each part: how smooth it was (frame gaps), how long a key press took to show, and what held the game thread.
//   node games/apex/tools/perf/menuLab.mjs <tag> [--play=<dir of a trial build>] [--track=city] [--menu=30] [--brief=8] [--race=75] [--pics] [--noprofile] [--query=...]
// Serves public/ itself (a trial build in --play stands in for public/games/apex/play). Results and pictures go to --outDir (D:/plajah-tmp/menu).
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), tag = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'menu';
/** --at=<beat>:<x>,<y> (0..1 across and down the page): what the game draws there at that beat, nearest first */
const whatIsAt = ([fx, fy]) => {
  const R = regionViewer, cam = R.camera, V = cam.position.constructor, M = cam.matrixWorld.constructor, W = innerWidth, H = innerHeight; void W; void H;
  const o = new V().setFromMatrixPosition(cam.matrixWorld), d = new V(fx * 2 - 1, 1 - fy * 2, 0.5).unproject(cam).sub(o).normalize(), hits = [];
  const inv = new M(), lo = new V(), ld = new V(), a = new V(), b = new V(), c = new V(), e1 = new V(), e2 = new V(), p = new V(), t = new V(), q = new V(), im = new M(), wm = new M();
  const shown = (x) => { for (let n = x; n; n = n.parent) if (!n.visible) return false; return true; };
  R.scene.traverse((m) => {
    if (!m.isMesh || !shown(m)) return; const g = m.geometry, P = g?.getAttribute?.('position'); if (!P) return;
    const ix = g.index, n = ix ? ix.count : P.count, inst = m.isInstancedMesh ? m.count : 1; if (n / 3 * inst > 6e6) return;
    if (!g.boundingSphere) g.computeBoundingSphere(); const S = g.boundingSphere;
    for (let k = 0; k < inst; k++) {
      wm.copy(m.matrixWorld); if (m.isInstancedMesh) { m.getMatrixAt(k, im); wm.multiply(im); }
      if (Math.abs(wm.determinant()) < 1e-12) continue; inv.copy(wm).invert(); lo.copy(o).applyMatrix4(inv); ld.copy(o).add(d).applyMatrix4(inv).sub(lo);
      const len = ld.length(), u = t.copy(S.center).sub(lo).dot(ld) / len, off = t.lengthSq() - u * u; if (off > S.radius * S.radius) continue;
      let best = Infinity;
      for (let i = 0; i < n; i += 3) {
        const A = ix ? ix.getX(i) : i, B = ix ? ix.getX(i + 1) : i + 1, C = ix ? ix.getX(i + 2) : i + 2;
        a.fromBufferAttribute(P, A); e1.fromBufferAttribute(P, B).sub(a); e2.fromBufferAttribute(P, C).sub(a); p.crossVectors(ld, e2); const det = e1.dot(p); if (Math.abs(det) < 1e-14) continue;
        t.copy(lo).sub(a); const x = t.dot(p) / det; if (x < 0 || x > 1) continue; q.crossVectors(t, e1); const y = ld.dot(q) / det; if (y < 0 || x + y > 1) continue; const z = e2.dot(q) / det; if (z > 0 && z < best) best = z;
      }
      if (best < Infinity) { const mt = Array.isArray(m.material) ? m.material[0] : m.material, path = []; for (let q = m; q && q.type !== 'Scene'; q = q.parent) path.push(q.name || q.type); hits.push([best, `${best.toFixed(1)} m  ${path.join(' < ')}  [${mt.type} ${mt.name || ''} #${mt.color?.getHexString?.() ?? '-'}${mt.map ? ' map' : ''}${mt.transparent ? ' see-through ' + mt.opacity : ''}] tris ${n / 3} radius ${S.radius.toFixed(0)}`]); }
    }
  });
  return `at ${fx},${fy}\n` + hits.sort((x, y) => x[0] - y[0]).slice(0, 12).map((h) => '   ' + h[1]).join('\n');
};
let probed = '';
const out = flags.outDir ?? 'D:/plajah-tmp/menu', pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../public'), num = (k, d) => Number(flags[k] ?? d);
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-menu-' + tag], { stdio: 'ignore' });
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.mp4': 'video/mp4' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]); let f = path.join(pub, u); if (flags.play && u.startsWith('/games/apex/play/')) f = path.join(flags.play, u.slice('/games/apex/play/'.length));
  let st; try { st = fs.statSync(f); } catch { /* missing */ } if (!st?.isFile()) { r.writeHead(404); r.end(); return; }
  const h = { 'Content-Type': T[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=600' }, m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
  if (m) { const a = +m[1], b = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1; r.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(r); } else { r.writeHead(200, { ...h, 'Content-Length': st.size }); fs.createReadStream(f).pipe(r); }
});
const summary = (p, a, b, n) => {                                                      // what held the thread between a and b (seconds into the profile): with everything it called
  const by = new Map(p.nodes.map((x) => [x.id, x])), up = new Map(); for (const x of p.nodes) for (const k of x.children ?? []) up.set(k, x.id);
  const inc = {}; let t = 0; p.samples.forEach((id, i) => { const ms = p.timeDeltas[i] / 1000; t += ms; if (t < a * 1000 || t > b * 1000) return; const seen = new Set(); for (let k = id; k; k = up.get(k)) { const c = by.get(k).callFrame, nm = `${c.functionName || '(anon)'} ${c.url.split('/').pop().split('?')[0].replace(/-.{8}\.js/, '')}:${c.lineNumber}`; if (!seen.has(nm)) { seen.add(nm); inc[nm] = (inc[nm] ?? 0) + ms; } } });
  return Object.entries(inc).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `   ${Math.round(v)} ms ${k}`).join('\n');
};
/** the longest single stretches of work, each with what it was: the deepest calls that hold most of it */
const longest = (p, n) => {
  const by = new Map(p.nodes.map((x) => [x.id, x])), up = new Map(); for (const x of p.nodes) for (const k of x.children ?? []) up.set(k, x.id);
  const path1 = (id) => { const r = []; for (let k = id; k; k = up.get(k)) r.push(k); return r.reverse(); }, name = (id) => { const c = by.get(id).callFrame; return `${c.functionName || '(anon)'} ${c.url.split('/').pop().split('?')[0].replace(/-.{8}\.js/, '')}:${c.lineNumber}`; };
  const runs = []; let cur = null, t = 0;
  p.samples.forEach((id, i) => { const ms = p.timeDeltas[i] / 1000; t += ms; const q = path1(id), top = q[1]; if (by.get(id).callFrame.functionName === '(idle)' || !top || by.get(top).callFrame.functionName === '(program)') { if (cur && ms > 3) { runs.push(cur); cur = null; } return; } const gc = by.get(id).callFrame.functionName === '(garbage collector)'; if (!cur || (!gc && cur.top !== top)) { if (cur) runs.push(cur); cur = { at: t, ms: 0, top: gc ? null : top, inc: new Map() }; } cur.ms += ms; for (const k of new Set(q.slice(1).map(name))) cur.inc.set(k, (cur.inc.get(k) ?? 0) + ms); });
  if (cur) runs.push(cur);
  return runs.sort((a, b) => b.ms - a.ms).slice(0, n).map((r) => `   ! ${Math.round(r.ms)} ms at ${(r.at / 1000).toFixed(1)} s: ` + [...r.inc].filter(([, v]) => v > r.ms * 0.12).slice(0, 26).map(([k, v]) => `${k} ${Math.round(v)}`).join(' > ')).join('\n');
};
fs.mkdirSync(out, { recursive: true }); lock('acquire'); await new Promise((r) => server.listen(0, '127.0.0.1', r)); let ctx;
try {
  ctx = await chromium.launchPersistentContext(path.resolve('D:/plajah-tmp/perf/profile-tally'), { channel: 'chromium', viewport: { width: 1920, height: 1080 }, timeout: 60000,
    args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  // --gpu: what the page hands the graphics card, by kind and time (pipelines made the blocking way, textures, buffers): printed for the longest wait of the race part
  if ('gpu' in flags) await ctx.addInitScript(() => {
    const G = window.__gpu = [], put = (k, n, l) => G.push([performance.now(), k, n, String(l ?? '').slice(0, 60)]);
    const wrap = (C, m, f) => { const P = globalThis[C]?.prototype, o = P?.[m]; if (o) P[m] = function (...a) { try { f(a, this); } catch { /* */ } return o.apply(this, a); }; };
    wrap('GPUDevice', 'createRenderPipeline', (a) => put('pipeline (blocking)', 1, a[0].label)); wrap('GPUDevice', 'createRenderPipelineAsync', (a) => put('pipeline', 1, a[0].label)); wrap('GPUDevice', 'createComputePipeline', (a) => put('compute (blocking)', 1, a[0].label));
    wrap('GPUDevice', 'createShaderModule', (a) => put('shader text', a[0].code.length, a[0].label)); wrap('GPUDevice', 'createBuffer', (a) => put('buffer', a[0].size, a[0].label));
    wrap('GPUDevice', 'createTexture', (a) => { const s = a[0].size, w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, d = s.depthOrArrayLayers ?? s[2] ?? 1; put('texture', w * h * d, `${w}x${h}x${d} ${a[0].format} ${a[0].label ?? ''}`); });
    wrap('GPUQueue', 'writeBuffer', (a) => put('write', a[4] ?? a[2].byteLength, '')); wrap('GPUQueue', 'writeTexture', (a) => put('texture data', a[1].byteLength, '')); wrap('GPUQueue', 'copyExternalImageToTexture', (a) => put('picture', (a[2].width ?? a[2][0]) * (a[2].height ?? a[2][1]), ''));
  });
  const page = ctx.pages()[0] ?? await ctx.newPage(), errors = [], t0 = Date.now(), say = (s) => console.log(`+${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); page.setDefaultTimeout(240000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { const s = m.text(); if (/\[apex (intro|grid)\]|drive view|race objects|Industrial Plajah|harbor yards|failed|on air|manifest/i.test(s)) say("· " + s.slice(0, 420)); });
  await page.addInitScript(() => {
    const W = window.__m = { gaps: [], keys: [], marks: [], from: 0 }; let last = 0;
    const f = (t) => { requestAnimationFrame(f); if (last) W.gaps.push([t, t - last]); last = t; }; requestAnimationFrame(f);
    // a key's time to the screen: from when it was pressed to the first frame after its handlers ran
    addEventListener('keydown', (e) => { const at = e.timeStamp; requestAnimationFrame(() => setTimeout(() => W.keys.push([at, performance.now() - at]), 0)); }, true);
  });
  const c = await ctx.newCDPSession(page), prof = !('noprofile' in flags); if (prof) { await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 1500 }); }
  const res = {}; let k = 0;
  const pic = async (n) => { if ('pics' in flags) await page.screenshot({ path: path.join(out, `${tag}-${String(++k).padStart(2, '0')}-${n}.jpg`), type: 'jpeg', quality: 78 }).catch(() => {}); };
  /** --trace: what the browser itself did on the page's thread in each part (layout, paint, picture decoding, waiting for the graphics process), own time by kind */
  const traced = async (name, run) => {
    if (!('trace' in flags)) return run();
    const ev = [], b = await ctx.browser()?.newBrowserCDPSession?.() ?? c, take = (e) => ev.push(...e.value); b.on('Tracing.dataCollected', take);
    await b.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'toplevel', 'gpu', 'blink', 'cc', 'viz'] } }); await run();
    const end = new Promise((r) => b.once('Tracing.tracingComplete', r)); await b.send('Tracing.end'); await end; b.off('Tracing.dataCollected', take);
    const th = new Map(ev.filter((e) => e.name === 'thread_name').map((e) => [e.pid + ':' + e.tid, e.args.name])), per = {};
    const lanes = {}; for (const e of ev) if (e.ph === 'X' && e.dur) (lanes[e.pid + ':' + e.tid] ??= []).push(e);
    for (const [k, L] of Object.entries(lanes)) { L.sort((x, y) => x.ts - y.ts || y.dur - x.dur); const st = [], own = per[k] = {}; for (const e of L) { while (st.length && st.at(-1).ts + st.at(-1).dur <= e.ts) st.pop(); if (st.length) own[st.at(-1).name] = (own[st.at(-1).name] ?? 0) - e.dur; own[e.name] = (own[e.name] ?? 0) + e.dur; st.push(e); } }
    // the longest waits between two frames, and what every other thread was doing in them (a frame that waits for the graphics process shows as idle in a profile)
    const fr = ev.filter((e) => e.name === 'FireAnimationFrame').map((e) => e.ts).sort((x, y) => x - y), gaps = fr.slice(1).map((t, i) => [fr[i], t]).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0])).slice(0, 3);
    for (const [a, b] of gaps) { console.log(`   ! ${name}: ${Math.round((b - a) / 1000)} ms without a frame, ${((a - fr[0]) / 1e6).toFixed(1)} s in`); const seen = {};
      for (const [k, L] of Object.entries(lanes)) for (const e of L) { const d = Math.min(b, e.ts + e.dur) - Math.max(a, e.ts); if (d > 150_000) (seen[th.get(k) ?? k] ??= []).push([e.name + (e.args?.data?.type ? ' ' + e.args.data.type : ''), Math.round(d / 1000)]); }
      for (const [t, l] of Object.entries(seen)) console.log(`       ${t}: ` + l.sort((x, y) => y[1] - x[1]).slice(0, 7).map((x) => x.join(' ')).join(', ')); }
    for (const [k, own] of Object.entries(per).map(([k, o]) => [k, o, Object.values(o).reduce((x, y) => x + y, 0)]).sort((x, y) => y[2] - x[2]).slice(0, 5)) console.log(`   ~ ${name} · ${th.get(k) ?? k}: ` + Object.entries(own).sort((x, y) => y[1] - x[1]).slice(0, 9).map(([n, v]) => `${n} ${Math.round(v / 1000)}`).join(', '));
  };
  const part = async (name, run) => {
    const a = await page.evaluate(() => performance.now()); if (prof) await c.send('Profiler.start'); await traced(name, run); const P = prof ? (await c.send('Profiler.stop')).profile : null;
    const r = await page.evaluate((a) => { const g = __m.gaps.filter((x) => x[0] >= a).map((x) => x[1]), s = [...g].sort((x, y) => x - y), total = g.reduce((x, y) => x + y, 0), k = __m.keys.filter((x) => x[0] >= a).map((x) => x[1]).sort((x, y) => x - y);
      return { sec: +(total / 1000).toFixed(1), frames: g.length, fps: +(g.length / total * 1000).toFixed(1), p50: Math.round(s[s.length >> 1] ?? 0), p95: Math.round(s[Math.floor(s.length * .95)] ?? 0), worst: Math.round(s.at(-1) ?? 0), over100: g.filter((x) => x > 100).length, frozenMs: Math.round(g.filter((x) => x > 100).reduce((x, y) => x + y, 0)), keyMid: Math.round(k[k.length >> 1] ?? 0), keyWorst: Math.round(k.at(-1) ?? 0) }; }, a);
    res[name] = r; say(`${name}: ${r.sec} s at ${r.fps} fps (middle ${r.p50} ms, 95% ${r.p95} ms, worst ${r.worst} ms); ${r.over100} stalls over 100 ms, ${r.frozenMs} ms frozen; key to screen ${r.keyMid} ms, worst ${r.keyWorst} ms`);
    console.log('   longest freezes: ' + (await page.evaluate((a) => __m.gaps.filter((x) => x[0] >= a && x[1] > 180).sort((x, y) => y[1] - x[1]).slice(0, 8).map((x) => `${Math.round(x[1])} ms at ${((x[0] - a) / 1000).toFixed(1)} s`), a)).join(', '));
    if (P && 'save' in flags) fs.writeFileSync(path.join(out, `${tag}-${name.replace(/ /g, '-')}.cpuprofile`), JSON.stringify(P)); if (P) { console.log(summary(P, 0, 1e9, num('top', 20))); console.log(longest(P, num('stalls', 12))); }
  };
  await page.goto(`http://127.0.0.1:${server.address().port}/games/apex/play/region.html?telemetry=off${flags.query ? '&' + flags.query : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('bootSplash') === null || document.getElementById('bootSplash')?.classList.contains('boot-done'), undefined, { polling: 100 }); say('the menu is up'); await pic('menu');
  // --shaders: which object each shader is built for, and whether the picture waited for it
  if ('shaders' in flags) await page.evaluate(() => { const n = regionViewer.renderer._nodes, make = n._createNodeBuilder, W = window.__sh = []; n._createNodeBuilder = function (ro, m) { const o = ro.object, up = []; for (let q = o; q && q.type !== 'Scene'; q = q.parent) if (q.name) up.push(q.name); W.push([performance.now(), `${o.isInstancedMesh ? (o.userData.staticInstances || o.instanceMatrix.usage === 35044 ? 'chunk ' : 'moving ') : o.isBatchedMesh ? 'batch ' : ''}${up.slice(-2).join('<')}`, `${ro.material.name || ro.material.type}`, ro.context?.textures?.length ?? 0, ro.passId ?? '']); const e = W.at(-1), b = make.apply(this, arguments), build = b.build; b.build = function () { const t = performance.now(), r = build.apply(this, arguments); e[5] = performance.now() - t; e[6] = !!ro.camera?.isShadowCamera || ro.material.name === 'ShadowMaterial'; e[7] = `${regionViewer.renderer._currentRenderBundle ? 'bundle ' : ''}${o.type} ${ro.scene?.type ?? ''}${ro.scene?.name ?? ''}`; return r; }; const code = b.buildCode; b.buildCode = function () { const r = code.apply(this, arguments); const b_len = (b) => [(b.vertexShader ?? '').length, (b.fragmentShader ?? '').length], h = (x) => { let v = 0; for (let i = 0; i < x.length; i++) v = (Math.imul(v, 31) + x.charCodeAt(i)) | 0; return v; }; e[8] = h((this.vertexShader ?? '') + (this.fragmentShader ?? '')); e[9] = String(ro.getCacheKey?.() ?? ''); e[11] = String(n.shaderShare?.key(ro) ?? ''); { const M = ro.material, P = {}; const keys = Object.keys(M); for (let p = Object.getPrototypeOf(M); p; p = Object.getPrototypeOf(p)) for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) if (typeof d.get === 'function') keys.push(k); for (const k of keys) { if (/^(is[A-Z]|_)|^(visible|version|uuid|name|opacity|userData)$/.test(k)) continue; const v = M[k]; P[k] = v === null ? 'null' : typeof v === 'number' ? (v ? 1 : 0) : typeof v === 'object' ? (v.isTexture ? 'T' + [v.mapping, v.magFilter, v.minFilter, v.wrapS, v.wrapT, v.wrapR].join() : '{}') : String(v).slice(0, 80); } P.$prog = h(M.customProgramCacheKey()); P.$clip = ro.clippingContextCacheKey; P.$geo = ro.getGeometryCacheKey(); P.$ctx = ro.context.id; P.$ctxs = Object.entries(regionViewer.renderer._renderContexts._renderContexts).find((x) => x[1] === ro.context)?.[0] ?? '?'; P.$recv = o.receiveShadow; P.$inst = !!o.isInstancedMesh || o.count > 1 || Array.isArray(o.morphTargetInfluences) || !!o.skeleton || !!o.isBatchedMesh; P.$dyn = ro.getDynamicCacheKey(); P.$cls = M.isNodeMaterial ? 'node' : M.type; e[12] = P; e[13] = b_len(this); } e[10] = `${ro.context?.id}/${ro.lightsNode?.getCacheKey?.() ?? ''}/${ro.getMaterialCacheKey?.() ?? ''}/${ro.getGeometryCacheKey?.() ?? ''}/${ro.getDynamicCacheKey?.() ?? ''}`; return r; }; return b; }; });
  await part('menu', async () => { const end = Date.now() + num('menu', 30) * 1000, seq = ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft']; for (let i = 0; Date.now() < end; i++) { await page.keyboard.press(seq[i % seq.length]); await page.waitForTimeout(600); if (i % 12 === 6) await pic('menu'); } });
  await part('track page', async () => { await page.evaluate((t) => window.apexOpenBrief(t), flags.track ?? 'city'); for (let i = 0; i < num('brief', 8) * 2; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(500); if (i % 6 === 3) await pic('brief'); } });
  await part('race intro', async () => {
    await page.evaluate(() => { document.activeElement?.blur?.(); document.getElementById('briefGo').click(); }); const end = Date.now() + num('race', 75) * 1000; let was = '', film = Date.now();
    while (Date.now() < end) {
      const s = await page.evaluate(() => { const i = window.apexIntro?.(), n = document.getElementById('raceCount'), t = document.querySelector('[data-testid=race-titles]'); const v = t ? 'titles' : i ? `${i.phase}/${i.beat ?? ''}` : n && n.style.display !== 'none' ? 'count ' + n.textContent : 'driving'; if (__m.marks.at(-1)?.[1] !== v) __m.marks.push([performance.now(), v]); return v; });
      if (s !== was) { say('  ' + s); was = s; await pic(s.replace(/\W+/g, '-')); if (flags.at?.startsWith(s + ':')) { await page.waitForTimeout(2500); await pic('probe'); for (const at of flags.at.slice(s.length + 1).split(';')) probed += await page.evaluate(whatIsAt, at.split(',').map(Number)) + '\n'; } } else if ('film' in flags && Date.now() - film > num('film', 2) * 1000) { film = Date.now(); await pic(s.replace(/\W+/g, '-')); }
      if (s === 'driving' && 'untilgo' in flags && Date.now() > end - num('race', 75) * 1000 + 15000) break; await page.waitForTimeout(150);
    }
  });
  // the show beat by beat: a stall behind the titles is not seen, one on air is
  if (probed) console.log(probed);
  if ('save' in flags) fs.writeFileSync(path.join(out, tag + '-marks.json'), JSON.stringify(await page.evaluate(() => __m.marks)));
  console.log(await page.evaluate(() => __m.marks.map(([a, v], i) => { const b = __m.marks[i + 1]?.[0] ?? performance.now(), g = __m.gaps.filter((x) => x[0] >= a && x[0] < b).map((x) => x[1]).sort((x, y) => x - y), t = g.reduce((x, y) => x + y, 0); return `   ${v}: ${((b - a) / 1000).toFixed(1)} s, ${(g.length / Math.max(1, t) * 1000).toFixed(0)} fps, middle ${Math.round(g[g.length >> 1] ?? 0)} ms, worst ${Math.round(g.at(-1) ?? 0)} ms, ${g.filter((x) => x > 100).length} stalls`; }).join('\n')));
  if ('gpu' in flags) console.log(await page.evaluate(() => { const t0 = __m.marks[0]?.[0] ?? 0, beatOf = (t) => __m.marks.filter((m) => m[0] < t).at(-1)?.[1] ?? '', all = __m.gaps.filter((g) => g[0] > t0).sort((a, b) => b[1] - a[1]), late = all.filter((g) => /cloud|flyin|count|driving/.test(beatOf(g[0] - g[1] / 2))), big = [...new Set([...late.slice(0, 5), ...all.slice(0, 2)])], out = [];
    for (const [t, ms] of big) { const by = {}, a = t - ms - 700; for (const [w, k, n, l] of __gpu) if (w > a && w < t) { const b = by[k] ??= { calls: 0, total: 0, top: [] }; b.calls++; b.total += n; b.top.push([n, l]); } const line = __gpu.filter((x) => x[0] > a && x[0] < t && !/write/.test(x[1])).map((x) => Math.round(x[0] - a)); const bins = []; for (const x of line) bins[x / 250 | 0] = (bins[x / 250 | 0] ?? 0) + 1;
      out.push(`   # ${Math.round(ms)} ms wait, ${((t - t0) / 1000).toFixed(1)} s after START, beat ${__m.marks.filter((m) => m[0] < t).at(-1)?.[1]}: ` + Object.entries(by).map(([k, b]) => `${k} ${b.calls}x ${b.total > 1e5 ? (b.total / 1e6).toFixed(1) + 'M' : b.total} (${b.top.sort((x, y) => y[0] - x[0]).slice(0, 4).map((x) => (x[1] || '') + ' ' + x[0]).join('; ')})`).join(' | ') + ` · per quarter second: ${Array.from(bins, (x) => x ?? 0).join(' ')}`); }
    return out.join('\n'); }));
  if ('shaders' in flags) { const W = await page.evaluate(() => __sh), by = {}; for (const [t, o, m, k] of W) { const n = `${o} · ${m} · ${k}`; by[n] = (by[n] ?? 0) + 1; } fs.writeFileSync(path.join(out, tag + '-shaders.json'), JSON.stringify(W)); { const q = {}; let ms = 0, n = 0; for (const w of W) if (w[5]) { n++; ms += w[5]; const k = `${w[1]} · ${w[2]} · ${w[7]}`; (q[k] ??= [0, 0]); q[k][0]++; q[k][1] += w[5]; } console.log(`shaders built in one go, inside a frame: ${n}, ${Math.round(ms)} ms\n` + Object.entries(q).sort((x, y) => y[1][1] - x[1][1]).slice(0, 34).map(([k, [c, t]]) => `   ${Math.round(t)} ms ${c}x ${k}`).join('\n')); }
    console.log(`shaders built ${W.length}\n` + Object.entries(by).sort((x, y) => y[1] - x[1]).slice(0, 40).map(([n, c]) => `   ${c} ${n}`).join('\n')); }
  say('errors ' + JSON.stringify([...new Set(errors)].slice(0, 6))); delete res.seen; fs.writeFileSync(path.join(out, tag + '.json'), JSON.stringify(res, null, 1));
} finally { await ctx?.close().catch(() => {}); server.close(); server.closeAllConnections?.(); lock('release'); }
