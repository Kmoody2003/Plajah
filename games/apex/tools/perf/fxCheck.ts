// Photographs the car's own effects (spray, tyre smoke, dust, rain, puddle waves) in one load.
//   npx tsx games/apex/tools/perf/fxCheck.ts <outDir> <name> [--shots=smoke,rain,storm,night,dash] [--at=civic_riverfront_circuit:0.45] [--q=...] [--tier=high] [--js=code run in the page first]
import fs from 'node:fs';
import { openGame, readRun, serveBuilt } from '../../../../scripts/games/testRun';
const [out = 'D:/plajah-tmp/perf/rain', name = 'now'] = process.argv.slice(2).filter((a) => !a.startsWith('--')), arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
fs.mkdirSync(out, { recursive: true }); const run = readRun('apex'), s = await serveBuilt('apex'), extra = arg('q'), g = await openGame(s.base + run.page + (arg('tier') === 'auto' ? '' : `&tier=${arg('tier') ?? 'high'}`) + (extra ? '&' + extra : ''), 'apex-fx', 'globalThis.__name = (f) => f'), P = g.page, say = (...a: unknown[]) => console.log(`+${g.at().toFixed(0)}s`, name, ...a);
const key = (t: 'keydown' | 'keyup', ...c: string[]) => P.evaluate(([t, c]) => { for (const k of c as string[]) dispatchEvent(new KeyboardEvent(t as string, { code: k, key: k, bubbles: true, cancelable: true })); }, [t, c] as const);
const shot = async (n: string) => { await P.screenshot({ path: `${out}/${name}-${n}.jpg`, type: 'jpeg', quality: 92 }); say(n, JSON.stringify(await P.evaluate(() => { const w = window as any, V = w.regionViewer, on: string[] = []; V.scene.traverseVisible((o: any) => { if (o.isSprite || o.isPoints || /wake|air/i.test(o.name)) on.push(`${o.type}:${o.name || o.count}`); }); return { at: V.drive() ? [Math.round(V.drive().ps.x ?? V.drive().ps.pos?.x), Math.round(V.drive().ps.z ?? V.drive().ps.pos?.z)] : null, kmh: Math.round(V.drive()?.ps.speedMps * 3.6), rain: +V.wx.cur.rain.toFixed(2), wet: +V.wx.cur.wet.toFixed(2), on }; }))); };
const [id, k] = (arg('at') ?? 'civic_riverfront_circuit:0.45').split(':');
const place = (tod: string, wx: string, pool: number) => P.evaluate(([id, k, tod, wx, pool]) => { const w = window as any, V = w.regionViewer, p = w.coursePaths()[id as string], i = Math.floor(Number(k) * p.length), a = p[i], c = p[(i + 6) % p.length]; w.setTod(tod); V.freeAt([a.x, a.z], [c.x, c.z]); w.fxWeather = () => { w.setTod(tod); V.wx.setWeather(wx, true, true); V.setPool(pool); }; }, [id, k, tod, wx, pool] as const);
try {
  await g.ready(run.ready); await P.evaluate('window.govOff = true;0'); if (arg('js')) await P.evaluate(arg('js')! + ';0');
  let first = true;
  for (const what of (arg('shots') ?? 'smoke,rain,storm').split(',')) {
    const [tod, wx, pool] = ({ smoke: ['clear', 'clear', 0], rain: ['clear', 'rain', 0.8], storm: ['clear', 'storm', 1], night: ['night', 'rain', 1], dash: ['clear', 'rain', 0.8], sheet: ['clear', 'rain', 1], puffs: ['clear', 'clear', 0], mist: ['clear', 'storm', 1], nightsmoke: ['night', 'clear', 0] } as Record<string, [string, string, number]>)[what];
    await place(tod, wx, pool); await P.waitForFunction(() => !!(window as any).regionViewer.drive()?.ps, undefined, { polling: 250 }); await P.evaluate('fxWeather();0'); await P.waitForTimeout(first ? 22000 : 4000); first = false;
    if (what === 'dash') await P.evaluate(() => { (window as any).regionViewer.drive().camView = 3; });
    if (what.endsWith('smoke')) { await key('keydown', 'KeyW', 'KeyA', 'Space'); await P.waitForTimeout(2500); await shot(what + '1'); await P.waitForTimeout(1500); await shot(what + '2'); await key('keyup', 'KeyW', 'KeyA', 'Space'); }
    else if (what === 'puffs' || what === 'mist') {                             // each effect alone, dense and still in front of the camera: a square edge has nowhere to hide
      for (const fx of what === 'mist' ? ['mist'] : ['spray', 'dust', 'tyreSmoke']) {
        await P.evaluate((fx) => { const w = window as any, V = w.regionViewer, c = V.camera, d = c.getWorldDirection(c.position.clone()), r = d.clone().cross(c.up).normalize(), e = V.effects[fx];
          if (fx === 'mist') { for (let i = 1; i < V.wx.mistSeed.length; i += 3) V.wx.mistSeed[i] = 9; return; }
          for (const o of Object.keys(V.effects)) V.effects[o].clear?.();
          for (const [k, size] of [[-2.6, 1.1], [0, 0.5], [2.4, 0.16]]) for (let i = 0; i < 3; i++) { const p = c.position.clone().addScaledVector(d, 7).addScaledVector(r, k); p.y += 0.9 - i * 0.9; if (fx === 'spray') e.emit(p.x, p.y, p.z, 0, 0, 0, size, 30, 0.7, 0); else e.emit(p.x, p.y, p.z, 0, 0, 0, size, 30, 0.7, 0, 1); } }, fx);
        await P.waitForTimeout(1500); await shot(`${what}-${fx}`);
      }
    } else if (what === 'sheet') {                                             // the puddle sheet round the car: the same wet road with it and without it. Nothing but moving water may differ
      for (const on of [true, false]) { await P.evaluate((on) => { const V = (window as any).regionViewer, m = V.scene.getObjectByName('water-wake'); m.layers.set(on ? 0 : 31); }, on); await P.waitForTimeout(1200); await shot(on ? 'sheet-on' : 'sheet-off'); }
      await P.evaluate(() => (window as any).regionViewer.scene.getObjectByName('water-wake').layers.set(0));
    } else { await shot(what + '-still'); await key('keydown', 'KeyW'); await P.waitForFunction(() => (window as any).regionViewer.drive().ps.speedMps > 24, undefined, { timeout: 15000 }).catch(() => undefined); await shot(what + '-fast'); await P.waitForTimeout(1200); await shot(what + '-faster'); await key('keyup', 'KeyW'); }
  }
} catch (e) { say('FAIL', String(e).slice(0, 800)); process.exitCode = 1; } finally { console.log('errors', g.errors.length, g.errors.slice(0, 4).map((x: any) => String(x).slice(0, 600))); await g.close(); s.close(); }
process.exit();
