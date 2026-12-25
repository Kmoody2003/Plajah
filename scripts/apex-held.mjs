// Runs the circuit probe or an autopilot lap (the same code as apex-probe-circuits.mjs / apex-lapdrive.mjs) in the page scripts/apex-hold.mjs keeps open.
// usage: node scripts/apex-held.mjs <jobDir> probe id[,id]      |      node scripts/apex-held.mjs <jobDir> lap id [maxSeconds]
import fs from 'node:fs';
const [dir, what, ids, max = '100'] = process.argv.slice(2), tEnd = Date.now() + (+max + 8) * 1000, here = new URL('.', import.meta.url);
const run = async (js) => { const id = 'h' + Date.now() + Math.random().toString(36).slice(2, 5); fs.writeFileSync(`${dir}/${id}.tmp`, JSON.stringify({eval: js})); fs.renameSync(`${dir}/${id}.tmp`, `${dir}/${id}.job.json`); const d = `${dir}/${id}.done.json`; while (!fs.existsSync(d)) { if (Date.now() > tEnd + 20000) { console.log('no answer'); process.exit(2); } await new Promise((r) => setTimeout(r, 100)); } const r = JSON.parse(fs.readFileSync(d, 'utf8')); fs.unlinkSync(d); if (r?.error) { console.log(r.error); process.exit(1); } return r; };
const body = (file, from, to) => { const s = fs.readFileSync(new URL(file, here), 'utf8').replace(/\r\n/g, '\n'), i = s.indexOf(from); return s.slice(i + from.length, s.indexOf(to, i)); };
if (what === 'probe') {
  const js = body('apex-probe-circuits.mjs', 'const res = await page.evaluate(', '\n}, only);') + '\n}', r = await run(`(${js})(${JSON.stringify(ids.split(','))})`);
  for (const id of r.ids) { const g = r.ground[id], h = r.hits[id] ?? {}; console.log(`${id}: ${g.samples * 2} m, ${g.steps.length} steps ${JSON.stringify(g.steps.slice(0, 4))}, ${g.steep.length} too steep ${JSON.stringify(g.steep.slice(0, 4))}, ${Object.keys(h).length} kinds of object on the road`); for (const [n, e] of Object.entries(h).sort((a, b) => b[1].n - a[1].n).slice(0, 10)) console.log(`   ${e.n}  ${n.slice(0, 80)}  ${JSON.stringify(e.at.slice(0, 3))}`); }
} else {
  await run(`window.regionViewer.cam(); window.regionViewer.startDrive(${JSON.stringify(ids)}); new Promise((k) => setTimeout(k, 3000))`);
  await run(`(${body('apex-lapdrive.mjs', 'process.exit(1); }\nawait page.evaluate(', '\n});') + '\n}'})()`);
  let s; do { await new Promise((r) => setTimeout(r, 3000)); s = await run(`(() => { const s = window.__lap, d = window.regionViewer.drive(); return {i: s.i, done: s.done, t: s.t, maxOff: s.maxOff, offRuns: s.offRuns, maxDy: s.maxDy, maxAt: s.maxAt, meanDy: s.sumDy / Math.max(1, s.cnt), stalls: s.stalls, n: d ? window.regionViewer.meta.circuits[d.circuitId]?.xz.length : -1, log: s.log.slice(-6), fps: window.__fpsNow}; })()`); } while (!s.done && Date.now() < tEnd);
  console.log(ids, JSON.stringify(s));
}
