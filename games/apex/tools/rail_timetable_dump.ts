// The railway on the real map: lines, stops, run times, the day's trips and a departure board.
//   node node_modules/tsx/dist/cli.mjs games/apex/tools/rail_timetable_dump.ts [HH:MM] [station id]
import { layoutRail, TrainSim } from '../src/sim/rail';
import { clockText } from '../src/sim/timetable';
import { loadHeights, loadSimData } from './railData';

const data = loadSimData(), hAt = loadHeights();
const net = layoutRail(data.rails, data.stations, hAt, null);
const [hh, mm] = (process.argv[2] ?? '08:00').split(':').map(Number);
const sim = new TrainSim(net, 1, hh * 3600 + (mm || 0) * 60);
for (const l of net.lines) {
  const P = l.profile, br = P.bridges.reduce((a, b) => a + (b.to - b.from) * 10, 0), tu = P.tunnels.reduce((a, b) => a + (b.to - b.from) * 10, 0);
  const grade = Math.max(...P.y.slice(1).map((y, i) => Math.abs(y - P.y[i]) / 10));
  console.log(`\n${l.name} (${l.kind}, ${l.service}) ${(P.len / 1000).toFixed(1)} km, bridges ${br} m, tunnels ${tu} m, max grade ${(grade * 100).toFixed(1)} %, top ${Math.max(...P.y).toFixed(0)} m`);
  console.log('  stops: ' + l.stops.map((s) => `${s.name} [${s.kind}] @${(s.s / 1000).toFixed(1)}`).join(' | '));
  const day = sim.tripsOn(0).filter((t) => t.line === l.index);
  for (const kind of ['passenger', 'freight'] as const) {
    const t = day.find((x) => x.kind === kind && x.dir === 1); if (!t) continue;
    console.log(`  ${kind}: ${day.filter((x) => x.kind === kind).length} trips/day; ${t.serviceNo} ${t.name}: ` + t.calls.map((c, k) => `${l.stops[c].name} ${clockText(k ? t.arr[k] : t.dep[k])}`).join(' → '));
  }
}
let worst = 0, worstWho = '';
for (let i = 0; i < 4 * 3600; i++) { sim.step(1); for (const t of sim.trains) if (t.delay > worst) { worst = t.delay; worstWho = `${t.serviceNo} on ${net.lines[t.line].name}`; } }
console.log(`
worst delay over 4 h: ${Math.round(worst)} s (${worstWho})`);
console.log(`\nat ${clockText(sim.now)}: ${sim.trains.length} trains running`);
const st = process.argv[3] ?? sim.stations().find((s) => s.kind === 'station')!.id;
console.log(`departures from ${st}:`);
for (const d of sim.departures(st, 8)) console.log(`  ${clockText(d.time)}  ${d.dest.padEnd(26)} ${d.serviceNo.padEnd(8)} plat ${d.platform}  ${d.status}${d.status === 'late' ? ' exp ' + clockText(d.expected) : ''}`);
const late = sim.trains.filter((t) => t.delay > 120).length;
console.log(`late (>2 min): ${late}`);
