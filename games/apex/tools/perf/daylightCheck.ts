// Is Apex's daylight like real daylight? Reads the light off white cards in the live game, and photographs places under several settings, all in one load.
//   npx tsx games/apex/tools/perf/daylightCheck.ts <outDir> <name> <circuit:at:side:heading,...> [--tods=clear] [--looks=now:{},open:{"fill":1.8}] [--q=herolight=0] [--tier=high]
// `sun`: light from the sun on a card facing it; `up`: from the sky on a card lying down; `side`: on one standing with its back to the sun. Real clear noon: sun about 5 to 7 times `up`.
import fs from 'node:fs';
import { openGame, readRun, serveBuilt } from '../../../../scripts/games/testRun';
const [out = 'D:/plajah-tmp/perf/day', name = 'now', list = 'great_lakes_cliff_raceway:0.3:0:0'] = process.argv.slice(2).filter((a) => !a.startsWith('--')), arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
fs.mkdirSync(out, { recursive: true }); const run = readRun('apex'), s = await serveBuilt('apex'), extra = arg('q'), g = await openGame(s.base + run.page + `&tier=${arg('tier') ?? 'high'}` + (extra ? '&' + extra : ''), 'apex-day', 'globalThis.__name = (f) => f'), P = g.page, say = (...a: unknown[]) => console.log(`+${g.at().toFixed(0)}s`, name, ...a);
const looks: [string, object][] = (arg('looks') ?? 'now:{}').split(/,(?=\w+:\{)/).map((l) => { const i = l.indexOf(':'); return [l.slice(0, i), JSON.parse(l.slice(i + 1))]; });
try {
  await g.ready(run.ready); await P.evaluate('window.govOff = true;0');
  for (const [n, spot] of list.split(',').entries()) for (const tod of (arg('tods') ?? 'clear').split(',')) {
    const [id, k, side = '0', head = '0'] = spot.split(':');
    await P.evaluate(([t]) => { const w = window as any; w.setTod(t); w.regionViewer.wx.setWeather('clear', true, true); }, [tod]);
    const p = await P.evaluate(([id, k, m, h]) => { const w = window as any, p = w.coursePaths()[id as string], i = Math.floor((k as number) * p.length), a = p[i], c = p[(i + 6) % p.length], way = Math.atan2(c.x - a.x, c.z - a.z), q = way + (h as number) * Math.PI / 180, x = a.x - Math.cos(way) * (m as number), z = a.z + Math.sin(way) * (m as number); w.regionViewer.freeAt([x, z], [x + Math.sin(q) * 6, z + Math.cos(q) * 6]); return [x, z]; }, [id, Number(k), Number(side), Number(head)] as const);
    await P.waitForFunction(([x, z]) => { const c = (window as any).hiddenBehind.camera.position; return Math.hypot(c.x - x, c.z - z) < 40; }, p, { timeout: 40000, polling: 250 }); await P.waitForTimeout(n ? 9000 : 25000);
    for (const [ln, look] of looks) {
      await P.evaluate((l: any) => { const V = (window as any).regionViewer, { day, js, ...rest } = l; if (js) (0, eval)(js); V.look({ sun: 1, fill: 1, env: 1, exposure: 0, ...rest }); if (day) V.day({ exposure: day }); }, look); await P.waitForTimeout(1200);
      const f = `${out}/${id}-${Math.round(Number(k) * 100)}-${head}-${tod}-${name}-${ln}.jpg`; await P.screenshot({ path: f, type: 'jpeg', quality: 92 });
      const m = await P.evaluate(async () => {
        const w = window as any, V = w.regionViewer, r = V.renderer, S = V.scene, T = w.THREE_FOR_CHECKS, lights: any[] = []; S.traverseVisible((o: any) => { if (o.isHemisphereLight || o.isAmbientLight || (o.isDirectionalLight && o.intensity > 0)) lights.push(o); });
        const lum = (c: any) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        return { lights: lights.map((l) => [l.type.slice(0, 5), +(lum(l.color) * l.intensity).toFixed(3), l.groundColor ? +(lum(l.groundColor) * l.intensity).toFixed(3) : undefined]), env: +S.environmentIntensity.toFixed(3), exposure: +r.toneMappingExposure.toFixed(3), envSize: S.environment?.image?.width, passes: V.post?.()?.activePasses, T: !!T };
      }); say(f.split('/').pop(), JSON.stringify(m));
    }
  }
} catch (e) { say('FAIL', String(e).slice(0, 800)); process.exitCode = 1; } finally { console.log('errors', g.errors.length, g.errors.slice(0, 4).map((x: any) => String(x).slice(0, 600))); await g.close(); s.close(); }
process.exit();
