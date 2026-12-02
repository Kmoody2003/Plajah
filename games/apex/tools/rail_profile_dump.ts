// Print a rail line's ground / rail height profile:  node node_modules/tsx/dist/cli.mjs games/apex/tools/rail_profile_dump.ts <name fragment> [step m]
import { railProfile } from '../src/sim/railProfile';
import { loadHeights, loadSimData } from './railData';

const hAt = loadHeights();          // height2.u16: the hi-res map, north lands included
const data = loadSimData();
const frag = process.argv[2] ?? 'main', step = Number(process.argv[3] ?? 250);
const line = data.rails.find((r) => (r.name ?? r.id).toLowerCase().includes(frag.toLowerCase()) || r.id.includes(frag))!;
const P = railProfile(line.pts, hAt);
console.log(line.id, 'len', P.len);
for (let i = 0; i < P.pts.length; i += Math.round(step / 10)) console.log(String(i * 10).padStart(6), `x ${Math.round(P.pts[i][0])} z ${Math.round(P.pts[i][1])}`.padEnd(20), 'ground', P.g[i].toFixed(1).padStart(6), 'rail', P.y[i].toFixed(1).padStart(6), P.mode[i]);
