// Shared pages on and off in one running game, in alternating blocks, so machine load and streaming state are the same for both.
//   node games/apex/tools/perf/pagesAB.mjs <outDir> [query]     (needs the apex-steady server; opens with citypages=ab, which keeps both forms of the city)
import fs from 'node:fs';
const base = fs.readFileSync(new URL('./drawTally.mjs', import.meta.url), 'utf8');
const [outDir = 'D:/plajah-tmp/perf', query = 'tier=high&paged=1'] = process.argv.slice(2);
// reuse drawTally's launch + boot by running it with an --eval that does the blocks
const expr = `(async () => { const med = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  const block = (n) => new Promise((res) => { const T = window.__tally; T.time = true; const cpu = [], fr = []; let prev = T.cpu, t = performance.now(), i = 0; const f = () => { const now = performance.now(); if (i > 0) { cpu.push(T.cpu - prev); fr.push(now - t); } prev = T.cpu; t = now; if (++i <= n) requestAnimationFrame(f); else { T.time = false; res([med(cpu), med(fr)]); } }; requestAnimationFrame(f); });
  const set = async (city, scenery) => { window.cityCells.usePages = city; window.pagedSet(scenery); await block(6); };
  const AB = /citypages=ab/.test(location.search), out = { none: [], city: [], both: [] };
  for (let r = 0; r < 6; r++) for (const [k, c, s] of AB ? [['none', false, false], ['city', true, false], ['both', true, true]] : [['none', false, false], ['both', false, true]]) { await set(c, s); out[k].push(await block(40)); }
  const sum = (k) => ({ cpu: +med(out[k].map((b) => b[0])).toFixed(1), frame: +med(out[k].map((b) => b[1])).toFixed(1), blocks: out[k].map((b) => +b[0].toFixed(0)) });
  await set(true, true);
  return { none: sum('none'), city: AB ? sum('city') : null, both: sum('both'), scenery: window.pagedScenery(), pages: window.chunkPagesStats, cityPages: window.cityCells.drawCalls }; })()`;
const { spawnSync } = await import('node:child_process');
const r = spawnSync(process.execPath, [new URL('./drawTally.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), 'ab', query, `--outDir=${outDir}`, '--full', '--spots=hero-block,circuit-66', `--eval=${expr}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
for (const l of (r.stdout + r.stderr).split('\n')) if (/draws\/frame|eval|queue|rror/.test(l)) console.log(l.slice(0, 900));
void base;
