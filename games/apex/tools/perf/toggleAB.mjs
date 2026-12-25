// Any one switch on and off in one running game, in alternating blocks, so machine load and streaming state are the same for both.
//   node games/apex/tools/perf/toggleAB.mjs <outDir> <query> "<page expression taking on>"     e.g. "(on) => { window.fastBindings.enabled = on; }"
const [outDir = 'D:/plajah-tmp/perf', query = 'tier=high', setter = '() => {}'] = process.argv.slice(2);
const expr = `(async () => { const med = (a) => a.sort((x, y) => x - y)[a.length >> 1]; const apply = ${setter};
  const block = (n) => new Promise((res) => { const T = window.__tally; T.time = true; const cpu = [], fr = []; let prev = T.cpu, t = performance.now(), i = 0; const f = () => { const now = performance.now(); if (i > 0) { cpu.push(T.cpu - prev); fr.push(now - t); } prev = T.cpu; t = now; if (++i <= n) requestAnimationFrame(f); else { T.time = false; res([med(cpu), med(fr)]); } }; requestAnimationFrame(f); });
  const out = { off: [], on: [] };
  for (let r = 0; r < 8; r++) for (const k of r % 2 ? ['on', 'off'] : ['off', 'on']) { await apply(k === 'on'); await block(6); out[k].push(await block(40)); }
  const sum = (k) => ({ cpu: +med(out[k].map((b) => b[0])).toFixed(1), frame: +med(out[k].map((b) => b[1])).toFixed(1), blocks: out[k].map((b) => +b[0].toFixed(0)) });
  await apply(true);
  return { off: sum('off'), on: sum('on') }; })()`;
const { spawnSync } = await import('node:child_process');
const r = spawnSync(process.execPath, [new URL('./drawTally.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), 'tg', query, `--outDir=${outDir}`, '--full', '--spots=hero-block,circuit-66', `--eval=${expr}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
for (const l of (r.stdout + r.stderr).split('\n')) if (/draws\/frame|eval|queue|rror/.test(l)) console.log(l.slice(0, 900));
