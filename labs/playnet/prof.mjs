// CPU profile of the open test page: the longest frames and what filled them.   node labs/playnet/prof.mjs <seconds> [port]
import { chromium } from 'playwright';
const [secs = '10', port = '9334'] = process.argv.slice(2);
const b = await chromium.connectOverCDP(`http://127.0.0.1:${port}`), p = b.contexts().flatMap(c => c.pages())[0], c = await p.context().newCDPSession(p);
await c.send('Profiler.enable'); await c.send('Profiler.setSamplingInterval', { interval: 1000 });
await p.evaluate(() => { window.__fr = []; let l = performance.now(), on = true; window.__stopFr = () => { on = false; }; const f = () => { const n = performance.now(); window.__fr.push(n - l); l = n; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); });
await c.send('Profiler.start'); await new Promise(r => setTimeout(r, +secs * 1000));
const { profile } = await c.send('Profiler.stop'); const fr = await p.evaluate(() => { window.__stopFr(); return window.__fr; });
fr.sort((a, z) => z - a); console.log('frames', fr.length, 'fps', (fr.length / +secs).toFixed(1), 'longest', fr.slice(0, 6).map(x => Math.round(x)).join(' '));
const by = new Map(profile.nodes.map(n => [n.id, n])), par = new Map(); for (const n of profile.nodes) for (const k of n.children ?? []) par.set(k, n.id);
const self = new Map(), incl = new Map();
profile.samples.forEach((id, i) => { const d = (profile.timeDeltas[i] ?? 0) / 1000; const nm = x => { const f = by.get(x).callFrame; return `${f.functionName || '(anon)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; }; const s = nm(id); self.set(s, (self.get(s) ?? 0) + d); const seen = new Set(); for (let x = id; x; x = par.get(x)) { const k = nm(x); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + d); } } });
const top = (m, n) => [...m].sort((a, z) => z[1] - a[1]).slice(0, n).map(([k, v]) => `${Math.round(v)}ms ${k}`).join('\n');
console.log('SELF\n' + top(self, 12)); console.log('INCLUSIVE\n' + top(incl, 32)); process.exit(0);
