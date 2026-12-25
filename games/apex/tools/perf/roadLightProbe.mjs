// games/apex/tools/perf/roadLightProbe.mjs
// Does a surface take the night light? For meshes by name: normals, material, side, and whether the compiled shader holds the light's loop.
//   node games/apex/tools/perf/roadLightProbe.mjs [course] [name,name]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
const [C = 'great_lakes_cliff_raceway', names = 'cliffRacewayAsphalt'] = process.argv.slice(2), LOCK = 'D:/plajah-tmp/browserlock/lock.mjs', lock = (c) => fs.existsSync(LOCK) && execFileSync(process.execPath, [LOCK, c, 'apex-roadprobe'], { stdio: 'inherit' });
lock('acquire'); let ctx;
try {
  ctx = await chromium.launchPersistentContext('D:/plajah-tmp/perf/profile-tally', { channel: 'chromium', viewport: { width: 1920, height: 1080 }, args: ['--mute-audio', '--use-angle=d3d11', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  const page = ctx.pages()[0] ?? await ctx.newPage(); ctx.setDefaultTimeout(200000);
  await page.goto('http://127.0.0.1:4333/region.html?intro=off&renderer=webgpu&telemetry=off&tier=high&pjcity=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction((C) => Boolean(window.regionViewer?.frameStats && window.coursePaths?.()[C]?.length && !document.getElementById('bootStage')?.offsetParent), C, { polling: 500 });
  await page.evaluate((C) => { window.setTod('night'); window.regionViewer.startDrive(C); }, C); await page.waitForTimeout(25000);
  console.log(await page.evaluate(async (names) => {
    const { scene, camera, renderer } = window.regionViewer, out = []; if (!scene) return 'no scene: ' + Object.keys(window.regionViewer).join(' ');
    const L = scene.getObjectByName('night-radiance'), n = L?.nodes; out.push({ light: !!L, on: n?.on.value, count: n?.count.value, first: n?.source.array.slice(0, 6).map((v) => v.toArray().map((x) => +x.toFixed(1))) });
    const S = L.field.sources; out.push(S.map((s) => [s.kind, +s.x.toFixed(0), +s.y.toFixed(1), +s.z.toFixed(0), +s.r.toFixed(0), +s.range.toFixed(0)].join('/')));
    const hits = []; scene.traverse((o) => { if (o.isMesh && names.some((q) => o.name.includes(q))) hits.push(o); });
    for (const o of hits.slice(0, 5)) {
      const g = o.geometry.attributes.normal; let up = 0, k = 0; for (let i = 0; i < g.count; i += 97) { up += g.getY(i); k++; }
      let sh = null; try { sh = (await renderer.debug.getShaderAsync(scene, camera, o)).fragmentShader; } catch (e) { sh = 'ERR ' + e.message; }
      out.push({ name: o.name, visible: o.visible, normalY: up / k, side: o.material.side, mat: o.material.name || o.material.type, lights: o.material.lights, len: sh.length, loop: /for \( var i : i32|for \(/.test(sh), names: (sh.match(/direct\w+/g) ?? []).length, err: sh.startsWith('ERR') ? sh : undefined });
      if (o === hits[0]) window.__sh = sh;
    }
    return JSON.stringify(out, null, 1);
  }, names.split(',')));
  fs.writeFileSync('D:/plajah-tmp/perf/night/road.wgsl', await page.evaluate(() => window.__sh ?? ''));
} finally { await ctx?.close().catch(() => {}); lock('release'); }
