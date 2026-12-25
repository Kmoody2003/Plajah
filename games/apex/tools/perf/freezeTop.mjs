// node games/apex/tools/perf/freezeTop.mjs <file.cpuprofile> [n]: the longest unbroken stretches of the game thread, and the functions each was in.
// A stretch is cut where a frame starts or ends: frames that run back to back are not one freeze.
import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync(process.argv[2])), N = Number(process.argv[3] ?? 14), by = new Map(p.nodes.map((n) => [n.id, n])), par = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) par.set(c, n.id);
const nm = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const runs = []; let cur = null, t = 0;
p.samples.forEach((id, i) => {
  const d = p.timeDeltas[i] / 1000, f = by.get(id).callFrame.functionName; t += d;
  if (f === '(idle)' || f === '(program)') { if (cur && (cur.gap += d) > 4) { runs.push(cur); cur = null; } return; }
  let fr = false; for (let x = id; x; x = par.get(x)) { const c = by.get(x).callFrame; if (c.functionName === 'frame' && /region/.test(c.url)) { fr = true; break; } }
  if (cur && (cur.gap > 0.5 || cur.fr !== fr)) { runs.push(cur); cur = null; }
  if (!cur) cur = { at: t, fr, ms: 0, gap: 0, inc: new Map(), self: new Map() };
  cur.gap = 0; cur.ms += d; const top = nm(by.get(id)); cur.self.set(top, (cur.self.get(top) ?? 0) + d);
  const seen = new Set(); for (let x = id; x; x = par.get(x)) { const n = by.get(x); if (!/\/src\/|playkit/.test(n.callFrame.url)) continue; const q = nm(n); if (!seen.has(q)) { seen.add(q); cur.inc.set(q, (cur.inc.get(q) ?? 0) + d); } }
});
if (cur) runs.push(cur);
const best = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([q, v]) => `${Math.round(v)} ${q}`).join(' | ');
for (const [n, f] of [['frames', true], ['work between frames', false]]) { const l = runs.filter((r) => r.fr === f).map((r) => r.ms).sort((a, b) => b - a); console.log(`${n}: ${l.length}, longest ${Math.round(l[0])} ms, over 100 ms ${l.filter((x) => x > 100).length}, over 250 ms ${l.filter((x) => x > 250).length}, over 1 s ${l.filter((x) => x > 1000).length}, median ${Math.round(l.filter((x) => x > 5)[l.filter((x) => x > 5).length >> 1])} ms`); }
for (const r of runs.sort((a, b) => b.ms - a.ms).slice(0, N)) console.log(`${Math.round(r.ms)} ms at ${(r.at / 1000).toFixed(1)}s\n   in: ${best(r.inc, 9)}\n   self: ${best(r.self, 4)}`);
