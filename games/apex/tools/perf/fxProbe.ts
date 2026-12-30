// Asks the running game whether its particle effects are really drawn, and photographs a dense puff of each in front of the camera.
//   npx tsx games/apex/tools/perf/fxProbe.ts <outDir> <name> [--q=extra=1] [--tier=high] [--fx=spray,dust,tyreSmoke]
import { openGame, readRun, serveBuilt } from '../../../../scripts/games/testRun';
const [out = 'D:/plajah-tmp/perf/rain', name = 'probe'] = process.argv.slice(2).filter((a) => !a.startsWith('--')), arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const run = readRun('apex'), s = await serveBuilt('apex'), tier = arg('tier'), q = arg('q'), g = await openGame(s.base + run.page + (tier ? `&tier=${tier}` : '') + (q ? '&' + q : ''), 'apex-fx'), P = g.page, t0 = Date.now();
const say = (...x: unknown[]): void => console.log(`+${((Date.now() - t0) / 1000).toFixed(0)}s`, ...x);
try {
  await g.ready(run.ready); await P.evaluate('window.govOff = true;0');
  await P.evaluate(() => { const w = window as any, V = w.regionViewer; w.setTod?.('clear'); const p = w.coursePaths().civic_riverfront_circuit, i = Math.floor(0.45 * p.length), a = p[i], c = p[(i + 6) % p.length]; V.freeAt([a.x, a.z], [c.x, c.z]); });
  await P.waitForFunction(() => !!(window as any).regionViewer.drive()?.ps, undefined, { polling: 250, timeout: 20000 }); await P.waitForTimeout(8000);
  for (const fx of (arg('fx') ?? 'spray,dust,tyreSmoke').split(',')) {
    const r = await P.evaluate(async (fx) => {
      const V = (window as any).regionViewer, e = V.effects[fx], o = e.points, c = V.camera;
      for (const k of Object.keys(V.effects)) V.effects[k].clear?.();
      let drawn = 0; o.onBeforeRender = () => { drawn++; };
      c.updateMatrixWorld(); const at = c.position.clone().setFromMatrixPosition(c.matrixWorld), m = c.matrixWorld.elements, d = [-m[8], -m[9], -m[10]], rt = [m[0], m[1], m[2]];
      for (const [k, size] of [[-3.2, 1.2], [0, 0.5], [3, 0.16]]) for (let i = 0; i < 4; i++) { const u = 1.8 - i * 0.7, x = at.x + d[0] * 9 + rt[0] * k, y = at.y + d[1] * 9 + u, z = at.z + d[2] * 9 + rt[2] * k; if (fx === 'spray') e.emit(x, y, z, 0, 0, 0, size, 60, 0.8, 0); else e.emit(x, y, z, 0, 0, 0, size, 60, 0.8, 0, 1); }
      await new Promise((r) => setTimeout(r, 1500));
      const i = (e.head + 2999) % e.life.length, v = o.position.clone().set(e.pos[i * 3], e.pos[i * 3 + 1], e.pos[i * 3 + 2]).project(c); let up = o, chain = ''; while (up) { chain += `${up.name || up.type}:${up.visible}/${up.layers.mask} `; up = up.parent; }
      return { fx, drawn, alive: e.life.filter((q: number) => q > 0).length, alpha: e.alpha[(e.head || e.life.length) - 1], size: e.size[(e.head || e.life.length) - 1], screen: [v.x, v.y, v.z].map((q) => +q.toFixed(2)), chain, camera: [at.x, at.y, at.z].map(Math.round), usage: e.posAttr.version, mrt: !!o.material.mrtNode, count: o.count };
    }, fx);
    say(JSON.stringify(r)); await P.screenshot({ path: `${out}/${name}-${fx}.jpg`, type: 'jpeg', quality: 92 });
    // the same puffs without the guard that keeps them out of the picture's extra layers
    await P.evaluate((fx) => { const m = (window as any).regionViewer.effects[fx].points.material; m.userData.keptMrt = m.mrtNode; m.mrtNode = null; m.needsUpdate = true; }, fx);
    await P.waitForTimeout(2500); await P.screenshot({ path: `${out}/${name}-${fx}-bare.jpg`, type: 'jpeg', quality: 92 });
  }
} catch (e) { say('FAIL', String(e).slice(0, 700)); process.exitCode = 1; } finally { console.log('errors', g.errors.length, g.errors.slice(0, 3).map((x: unknown) => String(x).slice(0, 500))); await g.close(); s.close(); }
process.exit();
