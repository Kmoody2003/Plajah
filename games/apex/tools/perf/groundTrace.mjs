// games/apex/tools/perf/groundTrace.mjs: what should be under the picture at a place, and why is it not drawn?  Goes there, then every few seconds lists the meshes below a
// few points ahead of the car: drawn; asked for but skipped (its shader or picture is not ready); or never asked for (hidden, culled, not built).
//   node games/apex/tools/perf/groundTrace.mjs <tag> [query] [--port=4393] [--path=] [--at=6316.3,934.5,6245.6,841.1] [--after=whole|town] [--secs=60]
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import { chromium } from 'playwright';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [tag, query = 'tier=high'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => execFileSync(process.execPath, [LOCK, c, 'apex-ground-' + tag], { stdio: 'ignore' }), out = 'D:/plajah-tmp/perf/ground/' + tag; fs.mkdirSync(out, { recursive: true });
const [ax, az, bx, bz] = (flags.at ?? '6316.3,934.5,6245.6,841.1').split(',').map(Number); lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1600, height: 900 }, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--use-webgpu-power-preference=default-high-performance'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(), t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(0) + 's'; page.setDefaultTimeout(240000); page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => { if (/deferred|pipeline failed|WebGPU|GPUValid|district ground|error/i.test(m.text()) || m.type() === 'error') console.log(at(), m.type(), m.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${flags.port ?? 4393}${flags.path ?? ''}/region.html?intro=off&renderer=webgpu&telemetry=off&${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((a) => !document.getElementById('bootStage')?.offsetParent && (a === 'town' ? performance.getEntriesByName('apex-step:isle').length : window.regionViewer?.worldDone?.()), flags.after ?? 'whole', { polling: 1000 });
  console.log(at(), 'going there');
  await page.evaluate(([ax, az, bx, bz]) => {
    const rv = window.regionViewer, r = rv.renderer ?? window.__apexDbg?.renderer; if (!r) throw new Error('no renderer to look at');
    const T = window.trace = { tried: new Map(), drew: new Set(), frame: 0 }, direct = r._renderObjectDirect, draw = r.backend.draw;
    r._renderObjectDirect = function (o, m, s, c, ...rest) { if (T.on && c?.isPerspectiveCamera && !c.isShadowCamera && s === (rv.scene ?? window.__apexDbg.scene)) T.tried.set(o, [m, s, c, rest[0], this._currentRenderContext, rest[2], rest[3]]); return direct.call(this, o, m, s, c, ...rest); };
    T.why = (o) => { const [m, s, c, l, ctx, clip, pass] = T.tried.get(o), ro = r._objects.get(o, m, s, c, l, ctx, clip, pass), d = r._nodes.get(ro), key = r._nodes.getForRenderCacheKey(ro);
      if (d.nodeBuilderState === undefined && !ro._nodeBuilderState) return 'shader text ' + (d.__dbPending ? 'being made' : d.__dbQueued ? 'queued' : d.__dbFailed ? 'failed' : r._nodes.nodeBuilderCache.get(key) ? 'there, not taken' : 'waiting for another mesh') + ' key ' + key;
      const p = r._pipelines.get(ro).pipeline; return !p ? 'shader made, pictures or pipeline not asked for' : r.backend.get(p).pipeline ? 'ready' : 'with the graphics driver'; };
    const t0 = performance.now(), under = (o) => { const S = o.parent?.isLOD && o.geometry.boundingBox; if (!S) return false; const b = S.clone().applyMatrix4(o.matrixWorld); return ax > b.min.x && ax < b.max.x && az > b.min.z && az < b.max.z; };
    r.backend.draw = function (ro, ...rest) { if (!T.groundAt && ro?.camera?.isPerspectiveCamera && !ro.camera.isShadowCamera && ro.object?.parent?.parent?.name === 'terrain-tiles' && under(ro.object)) T.groundAt = Math.round(performance.now() - t0) / 1000; if (T.on && ro?.camera?.isPerspectiveCamera && !ro.camera.isShadowCamera) T.drew.add(ro.object); return draw.call(this, ro, ...rest); };
    T.frames = 0; const tick = () => { T.frames++; requestAnimationFrame(tick); }; tick(); rv.freeAt([ax, az], [bx, bz]);
  }, [ax, az, bx, bz]);
  for (let k = 0, e = Date.now() + Number(flags.secs ?? 60) * 1000; Date.now() < e; k++) {
    await page.waitForTimeout(k ? 14000 : 4000);
    const r = await page.evaluate(async ([ax, az, bx, bz]) => {
      const T = window.trace, raf = () => new Promise((r) => requestAnimationFrame(r)); T.tried.clear(); T.drew.clear(); T.on = true; for (let i = 0; i < 3; i++) await raf(); T.on = false;
      const rv = window.regionViewer, scene = rv.scene ?? window.__apexDbg.scene, THREE = window.__apexDbg.THREE, len = Math.hypot(bx - ax, bz - az), pts = [6, 20, 45].map((d) => [ax + (bx - ax) / len * d, az + (bz - az) / len * d]);
      const ray = new THREE.Raycaster(), found = new Map(), box = new THREE.Box3();
      const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return q === o ? 'itself' : 'parent ' + (q.name || q.type); return ''; };
      scene.traverse((o) => {
        if (!o.isMesh || !o.geometry?.attributes?.position || o.isSkinnedMesh) return;
        let hit = null; for (const [i, p] of pts.entries()) {
          if (o.isInstancedMesh || o.isBatchedMesh) { if (!o.boundingSphere) continue; const s = o.boundingSphere.clone().applyMatrix4(o.matrixWorld); if (Math.hypot(s.center.x - p[0], s.center.z - p[1]) > s.radius || o.geometry.attributes.position.count > 5000) continue; }
          else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); if (p[0] < box.min.x || p[0] > box.max.x || p[1] < box.min.z || p[1] > box.max.z) continue; }
          ray.set(new THREE.Vector3(p[0], 900, p[1]), new THREE.Vector3(0, -1, 0)); const h = []; try { o.raycast(ray, h); } catch { continue; } if (h.length) { hit = hit ?? []; hit.push([i, +h[0].point.y.toFixed(1)]); }
        }
        if (!hit) return; const m = Array.isArray(o.material) ? o.material[0] : o.material; let path = ''; for (let q = o; q && q !== scene; q = q.parent) path = (q.name || q.type) + '/' + path;
        found.set(path + (o.parent?.isLOD ? 'level ' + o.parent.children.indexOf(o) + ' of ' + o.parent.children.length + ', now ' + o.parent._currentLevel + ' d=' + Math.round(o.parent.levels[1]?.distance ?? 0) : '') + ' | ' + (m?.name || m?.type), { hit: JSON.stringify(hit), state: T.drew.has(o) ? 'DRAWN' : T.tried.has(o) ? 'WAITING (' + T.why(o) + ')' : shown(o) ? 'hidden by ' + shown(o) : 'not asked for (out of view/culled)' });
      });
      const b = rv.builds?.() ?? null, waits = [...T.tried.keys()].filter((o) => !T.drew.has(o));
      return { found: [...found], tried: T.tried.size, drew: T.drew.size, waiting: waits.length, big: waits.map((o) => [o.name || o.parent?.name || o.type, Math.round(o.geometry?.boundingSphere?.radius ?? 0)]).sort((a, b) => b[1] - a[1]).slice(0, 6), builds: b, pipes: rv.asyncPipelines?.() ?? null, async: rv.asyncBuilds?.() ?? null };
    }, [ax, az, bx, bz]);
    console.log(`\n${at()} asked ${r.tried}, drawn ${r.drew}, waiting ${r.waiting}`, JSON.stringify(r.big), JSON.stringify(r.async)?.slice(0, 300), JSON.stringify(r.pipes)?.slice(0, 300), JSON.stringify(r.builds)?.slice(0, 200));
    for (const [n, v] of r.found) console.log('  ', v.state, '|', n, v.hit);
    fs.writeFileSync(`${out}/${k}.jpg`, await page.screenshot({ type: 'jpeg', quality: 85 }));
  }
  console.log(tag, 'ground drawn after', await page.evaluate(() => window.trace.groundAt), 's; frames', await page.evaluate(() => window.trace.frames), JSON.stringify(await page.evaluate(() => ({ list: window.shaderList?.stats?.(), pipes: window.regionViewer.asyncPipelines?.() }))));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
