// Several settings of one running game, in turn, block by block, so machine load and streaming state are the same for all (toggleAB.mjs for more than two).
//   node games/apex/tools/perf/toggleN.mjs <outDir> <query> "<page expression taking the setting's number>" <how many> [--url=…] [--spots=hero-block]
import { spawnSync } from 'node:child_process';
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split(/=(.*)/s))), [outDir, query, setter, n = '3'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const expr = `(async () => { const N = ${+n}, med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], apply = ${setter}, T = window.__tally, q = regionViewer.renderer.backend.device.queue; T.time = true;
  const block = (n) => new Promise((res) => { const cpu = [], fr = []; let prev = T.cpu, t = performance.now(), i = 0; const f = () => { const now = performance.now(); if (i > 0) { cpu.push(T.cpu - prev); fr.push(now - t); } prev = T.cpu; t = now; if (++i > n) res([med(cpu), med(fr)]); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const out = Array.from({ length: N }, () => []); for (let r = 0; r < 6; r++) for (let j = 0; j < N; j++) { const k = r % 2 ? N - 1 - j : j; await apply(k); await block(6); out[k].push(await block(24)); }
  T.time = false; return out.map((o, k) => ({ setting: k, renderMs: +med(o.map((b) => b[0])).toFixed(1), frameMs: +med(o.map((b) => b[1])).toFixed(1), blocks: o.map((b) => Math.round(b[1])) })); })()`;
const r = spawnSync(process.execPath, [new URL('./drawTally.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), flags.tag ?? 'tn', query, `--outDir=${outDir}`, '--full', `--spots=${flags.spots ?? 'hero-block'}`, `--eval=${expr}`, ...(flags.url ? [`--url=${flags.url}`] : [])], { encoding: 'utf8', maxBuffer: 64e6 });
for (const l of (r.stdout + r.stderr).split('\n')) if (/draws\/frame|eval|queue|rror/.test(l)) console.log(l.slice(0, 1200));
