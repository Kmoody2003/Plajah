// games/apex/tools/foliage/generateAssets.ts
//
// Offline procedural botanical tree generator (Neon lane, games/apex/RENDERING_HANDOFF.md):
//   - Produces hero Conifer (Douglas Fir, 24 m) + variant B
//   - Produces hero Deciduous (White Oak, 18 m) + variant B
//   - Irregular asymmetric silhouettes, open branch gaps, buttress roots gripping below y=0,
//     3D V-cupped arched foliage sprays, baked dark canopy interior AO, per-vertex leaf
//     thickness for backlit SSS, and hierarchical pivot-based wind weights.
//   - 3 matching 3D LODs per variant (LOD0 10m hero, LOD1 35m mid, LOD2 90m far) sharing
//     exact origin & silhouette bounds, packed into .bin + foliage-manifest.json.
//
// Run: node node_modules/tsx/dist/cli.mjs games/apex/tools/foliage/generateAssets.ts

import fs from 'node:fs';
import path from 'node:path';
import {
  FOLIAGE_VERSION,
  type FoliageBounds,
  type FoliageLodManifest,
  type FoliageManifest,
  type FoliageMeshBufferRange,
  type FoliageSpeciesKind,
  type FoliageVariantManifest,
} from '../../src/foliage/types';
import { writeAllFoliageTextures } from './proceduralTextures';

const ROOT_OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../../src/foliage/generated');
const TEX_OUT = path.join(ROOT_OUT, 'textures');

type V3 = [number, number, number];

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const norm = (x: number, y: number, z: number): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const rotateAround = (v: V3, axis: V3, ang: number): V3 => {
  const c = Math.cos(ang), s = Math.sin(ang);
  const d = v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2];
  const cr = cross(axis, v);
  return [
    v[0] * c + cr[0] * s + axis[0] * d * (1 - c),
    v[1] * c + cr[1] * s + axis[1] * d * (1 - c),
    v[2] * c + cr[2] * s + axis[2] * d * (1 - c),
  ];
};

interface BranchNode {
  x: number; y: number; z: number;
  parent: number;
  children: number[];
  radius: number;
  order: number;
  branchRoot: number;
  dist: number;
  isRoot?: boolean;
  isStub?: boolean;
}

interface SprayCard {
  x: number; y: number; z: number;
  dir: V3;
  up: V3;
  width: number;
  length: number;
  roll: number;
  ao: number;
  thickBase: number;
  node: number;
  dihedral: boolean;
  arch: number;
}

interface TreeSkeleton {
  kind: FoliageSpeciesKind;
  seed: number;
  height: number;
  crownBaseY: number;
  nodes: BranchNode[];
  sprays: SprayCard[];
  crownCenter: V3;
}

interface MeshAccumulator {
  pos: number[];
  nrm: number[];
  uv: number[];
  ao: number[];
  thick: number[];
  pivot: number[];
  wind: number[];
  idx: number[];
}

function makeAcc(): MeshAccumulator {
  return { pos: [], nrm: [], uv: [], ao: [], thick: [], pivot: [], wind: [], idx: [] };
}

function pushVert(
  acc: MeshAccumulator,
  p: V3, n: V3, u: number, v: number,
  ao: number, thick: number,
  piv: V3, wind: [number, number, number, number],
): void {
  acc.pos.push(p[0], p[1], p[2]);
  acc.nrm.push(n[0], n[1], n[2]);
  acc.uv.push(u, v);
  acc.ao.push(ao);
  acc.thick.push(thick);
  acc.pivot.push(piv[0], piv[1], piv[2]);
  acc.wind.push(wind[0], wind[1], wind[2], wind[3]);
}

function growConiferSkeleton(seed: number, targetH: number): TreeSkeleton {
  const R = rng(seed * 7919 + 41);
  const H = targetH;
  const nodes: BranchNode[] = [];
  const push = (x: number, y: number, z: number, parent: number, extra: Partial<BranchNode> = {}): number => {
    const p = parent >= 0 ? nodes[parent] : null;
    const dist = p ? p.dist + Math.hypot(x - p.x, y - p.y, z - p.z) : 0;
    const idx = nodes.length;
    nodes.push({ x, y, z, parent, children: [], radius: 0, order: 0, branchRoot: 0, dist, ...extra });
    if (p) p.children.push(idx);
    return idx;
  };

  // Root collar dips below ground (-0.35 m) so slopes never expose gaps.
  const leanAng = R() * Math.PI * 2;
  const leanAmp = 0.28 + R() * 0.24;
  const trunkPos = (t: number): [number, number] => [
    Math.cos(leanAng) * leanAmp * t * t + Math.sin(t * 5.6 + seed) * 0.14 * t,
    Math.sin(leanAng) * leanAmp * t * t + Math.cos(t * 4.9 + seed * 1.3) * 0.14 * t,
  ];
  let prev = push(0, -0.35, 0, -1, { order: 0, branchRoot: 0 });
  const trunkNodes: number[] = [prev];
  const trunkSegs = 22;
  for (let i = 1; i <= trunkSegs; i++) {
    const t = i / trunkSegs;
    const [tx, tz] = trunkPos(t);
    prev = push(tx, -0.35 + t * (H + 0.35), tz, prev, { order: 0, branchRoot: 0 });
    trunkNodes.push(prev);
  }
  const nearestTrunk = (y: number): number => {
    let best = trunkNodes[0], bd = Infinity;
    for (const ti of trunkNodes) {
      const d = Math.abs(nodes[ti].y - y);
      if (d < bd) { bd = d; best = ti; }
    }
    return best;
  };

  // Flared root buttresses anchoring cleanly into soil
  const baseR = 0.44 + (R() - 0.5) * 0.08;
  const roots = 6;
  for (let r = 0; r < roots; r++) {
    const a = (r / roots) * Math.PI * 2 + (R() - 0.5) * 0.45;
    const reach = 1.45 + R() * 0.85;
    let rp = trunkNodes[1];
    for (let s = 1; s <= 4; s++) {
      const f = s / 4;
      const d = baseR * 0.65 + (reach - baseR * 0.65) * Math.pow(f, 0.82);
      const y = 0.95 * Math.pow(1 - f, 1.5) - (f > 0.72 ? (f - 0.72) * 1.4 : 0);
      rp = push(Math.cos(a) * d, y, Math.sin(a) * d, rp, { isRoot: true, order: 1, branchRoot: 0 });
      nodes[rp].radius = baseR * 0.48 * (1 - f * 0.78);
    }
  }

  // Dead lower stubs along bare bole (classic Pacific Northwest / Great Lakes conifer)
  const crownBaseFrac = 0.23;
  const crownBaseY = H * crownBaseFrac;
  for (let s = 0; s < 5; s++) {
    const y = H * (0.09 + (s / 5) * 0.13 + (R() - 0.5) * 0.015);
    const ti = nearestTrunk(y);
    const tn = nodes[ti];
    const az = s * 2.39996 + R() * 0.7;
    const len = 0.75 + R() * 1.15;
    const dx = Math.cos(az), dz = Math.sin(az);
    const m = push(tn.x + dx * len * 0.55, tn.y - 0.12 * len, tn.z + dz * len * 0.55, ti, { order: 1, branchRoot: ti, isStub: true });
    push(tn.x + dx * len, tn.y - 0.30 * len, tn.z + dz * len, m, { order: 1, branchRoot: ti, isStub: true });
  }

  // Asymmetric irregular bough whorls with real open wind-gaps between tiers!
  const profile = (u: number): number => {
    // Classic irregular conical Douglas Fir profile: broadest ~25% up crown, jagged spire top
    return (1 - Math.pow(u, 1.18)) * (0.86 + 0.14 * Math.sin(u * 9.0 + seed)) + 0.05;
  };
  const maxCrownR = H * 0.22;
  const whorls = 19;
  const sprays: SprayCard[] = [];

  for (let wi = 0; wi < whorls; wi++) {
    const u = wi / (whorls - 1);
    const yTarget = crownBaseY + u * (H * 0.96 - crownBaseY) + (R() - 0.5) * 0.55;
    const ti = nearestTrunk(yTarget);
    const tn = nodes[ti];
    const baseAz = wi * 2.39996 + (R() - 0.5) * 0.55;
    const baseCount = Math.max(3, Math.round(6.2 - u * 2.8));
    // Leave occasional missing sector gap so sky cuts through the silhouette cleanly!
    const missingSector = wi % 3 === 1 ? Math.floor(R() * baseCount) : -1;
    const whorlR = maxCrownR * profile(u);

    for (let bi = 0; bi < baseCount; bi++) {
      if (bi === missingSector && u < 0.72) continue;
      const az = baseAz + (bi / baseCount) * Math.PI * 2 + (R() - 0.5) * 0.42;
      const lenJitter = 0.68 + R() * 0.52;
      const bLen = Math.max(0.75, whorlR * lenJitter);
      const rx = Math.cos(az), rz = Math.sin(az);
      const sx = -rz, sz = rx;
      const droop = (0.34 - u * 0.30) * (0.78 + R() * 0.45);
      const tipLift = 0.20 + u * 0.34;

      const segs = u > 0.75 ? 2 : 3;
      let cur = ti;
      let bx = tn.x, by = tn.y, bz = tn.z;
      const spine: { idx: number; f: number; dir: V3; pos: V3 }[] = [];

      for (let s = 1; s <= segs; s++) {
        const f = s / segs;
        const stepH = bLen / segs;
        const dy = (-droop * Math.cos(f * Math.PI * 0.7) + tipLift * (f * 1.4 - 0.35)) * stepH;
        const nx = bx + rx * stepH + (R() - 0.5) * stepH * 0.16;
        const ny = Math.max(1.2, by + dy);
        const nz = bz + rz * stepH + (R() - 0.5) * stepH * 0.16;
        const d = norm(nx - bx, ny - by, nz - bz);
        cur = push(nx, ny, nz, cur, { order: 1, branchRoot: ti });
        spine.push({ idx: cur, f, dir: d, pos: [nx, ny, nz] });
        bx = nx; by = ny; bz = nz;
      }

      // Secondary lateral shoots radiating off outer bough spine (keeps inner bole open!)
      const subPairs = u > 0.78 ? 1 : 2;
      for (let si = 0; si < subPairs; si++) {
        const anchor = spine[Math.min(spine.length - 1, Math.max(0, si + (spine.length >= 3 ? 0 : 0)))];
        if (!anchor) continue;
        const sideLen = bLen * (0.46 - si * 0.12) * (0.76 + R() * 0.36);
        for (const side of [-1, 1] as const) {
          if (R() < 0.12) continue;
          const splay = 0.58 + R() * 0.28;
          const sDir = norm(
            rx * Math.cos(splay) + sx * side * Math.sin(splay),
            -droop * 0.22 + tipLift * 0.16,
            rz * Math.cos(splay) + sz * side * Math.sin(splay),
          );
          const endPos = add(anchor.pos, sDir, sideLen);
          const sIdx = push(endPos[0], Math.max(1.0, endPos[1]), endPos[2], anchor.idx, {
            order: 2, branchRoot: anchor.idx,
          });
          // Needle spray card pairs clinging organically to the lateral shoot
          const count = u > 0.7 ? 1 : 2;
          for (let ci = 0; ci < count; ci++) {
            const cf = 0.36 + ci * 0.38;
            const p = add(anchor.pos, sDir, sideLen * cf);
            const rFrac = Math.min(1, Math.hypot(p[0] - tn.x, p[2] - tn.z) / Math.max(0.4, whorlR));
            // Dark shaded core (~0.24) transitioning smoothly to sunlit outer rim (1.0)
            const ao = Math.max(0.24, Math.min(1, 0.22 + 0.78 * (rFrac * 0.62 + u * 0.38)));
            const cardW = (1.55 + (1 - u * 0.55) * 0.95) * (0.85 + R() * 0.35);
            const cardL = cardW * (1.12 + R() * 0.22);
            sprays.push({
              x: p[0], y: p[1] + (R() - 0.5) * 0.15, z: p[2],
              dir: sDir,
              up: norm(sDir[0] * 0.35 + rx * 0.25, 0.88, sDir[2] * 0.35 + rz * 0.25),
              width: cardW, length: cardL,
              roll: (R() - 0.5) * 0.42,
              ao, thickBase: 0.42 + u * 0.32,
              node: sIdx, dihedral: true, arch: 0.18,
            });
          }
        }
      }

      // Terminal upturned bough sprays
      const tip = spine[spine.length - 1];
      if (tip) {
        const cardW = (1.45 + (1 - u * 0.58) * 0.9) * (0.88 + R() * 0.28);
        sprays.push({
          x: tip.pos[0], y: tip.pos[1], z: tip.pos[2],
          dir: tip.dir,
          up: norm(rx * 0.42, 0.84, rz * 0.42),
          width: cardW, length: cardW * 1.18,
          roll: (R() - 0.5) * 0.34,
          ao: Math.max(0.42, Math.min(1, 0.58 + u * 0.42)),
          thickBase: 0.58 + u * 0.28,
          node: tip.idx, dihedral: true, arch: 0.20,
        });
      }
    }
  }

  // Conical leader spire tuft at very top
  const apexIdx = trunkNodes[trunkNodes.length - 1];
  const apex = nodes[apexIdx];
  for (let k = 0; k < 4; k++) {
    const az = k * (Math.PI * 0.5) + R() * 0.45;
    const d = norm(Math.cos(az) * 0.38, 0.92, Math.sin(az) * 0.38);
    sprays.push({
      x: apex.x + d[0] * 0.42, y: apex.y - 0.55 + k * 0.22, z: apex.z + d[2] * 0.42,
      dir: d, up: norm(Math.cos(az), 0.32, Math.sin(az)),
      width: 1.25, length: 1.65, roll: (R() - 0.5) * 0.2,
      ao: 0.96, thickBase: 0.72, node: apexIdx, dihedral: true, arch: 0.14,
    });
  }

  // Pipe-model radii (monotonically tapering parent -> child)
  const pipeExp = 2.3;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.isRoot) continue;
    n.radius = n.children.length
      ? Math.pow(n.children.reduce((s, c) => s + Math.pow(nodes[c].radius || 0.8, pipeExp), 0), 1 / pipeExp)
      : (n.order === 0 ? 1.4 : n.isStub ? 0.65 : 0.95);
  }
  const kRad = baseR / Math.max(1e-5, nodes[0].radius);
  for (const n of nodes) {
    if (n.isRoot) continue;
    const scale = n.order === 0 ? 1.0 : n.isStub ? 0.36 : n.order === 1 ? 0.42 : 0.32;
    n.radius = Math.max(0.018, n.radius * kRad * scale);
  }
  nodes[0].radius = baseR * 1.18;
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.isRoot && n.parent >= 0) n.radius = Math.min(n.radius, nodes[n.parent].radius);
  }

  return {
    kind: 'conifer',
    seed,
    height: H,
    crownBaseY,
    nodes,
    sprays,
    crownCenter: [0, crownBaseY + (H - crownBaseY) * 0.48, 0],
  };
}

function growDeciduousSkeleton(seed: number, targetH: number): TreeSkeleton {
  const R = rng(seed * 7919 + 89);
  const H = targetH;
  const nodes: BranchNode[] = [];
  const push = (x: number, y: number, z: number, parent: number, extra: Partial<BranchNode> = {}): number => {
    const p = parent >= 0 ? nodes[parent] : null;
    const dist = p ? p.dist + Math.hypot(x - p.x, y - p.y, z - p.z) : 0;
    const idx = nodes.length;
    nodes.push({ x, y, z, parent, children: [], radius: 0, order: 0, branchRoot: 0, dist, ...extra });
    if (p) p.children.push(idx);
    return idx;
  };

  // Gnarled slightly leaning oak trunk anchored below ground (-0.35 m)
  const baseR = 0.56 + (R() - 0.5) * 0.08;
  const leanAz = R() * Math.PI * 2;
  let cur = push(0, -0.35, 0, -1, { order: 0, branchRoot: 0 });
  const trunkNodes: number[] = [cur];
  const trunkTopY = H * 0.44;
  for (let i = 1; i <= 7; i++) {
    const t = i / 7;
    const x = Math.cos(leanAz) * t * 0.65 + Math.sin(t * 4.5 + seed) * 0.24;
    const z = Math.sin(leanAz) * t * 0.65 + Math.cos(t * 4.1 + seed) * 0.24;
    cur = push(x, -0.35 + t * (trunkTopY + 0.35), z, cur, { order: 0, branchRoot: 0 });
    trunkNodes.push(cur);
  }

  // Heavy flared root buttresses
  for (let r = 0; r < 6; r++) {
    const a = (r / 6) * Math.PI * 2 + (R() - 0.5) * 0.52;
    const reach = 1.9 + R() * 0.9;
    let rp = trunkNodes[1];
    for (let s = 1; s <= 4; s++) {
      const f = s / 4;
      const d = baseR * 0.7 + (reach - baseR * 0.7) * Math.pow(f, 0.78);
      const y = 1.15 * Math.pow(1 - f, 1.45) - (f > 0.7 ? (f - 0.7) * 1.5 : 0);
      rp = push(Math.cos(a) * d, y, Math.sin(a) * d, rp, { isRoot: true, order: 1, branchRoot: 0 });
      nodes[rp].radius = baseR * 0.52 * (1 - f * 0.78);
    }
  }

  // Asymmetric scaffold limbs diverging into distinct sub-crowns (open sky bays between lobes!)
  const sprays: SprayCard[] = [];
  const crownCenterY = H * 0.62;
  const maxReach = H * 0.45;
  const limbs = 6 + (seed % 2);
  const subCrownEnds: { idx: number; dir: V3; pos: V3; elev: number }[] = [];

  for (let li = 0; li < limbs; li++) {
    const isLeader = li === 0;
    const attachIdx = isLeader ? trunkNodes[trunkNodes.length - 1] : trunkNodes[Math.max(3, Math.min(trunkNodes.length - 1, 3 + Math.floor(R() * 4)))];
    const an = nodes[attachIdx];
    const az = li * (Math.PI * 2 / limbs) + (R() - 0.5) * 0.65;
    const el = isLeader ? 1.12 + R() * 0.18 : 0.34 + (li % 2) * 0.24 + R() * 0.24;
    const len = maxReach * (isLeader ? 0.85 : 0.72 + R() * 0.38);
    let d: V3 = norm(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    let px = an.x, py = an.y, pz = an.z;
    let pIdx = attachIdx;
    const segs = 4;

    for (let s = 1; s <= segs; s++) {
      d = norm(d[0] + (R() - 0.5) * 0.36, d[1] + 0.08 - (s === segs && !isLeader ? 0.14 : 0), d[2] + (R() - 0.5) * 0.36);
      const step = len / segs;
      px += d[0] * step; py = Math.min(H * 0.92, py + d[1] * step); pz += d[2] * step;
      pIdx = push(px, py, pz, pIdx, { order: 1, branchRoot: attachIdx });

      // Secondary boughs splitting off mid/outer scaffold limb
      if (s >= 2) {
        const forks = s === segs ? 2 : 1 + (R() > 0.45 ? 1 : 0);
        for (let fi = 0; fi < forks; fi++) {
          let sd: V3 = norm(
            d[0] + (R() - 0.5) * 1.15,
            Math.max(0.08, d[1] * 0.65 + (R() - 0.2) * 0.58),
            d[2] + (R() - 0.5) * 1.15,
          );
          const sLen = len * (0.40 + R() * 0.28);
          let sx = px, sy = py, sz = pz, sIdx = pIdx;
          for (let ss = 1; ss <= 2; ss++) {
            sd = norm(sd[0] + (R() - 0.5) * 0.42, sd[1] + 0.04, sd[2] + (R() - 0.5) * 0.42);
            sx += sd[0] * (sLen * 0.5); sy = Math.min(H * 0.97, sy + sd[1] * (sLen * 0.5)); sz += sd[2] * (sLen * 0.5);
            sIdx = push(sx, sy, sz, sIdx, { order: 2, branchRoot: pIdx });
          }
          subCrownEnds.push({ idx: sIdx, dir: sd, pos: [sx, sy, sz], elev: (sy - H * 0.32) / (H * 0.68) });

          // Tertiary twigs fanning around each secondary tip
          const twigs = 2 + (R() > 0.4 ? 1 : 0);
          for (let tw = 0; tw < twigs; tw++) {
            const td = norm(sd[0] + (R() - 0.5) * 1.35, sd[1] + (R() - 0.15) * 0.85, sd[2] + (R() - 0.5) * 1.35);
            const tLen = 1.4 + R() * 1.3;
            const tp = add([sx, sy, sz], td, tLen);
            tp[1] = Math.min(H, tp[1]);
            const tIdx = push(tp[0], tp[1], tp[2], sIdx, { order: 3, branchRoot: sIdx });
            subCrownEnds.push({ idx: tIdx, dir: td, pos: tp, elev: (tp[1] - H * 0.32) / (H * 0.68) });
          }
        }
      }
    }
  }

  // Attach layered 3D cupped leaf-twig clusters strictly around terminal twigs -> crisp sky bays & dark core!
  for (const end of subCrownEnds) {
    const outVec = norm(end.pos[0], (end.pos[1] - crownCenterY) * 0.72, end.pos[2]);
    const rDist = Math.hypot(end.pos[0], (end.pos[1] - crownCenterY) * 0.8, end.pos[2]);
    const rFrac = Math.min(1, rDist / (maxReach * 1.05));
    const cardsHere = 4 + (R() > 0.48 ? 1 : 0);
    for (let c = 0; c < cardsHere; c++) {
      const jitter: V3 = [(R() - 0.5) * 2.2, (R() - 0.45) * 1.4, (R() - 0.5) * 2.2];
      const pos = add(end.pos, jitter);
      const size = (2.6 + R() * 1.25) * (0.9 + 0.18 * (1 - rFrac));
      // Deep interior AO (~0.24) rising cleanly to sunlit upper/outer leaves (1.0)
      // Branch tips occupy the outer half of the crown. Remap their exposure
      // before applying ambient light so low interior sprays remain shaded.
      const exposure = rFrac * 0.58 + Math.max(0, end.elev) * 0.42;
      const open = Math.min(1, Math.max(0, (exposure - 0.39) / 0.48));
      const ao = 0.26 + 0.74 * open * open * (3 - 2 * open);
      sprays.push({
        x: pos[0], y: pos[1], z: pos[2],
        dir: norm(end.dir[0] + (R() - 0.5) * 1.0, Math.max(0.12, end.dir[1] + (R() - 0.35) * 0.75), end.dir[2] + (R() - 0.5) * 1.0),
        up: outVec,
        width: size,
        length: size * (0.95 + R() * 0.25),
        roll: R() * Math.PI * 2,
        ao,
        thickBase: 0.42 + Math.max(0, end.elev) * 0.32,
        node: end.idx,
        dihedral: c < 2, // crossed-arch pairs give dense 360° side volume with crisp branch gaps!
        arch: 0.24,
      });
    }
  }

  // Pipe-model radii
  const pipeExp = 2.28;
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    if (n.isRoot) continue;
    n.radius = n.children.length
      ? Math.pow(n.children.reduce((s, c) => s + Math.pow(nodes[c].radius || 1, pipeExp), 0), 1 / pipeExp)
      : 1.0;
  }
  const kRad = baseR / Math.max(1e-5, nodes[0].radius);
  for (const n of nodes) {
    if (n.isRoot) continue;
    const scale = n.order === 0 ? 1.0 : n.order === 1 ? 0.72 : n.order === 2 ? 0.54 : 0.42;
    n.radius = Math.max(0.024, n.radius * kRad * scale);
  }
  nodes[0].radius = baseR * 1.24;
  for (let i = 1; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n.isRoot && n.parent >= 0) n.radius = Math.min(n.radius, nodes[n.parent].radius);
  }

  return {
    kind: 'deciduous',
    seed,
    height: H,
    crownBaseY: trunkTopY,
    nodes,
    sprays,
    crownCenter: [0, crownCenterY, 0],
  };
}

/** Build matched 3D LOD geometry (bark + foliage) from ONE canonical skeleton so silhouettes stay identical across LODs. */
function buildLodGeometry(
  sk: TreeSkeleton,
  lod: 0 | 1 | 2,
): { bark: MeshAccumulator; leaves: MeshAccumulator } {
  const bark = makeAcc();
  const leaves = makeAcc();
  const H = sk.height;
  const maxOrder = lod === 0 ? 3 : lod === 1 ? 2 : 1;
  const maxRadial = lod === 0 ? 10 : lod === 1 ? 6 : 5;
  const tileM = 1.65;
  const flexOf = (o: number) => [0.08, 0.45, 0.80, 1.0][Math.min(3, o)];

  // Compute accumulated branch flex weights along hierarchy
  const cum = new Float32Array(sk.nodes.length);
  const own = new Float32Array(sk.nodes.length);
  for (let i = 1; i < sk.nodes.length; i++) {
    const n = sk.nodes[i], p = sk.nodes[n.parent];
    if (n.isRoot) continue;
    const seg = Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z) / Math.max(1, H * 0.25);
    cum[i] = cum[n.parent] + seg * flexOf(n.order);
    own[i] = n.parent === n.branchRoot && n.order > p.order ? seg * flexOf(n.order) : own[n.parent] + seg * flexOf(n.order);
  }

  // Compute watertight canonical parallel-transport ring frames per node so adjacent
  // trunk/limb segments share identical vertex rings (zero sky slits on bending trunks!).
  const nodeDir: V3[] = sk.nodes.map(() => [0, 1, 0]);
  const nodeS1: V3[] = sk.nodes.map(() => [1, 0, 0]);
  const nodeS2: V3[] = sk.nodes.map(() => [0, 0, 1]);
  for (let i = 0; i < sk.nodes.length; i++) {
    const n = sk.nodes[i];
    if (n.parent < 0) {
      const ch = n.children.find((c) => !sk.nodes[c].isRoot) ?? n.children[0];
      if (ch !== undefined) {
        const cn = sk.nodes[ch];
        nodeDir[i] = norm(cn.x - n.x, cn.y - n.y, cn.z - n.z);
      }
      const ref: V3 = Math.abs(nodeDir[i][1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
      nodeS1[i] = norm(...cross(ref, nodeDir[i]));
      nodeS2[i] = norm(...cross(nodeDir[i], nodeS1[i]));
    } else {
      const p = sk.nodes[n.parent];
      const d = norm(n.x - p.x, n.y - p.y, n.z - p.z);
      nodeDir[i] = d;
      // Parallel-transport parent's side1 onto the plane orthogonal to `d` to prevent twisting.
      const ps = nodeS1[n.parent];
      const dot = ps[0] * d[0] + ps[1] * d[1] + ps[2] * d[2];
      let proj: V3 = [ps[0] - d[0] * dot, ps[1] - d[1] * dot, ps[2] - d[2] * dot];
      if (Math.hypot(proj[0], proj[1], proj[2]) < 1e-4) {
        const ref: V3 = Math.abs(d[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
        proj = cross(ref, d);
      }
      nodeS1[i] = norm(...proj);
      nodeS2[i] = norm(...cross(d, nodeS1[i]));
    }
  }

  // Wood tubes (shared frames on continuing chains + overlapped base socket for child branches/roots)
  for (let i = 1; i < sk.nodes.length; i++) {
    const n = sk.nodes[i], p = sk.nodes[n.parent];
    if (n.order > maxOrder && !n.isRoot) continue;
    if (lod === 2 && (n.isRoot || n.isStub)) continue;
    const dx = n.x - p.x, dy = n.y - p.y, dz = n.z - p.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) continue;
    const isForkStart = n.isRoot ? n.parent === 1 || sk.nodes[n.parent].order === 0 : n.order > p.order;
    const dir: V3 = [dx / len, dy / len, dz / len];
    const s1End = nodeS1[i], s2End = nodeS2[i];
    const s1Start = isForkStart ? s1End : nodeS1[n.parent];
    const s2Start = isForkStart ? s2End : nodeS2[n.parent];
    // Use parent's radial count when continuing so seam rings align vertex-for-vertex.
    const radial = isForkStart
      ? Math.max(4, Math.min(maxRadial, Math.round(4 + Math.min(p.radius, n.radius * 1.4) * (lod === 0 ? 14 : 7))))
      : Math.max(4, Math.min(maxRadial, Math.round(4 + p.radius * (lod === 0 ? 14 : 7))));
    const endRadial = radial;
    const pivNode = sk.nodes[n.branchRoot];
    const piv: V3 = [pivNode.x, pivNode.y, pivNode.z];
    const phase = ((n.branchRoot * 17.31 + sk.seed * 7.13) % 6.28318 + 6.28318) % 6.28318;
    const base = bark.pos.length / 3;

    for (let e = 0; e < 2; e++) {
      const nd = e ? n : p;
      const side1 = e ? s1End : s1Start;
      const side2 = e ? s2End : s2Start;
      const rRaw = e ? n.radius : (isForkStart ? Math.min(p.radius * 0.86, n.radius * 1.18) : p.radius);
      const flare = nd.order === 0 && !nd.isRoot && nd.y < 1.2 ? 1 + 0.55 * Math.max(0, 1 - (nd.y + 0.35) / 1.55) : 1;
      const yFrac = Math.max(0, Math.min(1, nd.y / H));
      const trunkW = Math.pow(yFrac, 1.8);
      const wAo = Math.max(0.32, Math.min(1, (0.48 + 0.52 * Math.min(1, (nd.y + 0.3) / 2.2)) * (yFrac > 0.22 && yFrac < 0.78 && nd.order === 0 ? 0.74 : 1.0)));
      // Tuck start ring slightly back inside parent on forks/roots so branches never float off trunks.
      const tuck = e === 0 ? (isForkStart ? -Math.min(p.radius * 0.55, 0.28) : -Math.min(rRaw * 0.22, 0.08)) : 0;
      const cx = nd.x + dir[0] * tuck;
      const cy = nd.y + dir[1] * tuck;
      const cz = nd.z + dir[2] * tuck;
      for (let k = 0; k <= endRadial; k++) {
        const ang = (k / endRadial) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const ridge = nd.order === 0 && !nd.isRoot ? 1 + 0.055 * Math.sin(ang * 7 + nd.dist * 0.4) : 1;
        const rr = rRaw * flare * ridge;
        const nx = side1[0] * ca + side2[0] * sa;
        const ny = side1[1] * ca + side2[1] * sa;
        const nz = side1[2] * ca + side2[2] * sa;
        const ni = e ? i : n.parent;
        pushVert(
          bark,
          [cx + nx * rr, cy + ny * rr, cz + nz * rr],
          [nx, ny, nz],
          (k / endRadial) * Math.max(1, Math.round((2 * Math.PI * Math.max(rRaw, 0.05)) / tileM)),
          nd.dist / tileM,
          wAo,
          0.0,
          piv,
          [trunkW, cum[ni], phase, own[ni]],
        );
      }
    }
    for (let k = 0; k < endRadial; k++) {
      const i0 = base + k, i1 = i0 + 1, j0 = base + endRadial + 1 + k, j1 = j0 + 1;
      bark.idx.push(i0, j0, i1, i1, j0, j1);
    }
  }

  // Foliage sprays (LOD1 thins slightly & expands by 1.18x; LOD2 uses wide crossed arch shells 1.38x to preserve silhouette without height drift!)
  const stride = lod === 0 ? 1 : lod === 1 ? 2 : 5;
  const sizeBoost = lod === 0 ? 1.0 : lod === 1 ? 1.18 : 1.38;
  const cc = sk.crownCenter;

  sk.sprays.forEach((sp, si) => {
    if (si % stride !== 0) return;
    const ay = norm(...sp.dir);
    const upRef: V3 = Math.abs(ay[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    let ax = norm(...cross(upRef, ay));
    let az = norm(...cross(ay, ax));
    if (az[1] < 0) { az = [-az[0], -az[1], -az[2]]; ax = [-ax[0], -ax[1], -ax[2]]; }
    ax = rotateAround(ax, ay, sp.roll);
    az = rotateAround(az, ay, sp.roll);

    const w = sp.width * sizeBoost;
    // Keep broadleaf coverage in width without extending the distant crown vertically.
    const l = sp.length * (sk.kind === 'deciduous' && lod === 2 ? 1.14 : sizeBoost);
    const bend = w * sp.arch;
    const planes = lod === 2 ? (sp.dihedral ? 2 : 1) : (sp.dihedral ? 2 : 1);
    const cols = lod === 2 ? 2 : 3;
    const node = sk.nodes[sp.node];
    const pivNode = sk.nodes[node.branchRoot];
    const piv: V3 = [pivNode.x, pivNode.y, pivNode.z];
    const phase = ((sp.node * 13.7 + sk.seed * 5.9 + si * 0.41) % 6.28318 + 6.28318) % 6.28318;
    const crownOut = norm(sp.x - cc[0], (sp.y - cc[1]) * 0.72 + 0.12, sp.z - cc[2]);

    for (let pi = 0; pi < planes; pi++) {
      let pAx = ax, pAz = az;
      if (planes === 2) {
        const ang = sk.kind === 'conifer' ? (pi === 0 ? 0.62 : -0.62) : (pi === 0 ? 0.0 : Math.PI * 0.52);
        pAx = rotateAround(ax, ay, ang);
        pAz = rotateAround(az, ay, ang);
      }
      const base = leaves.pos.length / 3;
      for (let row = 0; row < 2; row++) {
        const vf = row;
        const along = row === 0 ? -l * 0.15 : l * 0.85;
        for (let col = 0; col < cols; col++) {
          const uf = cols === 2 ? col : col * 0.5;
          const sx = uf * 2 - 1;
          const ridge = (1 - Math.abs(sx)) * bend * 0.55 - Math.abs(sx) * bend * 0.35;
          const tipDroop = row === 1 ? -bend * 0.38 : 0;
          const p = add(add(add([sp.x, sp.y, sp.z], pAx, sx * w * 0.5), ay, along), pAz, ridge + tipDroop);
          // Blend crown-out normal with local V-arch normal for volumetric sunlit canopy reading!
          const vn = norm(
            crownOut[0] * 0.64 + pAz[0] * 0.28 + pAx[0] * sx * 0.22,
            crownOut[1] * 0.64 + pAz[1] * 0.28 + 0.14,
            crownOut[2] * 0.64 + pAz[2] * 0.28 + pAx[2] * sx * 0.22,
          );
          const trunkW = Math.pow(Math.max(0, p[1]) / H, 1.8);
          const tipW = 0.28 + 0.72 * vf;
          const vAo = Math.max(0.20, Math.min(1, sp.ao * (0.84 + 0.20 * vf)));
          const vThick = Math.max(0.18, Math.min(1, sp.thickBase * (0.55 + 0.55 * Math.abs(sx)) + vf * 0.28));
          pushVert(
            leaves, p, vn, uf, vf, vAo, vThick, piv,
            [trunkW, cum[sp.node] + tipW * 0.28, phase, own[sp.node] + tipW * 0.8],
          );
        }
      }
      if (cols === 2) {
        leaves.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      } else {
        leaves.idx.push(
          base + 0, base + 3, base + 1,
          base + 1, base + 3, base + 4,
          base + 1, base + 4, base + 2,
          base + 2, base + 4, base + 5,
        );
      }
    }
  });

  return { bark, leaves };
}

function computeBounds(accs: MeshAccumulator[]): FoliageBounds {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const a of accs) {
    for (let i = 0; i < a.pos.length; i += 3) {
      const x = a.pos[i], y = a.pos[i + 1], z = a.pos[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
  }
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  let r2 = 0;
  for (const a of accs) {
    for (let i = 0; i < a.pos.length; i += 3) {
      const d2 = (a.pos[i] - cx) ** 2 + (a.pos[i + 1] - cy) ** 2 + (a.pos[i + 2] - cz) ** 2;
      if (d2 > r2) r2 = d2;
    }
  }
  return {
    min: [Number(minX.toFixed(3)), Number(minY.toFixed(3)), Number(minZ.toFixed(3))],
    max: [Number(maxX.toFixed(3)), Number(maxY.toFixed(3)), Number(maxZ.toFixed(3))],
    sphere: [Number(cx.toFixed(3)), Number(cy.toFixed(3)), Number(cz.toFixed(3)), Number(Math.sqrt(r2).toFixed(3))],
    heightM: Number(Math.max(0, maxY).toFixed(3)),
    crownRadiusM: Number(Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minZ), Math.abs(maxZ)).toFixed(3)),
  };
}

function packAcc(chunks: Uint8Array[], cursor: { offset: number }, acc: MeshAccumulator): FoliageMeshBufferRange {
  const align4 = (n: number) => (n + 3) & ~3;
  const f32 = (arr: number[]) => new Float32Array(arr);
  const u32 = (arr: number[]) => new Uint32Array(arr);
  const byteOffset = cursor.offset;

  const bufs = [
    f32(acc.pos), f32(acc.nrm), f32(acc.uv),
    f32(acc.ao), f32(acc.thick), f32(acc.pivot), f32(acc.wind), u32(acc.idx),
  ];
  const relOffsets: number[] = [];
  let rel = 0;
  for (const b of bufs) {
    relOffsets.push(rel);
    const bytes = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    chunks.push(bytes);
    const padded = align4(bytes.byteLength);
    if (padded > bytes.byteLength) chunks.push(new Uint8Array(padded - bytes.byteLength));
    rel += padded;
  }
  cursor.offset += rel;
  return {
    byteOffset,
    vertexCount: acc.pos.length / 3,
    indexCount: acc.idx.length,
    triangleCount: acc.idx.length / 3,
    posOffset: relOffsets[0],
    nrmOffset: relOffsets[1],
    uvOffset: relOffsets[2],
    aoOffset: relOffsets[3],
    thickOffset: relOffsets[4],
    pivotOffset: relOffsets[5],
    windOffset: relOffsets[6],
    idxOffset: relOffsets[7],
  };
}

function generateVariant(
  id: string,
  species: FoliageSpeciesKind,
  displayName: string,
  seed: number,
  heightM: number,
  isHero: boolean,
): FoliageVariantManifest {
  const sk = species === 'conifer' ? growConiferSkeleton(seed, heightM) : growDeciduousSkeleton(seed, heightM);
  const chunks: Uint8Array[] = [];
  const cursor = { offset: 0 };
  const ranges: [number, number][] = [[0, 26], [26, 68], [68, 145]];
  const lods: FoliageLodManifest[] = [];

  for (const lod of [0, 1, 2] as const) {
    const geo = buildLodGeometry(sk, lod);
    const bark = packAcc(chunks, cursor, geo.bark);
    const leaves = packAcc(chunks, cursor, geo.leaves);
    lods.push({
      level: lod,
      minDistanceM: ranges[lod][0],
      maxDistanceM: ranges[lod][1],
      bark,
      leaves,
      totalTriangles: bark.triangleCount + leaves.triangleCount,
      bounds: computeBounds([geo.bark, geo.leaves]),
    });
  }

  const outBin = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
  const binaryFile = `${id}.bin`;
  fs.writeFileSync(path.join(ROOT_OUT, binaryFile), outBin);

  const prefix = species === 'conifer' ? 'conifer' : 'deciduous';
  return {
    id,
    species,
    displayName,
    seed,
    isHero,
    binaryFile,
    totalBytes: outBin.byteLength,
    bounds: lods[0].bounds,
    lods: lods as [FoliageLodManifest, FoliageLodManifest, FoliageLodManifest],
    textures: {
      bark: {
        albedo: `textures/${prefix}_bark_col.png`,
        normal: `textures/${prefix}_bark_nrm.png`,
        roughness: `textures/${prefix}_bark_rgh.png`,
        width: 512,
        height: 512,
      },
      leaves: {
        albedo: `textures/${prefix}_spray_col.png`,
        normal: `textures/${prefix}_spray_nrm.png`,
        roughness: `textures/${prefix}_spray_rgh.png`,
        thickness: `textures/${prefix}_spray_thick.png`,
        width: 512,
        height: 512,
        alphaCutoff: 0.38,
      },
    },
  };
}

function main(): void {
  fs.mkdirSync(TEX_OUT, { recursive: true });
  const texReport = writeAllFoliageTextures(TEX_OUT);

  const manifestPath = path.join(ROOT_OUT, 'foliage-manifest.json');
  const prevImpostors = new Map<string, FoliageVariantManifest['impostor']>();
  if (fs.existsSync(manifestPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as FoliageManifest;
      for (const pv of prev.variants ?? []) if (pv.impostor) prevImpostors.set(pv.id, pv.impostor);
    } catch { /* ignore stale manifest */ }
  }

  const variants: FoliageVariantManifest[] = [
    generateVariant('conifer_douglas_fir', 'conifer', 'Great Lakes Douglas Fir (Hero)', 107, 24.0, true),
    generateVariant('conifer_douglas_fir_b', 'conifer', 'Great Lakes Douglas Fir (Variant B)', 211, 21.5, false),
    generateVariant('deciduous_white_oak', 'deciduous', 'Great Lakes White Oak (Hero)', 409, 18.0, true),
    generateVariant('deciduous_white_oak_b', 'deciduous', 'Great Lakes White Oak (Variant B)', 521, 16.5, false),
  ].map((v) => {
    const imp = prevImpostors.get(v.id);
    return imp && fs.existsSync(path.join(ROOT_OUT, imp.albedoFile)) ? { ...v, impostor: imp } : v;
  });

  const manifest: FoliageManifest = {
    version: FOLIAGE_VERSION,
    units: 'meters',
    upAxis: 'Y',
    colorSpace: 'linear-srgb',
    generatedAt: new Date().toISOString(),
    sourceRights: [
      {
        asset: 'conifer_douglas_fir / conifer_douglas_fir_b / deciduous_white_oak / deciduous_white_oak_b (.bin)',
        origin: 'Original Plajah procedural generator (games/apex/tools/foliage/generateAssets.ts)',
        license: 'First-party / CC0 internal asset — no external geometry imported',
        notes: 'Deterministic seeded bough/scaffold growth with 3 matching LODs, baked AO, thickness, and pivot wind attributes.',
      },
      {
        asset: 'textures/{conifer,deciduous}_{spray,bark}_*.png',
        origin: 'Original Plajah procedural texture generator (games/apex/tools/foliage/proceduralTextures.ts)',
        license: 'First-party / CC0 internal asset — no external image scans required',
        notes: '512x512 RGBA sprays with RGB dilation + coverage-preserving mipmaps; 512x512 seamless periodic bark normal/roughness sets.',
      },
    ],
    mipCoverage: texReport.mipCoverage,
    variants,
  };

  fs.writeFileSync(path.join(ROOT_OUT, 'foliage-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('[foliage] Generated assets in', ROOT_OUT);
  for (const v of variants) {
    console.log(
      `  ${v.id}: H=${v.bounds.heightM}m R=${v.bounds.crownRadiusM}m | ` +
      `LOD0=${v.lods[0].totalTriangles} LOD1=${v.lods[1].totalTriangles} LOD2=${v.lods[2].totalTriangles} tris | ` +
      `${(v.totalBytes / 1024).toFixed(1)} KiB`,
    );
  }
  for (const [k, curve] of Object.entries(texReport.mipCoverage)) {
    console.log(`  mip coverage (${k}):`, curve.map((p) => `L${p.level}=${(p.coverage * 100).toFixed(1)}%`).join(' '));
  }
}

main();
