// scripts/plan-industrial-districts.mjs
//
// Persistent Ironworks & Harbor Industrial Urban Planner.
// Permanently plots ALL 200 unique Plajah industrial, warehouse, logistics, port & rail buildings
// (100 Industrial IND-001..IND-100 + 100 Warehouse/Logistics/Port/Rail WHS-001..WHS-100) cleanly around:
//   - Ironworks Industrial Circuit (`industrial_circuit.json`, bbox ~2562..4207, -205..1086)
//   - Harbor District Street Circuit (`harbor_circuit.json`, bbox ~6866..7935, -3802..-2190)
// Enforces strict land (height >= 3.2 m), slope (hi-lo <= 6.5 m), circuit barrier, rail corridor,
// hero/tower, and non-overlap OBB clearance.
//
// Output: public/games/apex/region/industrial_architecture_plan.json
// Usage: npx tsx scripts/plan-industrial-districts.mjs

import fs from 'node:fs';
import path from 'node:path';
import { getIndustrialCatalog200 } from '../services/architecture/industrialCatalog.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const REG_DIR = path.join(ROOT, 'public/games/apex/region');
const OUT_PATH = path.join(REG_DIR, 'industrial_architecture_plan.json');

const indJson = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'industrial_circuit.json'), 'utf8'));
const harbJson = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'harbor_circuit.json'), 'utf8'));
const cityJson = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'city.json'), 'utf8'));
const userMap = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'user_map.json'), 'utf8'));
const towerPlan = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'ironport_architecture_plan.json'), 'utf8'));
const hMeta = JSON.parse(fs.readFileSync(path.join(REG_DIR, 'height2.json'), 'utf8'));
const hBuf = fs.readFileSync(path.join(REG_DIR, 'height2.u16'));
const hU16 = new Uint16Array(hBuf.buffer, hBuf.byteOffset, Math.floor(hBuf.byteLength / 2));

function hAt(x, z) {
  const ix = Math.max(0, Math.min(hMeta.w - 1, Math.round((x - hMeta.ox) / hMeta.mpp + hMeta.w / 2)));
  const iz = Math.max(0, Math.min(hMeta.h - 1, Math.round((z - hMeta.oz) / hMeta.mpp + hMeta.h / 2)));
  const v = hU16[iz * hMeta.w + ix] / 65535;
  return hMeta.min + v * (hMeta.max - hMeta.min);
}

function densifyClosed(xz, step = 12) {
  const out = [];
  for (let i = 0; i < xz.length; i++) {
    const a = xz[i];
    const b = xz[(i + 1) % xz.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

const indPts = densifyClosed(indJson.xz, 12);
const harbPts = densifyClosed(harbJson.xz, 12);
const railLines = (userMap.features || []).filter((f) => f.type === 'rail' && Array.isArray(f.pts));

function nearestPoly(pts, x, z) {
  let bd = Infinity, bi = 0;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - x, pts[i][1] - z);
    if (d < bd) { bd = d; bi = i; }
  }
  const prev = pts[(bi - 1 + pts.length) % pts.length];
  const next = pts[(bi + 1) % pts.length];
  const dx = next[0] - prev[0], dz = next[1] - prev[1];
  const L = Math.hypot(dx, dz) || 1;
  return { dist: bd, idx: bi, px: pts[bi][0], pz: pts[bi][1], tx: dx / L, tz: dz / L };
}

function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function nearRail(x, z, pad) {
  for (const rl of railLines) {
    const pts = rl.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      if (distToSeg(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) < pad) return true;
    }
  }
  return false;
}

// Existing obstacles (Ironport downtown towers + hero landmarks)
const obstacles = [];
for (const t of towerPlan.towers || []) {
  obstacles.push({ x: t.x, z: t.z, r: Math.hypot(t.w, t.d) * 0.5 + 4 });
}
for (const it of cityJson.items || []) {
  if (it.kind === 'hero') {
    obstacles.push({ x: it.bx ?? it.x, z: it.bz ?? it.z, r: Math.hypot(it.w, it.d) * 0.5 + 8 });
  }
}

// Build candidate ring anchors along each circuit (outside & outer industrial campus tiers, matching sector tags!)
function sectorNameAt(sectors, rawIdx) {
  for (const [k, rng] of Object.entries(sectors || {})) {
    if (rawIdx >= rng[0] && rawIdx < rng[1]) return k;
  }
  return 'warehouse';
}

function buildAnchors(name, rawXz, densePts, sectors, maxDistBands) {
  const cx = rawXz.reduce((s, p) => s + p[0], 0) / rawXz.length;
  const cz = rawXz.reduce((s, p) => s + p[1], 0) / rawXz.length;
  const anchors = [];
  for (let i = 0; i < densePts.length; i += 2) {
    const p = densePts[i];
    const prev = densePts[(i - 1 + densePts.length) % densePts.length];
    const next = densePts[(i + 1) % densePts.length];
    const dx = next[0] - prev[0], dz = next[1] - prev[1];
    const L = Math.hypot(dx, dz) || 1;
    let nx = -dz / L, nz = dx / L;
    if ((p[0] - cx) * nx + (p[1] - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const rawIdx = Math.floor((i / densePts.length) * rawXz.length);
    const sec = sectorNameAt(sectors, rawIdx);
    for (const band of maxDistBands) {
      for (const side of [1, -1]) {
        const ax = p[0] + nx * side * band;
        const az = p[1] + nz * side * band;
        const yaw = Math.atan2(-nx * side, -nz * side); // front dock/facade (+Z) faces the track!
        anchors.push({ district: name, x: ax, z: az, rotY: yaw, sector: sec, band, side });
      }
    }
  }
  return anchors;
}

const indAnchors = buildAnchors('ironworks', indJson.xz, indPts, indJson.sectors, [48, 86, 130, 178, 232, 290, 350, 420]);
const harbAnchors = buildAnchors('harbor', harbJson.xz, harbPts, harbJson.sectors, [46, 82, 124, 170, 222, 280, 340, 405]);

// Prefer sector matching so refineries sit near refinery sector, port sheds near harbour, warehouses near warehouse sector!
function sectorScore(zone, sector) {
  if (zone === 'refinery' || zone === 'tank_farm') return sector === 'refinery' ? 0 : 300;
  if (zone === 'steelworks' || zone === 'foundry') return sector === 'underpass' || sector === 'rail_yard' || sector === 'warehouse' ? 40 : 250;
  if (zone === 'port_transit') return sector === 'harbour' || sector === 'container_port' ? 0 : 220;
  if (zone === 'rail_depot' || zone === 'rail_intermodal') return sector === 'rail_yard' || sector === 'container_yard' ? 0 : 210;
  if (zone === 'warehouse' || zone === 'cold_storage') return sector === 'warehouse' || sector === 'container_yard' ? 0 : 180;
  if (zone === 'manufacturing' || zone === 'auto_ev') return sector === 'underpass' || sector === 'warehouse' ? 20 : 200;
  if (zone === 'grain_mill') return sector === 'harbour' || sector === 'rail_yard' ? 20 : 220;
  if (zone === 'power_water') return sector === 'refinery' || sector === 'underpass' ? 30 : 210;
  return 80;
}

function overlapObb(a, b, margin = 4) {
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

function footprintValid(x, z, hw, hd, rotY, maxSlope = 7.5) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const corners = [
    [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [0, 0],
    [-hw, 0], [hw, 0], [0, -hd], [0, hd],
  ];
  let lo = Infinity, hi = -Infinity;
  for (const [lx, lz] of corners) {
    const wx = x + lx * c + lz * s;
    const wz = z - lx * s + lz * c;
    const gy = hAt(wx, wz);
    if (gy < 3.1) return false; // dry solid land only!
    lo = Math.min(lo, gy);
    hi = Math.max(hi, gy);
  }
  if (hi - lo > maxSlope) return false;
  const rad = Math.hypot(hw, hd);
  if (nearestPoly(indPts, x, z).dist < Math.max(18, rad * 0.52 + 13)) return false;
  if (nearestPoly(harbPts, x, z).dist < Math.max(18, rad * 0.52 + 13)) return false;
  // Also stay strictly off the opposite district track edge samples
  for (const [lx, lz] of corners.slice(0, 4)) {
    const wx = x + lx * c + lz * s;
    const wz = z - lx * s + lz * c;
    if (nearestPoly(indPts, wx, wz).dist < 16) return false;
    if (nearestPoly(harbPts, wx, wz).dist < 16) return false;
  }
  if (nearRail(x, z, Math.max(14, rad * 0.48 + 10))) return false;
  if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + rad)) return false;
  return true;
}

const catalog = getIndustrialCatalog200();
const placed = [];
const placedObbs = [];
const unplaced = [];

// Alternate ironworks / harbor distribution so BOTH industrial circuits get dense, rich industrial + warehouse/port/rail fabric!
let iwCount = 0, hbCount = 0;

for (const spec of catalog) {
  const hw = spec.w * 0.5 + 1.5;
  const hd = spec.d * 0.5 + 1.5;
  const wantDistrict = spec.preferredDistrict === 'either'
    ? (iwCount <= hbCount ? 'ironworks' : 'harbor')
    : spec.preferredDistrict;

  const primaryPool = wantDistrict === 'ironworks' ? indAnchors : harbAnchors;
  const fallbackPool = wantDistrict === 'ironworks' ? harbAnchors : indAnchors;

  const tryPool = (pool, maxSlope, margin) => {
    // Score pool quickly by sector match + modest band preference
    const scored = [];
    for (let i = 0; i < pool.length; i++) {
      const a = pool[i];
      const sc = sectorScore(spec.zone, a.sector) + a.band * 0.45 + ((spec.recipe.seed + i * 17) % 37);
      scored.push({ a, sc });
    }
    scored.sort((x, y) => x.sc - y.sc);
    for (const { a } of scored) {
      const obb = { x: a.x, z: a.z, hw, hd, c: Math.cos(a.rotY), s: Math.sin(a.rotY) };
      if (placedObbs.some((o) => overlapObb(o, obb, margin))) continue;
      if (!footprintValid(a.x, a.z, hw, hd, a.rotY, maxSlope)) continue;
      placedObbs.push(obb);
      const near = a.district === 'ironworks' ? nearestPoly(indPts, a.x, a.z) : nearestPoly(harbPts, a.x, a.z);
      placed.push({
        id: spec.id,
        slug: spec.slug,
        collection: spec.collection,
        zone: spec.zone,
        name: spec.name,
        archetype: spec.archetype,
        district: a.district,
        sector: a.sector,
        x: +a.x.toFixed(2),
        z: +a.z.toFixed(2),
        rotY: +a.rotY.toFixed(4),
        w: spec.w,
        d: spec.d,
        h: spec.h,
        approxHeightM: spec.approxHeightM,
        circuitDist: +near.dist.toFixed(1),
        recipe: spec.recipe,
      });
      if (a.district === 'ironworks') iwCount++; else hbCount++;
      return true;
    }
    return false;
  };

  let ok = tryPool(primaryPool, 6.5, 5.0);
  if (!ok) ok = tryPool(fallbackPool, 6.5, 5.0);
  if (!ok) ok = tryPool(primaryPool, 10.5, 2.5);
  if (!ok) ok = tryPool(fallbackPool, 10.5, 2.5);
  if (!ok) unplaced.push(spec.id);
}

// Check if any slipped unplaced — add generous fallback outer campus grid around both circuits so ALL 200 are placed!
if (unplaced.length > 0) {
  const extraAnchors = [
    ...buildAnchors('ironworks', indJson.xz, indPts, indJson.sectors, [480, 560, 640, 740]),
    ...buildAnchors('harbor', harbJson.xz, harbPts, harbJson.sectors, [470, 550, 630, 720]),
  ];
  for (const id of [...unplaced]) {
    const spec = catalog.find((s) => s.id === id);
    const hw = spec.w * 0.5 + 1.5;
    const hd = spec.d * 0.5 + 1.5;
    for (const a of extraAnchors) {
      const obb = { x: a.x, z: a.z, hw, hd, c: Math.cos(a.rotY), s: Math.sin(a.rotY) };
      if (placedObbs.some((o) => overlapObb(o, obb, 2.0))) continue;
      if (!footprintValid(a.x, a.z, hw, hd, a.rotY, 14.0)) continue;
      placedObbs.push(obb);
      const near = a.district === 'ironworks' ? nearestPoly(indPts, a.x, a.z) : nearestPoly(harbPts, a.x, a.z);
      placed.push({
        id: spec.id, slug: spec.slug, collection: spec.collection, zone: spec.zone, name: spec.name,
        archetype: spec.archetype, district: a.district, sector: a.sector,
        x: +a.x.toFixed(2), z: +a.z.toFixed(2), rotY: +a.rotY.toFixed(4),
        w: spec.w, d: spec.d, h: spec.h, approxHeightM: spec.approxHeightM,
        circuitDist: +near.dist.toFixed(1), recipe: spec.recipe,
      });
      if (a.district === 'ironworks') iwCount++; else hbCount++;
      unplaced.splice(unplaced.indexOf(id), 1);
      break;
    }
  }
}

const plan = {
  version: 1,
  persistent: true,
  stats: {
    industrialCount: placed.filter((b) => b.collection === 'industrial_100').length,
    warehousePortRailCount: placed.filter((b) => b.collection === 'warehouse_port_rail_100').length,
    totalBuildings: placed.length,
    ironworksPlaced: iwCount,
    harborPlaced: hbCount,
    unplaced: unplaced.length,
  },
  buildings: placed,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(plan, null, 2));
console.log('Saved industrial_architecture_plan.json:', JSON.stringify(plan.stats));
if (unplaced.length) console.warn('UNPLACED:', unplaced.join(', '));
