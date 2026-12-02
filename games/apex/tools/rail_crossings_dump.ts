// Where the railway meets the roads on the real map: every crossing's kind (level, rail over, road over, rail under) with the clearance, per line.
//   node node_modules/tsx/dist/cli.mjs games/apex/tools/rail_crossings_dump.ts [--all]
import { BOX_CLEAR, layoutRail, overpassPatches, RAIL_OVER_CLEAR, ROAD_OVER_CLEAR } from '../src/sim/rail';
import { profileY } from '../src/sim/railProfile';
import { buildRoadGraph } from '../src/sim/network';
import { featuresToSim } from '../src/sim/data';
import { loadGenRoads, loadHeights, loadMap } from './railData';

const hAt = loadHeights(), data = featuresToSim(loadMap(), loadGenRoads());
const t0 = Date.now();
const net = layoutRail(data.rails, data.stations, hAt, buildRoadGraph(data.roads));
console.log(`laid out in ${Date.now() - t0} ms; ${net.crossings.length} crossings`);
let bad = 0;
for (const l of net.lines) {
  const xs = net.crossings.filter((c) => c.line === l.index), by: Record<string, number> = {};
  for (const c of xs) by[c.kind] = (by[c.kind] ?? 0) + 1;
  const P = l.profile, br = P.bridges.reduce((a, b) => a + (b.to - b.from) * 10, 0), tu = P.tunnels.reduce((a, b) => a + (b.to - b.from) * 10, 0);
  console.log(`\n${l.name}: ${(P.len / 1000).toFixed(1)} km, bridges ${br} m, tunnels ${tu} m;`, JSON.stringify(by));
  console.log('  stops: ' + l.stops.map((s) => `${s.name} @${(s.s / 1000).toFixed(2)} ${P.mode[Math.round(s.s / 10)]}`).join(' | '));
  for (const c of xs) {
    const y = profileY(P, c.s), clear = c.kind === 'railOver' ? y - c.roadY : c.kind === 'railUnder' ? c.roadY - y : c.kind === 'roadOver' ? Math.max(c.roadY, y + ROAD_OVER_CLEAR) - y : y - c.roadY;
    const ok = c.kind === 'railOver' ? clear >= RAIL_OVER_CLEAR - 0.15 : c.kind === 'railUnder' ? clear >= BOX_CLEAR - 0.15 : true;
    if (!ok) bad++;
    if (process.argv.includes('--all') || c.kind !== 'level' || !ok) console.log(`  #${c.id} ${c.kind.padEnd(9)} ${c.roadClass.padEnd(9)} @${(c.s / 1000).toFixed(2)} (${c.x.toFixed(0)}, ${c.z.toFixed(0)}) rail ${y.toFixed(1)} road ${c.roadY.toFixed(1)} clear ${clear.toFixed(1)}${ok ? '' : '  << SHORT'}`);
  }
}
console.log(`\nroad bridges over the railway: ${overpassPatches(net).length}; short clearances: ${bad}`);
