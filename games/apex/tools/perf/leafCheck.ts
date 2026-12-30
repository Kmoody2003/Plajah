// How do Apex's leaves look and what do they cost? Pictures toward the sun and away from it at a few places and hours, and the time of the plants and trees drawn alone.
//   npx tsx games/apex/tools/perf/leafCheck.ts <outDir> <name> <circuit:at:side,...> [--q=leaflight=0] [--tods=golden,clear] [--tier=mid] [--weather=rain] [--no-time]
import fs from 'node:fs';
import { openGame, readRun, serveBuilt } from '../../../../scripts/games/testRun';
const [out = 'D:/plajah-tmp/perf/leaves', name = 'new', list = 'great_lakes_cliff_raceway:0.3:22'] = process.argv.slice(2).filter((a) => !a.startsWith('--')), arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
fs.mkdirSync(out, { recursive: true }); const run = readRun('apex'), s = await serveBuilt('apex'), extra = arg('q'), g = await openGame(s.base + run.page + `&tier=${arg('tier') ?? 'high'}` + (extra ? '&' + extra : ''), 'apex-leaves', 'globalThis.__name = (f) => f'), P = g.page, say = (...a: unknown[]) => console.log(`+${g.at().toFixed(0)}s`, name, ...a);
const SUN: Record<string, [number, number]> = { golden: [-13000, -2400], clear: [-7400, -4800], sunset: [-13200, -1600], sunrise: [12400, 2200], night: [-8000, -5000] };
try {
  await g.ready(run.ready); await P.evaluate('window.govOff = true;0');
  for (const spot of list.split(',')) for (const tod of (arg('tods') ?? 'golden,clear').split(',')) for (const way of [1, -1]) {
    const [id, k, side = '0'] = spot.split(':'), [sx, sz] = SUN[tod], l = Math.hypot(sx, sz) * way;
    const p = await P.evaluate(([id, k, m, dx, dz]) => { const w = window as any, p = w.coursePaths()[id as string], i = Math.floor((k as number) * p.length), a = p[i], c = p[(i + 6) % p.length], l = Math.hypot(c.x - a.x, c.z - a.z), x = a.x - (c.z - a.z) / l * (m as number), z = a.z + (c.x - a.x) / l * (m as number); w.regionViewer.freeAt([x, z], [x + (dx as number) * 6, z + (dz as number) * 6]); return [x, z]; }, [id, Number(k), Number(side), sx / l, sz / l] as const);
    await P.waitForFunction(([x, z]) => { const c = (window as any).hiddenBehind.camera.position; return Math.hypot(c.x - x, c.z - z) < 40; }, p, { timeout: 40000, polling: 250 });
    const waited = await P.evaluate(async ([t, wet]) => {
      const w = window as any, V = w.regionViewer, veg = V.scene.getObjectByName('vegetation'), sys = veg.userData.veg; w.setTod(t); V.wx.setWeather(wet, true, true); const t0 = performance.now(), at: Set<string> = w.__drawn ??= new Set(); let d = 0;
      for (const m of veg.children) if (m.isMesh && !m.__w) { m.__w = true; m.onBeforeRender = () => { d = V.renderer.info.render.drawCalls; }; m.onAfterRender = () => { if (V.renderer.info.render.drawCalls > d) at.add(m.name); }; }
      let calm = 0; while (performance.now() - t0 < 90000 && calm < 8) { await new Promise((z) => setTimeout(z, 250)); const c = w.hiddenBehind.camera, e = c.matrixWorld.elements; if (!sys.species[0].cells.size) { let n = 0; do sys.prewarmAt(c.position, c.position.clone().set(-e[8], -e[9], -e[10])); while (sys.pending && ++n < 400); } calm = sys.species[0].cells.size && !veg.children.some((m: any) => m.isMesh && m.visible && !at.has(m.name)) ? calm + 1 : 0; }
      return Math.round((performance.now() - t0) / 1000); }, [tod, arg('weather') ?? 'clear']);
    await P.waitForTimeout(2500); const f = `${out}/${id}-${Math.round(Number(k) * 100)}-${tod}-${way > 0 ? 'toward' : 'away'}-${name}.jpg`; await P.screenshot({ path: f, type: 'jpeg', quality: 92 }); say(f.split('/').pop(), `waited ${waited}s`);
  }
  if (!process.argv.includes('--no-time')) say('alone', JSON.stringify(await P.evaluate(async () => {
    const w = window as any, V = w.regionViewer, r = V.renderer, was = r.render, raf = window.requestAnimationFrame.bind(window), kept: any[] = []; let hold = false, shot: any = null;
    window.requestAnimationFrame = (f) => (hold ? (kept.push(f), 0) : raf(f)); r.render = function (sc: any, c: any) { const rt = this.getRenderTarget(); if (sc === V.scene && !sc.overrideMaterial && c === w.hiddenBehind.camera && rt && (!shot || rt.width >= shot.rt.width)) shot = { c, rt, mrt: this.getMRT() }; return was.apply(this, arguments as any); };
    for (let i = 0; !shot && i < 300; i++) await new Promise((z) => setTimeout(z, 50)); hold = true; await new Promise((z) => setTimeout(z, 400));
    const leaf = (m: any) => [m.material].flat().some((q: any) => q?.alphaToCoverage) || /^plants-/.test(m.name), all: any[] = []; V.scene.traverseVisible((o: any) => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) all.push(o); }); const mine = all.filter(leaf), rest = all.filter((o) => !leaf(o)), q = r.backend.device.queue, md = (a: number[]) => +a.sort((x, y) => x - y)[a.length >> 1].toFixed(2);
    const masks = new Map(all.map((o) => [o, o.layers.mask])), show = (a: any[], on: boolean) => { for (const o of a) o.layers.mask = on ? masks.get(o)! : 0; }, draw = () => { const t = r.getRenderTarget(), m = r.getMRT(); r.setRenderTarget(shot.rt); r.setMRT(shot.mrt); was.call(r, V.scene, shot.c); r.setRenderTarget(t); r.setMRT(m); };
    const block = async () => { await q.onSubmittedWorkDone(); const t = performance.now(); for (let i = 0; i < 20; i++) draw(); await q.onSubmittedWorkDone(); return (performance.now() - t) / 20; }, A: number[] = [], B: number[] = [];
    // only the lights and the leaves hang in the scene meanwhile, so the walk through the whole world does not cover the card's own time
    const kids = V.scene.children, lights: any[] = []; V.scene.traverse((o: any) => { if (o.isLight && o.visible) lights.push(o); }); show(rest, false); V.scene.children = [...new Set([...lights, ...lights.map((l) => l.target).filter(Boolean), ...mine])];
    try { for (let i = 0; i < 15; i++) { show(mine, true); A.push(await block()); show(mine, false); B.push(await block()); } } finally { V.scene.children = kids; show(all, true); } hold = false; for (const f of kept.splice(0)) raf(f);
    return { allLeavesMs: +(md(A) - md(B)).toFixed(2), emptyMs: md(B), meshes: mine.length, picture: [shot.rt.width, shot.rt.height] }; })));
} catch (e) { say('FAIL', String(e).slice(0, 800)); process.exitCode = 1; } finally { console.log('errors', g.errors.length, g.errors.slice(0, 4).map((x: any) => String(x).slice(0, 700))); await g.close(); s.close(); }
process.exit();
