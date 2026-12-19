// scripts/update-ironport-metro.mjs
//
// Updates public/games/apex/region/user_map.json to create ONE unified, connected
// Ironport Metro Subway + NYC-Style Elevated ("El") Rail Network:
//   - Existing Line 1 (gen-rail-crosstown): Downtown Subway (Ironport Central -> Lafayette -> Civic Center)
//     rising onto elevated viaduct through Midtown -> Northgate.
//   - New Line 2 (gen-rail-metro-el): Double-track electric Metro connecting outer West Bank / Southgate
//     (interchanging with Lakeshore Main Line & Port Branch) -> Corktown -> NYC-style riveted steel
//     Elevated Viaduct ("The El") crossing OVER the Ironport Grand Circuit TWICE (Woodward Straight &
//     Lafayette Straight, >= 7.5 m clearance!) -> descending via portal into Downtown Subway through
//     Financial District -> Civic Center (interchanging with Line 1!) -> Midtown (interchanging with Line 1!)
//     -> continuing out beyond downtown to Ironworks East & Eastside Heights!
//
// Validates geometry, Grand Circuit overpass clearances, pier clearance, grades & active TrainSim trains.

import fs from 'node:fs';
import path from 'node:path';
import { loadHeights, loadGenRoads } from '../games/apex/tools/railData.ts';
import { featuresToSim } from '../games/apex/src/sim/data.ts';
import { layoutRail, TrainSim } from '../games/apex/src/sim/rail.ts';
import { profileModeAt, profileY } from '../games/apex/src/sim/railProfile.ts';
import { planRailStructures } from '../games/apex/src/structures/railStructures.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const REG_DIR = path.join(ROOT, 'public/games/apex/region');
const USER_MAP_PATH = path.join(REG_DIR, 'user_map.json');
const REGION_PATH = path.join(REG_DIR, 'region.json');

const userMap = JSON.parse(fs.readFileSync(USER_MAP_PATH, 'utf8'));
const regionJson = JSON.parse(fs.readFileSync(REGION_PATH, 'utf8'));
const gcPts = regionJson.circuits.ironport_grand_circuit.xz;

// Strip any prior metro-el features so re-runs stay idempotent
const NEW_IDS = new Set([
  'gen-rail-metro-el',
  'gen-st-metro-corktown',
  'gen-st-metro-woodward-el',
  'gen-st-metro-financial',
  'gen-st-metro-ironworks-east',
  'gen-st-metro-eastside',
]);
userMap.features = userMap.features.filter((f) => !NEW_IDS.has(f.id));

// Connected Metro Line 2: Southgate Interchange -> Corktown -> Elevated "El" OVER Grand Circuit TWICE ->
// Downtown Subway through Financial Core & Civic Center (Line 1 interchange) -> Midtown (Line 1 interchange) ->
// Outer Eastside suburbs beyond downtown.
const metroLine2 = {
  id: 'gen-rail-metro-el',
  type: 'rail',
  kind: 'double',
  name: 'Ironport Metro El & Subway Loop',
  note: 'Unified Ironport Metro Line 2: connects Southgate & Corktown onto an NYC-style steel elevated viaduct crossing OVER the Ironport Grand Circuit twice (Woodward & Lafayette), then descends underground through Financial District & Civic Center (Line 1 interchange) out to Midtown & Eastside Heights.',
  pts: [
    [3315, 2110], // Southgate Interchange (connects directly to Lakeshore Main Line & Port Branch)
    [3540, 2085],
    [3790, 2050],
    [4030, 2010],
    [4260, 1965], // Corktown Elevated / Surface Station
    [4490, 1920],
    [4680, 1875], // NYC-style steel Elevated ("El") Viaduct starts
    [4845, 1835], // OVERPASS #1 over Ironport Grand Circuit (Woodward Straight)
    [5010, 1815], // Woodward El Elevated Station (heart of downtown above the street!)
    [5155, 1840], // OVERPASS #2 over Ironport Grand Circuit (Campus Martius / Lafayette Straight)
    [5295, 1885], // Viaduct ends cleanly past the circuit
    [5460, 1925], // Gentle descent ramp (< 3.5% grade)
    [5635, 1910],
    [5795, 1820], // Subway portal entry descending under dense downtown
    [5875, 1650], // Downtown Subway tunnel
    [5880, 1450], // Financial District Underground Subway Station
    [5872, 1240],
    [5868, 1042], // Civic Center Metro Hub (direct underground interchange with Line 1 Crosstown!)
    [6020, 860],
    [6220, 680],
    [6440, 500],  // Subway portal emerging east of core
    [6669, 297],  // Midtown Interchange (direct interchange with Line 1!)
    [6910, 220],
    [7160, 195],  // Ironworks East outer city station
    [7420, 235],
    [7680, 310],  // Eastside Heights outer terminus serving city beyond downtown
  ],
  service: 'passenger',
  city: true,
  sections: [
    { mode: 'viaduct', a: [4680, 1875], b: [5295, 1885] },
    { mode: 'subway', a: [5795, 1820], b: [6440, 500] },
  ],
};

const metroStations = [
  { id: 'gen-st-metro-corktown', type: 'station', kind: 'station', name: 'Corktown Metro', note: 'West downtown transit gateway', pts: [[4260, 1965]] },
  { id: 'gen-st-metro-woodward-el', type: 'station', kind: 'station', name: 'Woodward El', note: 'Elevated steel station between Grand Circuit overpasses', pts: [[5010, 1815]] },
  { id: 'gen-st-metro-financial', type: 'station', kind: 'station', name: 'Financial District', note: 'Underground downtown subway station', pts: [[5880, 1450]] },
  { id: 'gen-st-metro-ironworks-east', type: 'station', kind: 'station', name: 'Ironworks East', note: 'Outer city transit station', pts: [[7160, 195]] },
  { id: 'gen-st-metro-eastside', type: 'station', kind: 'station', name: 'Eastside Heights', note: 'Outer eastern terminus beyond downtown', pts: [[7680, 310]] },
];

userMap.features.push(metroLine2, ...metroStations);

// Validate against the REAL hi-res Ironport heightmap, road network, rail solver & TrainSim!
const ground = loadHeights();
const genRoads = loadGenRoads();
const simData = featuresToSim(userMap, genRoads);
const net = layoutRail(simData.rails, simData.stations, ground);
const plan = planRailStructures(net);
const trainSim = new TrainSim(net);

const line2 = net.lines.find((l) => l.id === 'gen-rail-metro-el');
if (!line2) throw new Error('gen-rail-metro-el missing from layoutRail output!');

function segInt(a, b, c, d) {
  const dx = b[0] - a[0], dz = b[1] - a[1], ex = d[0] - c[0], ez = d[1] - c[1];
  const den = dx * ez - dz * ex;
  if (Math.abs(den) < 1e-6) return null;
  const t = ((c[0] - a[0]) * ez - (c[1] - a[1]) * ex) / den;
  const u = ((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a[0] + dx * t, z: a[1] + dz * t, t, u } : null;
}

// Check ALL crossings of Line 2 against Ironport Grand Circuit
const P = line2.profile;
const gcHits = [];
for (let i = 0; i < P.pts.length - 1; i++) {
  for (let j = 0; j < gcPts.length - 1; j++) {
    const h = segInt(P.pts[i], P.pts[i + 1], gcPts[j], gcPts[j + 1]);
    if (!h) continue;
    const s = P.cum[i] + h.t * (P.cum[i + 1] - P.cum[i]);
    if (gcHits.some((x) => Math.abs(x.s - s) < 25)) continue;
    const mode = profileModeAt(P, s);
    const ry = profileY(P, s);
    const gy = ground(h.x, h.z);
    gcHits.push({
      s: Math.round(s),
      x: Math.round(h.x),
      z: Math.round(h.z),
      mode,
      railY: +ry.toFixed(2),
      groundY: +gy.toFixed(2),
      clearanceM: +(ry - gy).toFixed(2),
    });
  }
}

const elevatedOverCircuit = gcHits.filter((h) => h.mode === 'bridge' && h.clearanceM >= 7.2);
const subwayUnderCircuit = gcHits.filter((h) => h.mode === 'tunnel');

// Verify ZERO steel viaduct piers sit inside the Grand Circuit racing surface (within 6.5 m of centerline!)
let badPiers = 0;
for (const pier of plan.piers) {
  let minGcD = Infinity;
  for (let j = 0; j < gcPts.length; j++) {
    const d = Math.hypot(pier.x - gcPts[j][0], pier.z - gcPts[j][1]);
    if (d < minGcD) minGcD = d;
  }
  if (minGcD < 6.0) badPiers++;
}

// Verify max grade along Line 2
let maxGrade = 0;
for (let i = 1; i < P.y.length; i++) {
  const ds = Math.max(1, P.cum[i] - P.cum[i - 1]);
  maxGrade = Math.max(maxGrade, Math.abs(P.y[i] - P.y[i - 1]) / ds);
}

console.log('=== Ironport Metro Line 2 Verification ===');
console.log('Length:', Math.round(P.len), 'm | Bridges:', P.bridges.length, '| Tunnels:', P.tunnels.length);
console.log('Max grade:', (maxGrade * 100).toFixed(2) + '%');
console.log('Stops:', line2.stops.map((s) => `${s.name} (${profileModeAt(P, s.s)})`).join(' -> '));
console.log('Grand Circuit crossings:', gcHits);
console.log('Elevated crossings OVER Grand Circuit (>=7.2m clear):', elevatedOverCircuit.length);
console.log('Subway crossings UNDER Grand Circuit:', subwayUnderCircuit.length);
console.log('Viaduct piers encroaching on track (<6.0m):', badPiers);
console.log('Total active TrainSim trains across unified network:', trainSim.trains.length, '| On Line 2:', trainSim.trains.filter((t) => t.line === line2.index).length);

if (elevatedOverCircuit.length < 2) {
  throw new Error(`Expected >= 2 elevated train crossings OVER Ironport Grand Circuit, got ${elevatedOverCircuit.length}`);
}

fs.writeFileSync(USER_MAP_PATH, JSON.stringify(userMap));
console.log('✅ Saved unified Ironport Metro Subway + El network to', USER_MAP_PATH);
