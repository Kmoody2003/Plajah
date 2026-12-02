// Check a routed alignment (tools/data/rail_routes.json) before it goes on the map: length, grade, bridges, tunnels, tightest curves, height range.
//   node node_modules/tsx/dist/cli.mjs games/apex/tools/rail_route_check.ts <route> [maxGrade]
import fs from 'node:fs';
import path from 'node:path';
import { railProfile } from '../src/sim/railProfile';
import { loadHeights } from './railData';

const name = process.argv[2] ?? 'scenic', maxGrade = Number(process.argv[3] ?? 0.04);
const routes = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'data/rail_routes.json'), 'utf8'));
const P = railProfile(routes[name], loadHeights(), { maxGrade, tunnelWater: process.argv[4] === 'tunnel' ? 250 : Infinity });
let worst = 0; for (let i = 1; i < P.y.length; i++) worst = Math.max(worst, Math.abs(P.y[i] - P.y[i - 1]) / 10);
console.log(`${name}: ${(P.len / 1000).toFixed(1)} km, rail ${Math.min(...P.y).toFixed(0)}..${Math.max(...P.y).toFixed(0)} m, steepest ${(worst * 100).toFixed(2)} %`);
for (const b of P.bridges) console.log(`  bridge ${b.from * 10}..${b.to * 10} m (${(b.to - b.from) * 10} m) at x ${Math.round(P.pts[b.from][0])} z ${Math.round(P.pts[b.from][1])}, deck ${P.y[(b.from + b.to) >> 1].toFixed(0)} over ground ${Math.min(...P.g.slice(b.from, b.to + 1)).toFixed(0)}${b.water ? ' (water)' : ''}`);
for (const t of P.tunnels) console.log(`  tunnel ${t.from * 10}..${t.to * 10} m (${(t.to - t.from) * 10} m) at x ${Math.round(P.pts[t.from][0])} z ${Math.round(P.pts[t.from][1])}, cover ${Math.max(...P.g.slice(t.from, t.to + 1).map((g, k) => g - P.y[t.from + k])).toFixed(0)} m`);
const slow = P.vmax.map((v, i) => ({ v, i })).filter((q) => q.v < 15);
const runs: { a: number; b: number; v: number }[] = [];
for (const q of slow) { const r = runs[runs.length - 1]; if (r && q.i - r.b <= 2) { r.b = q.i; r.v = Math.min(r.v, q.v); } else runs.push({ a: q.i, b: q.i, v: q.v }); }
for (const r of runs) console.log(`  curve ${r.a * 10} m: ${Math.round(r.v * 3.6)} km/h (R ~${Math.round(r.v * r.v / 0.9)} m) at x ${Math.round(P.pts[r.a][0])} z ${Math.round(P.pts[r.a][1])}`);
const cut = P.y.map((y, i) => P.g[i] - y), fill = P.y.map((y, i) => y - P.g[i]);
console.log(`  deepest cutting ${Math.max(...cut.filter((_, i) => P.mode[i] === 'ground')).toFixed(1)} m, highest bank ${Math.max(...fill.filter((_, i) => P.mode[i] === 'ground')).toFixed(1)} m`);
