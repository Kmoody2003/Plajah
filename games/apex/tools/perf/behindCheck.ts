// Is anything missing where hiddenBehind.ts skips street furniture? The finished game is stopped at places round the circuits; each held frame is drawn
// with everything and without what is hidden, and the two pictures are compared point by point. Then the race's grid is timed on and off, in turn.
//   npx tsx games/apex/tools/perf/behindCheck.ts <outDir> [circuit,circuit,...] [stops per circuit] [--time]
import fs from 'node:fs';
import { openGame, readRun, serveBuilt } from '../../../../scripts/games/testRun';
const [out = 'D:/plajah-tmp/perf/behind', list = 'ironport_grand_circuit', stops = '6'] = process.argv.slice(2).filter((a) => !a.startsWith('--')), run = readRun('apex'), s = await serveBuilt('apex'); fs.mkdirSync(out, { recursive: true });
const g = await openGame(s.base + run.page + '&tier=high', 'apex-behind', 'globalThis.__name = (f) => f'), P = g.page, say = (...a: unknown[]) => console.log(`+${g.at().toFixed(0)}s`, ...a);
try {
  await g.ready(run.ready); await P.evaluate('window.govOff = true;0'); say('circuits', await P.evaluate(() => Object.keys((window as any).coursePaths()).join(' ')));
  await P.evaluate(() => {
    const w = window as any, R = w.regionViewer, r = R.renderer, was = r.render, raf = window.requestAnimationFrame.bind(window), kept: any[] = []; let hold = false, shot: any = null;
    window.requestAnimationFrame = (f) => (hold ? (kept.push(f), 0) : raf(f));
    r.render = function (scene: any, camera: any) { const rt = this.getRenderTarget(); if (scene === R.scene && !hold && !scene.overrideMaterial && camera === w.hiddenBehind.camera && rt && (!shot || rt.width >= shot.rt.width)) shot = { camera, rt, mrt: this.getMRT() }; return was.apply(this, arguments); };
    w.__cmp = async () => {
      shot = null; for (let i = 0; !shot && i < 300; i++) await new Promise((z) => setTimeout(z, 50)); if (!shot) throw new Error('no frame'); hold = true; await new Promise((z) => setTimeout(z, 300));
      try {
        const { camera, rt, mrt } = shot, H = w.hiddenBehind, q = r.backend.device.queue, I = r.info.render;
        const draw = () => { const t = r.getRenderTarget(), m = r.getMRT(); r.setRenderTarget(rt); r.setMRT(mrt); was.call(r, R.scene, camera); r.setRenderTarget(t); r.setMRT(m); };
        const px = async (on: boolean) => { H.enabled = on; for (let i = 0; i < 40; i++) { H.update(); draw(); H.update(); if (!H.stats.waiting) break; } H.record = []; const b = I.drawCalls; draw(); const d = I.drawCalls, hid = H.record; H.record = null; H.update(); await q.onSubmittedWorkDone(); return { d: d >= b ? d - b : d, hid, a: await r.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height, 0) }; };
        const diff = (a: any, b: any) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 0) n++; return n; };
        let all = await px(false), less = await px(true), again = await px(false), tries = 0; while (diff(all.a, again.a) && tries++ < 12) { await new Promise((z) => setTimeout(z, 400)); all = await px(false); less = await px(true); again = await px(false); }
        const res: any = { tries, hidden: less.hid.length, stats: { ...H.stats, ms: +H.stats.ms.toFixed(2) }, draws: [all.d, less.d], noise: diff(all.a, again.a), missing: diff(all.a, less.a), of: rt.width * rt.height };
        // whose are the missing points? one piece at a time, by halves; and which building was thought to stand before it
        res.culprits = []; const set0 = less.hid, found: any[] = [], without = async (l: any[]) => { for (const p of set0) p.piece.bad = !l.includes(p); H.update(); draw(); const a = await r.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height, 0); for (const p of set0) p.piece.bad = false; const o = await px(false); return diff(o.a, a); };
        for (let left = res.missing; set0.length > found.length && left > res.noise && found.length < 6;) { let set = set0.filter((p: any) => !found.includes(p)); while (set.length > 1) { const h = set.slice(0, set.length >> 1); set = (await without(h)) > res.noise ? h : set.slice(set.length >> 1); } const m = set[0].mesh, names = []; for (let o = m; o?.parent; o = o.parent) names.push(o.name || o.type); found.push(set[0]); res.culprits.push({ points: await without(set), names: names.join(' < '), material: m.material?.name, tr: m.material?.transparent, box: [...set[0].piece.whole].map(Math.round), boxes: set[0].piece.count }); left = await without(set0.filter((p: any) => !found.includes(p))); }
        res.cam = camera.position.toArray().map(Math.round);
        return res;
      } finally { w.hiddenBehind.enabled = true; hold = false; for (const f of kept.splice(0)) raf(f); }
    };
  });
  for (const id of list.split(',')) for (let i = 0; i < +stops; i++) {
    const ok = await P.evaluate(([id, k]) => { const w = window as any, p = w.coursePaths()[id as string]; if (!p?.length) return false; const a = p[Math.floor(k as number * p.length)], b = p[(Math.floor(k as number * p.length) + 6) % p.length]; w.regionViewer.freeAt([a.x, a.z], [b.x, b.z]); return [Math.round(a.x), Math.round(a.z)]; }, [id, (i + 0.35) / +stops] as const); if (!ok) { say(id, 'no such circuit'); break; }
    await P.waitForFunction(([x, z]) => { const c = (window as any).hiddenBehind.camera.position; return Math.hypot(c.x - x, c.z - z) < 40; }, ok as number[], { timeout: 60000, polling: 250 }); await P.waitForTimeout(3000);
    const r = await P.evaluate(() => (window as any).__cmp()); say(id, i, JSON.stringify(ok), JSON.stringify(r)); await P.screenshot({ path: `${out}/${id}-${i}.jpg`, type: 'jpeg' }).catch(() => undefined);
  }
  if (process.argv.includes('--time')) {
    const time = async (name: string) => say('time', name, JSON.stringify(await P.evaluate(async () => { const w = window as any, H = w.hiddenBehind, S = w.__seg, I = w.regionViewer.renderer.info.render, md = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[s.length >> 1].toFixed(1) : NaN; }; const all: any = { on: [[], [], []], off: [[], [], []] }, saved: number[] = []; let cost = 0;
      const block = (ms: number) => new Promise<number[][]>((res) => { const o: number[][] = [[], [], []]; let last = 0, i = 0; const t0 = performance.now(), f = (now: number) => { H.sky.x += 50;   // (as if driving: the ring is made anew every frame)
        if (last && i > 3) { const k = S.sim.length - 1; o[0].push(now - last); o[1].push(S.sim[k] + S.mid[k] + S.city[k] + S.render[k]); o[2].push(I.drawCalls); } last = now; i++; if (now - t0 < ms) requestAnimationFrame(f); else res(o); }; requestAnimationFrame(f); });
      for (let r = 0; r < 7; r++) { const m: any = {}; for (const k of r % 2 ? ['on', 'off'] : ['off', 'on']) { H.enabled = k === 'on'; const sk = H.skips; let spent = 0, n = 0; if (r === 4 && k === 'on') { const u = H.update; H.skips = (m: any) => { const t = performance.now(), v = sk.call(H, m); spent += performance.now() - t; return v; }; H.update = () => { const t = performance.now(); u.call(H); spent += performance.now() - t; n++; }; setTimeout(() => { cost = +(spent / n).toFixed(1); delete (H as any).skips; delete (H as any).update; }, 1200); } const b = await block(1300); m[k] = md(b[1]); b.forEach((x, i) => all[k][i].push(...x)); } saved.push(Math.round(m.off - m.on)); } H.enabled = true; await block(500); const row = (k: string) => ({ frame: md(all[k][0]), thread: md(all[k][1]), draws: md(all[k][2]) }); return { off: row('off'), on: row('on'), threadSavedEachRound: saved, checkCostsMs: cost, stats: H.stats }; })));
    for (const k of (process.argv.find((a) => a.startsWith("--at="))?.slice(5) ?? "0.12,0.65,0.85").split(",").map(Number)) { await P.evaluate((k) => { const w = window as any, p = w.coursePaths().ironport_grand_circuit, i = Math.floor(k * p.length), a = p[i], b = p[(i + 6) % p.length]; w.regionViewer.freeAt([a.x, a.z], [b.x, b.z]); }, k); await P.waitForTimeout(6000); await time('lap ' + k * 100 + '%'); }
    const race = run.steps.find((x) => x.name === 'race')!; await P.evaluate(race.do + ';0'); await P.waitForFunction(race.until!, undefined, { polling: 500 }); await P.waitForTimeout(15000);
    await time('race grid');
  }
} catch (e) { say('FAIL', String(e).slice(0, 800)); process.exitCode = 1; } finally { console.log('errors', g.errors.length, g.errors.slice(0, 3)); await g.close(); s.close(); }
process.exit();
