// One loaded game page that answers questions: put JavaScript in <dir>/ask-<n>.js, read <dir>/ask-<n>.out (and ask-<n>.jpg). It ends on a file called stop, or after --minutes (10).
//   npx tsx games/apex/tools/perf/fxLive.ts <dir> [--q=extra=1] [--minutes=10] [--menu: stay in the menu]
import fs from 'node:fs';
import { openGame, readRun, serveBuilt } from '../../../../scripts/games/testRun';
const dir = process.argv[2], arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) if (/^(ask-|stop|ready)/.test(f)) fs.unlinkSync(`${dir}/${f}`);
const run = readRun('apex'), s = await serveBuilt('apex'), q = arg('q'), g = await openGame(s.base + run.page + (q ? '&' + q : ''), 'apex-fx'), P = g.page, end = Date.now() + Number(arg('minutes') ?? 10) * 60e3;
/** what the browser itself does on the page's thread, by kind: layout, paint, waiting for the graphics card */
async function trace(sec: number): Promise<string> {
  const b = await P.context().browser()!.newBrowserCDPSession(), got: any[] = []; b.on('Tracing.dataCollected', (e: any) => got.push(...e.value));
  await b.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'gpu', 'cc', 'blink'], excludedCategories: ['*'] } } as any);
  await new Promise((r) => setTimeout(r, sec * 1000)); const end = new Promise<void>((r) => b.once('Tracing.tracingComplete', () => r())); await b.send('Tracing.end'); await end;
  { // every late frame: what the page's thread and the graphics process were doing since the frame before it
    const X = got.filter((e) => e.ph === 'X' && e.dur), page = X.find((e) => e.name === 'FireAnimationFrame'), gpu = got.find((e) => e.ph === 'M' && e.name === 'thread_name' && e.args.name === 'CrGpuMain');
    if (page && gpu) {
      const main = X.filter((e) => e.pid === page.pid && e.tid === page.tid), g = X.filter((e) => e.pid === gpu.pid && e.tid === gpu.tid), frames = main.filter((e) => e.name.endsWith('ProxyMain::BeginMainFrame')).sort((x, y) => x.ts - y.ts), lines: string[] = [];
      const within = (l: any[], n: RegExp, t0: number, t1: number): number => l.filter((e) => n.test(e.name) && e.ts < t1 && e.ts + e.dur > t0).reduce((q, e) => q + Math.min(t1, e.ts + e.dur) - Math.max(t0, e.ts), 0) / 1000;
      for (let i = 1; i < frames.length; i++) { const t0 = frames[i - 1].ts, t1 = frames[i].ts, d = (t1 - t0) / 1000; if (d < 21) continue; lines.push(`late ${d.toFixed(0)}: page thread busy ${within(main, /^RunTask$/, t0, t1).toFixed(0)} (frame code ${within(main, /^FireAnimationFrame$/, t0, t1).toFixed(0)}, timers ${within(main, /^TimerFire$/, t0, t1).toFixed(0)}, messages ${within(main, /MessagePort::Accept/, t0, t1).toFixed(0)}, clean-up ${within(main, /^(MinorGC|MajorGC)$/, t0, t1).toFixed(0)}) · graphics process busy ${within(g, /^RunTask$/, t0, t1).toFixed(0)} (waiting to present ${within(g, /Present$/, t0, t1).toFixed(0)}, commands ${within(g, /^GPUTask$/, t0, t1).toFixed(0)})`); }
      if (process.argv.includes('--late')) return `${frames.length} frames in ${sec} s, ${lines.length} late\n${lines.join('\n')}`;
    }
  }
  const names = new Map<string, string>(); for (const e of got) if (e.ph === 'M' && e.name === 'thread_name') names.set(`${e.pid}/${e.tid}`, e.args.name);
  const sum = new Map<string, [number, number]>(); for (const e of got) if (e.ph === 'X' && e.dur) { const k = `${names.get(`${e.pid}/${e.tid}`) ?? '?'} ${e.pid} · ${e.name}`, c = sum.get(k) ?? [0, 0]; c[0] += e.dur / 1000; c[1]++; sum.set(k, c); }
  return [...sum].sort((x, y) => y[1][0] - x[1][0]).slice(0, 70).map(([k, [ms, n]]) => `${ms.toFixed(0)} ms ${n}x ${k}`).join('\n');
}
/** where the page's thread spends its time: own time per function, and with what it calls */
async function profile(sec: number): Promise<string> {
  const c = await P.context().newCDPSession(P); await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 400 }); await c.send('Profiler.start'); await new Promise((r) => setTimeout(r, sec * 1000));
  const { profile: p } = await c.send('Profiler.stop'), own = new Map<number, number>(), by = new Map(p.nodes.map((n) => [n.id, n])); p.samples!.forEach((id, i) => own.set(id, (own.get(id) ?? 0) + p.timeDeltas![i] / 1000));
  const name = (n: (typeof p.nodes)[number]): string => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()!.replace(/-[\w-]{8}\.js.*/, '')}:${n.callFrame.columnNumber}`, self = new Map<string, number>(), all = new Map<string, number>();
  const walk = (n: (typeof p.nodes)[number], on: Set<string>): number => { const k = name(n), fresh = !on.has(k); if (fresh) on.add(k); const me = own.get(n.id) ?? 0; let t = me; for (const q of n.children ?? []) t += walk(by.get(q)!, on); self.set(k, (self.get(k) ?? 0) + me); if (fresh) { all.set(k, (all.get(k) ?? 0) + t); on.delete(k); } return t; };
  const total = walk(p.nodes[0], new Set()), list = (m: Map<string, number>, n: number): string => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${v.toFixed(0)} ${k}`).join('\n');
  // by where the browser calls in: a frame, a timer, a promise that came through; and the first thing of ours each spends most on
  const time = (n: (typeof p.nodes)[number]): number => (own.get(n.id) ?? 0) + (n.children ?? []).reduce((t, q) => t + time(by.get(q)!), 0), entry = (p.nodes[0].children ?? []).map((id) => by.get(id)!).map((n) => { let path = name(n), at = n; for (let d = 0; d < 7; d++) { const k = (at.children ?? []).map((q) => by.get(q)!).sort((a, b) => time(b) - time(a))[0]; if (!k || time(k) < time(at) * 0.5) break; path += ' > ' + name(k); at = k; } return [time(n), path] as const; }).sort((a, b) => b[0] - a[0]).slice(0, 45).map(([t, k]) => `${t.toFixed(0)} ${k}`).join('\n');
  if (process.argv.includes('--entry')) return `total ${total.toFixed(0)} ms\n${entry}`;
  return `total ${total.toFixed(0)} ms\n-- with what it calls\n${list(all, 60)}\n-- own\n${list(self, 40)}`;
}
try {
  await g.ready(run.ready); await P.evaluate('window.govOff = true;0');
  if (!process.argv.includes('--menu')) { await P.evaluate(() => { const w = window as any, V = w.regionViewer; w.setTod('clear'); const p = w.coursePaths().civic_riverfront_circuit, i = Math.floor(0.45 * p.length), a = p[i], c = p[(i + 6) % p.length]; V.freeAt([a.x, a.z], [c.x, c.z]); });
  await P.waitForFunction(() => !!(window as any).regionViewer.drive()?.ps, undefined, { polling: 250, timeout: 20000 }); } fs.writeFileSync(`${dir}/ready`, '');
  while (Date.now() < end && !fs.existsSync(`${dir}/stop`)) {
    const n = fs.readdirSync(dir).filter((f) => /^ask-\w+\.js$/.test(f) && !fs.existsSync(`${dir}/${f.replace('.js', '.out')}`))[0];
    if (!n) { await new Promise((r) => setTimeout(r, 300)); continue; }
    const id = `${dir}/${n.replace('.js', '')}`; let r: unknown; const prof = /^\/\/ profile (\d+)/.exec(fs.readFileSync(`${id}.js`, 'utf8')); const tr = /^\/\/ trace (\d+)/.exec(fs.readFileSync(`${id}.js`, 'utf8')); if (tr) { fs.writeFileSync(`${id}.out`, await trace(Number(tr[1])).catch((e) => 'ERROR ' + e)); continue; } if (prof) { fs.writeFileSync(`${id}.out`, await profile(Number(prof[1]))); continue; } try { r = await P.evaluate(`(async () => { const V = window.regionViewer, wait = (ms) => new Promise((r) => setTimeout(r, ms)); ${fs.readFileSync(`${id}.js`, 'utf8')} })()`); } catch (e) { r = 'ERROR ' + String(e).slice(0, 600); }
    await P.screenshot({ path: `${id}.jpg`, type: 'jpeg', quality: 90 }); fs.writeFileSync(`${id}.out`, JSON.stringify(r, null, 1) + (g.errors.length ? `\nerrors ${g.errors.length} ${String(g.errors[g.errors.length - 1]).slice(0, 400)}` : ''));
  }
} finally { await g.close(); s.close(); }
process.exit();
