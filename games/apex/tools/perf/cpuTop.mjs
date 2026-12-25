// node games/apex/tools/perf/cpuTop.mjs <file.cpuprofile> : self and inclusive time by function, from drawTally.mjs --profile
import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync(process.argv[2])), by = new Map(p.nodes.map((n) => [n.id, n])), par = new Map(), self = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) par.set(c, n.id);
let tot = 0; p.samples.forEach((s, i) => { const d = p.timeDeltas[i] / 1000; self.set(s, (self.get(s) ?? 0) + d); tot += d; });
const nm = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`, S = new Map(), I = new Map();
for (const [id, t] of self) { const k = nm(by.get(id)); S.set(k, (S.get(k) ?? 0) + t); const seen = new Set(); for (let x = id; x; x = par.get(x)) { const q = nm(by.get(x)); if (!seen.has(q)) { seen.add(q); I.set(q, (I.get(q) ?? 0) + t); } } }
const show = (m, n, h) => { console.log(h + ` (of ${tot.toFixed(0)} ms)`); for (const [k, t] of [...m].sort((a, b) => b[1] - a[1]).slice(0, n)) console.log(`  ${(t / tot * 100).toFixed(1).padStart(5)}%  ${k}`); };
show(S, 28, 'self'); show(I, 60, 'inclusive');
