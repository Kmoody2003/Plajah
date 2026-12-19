// scripts/plan-cultural-district.mjs
//
// Persistent Arts, Culture, Entertainment & Civic Riverfront Urban Planner.
// Places ALL 80 unique Plajah cultural/museum/opera/conservatory/pier/theater/villa buildings
// cleanly along the 4 Civic Riverfront sectors (opera_marina, museum_gardens, amphitheatre_beach, parklands)
// AND generates the new Short Riverwalk Arts Street Course (`civic_short_circuit.json`, ~1.9 km)!
// Enforces strict water (h >= 2.8), circuit clearance, rail clearance, existing tower/industrial clearance,
// and non-overlap OBB spacing.
//
// Output:
//   - public/games/apex/region/cultural_architecture_plan.json
//   - public/games/apex/region/civic_short_circuit.json
// Usage: npx tsx scripts/plan-cultural-district.mjs

import fs from 'node:fs';
import path from 'node:path';
import { getCulturalCatalog80 } from '../services/architecture/culturalCatalog.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const REG_DIR = path.join(ROOT, 'public/games/apex/region');

const civicPlan = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'civic_riverfront.json'), 'utf8'));
const civicCirc = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'civic_circuit.json'), 'utf8'));
const towerPlan = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'ironport_architecture_plan.json'), 'utf8'));
const indPlan = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'industrial_architecture_plan.json'), 'utf8'));
const userMap = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'user_map.json'), 'utf8'));
const hMeta = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'height2.json'), 'utf8'));
const hBuf = fs.readFileSync(path.join(REG_DIR, 'height2.u16'));
const hU16 = new Uint16Array(hBuf.buffer, hBuf.byteOffset, Math.floor(hBuf.byteLength / 2));

function hAt(x, z) {
  const ix = Math.max(0, Math.min(hMeta.w - 1, Math.round((x - hMeta.ox) / hMeta.mpp + hMeta.w / 2)));
  const iz = Math.max(0, Math.min(hMeta.h - 1, Math.round((z - hMeta.oz) / hMeta.mpp + hMeta.h / 2)));
  return hMeta.min + (hU16[iz * hMeta.w + ix] / 65535) * (hMeta.max - hMeta.min);
}

// Compute shore frames pointing INLAND (away from water!)
const shore = civicPlan.shore;
const frames = shore.map((p, i) => {
  const a = shore[Math.max(0, i - 1)];
  const b = shore[Math.min(shore.length - 1, i + 1)];
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const L = Math.hypot(dx, dz) || 1;
  const tx = dx / L, tz = dz / L;
  // Compare height +45 m left vs right to guarantee nx, nz points strictly INLAND
  let nx = -tz, nz = tx;
  const hPos = hAt(p[0] + nx * 45, p[1] + nz * 45);
  const hNeg = hAt(p[0] - nx * 45, p[1] - nz * 45);
  if (hNeg > hPos) { nx = -nx; nz = -nz; }
  return { x: p[0], z: p[1], tx, tz, nx, nz };
});

function frameAtZ(z) {
  let best = frames[0];
  for (const f of frames) if (Math.abs(f.z - z) < Math.abs(best.z - z)) best = f;
  return best;
}

// Build smooth Short Riverwalk Arts Street Course (~1.95 km) hugging the Civic Parklands & Waterfront Arts Promenade!
// Runs inland boulevard north-to-south, sweeps down to waterfront boardwalk, hugs the river, loops cleanly back!
{
  const rawLoop = [];
  const zMin = -420, zMax = 380;
  for (let z = zMin; z <= zMax; z += 40) {
    const f = frameAtZ(z);
    rawLoop.push([+(f.x + f.nx * 56).toFixed(1), +(f.z + f.nz * 56).toFixed(1)]);
  }
  for (let z = zMax; z >= zMin; z -= 40) {
    const f = frameAtZ(z);
    const bulge = 175 + Math.sin(((z - zMin) / (zMax - zMin)) * Math.PI) * 35;
    rawLoop.push([+(f.x + f.nx * bulge).toFixed(1), +(f.z + f.nz * bulge).toFixed(1)]);
  }
  // Smooth closed loop twice with Chaikin-style averaging for racing flow
  let loop = rawLoop;
  for (let pass = 0; pass < 3; pass++) {
    loop = loop.map((p, i) => {
      const prev = loop[(i - 1 + loop.length) % loop.length];
      const next = loop[(i + 1) % loop.length];
      return [
        +(prev[0] * 0.25 + p[0] * 0.5 + next[0] * 0.25).toFixed(1),
        +(prev[1] * 0.25 + p[1] * 0.5 + next[1] * 0.25).toFixed(1),
      ];
    });
  }
  let len = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    len += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const shortOut = {
    name: 'Riverwalk Arts Short Course',
    kind: 'road_course',
    layout: 'Short civic parklands, boardwalk & arts district street sprint',
    length_m: Math.round(len),
    xz: loop,
  };
  fs.writeFileSync(path.join(REG_DIR, 'civic_short_circuit.json'), JSON.stringify(shortOut, null, 2));
  console.log('Saved civic_short_circuit.json:', shortOut.length_m, 'm,', loop.length, 'pts');
}

const shortCirc = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'civic_short_circuit.json'), 'utf8'));

function densifyClosed(xz, step = 12) {
  const out = [];
  for (let i = 0; i < xz.length; i++) {
    const a = xz[i], b = xz[(i + 1) % xz.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

const civPts = densifyClosed(civicCirc.xz, 12);
const shortPts = densifyClosed(shortCirc.xz, 12);
const railLines = (userMap.features || []).filter((f) => f.type === 'rail' && Array.isArray(f.pts));

function minDist(pts, x, z) {
  let bd = Infinity;
  for (const p of pts) {
    const d = Math.hypot(p[0] - x, p[1] - z);
    if (d < bd) bd = d;
  }
  return bd;
}

function nearRail(x, z, pad) {
  for (const rl of railLines) {
    const pts = rl.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < pad) return true;
    }
  }
  return false;
}

const obstacles = [
  ...(towerPlan.towers || []).map((t) => ({ x: t.x, z: t.z, r: Math.hypot(t.w, t.d) * 0.5 + 3 })),
  ...(indPlan.buildings || []).map((b) => ({ x: b.x, z: b.z, r: Math.hypot(b.w, b.d) * 0.5 + 4 })),
];

const sectorBounds = Object.fromEntries(civicPlan.sectors.filter((s) => !s.promenadeOnly).map((s) => [s.id, s.z]));
const anchors = [];
for (const [secId, [z0, z1]] of Object.entries(sectorBounds)) {
  for (let z = z0 + 20; z <= z1 - 20; z += 28) {
    const f = frameAtZ(z);
    for (const off of [38, 72, 112, 158, 210, 268, 330, 395, 465, 540, 620]) {
      const ax = f.x + f.nx * off;
      const az = f.z + f.nz * off;
      anchors.push({
        sector: secId,
        x: ax,
        z: az,
        rotY: Math.atan2(-f.nx, -f.nz), // face the waterfront / promenade (+Z)!
        off,
      });
    }
  }
}

function overlapObb(a, b, margin = 4.5) {
  const ax = [[a.c, -a.s], [a.s, a.c]];
  const bx = [[b.c, -b.s], [b.s, b.c]];
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const [ux, uz] of [...ax, ...bx]) {
    const ra = (a.hw + margin) * Math.abs(ax[0][0] * ux + ax[0][1] * uz) + (a.hd + margin) * Math.abs(ax[1][0] * ux + ax[1][1] * uz);
    const rb = (b.hw + margin) * Math.abs(bx[0][0] * ux + bx[0][1] * uz) + (b.hd + margin) * Math.abs(bx[1][0] * ux + bx[1][1] * uz);
    if (Math.abs(dx * ux + dz * uz) > ra + rb) return false;
  }
  return true;
}

function validSpot(x, z, hw, hd, rotY, maxSlope = 8.0) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  let lo = Infinity, hi = -Infinity;
  for (const [lx, lz] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [0, 0]]) {
    const wx = x + lx * c + lz * s;
    const wz = z - lx * s + lz * c;
    const gy = hAt(wx, wz);
    if (gy < 2.8) return false;
    lo = Math.min(lo, gy);
    hi = Math.max(hi, gy);
    if (minDist(civPts, wx, wz) < 15.5) return false;
    if (minDist(shortPts, wx, wz) < 15.5) return false;
  }
  if (hi - lo > maxSlope) return false;
  const rad = Math.hypot(hw, hd);
  if (nearRail(x, z, Math.max(12, rad * 0.45 + 9))) return false;
  if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + rad)) return false;
  return true;
}

const cat = getCulturalCatalog80();
const placed = [];
const placedObbs = [];
const unplaced = [];

for (const spec of cat) {
  const hw = spec.w * 0.5 + 1.5;
  const hd = spec.d * 0.5 + 1.5;
  const sorted = [...anchors].sort((a, b) => {
    const sa = (a.sector === spec.sector ? 0 : 400) + a.off * 0.8 + ((spec.recipe.seed + Math.round(a.z)) % 29);
    const sb = (b.sector === spec.sector ? 0 : 400) + b.off * 0.8 + ((spec.recipe.seed + Math.round(b.z)) % 29);
    return sa - sb;
  });
  let ok = false;
  for (const [maxSlope, margin] of [[7.5, 4.5], [11.5, 2.5], [16.0, 1.5]]) {
    for (const a of sorted) {
      const obb = { x: a.x, z: a.z, hw, hd, c: Math.cos(a.rotY), s: Math.sin(a.rotY) };
      if (placedObbs.some((o) => overlapObb(o, obb, margin))) continue;
      if (!validSpot(a.x, a.z, hw, hd, a.rotY, maxSlope)) continue;
      placedObbs.push(obb);
      placed.push({
        id: spec.id,
        slug: spec.slug,
        sector: a.sector,
        name: spec.name,
        archetype: spec.archetype,
        x: +a.x.toFixed(2),
        z: +a.z.toFixed(2),
        rotY: +a.rotY.toFixed(4),
        w: spec.w,
        d: spec.d,
        h: spec.h,
        circuitDist: +Math.min(minDist(civPts, a.x, a.z), minDist(shortPts, a.x, a.z)).toFixed(1),
        recipe: spec.recipe,
      });
      ok = true;
      break;
    }
    if (ok) break;
  }
  if (!ok) unplaced.push(spec.id);
}

const out = {
  version: 1,
  persistent: true,
  stats: {
    totalBuildings: placed.length,
    unplaced: unplaced.length,
    bySector: placed.reduce((acc, b) => ({ ...acc, [b.sector]: (acc[b.sector] ?? 0) + 1 }), {}),
  },
  buildings: placed,
};
fs.writeFileSync(path.join(REG_DIR, 'cultural_architecture_plan.json'), JSON.stringify(out, null, 2));
console.log('Saved cultural_architecture_plan.json:', JSON.stringify(out.stats));
if (unplaced.length) console.warn('UNPLACED:', unplaced.join(', '));
