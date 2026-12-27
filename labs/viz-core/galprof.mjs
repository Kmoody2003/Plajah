// Where the gallery page's own time goes: node labs/viz-core/galprof.mjs igpu|dgpu secs
import { open, page } from './open.mjs';
const b = await open(process.argv[2] || 'igpu', '1400,900'), ctx = await b.newContext({ viewport: null }), p0 = await ctx.newPage(), c = await ctx.newCDPSession(p0);
await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 500 });
await p0.goto('http://127.0.0.1:3246/labs/viz-core/gallery.html?noread=1' + (process.argv[4] || ''), { waitUntil: 'commit' }); await p0.waitForFunction(() => window.ready);
await c.send('Profiler.start'); console.log((await p0.evaluate(s => window.tour(s), +(process.argv[3] || 10))).join('\n'));
const { profile } = await c.send('Profiler.stop'); await b.close();
const by = new Map(profile.nodes.map(n => [n.id, n])), self = new Map(), par = new Map(); profile.nodes.forEach(n => n.children?.forEach(k => par.set(k, n.id)));
const nm = n => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const tot = new Map(), run = []; let cur = null;
profile.samples.forEach((id, i) => { const dt = profile.timeDeltas[i] / 1000, n = by.get(id), k = nm(n); self.set(k, (self.get(k) || 0) + dt); const seen = new Set(); for (let q = id; q; q = par.get(q)) { const m = nm(by.get(q)); if (!seen.has(m)) { seen.add(m); tot.set(m, (tot.get(m) || 0) + dt); } }
  if (cur && cur.id === id) cur.ms += dt; else { cur = { id, ms: dt, k }; run.push(cur); } });
const top = (m, n) => [...m].filter(x => !/idle|program|root/.test(x[0])).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => `${Math.round(x[1])} ms  ${x[0]}`).join('\n');
console.log('SELF\n' + top(self, 16) + '\nTOTAL\n' + top(tot, 24));
console.log('LONGEST SINGLE STALLS\n' + run.filter(r => !/idle/.test(r.k)).sort((a, b) => b.ms - a.ms).slice(0, 14).map(r => `${Math.round(r.ms)} ms ${r.k} <- ${nm(by.get(par.get(r.id)) || by.get(r.id))}`).join('\n'));
